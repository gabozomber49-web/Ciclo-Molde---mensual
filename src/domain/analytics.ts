import {
  AssetFactory,
  AssetRecord,
  AssetStatus,
  AssetType,
  CycleLogRecord,
  DEFAULT_WARNING_THRESHOLD_PCT,
  IndustrialAsset,
  MaintenanceOrderRecord,
  OperationalShift,
  SparePartsInventory,
  normalizeWarningThresholdPct,
} from './manufacturing';

export interface OeePoint {
  period: string;
  oee: number;
  availability: number;
  performance: number;
  quality: number;
}

export interface ShiftOeeBreakdownItem {
  id: OperationalShift;
  shortCode: string;
  label: string;
  oee: number;
  availability: number;
  performance: number;
  quality: number;
  ingestedCycles: number;
  eventsCount: number;
  isSelected: boolean;
  isActive: boolean;
}

export interface ShiftPerformancePoint {
  shift: string;
  windowLabel: string;
  machineCycles: number;
  moldCycles: number;
  totalCycles: number;
  targetCycles: number;
  eventsCount: number;
}

export interface AssetWearSnapshot {
  id: string;
  code: string;
  name: string;
  assetType: AssetType;
  categoryLabel: string;
  utilizationPct: number;
  remainingCycles: number;
  cyclesToWarning80: number;
  cyclesToCritical100: number;
  estimatedHoursTo100: number;
  status: AssetStatus;
}

export interface WearTrajectoryPoint {
  step: string;
  [assetCodeOrThreshold: string]: string | number;
}

export interface OeeDowntimeSlice {
  id: string;
  name: string;
  percentage: number;
  hoursPerShift: number;
  color: string;
}

export interface AssetOeeDowntimePoint {
  code: string;
  name: string;
  oeePct: number;
  productiveHours: number;
  criticalStopHours: number;
  stockWaitHours: number;
  speedAndSetupLossHours: number;
  qualityLossHours: number;
  totalDowntimeHours: number;
}

export interface OperatorPerformanceRow {
  operatorName: string;
  primaryShift: OperationalShift;
  totalCycles: number;
  machineCycles: number;
  moldCycles: number;
  eventsCount: number;
  avgCyclesPerEvent: number;
  uniqueAssetsCount: number;
  warningHits: number;
  criticalHits: number;
  efficiencyPct: number;
}

function getLogDate(ts: unknown): Date | null {
  if (
    ts &&
    typeof ts === 'object' &&
    'toDate' in ts &&
    typeof (ts as { toDate: () => Date }).toDate === 'function'
  ) {
    return (ts as { toDate: () => Date }).toDate();
  }
  return null;
}

function clampPct(val: number): number {
  return Math.round(Math.min(100, Math.max(0, val)) * 10) / 10;
}

/**
 * Motor de Analítica de Planta (POO): calcula OEE, rendimiento por turno
 * y curvas de desgaste consumiendo instancias polimórficas de IndustrialAsset.
 */
export class PlantAnalyticsEngine {
  private readonly instances: IndustrialAsset[];
  private readonly logs: CycleLogRecord[];
  private readonly orders: MaintenanceOrderRecord[];
  private readonly inventory: SparePartsInventory;
  private readonly warningThresholdPct: number;
  private readonly warningRatio: number;

  constructor(
    assets: AssetRecord[],
    logs: CycleLogRecord[],
    orders: MaintenanceOrderRecord[],
    inventory: SparePartsInventory,
    warningThresholdPct = DEFAULT_WARNING_THRESHOLD_PCT,
  ) {
    this.instances = assets.map((rec) => AssetFactory.fromRecord(rec));
    this.logs = logs;
    this.orders = orders;
    this.inventory = inventory;
    this.warningThresholdPct = normalizeWarningThresholdPct(warningThresholdPct);
    this.warningRatio = this.warningThresholdPct / 100;
  }

  public computeLiveOee(): {
    oee: number;
    availability: number;
    performance: number;
    quality: number;
  } {
    if (this.instances.length === 0) {
      return { oee: 0, availability: 0, performance: 0, quality: 0 };
    }

    let availSum = 0;
    let perfSum = 0;
    let qualSum = 0;

    for (const asset of this.instances) {
      const status = asset.evaluateStatus(this.warningRatio);
      const ratio = asset.utilizationRatio;

      if (status === 'critical') {
        const bomCheck = this.inventory.verifyRequirements(asset.requiredParts);
        // Paro sin refacciones penaliza fuertemente la disponibilidad por espera de surtido
        availSum += bomCheck.allSufficient ? 52 : 28;
        perfSum += 68;
        qualSum += 94.5;
      } else if (status === 'warning') {
        availSum += 91;
        perfSum += 89 - Math.max(0, (ratio - this.warningRatio) * 20);
        qualSum += 97.6 - Math.max(0, (ratio - this.warningRatio) * 6);
      } else {
        availSum += 96.5;
        perfSum += 94.2;
        qualSum += 99.1;
      }
    }

    const n = this.instances.length;
    const blockedPenalty = Math.min(
      12,
      this.orders.filter((o) => o.status === 'blocked_stock').length * 2.5,
    );
    const availability = clampPct(availSum / n - blockedPenalty);
    const performance = clampPct(perfSum / n);
    const quality = clampPct(qualSum / n);
    const oee = clampPct((availability / 100) * (performance / 100) * (quality / 100) * 100);

    return { oee, availability, performance, quality };
  }

  /**
   * Calcula métricas OEE enfocadas al turno operativo seleccionado en la barra superior.
   */
  public computeShiftOee(activeShift: OperationalShift): {
    oee: number;
    availability: number;
    performance: number;
    quality: number;
    ingestedCycles: number;
    eventsCount: number;
  } {
    const base = this.computeLiveOee();
    const shiftLogs = this.logs.filter((l) => {
      if (l.shift) return l.shift === activeShift;
      const dt = getLogDate(l.createdAt);
      if (!dt) return false;
      const h = dt.getHours();
      const derived: OperationalShift =
        h >= 6 && h < 14 ? 'matutino' : h >= 14 && h < 22 ? 'vespertino' : 'nocturno';
      return derived === activeShift;
    });

    const ingestedCycles = shiftLogs.reduce((acc, l) => acc + Math.max(0, l.cyclesDelta), 0);
    const shiftCritical = shiftLogs.filter((l) => l.resultingStatus === 'critical').length;
    const shiftBlocked = this.orders.filter(
      (o) => o.status === 'blocked_stock' && (!o.shift || o.shift === activeShift),
    ).length;

    const availability = clampPct(
      Math.max(25, base.availability - shiftCritical * 2.5 - shiftBlocked * 1.5),
    );
    const performance =
      ingestedCycles > 0
        ? clampPct(Math.min(99, base.performance + Math.min(4, ingestedCycles / 2500)))
        : base.performance;
    const quality = clampPct(Math.max(88, base.quality - shiftCritical * 0.8));
    const oee = clampPct((availability / 100) * (performance / 100) * (quality / 100) * 100);

    return {
      oee,
      availability,
      performance,
      quality,
      ingestedCycles,
      eventsCount: shiftLogs.length,
    };
  }

  /**
   * Calcula el OEE global ponderado (Disponibilidad x Rendimiento x Calidad)
   * considerando los turnos de producción activos (con actividad registrada + turno seleccionado).
   */
  public computeWeightedGlobalOee(activeShift: OperationalShift): {
    oee: number;
    availability: number;
    performance: number;
    quality: number;
    activeShiftsCount: number;
    activeShiftCodes: string[];
    totalActiveCycles: number;
    shiftBreakdown: ShiftOeeBreakdownItem[];
  } {
    const shiftDefs: Array<{ id: OperationalShift; shortCode: string; label: string }> = [
      { id: 'matutino', shortCode: 'T1', label: 'Matutino' },
      { id: 'vespertino', shortCode: 'T2', label: 'Vespertino' },
      { id: 'nocturno', shortCode: 'T3', label: 'Nocturno' },
    ];

    if (this.instances.length === 0) {
      return {
        oee: 0,
        availability: 0,
        performance: 0,
        quality: 0,
        activeShiftsCount: 0,
        activeShiftCodes: [],
        totalActiveCycles: 0,
        shiftBreakdown: shiftDefs.map((def) => ({
          id: def.id,
          shortCode: def.shortCode,
          label: def.label,
          oee: 0,
          availability: 0,
          performance: 0,
          quality: 0,
          ingestedCycles: 0,
          eventsCount: 0,
          isSelected: def.id === activeShift,
          isActive: false,
        })),
      };
    }

    const evaluated = shiftDefs.map((def) => {
      const metrics = this.computeShiftOee(def.id);
      const isSelected = def.id === activeShift;
      const isActive =
        isSelected || metrics.ingestedCycles > 0 || metrics.eventsCount > 0;
      return {
        ...def,
        metrics,
        isSelected,
        isActive,
      };
    });

    const activeShifts = evaluated.filter((s) => s.isActive);

    const totalLoggedCycles = activeShifts.reduce(
      (acc, s) => acc + s.metrics.ingestedCycles,
      0,
    );
    const fallbackWeight =
      totalLoggedCycles > 0
        ? Math.max(1, Math.round(totalLoggedCycles / activeShifts.length))
        : 1;

    let weightSum = 0;
    let availWeighted = 0;
    let perfWeighted = 0;
    let qualWeighted = 0;

    for (const s of activeShifts) {
      const weight =
        s.metrics.ingestedCycles > 0 ? s.metrics.ingestedCycles : fallbackWeight;
      weightSum += weight;
      availWeighted += s.metrics.availability * weight;
      perfWeighted += s.metrics.performance * weight;
      qualWeighted += s.metrics.quality * weight;
    }

    const availability = clampPct(weightSum > 0 ? availWeighted / weightSum : 0);
    const performance = clampPct(weightSum > 0 ? perfWeighted / weightSum : 0);
    const quality = clampPct(weightSum > 0 ? qualWeighted / weightSum : 0);
    const oee = clampPct((availability / 100) * (performance / 100) * (quality / 100) * 100);

    const shiftBreakdown: ShiftOeeBreakdownItem[] = evaluated.map((s) => ({
      id: s.id,
      shortCode: s.shortCode,
      label: s.label,
      oee: s.metrics.oee,
      availability: s.metrics.availability,
      performance: s.metrics.performance,
      quality: s.metrics.quality,
      ingestedCycles: s.metrics.ingestedCycles,
      eventsCount: s.metrics.eventsCount,
      isSelected: s.isSelected,
      isActive: s.isActive,
    }));

    return {
      oee,
      availability,
      performance,
      quality,
      activeShiftsCount: activeShifts.length,
      activeShiftCodes: activeShifts.map((s) => s.shortCode),
      totalActiveCycles: totalLoggedCycles,
      shiftBreakdown,
    };
  }

  /**
   * Genera la serie histórica de OEE (últimos 6 días + estado en vivo "Actual")
   * calibrada contra la disponibilidad, rendimiento y calidad actuales de la planta.
   */
  public buildOeeHistory(): OeePoint[] {
    const live = this.computeLiveOee();
    if (this.instances.length === 0) return [];

    // Agrupar actividad real por día calendario si existe historial de logs
    const now = new Date();
    const dayLabels: { key: string; label: string }[] = [];
    for (let offset = 6; offset >= 1; offset--) {
      const d = new Date(now);
      d.setDate(now.getDate() - offset);
      const key = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
      const label = d.toLocaleDateString('es-MX', { day: '2-digit', month: 'short' });
      dayLabels.push({ key, label });
    }

    const logsByDay = new Map<string, CycleLogRecord[]>();
    for (const log of this.logs) {
      const dt = getLogDate(log.createdAt);
      if (!dt) continue;
      const key = `${dt.getFullYear()}-${dt.getMonth() + 1}-${dt.getDate()}`;
      const arr = logsByDay.get(key) ?? [];
      arr.push(log);
      logsByDay.set(key, arr);
    }

    const series: OeePoint[] = dayLabels.map((day, idx) => {
      const dayLogs = logsByDay.get(day.key) ?? [];
      if (dayLogs.length > 0) {
        const criticalHits = dayLogs.filter((l) => l.resultingStatus === 'critical').length;
        const warningHits = dayLogs.filter((l) => l.resultingStatus === 'warning').length;
        const avail = clampPct(Math.max(55, 95 - criticalHits * 11 - warningHits * 3));
        const perf = clampPct(Math.max(70, 93 - warningHits * 2.5 - criticalHits * 4));
        const qual = clampPct(Math.max(90, 98.8 - criticalHits * 1.8));
        const oee = clampPct((avail / 100) * (perf / 100) * (qual / 100) * 100);
        return { period: day.label, oee, availability: avail, performance: perf, quality: qual };
      }

      // Referencia histórica progresiva hacia el estado actual de desgaste de planta
      const distanceFromToday = 6 - idx;
      const avail = clampPct(Math.min(97.5, live.availability + distanceFromToday * 1.4));
      const perf = clampPct(Math.min(96.0, live.performance + distanceFromToday * 0.9));
      const qual = clampPct(Math.min(99.4, live.quality + distanceFromToday * 0.25));
      const oee = clampPct((avail / 100) * (perf / 100) * (qual / 100) * 100);
      return { period: day.label, oee, availability: avail, performance: perf, quality: qual };
    });

    series.push({
      period: 'Actual',
      oee: live.oee,
      availability: live.availability,
      performance: live.performance,
      quality: live.quality,
    });

    return series;
  }

  /**
   * Calcula rendimiento de ciclos por turno (T1 Matutino, T2 Vespertino, T3 Nocturno)
   * usando la cadencia polimórfica de cada máquina/molde y los logs ingestados reales.
   */
  public buildShiftPerformance(typeFilter: 'all' | AssetType = 'all'): ShiftPerformancePoint[] {
    const filteredInstances =
      typeFilter === 'all'
        ? this.instances
        : this.instances.filter((i) => i.assetType === typeFilter);

    // Capacidad nominal de ciclos por turno (8 horas, factor operativo 0.85)
    const nominalShiftTarget = filteredInstances.reduce((acc, asset) => {
      const cyclesPerHour = Math.round(3600 / asset.cycleTimeSec);
      return acc + Math.round(cyclesPerHour * 8 * 0.85);
    }, 0);

    const shifts: ShiftPerformancePoint[] = [
      {
        shift: 'Turno 1 · Matutino',
        windowLabel: '06:00–14:00',
        machineCycles: 0,
        moldCycles: 0,
        totalCycles: 0,
        targetCycles: nominalShiftTarget,
        eventsCount: 0,
      },
      {
        shift: 'Turno 2 · Vespertino',
        windowLabel: '14:00–22:00',
        machineCycles: 0,
        moldCycles: 0,
        totalCycles: 0,
        targetCycles: nominalShiftTarget,
        eventsCount: 0,
      },
      {
        shift: 'Turno 3 · Nocturno',
        windowLabel: '22:00–06:00',
        machineCycles: 0,
        moldCycles: 0,
        totalCycles: 0,
        targetCycles: Math.round(nominalShiftTarget * 0.9),
        eventsCount: 0,
      },
    ];

    for (const log of this.logs) {
      if (typeFilter !== 'all' && log.assetType !== typeFilter) continue;
      if (log.cyclesDelta <= 0) continue;

      let idx = 0;
      if (log.shift) {
        idx = log.shift === 'matutino' ? 0 : log.shift === 'vespertino' ? 1 : 2;
      } else {
        const dt = getLogDate(log.createdAt) ?? new Date();
        const hour = dt.getHours();
        idx = hour >= 6 && hour < 14 ? 0 : hour >= 14 && hour < 22 ? 1 : 2;
      }

      if (log.assetType === 'machine') {
        shifts[idx].machineCycles += log.cyclesDelta;
      } else {
        shifts[idx].moldCycles += log.cyclesDelta;
      }
      shifts[idx].totalCycles += log.cyclesDelta;
      shifts[idx].eventsCount += 1;
    }

    return shifts;
  }

  /**
   * Snapshot actual de desgaste y proyección de horas restantes antes de paro 100%.
   */
  public buildWearSnapshots(typeFilter: 'all' | AssetType = 'all'): AssetWearSnapshot[] {
    return this.instances
      .filter((inst) => typeFilter === 'all' || inst.assetType === typeFilter)
      .map((inst) => {
        const cyclesPerHour = 3600 / inst.cycleTimeSec;
        const remaining = inst.remainingCycles;
        const estimatedHoursTo100 =
          cyclesPerHour > 0 ? Math.round((remaining / cyclesPerHour) * 10) / 10 : 0;

        return {
          id: inst.id,
          code: inst.code,
          name: inst.name,
          assetType: inst.assetType,
          categoryLabel: inst.getCategoryLabel(),
          utilizationPct: inst.utilizationPct,
          remainingCycles: remaining,
          cyclesToWarning80: Math.max(0, Math.ceil(inst.maxCycles * this.warningRatio) - inst.currentCycles),
          cyclesToCritical100: remaining,
          estimatedHoursTo100,
          status: inst.evaluateStatus(this.warningRatio),
        };
      })
      .sort((a, b) => b.utilizationPct - a.utilizationPct);
  }

  /**
   * Construye la trayectoria de desgaste por activo: usa bitácora real de cycleLogs
   * en orden cronológico y proyecta los próximos 4 bloques de producción.
   */
  public buildWearTrajectory(typeFilter: 'all' | AssetType = 'all'): {
    points: WearTrajectoryPoint[];
    assetCodes: string[];
  } {
    const filtered = this.instances.filter(
      (inst) => typeFilter === 'all' || inst.assetType === typeFilter,
    );
    if (filtered.length === 0) {
      return { points: [], assetCodes: [] };
    }

    const assetCodes = filtered.map((a) => a.code);
    const orderedLogs = [...this.logs].sort(
      (a, b) => (getLogDate(a.createdAt)?.getTime() ?? 0) - (getLogDate(b.createdAt)?.getTime() ?? 0),
    );

    // Si hay al menos 2 logs reales, reconstruimos progresión real + proyección
    const points: WearTrajectoryPoint[] = [];

    if (orderedLogs.length >= 2) {
      // Estado inicial estimado antes del primer log visible
      const runningPct = new Map<string, number>();
      for (const inst of filtered) {
        const firstLog = orderedLogs.find((l) => l.assetCode === inst.code);
        if (firstLog && inst.maxCycles > 0) {
          runningPct.set(
            inst.code,
            Math.round((firstLog.previousCycles / inst.maxCycles) * 1000) / 10,
          );
        } else {
          runningPct.set(inst.code, inst.utilizationPct);
        }
      }

      const startPoint: WearTrajectoryPoint = { step: 'Inicio' };
      for (const code of assetCodes) {
        startPoint[code] = runningPct.get(code) ?? 0;
      }
      points.push(startPoint);

      const recentLogs = orderedLogs.slice(-8);
      recentLogs.forEach((log, idx) => {
        if (assetCodes.includes(log.assetCode)) {
          runningPct.set(log.assetCode, Math.round(log.utilizationPct * 10) / 10);
        }
        const pt: WearTrajectoryPoint = { step: `E${idx + 1} (${log.assetCode})` };
        for (const code of assetCodes) {
          pt[code] = runningPct.get(code) ?? 0;
        }
        points.push(pt);
      });
    } else {
      // Progresión desde estado actual hacia los próximos 4 turnos de 8h
      const horizons = [
        { label: 'Actual', hours: 0 },
        { label: '+8h (T+1)', hours: 8 },
        { label: '+16h (T+2)', hours: 16 },
        { label: '+24h (T+3)', hours: 24 },
        { label: '+32h (T+4)', hours: 32 },
      ];
      for (const h of horizons) {
        const pt: WearTrajectoryPoint = { step: h.label };
        for (const inst of filtered) {
          const addedCycles = Math.round((3600 / inst.cycleTimeSec) * h.hours);
          const projectedPct =
            Math.round(((inst.currentCycles + addedCycles) / inst.maxCycles) * 1000) / 10;
          pt[inst.code] = Math.min(115, projectedPct);
        }
        points.push(pt);
      }
    }

    return { points, assetCodes };
  }

  /**
   * Descompone el tiempo programado (8h/turno = 100%) en OEE productivo neto
   * y categorías de tiempos muertos (paro 100%, espera de refacciones, velocidad/ajustes y calidad).
   */
  public buildOeeAndDowntimeDistribution(
    activeShift: OperationalShift,
    typeFilter: 'all' | AssetType = 'all',
  ): {
    slices: OeeDowntimeSlice[];
    byAsset: AssetOeeDowntimePoint[];
    totalScheduledHours: number;
    totalDowntimeHours: number;
  } {
    const filtered = this.instances.filter(
      (inst) => typeFilter === 'all' || inst.assetType === typeFilter,
    );

    if (filtered.length === 0) {
      return {
        slices: [],
        byAsset: [],
        totalScheduledHours: 0,
        totalDowntimeHours: 0,
      };
    }

    const shiftLogs = this.logs.filter((l) => {
      if (l.shift) return l.shift === activeShift;
      const dt = getLogDate(l.createdAt);
      if (!dt) return false;
      const h = dt.getHours();
      const derived: OperationalShift =
        h >= 6 && h < 14 ? 'matutino' : h >= 14 && h < 22 ? 'vespertino' : 'nocturno';
      return derived === activeShift;
    });

    const SHIFT_HOURS = 8;
    const byAsset: AssetOeeDowntimePoint[] = [];

    let sumProductive = 0;
    let sumCriticalStop = 0;
    let sumStockWait = 0;
    let sumSpeedAndSetup = 0;
    let sumQualityLoss = 0;

    for (const asset of filtered) {
      const status = asset.evaluateStatus(this.warningRatio);
      const ratio = asset.utilizationRatio;
      const bomCheck = this.inventory.verifyRequirements(asset.requiredParts);
      const assetShiftCriticalCount = shiftLogs.filter(
        (l) => l.assetCode === asset.code && l.resultingStatus === 'critical',
      ).length;
      const hasBlockedOrder = this.orders.some(
        (o) => o.assetCode === asset.code && o.status === 'blocked_stock',
      );

      let availabilityPct: number;
      let performancePct: number;
      let qualityPct: number;
      let criticalStopRatio = 0;
      let stockWaitRatio = 0;
      let setupLossRatio = 0;

      if (status === 'critical') {
        const missingStock = !bomCheck.allSufficient || hasBlockedOrder;
        availabilityPct = missingStock ? 28 : 52;
        performancePct = 68;
        qualityPct = 94.5;

        const availLoss = (100 - availabilityPct) / 100;
        if (missingStock) {
          criticalStopRatio = availLoss * 0.5;
          stockWaitRatio = availLoss * 0.5;
        } else {
          criticalStopRatio = availLoss;
        }
      } else if (status === 'warning') {
        availabilityPct = clampPct(Math.max(55, 91 - assetShiftCriticalCount * 2.5));
        performancePct = clampPct(89 - Math.max(0, (ratio - this.warningRatio) * 20));
        qualityPct = clampPct(97.6 - Math.max(0, (ratio - this.warningRatio) * 6));

        const availLoss = (100 - availabilityPct) / 100;
        criticalStopRatio = Math.min(availLoss, assetShiftCriticalCount * 0.025);
        setupLossRatio = Math.max(0, availLoss - criticalStopRatio);
      } else {
        availabilityPct = clampPct(Math.max(70, 96.5 - assetShiftCriticalCount * 2.0));
        performancePct = 94.2;
        qualityPct = 99.1;

        const availLoss = (100 - availabilityPct) / 100;
        criticalStopRatio = Math.min(availLoss, assetShiftCriticalCount * 0.02);
        setupLossRatio = Math.max(0, availLoss - criticalStopRatio);
      }

      const availRatio = availabilityPct / 100;
      const perfRatio = performancePct / 100;
      const qualRatio = qualityPct / 100;

      // Descomposición exacta TPM (suma = 1.0)
      const productiveRatio = availRatio * perfRatio * qualRatio;
      const qualityLossRatio = availRatio * perfRatio * (1 - qualRatio);
      const speedLossRatio = availRatio * (1 - perfRatio);
      const speedAndSetupRatio = speedLossRatio + setupLossRatio;

      const productiveHours = Math.round(productiveRatio * SHIFT_HOURS * 100) / 100;
      const criticalStopHours = Math.round(criticalStopRatio * SHIFT_HOURS * 100) / 100;
      const stockWaitHours = Math.round(stockWaitRatio * SHIFT_HOURS * 100) / 100;
      const speedAndSetupLossHours = Math.round(speedAndSetupRatio * SHIFT_HOURS * 100) / 100;
      const qualityLossHours = Math.round(qualityLossRatio * SHIFT_HOURS * 100) / 100;
      const totalDowntimeHours =
        Math.round((SHIFT_HOURS - productiveHours) * 100) / 100;

      sumProductive += productiveHours;
      sumCriticalStop += criticalStopHours;
      sumStockWait += stockWaitHours;
      sumSpeedAndSetup += speedAndSetupLossHours;
      sumQualityLoss += qualityLossHours;

      byAsset.push({
        code: asset.code,
        name: asset.name,
        oeePct: Math.round(productiveRatio * 1000) / 10,
        productiveHours,
        criticalStopHours,
        stockWaitHours,
        speedAndSetupLossHours,
        qualityLossHours,
        totalDowntimeHours,
      });
    }

    byAsset.sort((a, b) => a.oeePct - b.oeePct);

    const totalScheduledHours = Math.round(filtered.length * SHIFT_HOURS * 100) / 100;
    const totalDowntimeHours =
      Math.round((totalScheduledHours - sumProductive) * 100) / 100;

    const toPct = (hours: number) =>
      totalScheduledHours > 0 ? Math.round((hours / totalScheduledHours) * 1000) / 10 : 0;

    const slices: OeeDowntimeSlice[] = [
      {
        id: 'productive',
        name: 'OEE Productivo Neto',
        percentage: toPct(sumProductive),
        hoursPerShift: Math.round(sumProductive * 10) / 10,
        color: '#16A34A',
      },
      {
        id: 'critical_stop',
        name: 'Paro Límite 100% (PM)',
        percentage: toPct(sumCriticalStop),
        hoursPerShift: Math.round(sumCriticalStop * 10) / 10,
        color: '#DC2626',
      },
      {
        id: 'stock_wait',
        name: 'Espera de Refacciones',
        percentage: toPct(sumStockWait),
        hoursPerShift: Math.round(sumStockWait * 10) / 10,
        color: '#991B1B',
      },
      {
        id: 'speed_setup',
        name: 'Microparos / Baja Velocidad',
        percentage: toPct(sumSpeedAndSetup),
        hoursPerShift: Math.round(sumSpeedAndSetup * 10) / 10,
        color: '#D97706',
      },
      {
        id: 'quality_loss',
        name: 'Pérdida por Calidad',
        percentage: toPct(sumQualityLoss),
        hoursPerShift: Math.round(sumQualityLoss * 10) / 10,
        color: '#0284C7',
      },
    ].filter((s) => s.hoursPerShift > 0 || s.id === 'productive');

    return {
      slices,
      byAsset,
      totalScheduledHours,
      totalDowntimeHours,
    };
  }

  /**
   * Agrega el rendimiento individual por operador de turno a partir de los registros
   * reales de cycleLogs almacenados en Firestore.
   */
  public buildOperatorPerformance(
    typeFilter: 'all' | AssetType = 'all',
  ): OperatorPerformanceRow[] {
    const filteredLogs = this.logs.filter(
      (l) => typeFilter === 'all' || l.assetType === typeFilter,
    );
    if (filteredLogs.length === 0) return [];

    const byOperator = new Map<
      string,
      {
        totalCycles: number;
        machineCycles: number;
        moldCycles: number;
        eventsCount: number;
        warningHits: number;
        criticalHits: number;
        assetCodes: Set<string>;
        shiftCounts: Record<OperationalShift, number>;
      }
    >();

    for (const log of filteredLogs) {
      const opName = log.operatorName?.trim() || 'Histórico (sin operador)';
      const bucket = byOperator.get(opName) ?? {
        totalCycles: 0,
        machineCycles: 0,
        moldCycles: 0,
        eventsCount: 0,
        warningHits: 0,
        criticalHits: 0,
        assetCodes: new Set<string>(),
        shiftCounts: { matutino: 0, vespertino: 0, nocturno: 0 },
      };

      const delta = Math.max(0, log.cyclesDelta || 0);
      bucket.totalCycles += delta;
      if (log.assetType === 'machine') {
        bucket.machineCycles += delta;
      } else {
        bucket.moldCycles += delta;
      }
      bucket.eventsCount += 1;
      if (log.resultingStatus === 'warning') bucket.warningHits += 1;
      if (log.resultingStatus === 'critical') bucket.criticalHits += 1;
      bucket.assetCodes.add(log.assetCode);

      let resolvedShift: OperationalShift = 'matutino';
      if (log.shift) {
        resolvedShift = log.shift;
      } else {
        const dt = getLogDate(log.createdAt);
        if (dt) {
          const h = dt.getHours();
          resolvedShift = h >= 6 && h < 14 ? 'matutino' : h >= 14 && h < 22 ? 'vespertino' : 'nocturno';
        }
      }
      bucket.shiftCounts[resolvedShift] += 1;

      byOperator.set(opName, bucket);
    }

    const rows: OperatorPerformanceRow[] = [];
    for (const [operatorName, data] of byOperator.entries()) {
      const primaryShift = (Object.entries(data.shiftCounts).sort(
        (a, b) => b[1] - a[1],
      )[0]?.[0] ?? 'matutino') as OperationalShift;

      const avgCyclesPerEvent =
        data.eventsCount > 0 ? Math.round(data.totalCycles / data.eventsCount) : 0;
      const criticalRatio =
        data.eventsCount > 0 ? data.criticalHits / data.eventsCount : 0;

      const efficiencyPct = clampPct(
        Math.min(
          99.5,
          84 + Math.min(14, data.totalCycles / 1800) - criticalRatio * 18,
        ),
      );

      rows.push({
        operatorName,
        primaryShift,
        totalCycles: data.totalCycles,
        machineCycles: data.machineCycles,
        moldCycles: data.moldCycles,
        eventsCount: data.eventsCount,
        avgCyclesPerEvent,
        uniqueAssetsCount: data.assetCodes.size,
        warningHits: data.warningHits,
        criticalHits: data.criticalHits,
        efficiencyPct,
      });
    }

    return rows.sort((a, b) => b.totalCycles - a.totalCycles);
  }
}
