export type AssetStatus = 'nominal' | 'warning' | 'critical';
export type AssetType = 'machine' | 'mold';
export type IngestionSource = 'SIMULADOR' | 'PLC_INGESTA' | 'MANUAL' | 'MANTENIMIENTO';
export type MaintenanceOrderStatus = 'completed' | 'blocked_stock';
export type OperationalShift = 'matutino' | 'vespertino' | 'nocturno';

export const SHIFT_OPTIONS: Array<{
  id: OperationalShift;
  label: string;
  shortLabel: string;
  window: string;
}> = [
  { id: 'matutino', label: 'Matutino', shortLabel: 'T1 Matutino', window: '06:00–14:00' },
  { id: 'vespertino', label: 'Vespertino', shortLabel: 'T2 Vespertino', window: '14:00–22:00' },
  { id: 'nocturno', label: 'Nocturno', shortLabel: 'T3 Nocturno', window: '22:00–06:00' },
];

export function getDefaultShiftForHour(hour = new Date().getHours()): OperationalShift {
  if (hour >= 6 && hour < 14) return 'matutino';
  if (hour >= 14 && hour < 22) return 'vespertino';
  return 'nocturno';
}

export function formatShiftLabel(shift?: OperationalShift): string {
  const found = SHIFT_OPTIONS.find((s) => s.id === shift);
  return found ? `${found.shortLabel} (${found.window})` : 'Turno estándar';
}

export const SHIFT_OPERATORS: Array<{
  id: string;
  name: string;
  defaultShift: OperationalShift;
  role: string;
}> = [
  { id: 'op_luis', name: 'Op. Luis Herrera', defaultShift: 'matutino', role: 'Inyección y Prensas' },
  { id: 'op_mariana', name: 'Op. Mariana Vega', defaultShift: 'matutino', role: 'Moldes Multicavidad' },
  { id: 'op_diego', name: 'Op. Diego Ramírez', defaultShift: 'vespertino', role: 'Inyección y Prensas' },
  { id: 'op_valeria', name: 'Op. Valeria Cruz', defaultShift: 'vespertino', role: 'Moldes y Estampado' },
  { id: 'op_andres', name: 'Op. Andrés Silva', defaultShift: 'nocturno', role: 'Línea Nocturna' },
  { id: 'op_elena', name: 'Op. Elena Morales', defaultShift: 'nocturno', role: 'Moldes Nocturno' },
];

export function getDefaultOperatorForShift(shift: OperationalShift): string {
  return SHIFT_OPERATORS.find((op) => op.defaultShift === shift)?.name ?? SHIFT_OPERATORS[0].name;
}

export const BLUEPRINT_LIMITS = {
  idMaxLen: 128,
  idPattern: /^[a-zA-Z0-9_-]+$/,
  codeMinLen: 2,
  codeMaxLen: 32,
  nameMinLen: 2,
  nameMaxLen: 120,
  subTypeMaxLen: 80,
  lineMaxLen: 80,
  skuMinLen: 2,
  skuMaxLen: 40,
  categoryMaxLen: 60,
  locationMaxLen: 60,
  noteMaxLen: 240,
  partsSummaryMaxLen: 300,
  sourceMaxLen: 40,
  maxSpecsCount: 10,
  specItemMaxLen: 150,
} as const;

export const THRESHOLDS = {
  WARNING_RATIO: 0.8,
  CRITICAL_RATIO: 1.0,
} as const;

export const DEFAULT_WARNING_THRESHOLD_PCT = 80;
export const MIN_WARNING_THRESHOLD_PCT = 50;
export const MAX_WARNING_THRESHOLD_PCT = 95;

export function normalizeWarningThresholdPct(pct?: number): number {
  if (typeof pct !== 'number' || !Number.isFinite(pct)) {
    return DEFAULT_WARNING_THRESHOLD_PCT;
  }
  return Math.min(MAX_WARNING_THRESHOLD_PCT, Math.max(MIN_WARNING_THRESHOLD_PCT, Math.round(pct)));
}

export interface PlantSettingRecord {
  id: string;
  ownerId: string;
  warningThresholdPct: number;
  manufacturerProfile: string;
  thresholdNotes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const MANUFACTURER_THRESHOLD_PRESETS: Array<{
  id: string;
  label: string;
  pct: number;
  description: string;
}> = [
  {
    id: 'hot_runner',
    label: 'Moldes Colada Caliente Alta Cavitación',
    pct: 70,
    description: 'Recomendado por fabricantes para boquillas térmicas y tolerancias estrechas.',
  },
  {
    id: 'h13_precision',
    label: 'Moldes Precisión H13 / Automotriz',
    pct: 75,
    description: 'Margen anticipado para pulido de cavidades y calibración de botadores.',
  },
  {
    id: 'iso_standard',
    label: 'Estándar Industrial ISO / General',
    pct: 80,
    description: 'Umbral base estándar para maquinaria de inyección y moldes convencionales.',
  },
  {
    id: 'heavy_press',
    label: 'Maquinaria Trabajo Continuo',
    pct: 85,
    description: 'Extensión de corrida en prensas hidráulicas con mantenimiento predictivo activo.',
  },
  {
    id: 'short_run',
    label: 'Moldes Prototipo / Corta Tirada',
    pct: 90,
    description: 'Alerta próxima al límite para corridas cortas con cambio rápido de herramental.',
  },
];

export interface PartRequirement {
  partId: string;
  requiredQty: number;
}

export interface SparePartRecord {
  id: string;
  ownerId: string;
  sku: string;
  name: string;
  category: string;
  stockQty: number;
  minStock: number;
  unitCostUsd: number;
  location: string;
  leadTimeDays: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type WebhookFormat = 'generic_json' | 'slack' | 'teams';
export type AlertChannel = 'email' | 'webhook' | 'email_and_webhook' | 'in_app';
export type AlertDispatchStatus = 'sent' | 'logged' | 'failed';
export type AlertTriggerSource = 'stock_adjust' | 'maintenance_consume' | 'manual_test';

export interface NotificationSettingRecord {
  id: string;
  ownerId: string;
  autoAlertsEnabled: boolean;
  emailEnabled: boolean;
  emailRecipients: string;
  webhookEnabled: boolean;
  webhookUrl: string;
  webhookFormat: WebhookFormat;
  includeLeadTimeEstimate: boolean;
  cooldownMinutes: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReorderAlertRecord {
  id: string;
  ownerId: string;
  partId: string;
  partSku: string;
  partName: string;
  stockQty: number;
  minStock: number;
  leadTimeDays: number;
  channel: AlertChannel;
  dispatchStatus: AlertDispatchStatus;
  targetSummary: string;
  responseDetail: string;
  triggerSource: AlertTriggerSource;
  shift: OperationalShift;
  createdAt?: unknown;
}

export type PmSchedulePriority = 'critica' | 'preventiva_80' | 'rutinaria';
export type PmScheduleStatus = 'programada' | 'en_progreso' | 'completada' | 'cancelada';

export interface PmScheduleRecord {
  id: string;
  ownerId: string;
  assetId: string;
  assetCode: string;
  assetName: string;
  assetType: AssetType;
  scheduledDate: string;
  shift: OperationalShift;
  estimatedHours: number;
  technicianName: string;
  technicianSpecialty: string;
  priority: PmSchedulePriority;
  status: PmScheduleStatus;
  utilizationPctAtSchedule: number;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const DEFAULT_PM_TECHNICIANS: Array<{ name: string; specialty: string }> = [
  { name: 'Ing. Carlos Méndez', specialty: 'Hidráulica / Inyección' },
  { name: 'Téc. Laura Ríos', specialty: 'Moldes / Colada Caliente' },
  { name: 'Téc. Javier Ortega', specialty: 'Eléctrica / PLC' },
  { name: 'Ing. Sofía Navarro', specialty: 'Herramental y Ajuste' },
];

export interface AssetRecord {
  id: string;
  ownerId: string;
  code: string;
  name: string;
  assetType: AssetType;
  subType: string;
  line: string;
  currentCycles: number;
  maxCycles: number;
  status: AssetStatus;
  cycleTimeSec: number;
  cavities: number;
  tonnage: number;
  requiredPartSpecs: string[];
  lastIngestionSource: string;
  lastVerifiedStockOk: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CycleLogRecord {
  id: string;
  ownerId: string;
  assetId: string;
  assetCode: string;
  assetType: AssetType;
  cyclesDelta: number;
  previousCycles: number;
  newCycles: number;
  utilizationPct: number;
  resultingStatus: AssetStatus;
  source: IngestionSource;
  stockVerified: boolean;
  stockSufficient: boolean;
  note: string;
  shift?: OperationalShift;
  operatorName?: string;
  createdAt?: unknown;
}

export interface MaintenanceOrderRecord {
  id: string;
  ownerId: string;
  assetId: string;
  assetCode: string;
  assetName: string;
  triggerUtilizationPct: number;
  status: MaintenanceOrderStatus;
  partsSummary: string;
  cyclesAtService: number;
  shift?: OperationalShift;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PartVerificationItem {
  partId: string;
  sku: string;
  name: string;
  location: string;
  requiredQty: number;
  availableQty: number;
  deficitQty: number;
  leadTimeDays: number;
  unitCostUsd: number;
  sufficient: boolean;
}

export interface PartsCheckResult {
  checked: boolean;
  allSufficient: boolean;
  totalRequiredUnits: number;
  totalMissingUnits: number;
  estimatedKitCostUsd: number;
  maxLeadTimeDays: number;
  items: PartVerificationItem[];
  missingSkus: string[];
  summaryText: string;
}

export interface IngestionOutcome {
  assetId: string;
  assetCode: string;
  assetType: AssetType;
  previousCycles: number;
  newCycles: number;
  cyclesDelta: number;
  previousStatus: AssetStatus;
  newStatus: AssetStatus;
  utilizationPct: number;
  crossedWarning80: boolean;
  crossedCritical100: boolean;
  partsCheck: PartsCheckResult | null;
  recommendedAction: string;
}

export function sanitizeIdSegment(raw: string, maxLen: number): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, maxLen);
  return cleaned;
}

export function parsePartSpecs(specs: string[]): PartRequirement[] {
  const result: PartRequirement[] = [];
  for (const spec of specs.slice(0, BLUEPRINT_LIMITS.maxSpecsCount)) {
    const [partId, qtyRaw] = spec.split('|');
    const qty = Number.parseInt(qtyRaw ?? '1', 10);
    if (partId && BLUEPRINT_LIMITS.idPattern.test(partId) && Number.isFinite(qty) && qty > 0) {
      result.push({ partId, requiredQty: qty });
    }
  }
  return result;
}

export function serializePartSpecs(requirements: PartRequirement[]): string[] {
  return requirements
    .slice(0, BLUEPRINT_LIMITS.maxSpecsCount)
    .filter((r) => BLUEPRINT_LIMITS.idPattern.test(r.partId) && r.requiredQty > 0)
    .map((r) => `${r.partId}|${Math.max(1, Math.round(r.requiredQty))}`.slice(0, BLUEPRINT_LIMITS.specItemMaxLen));
}

/**
 * Objeto de dominio encapsulado que representa una refacción física en almacén.
 */
export class SparePart {
  public readonly id: string;
  public readonly ownerId: string;
  public readonly sku: string;
  public readonly name: string;
  public readonly category: string;
  private _stockQty: number;
  public readonly minStock: number;
  public readonly unitCostUsd: number;
  public readonly location: string;
  public readonly leadTimeDays: number;

  constructor(record: SparePartRecord) {
    if (!BLUEPRINT_LIMITS.idPattern.test(record.sku)) {
      throw new Error(`SKU inválido: ${record.sku}`);
    }
    if (record.stockQty < 0) {
      throw new Error(`Stock negativo no permitido para ${record.sku}`);
    }
    this.id = record.id;
    this.ownerId = record.ownerId;
    this.sku = record.sku;
    this.name = record.name.slice(0, BLUEPRINT_LIMITS.nameMaxLen);
    this.category = record.category.slice(0, BLUEPRINT_LIMITS.categoryMaxLen);
    this._stockQty = Math.max(0, Math.round(record.stockQty));
    this.minStock = Math.max(0, Math.round(record.minStock));
    this.unitCostUsd = Math.max(0, record.unitCostUsd);
    this.location = record.location.slice(0, BLUEPRINT_LIMITS.locationMaxLen);
    this.leadTimeDays = Math.max(0, Math.round(record.leadTimeDays));
  }

  public get stockQty(): number {
    return this._stockQty;
  }

  public hasSufficientStock(requiredQty: number): boolean {
    return this._stockQty >= Math.max(0, requiredQty);
  }

  public computeDeficit(requiredQty: number): number {
    return Math.max(0, Math.round(requiredQty) - this._stockQty);
  }

  public isBelowSafetyStock(): boolean {
    return this._stockQty <= this.minStock;
  }

  public consume(qty: number): number {
    const consumeAmt = Math.max(0, Math.round(qty));
    if (consumeAmt > this._stockQty) {
      throw new Error(`Stock insuficiente para ${this.sku}: disponible ${this._stockQty}, requerido ${consumeAmt}`);
    }
    this._stockQty -= consumeAmt;
    return this._stockQty;
  }
}

/**
 * Agregado de dominio que indexa el catálogo de refacciones y ejecuta
 * la verificación de lista de materiales (BOM) al alcanzar 100% de ciclos.
 */
export class SparePartsInventory {
  private readonly byId = new Map<string, SparePart>();

  constructor(records: SparePartRecord[]) {
    for (const rec of records) {
      const part = new SparePart(rec);
      this.byId.set(part.id, part);
    }
  }

  public getAll(): SparePart[] {
    return Array.from(this.byId.values());
  }

  public findById(id: string): SparePart | undefined {
    return this.byId.get(id);
  }

  public verifyRequirements(requirements: PartRequirement[]): PartsCheckResult {
    if (requirements.length === 0) {
      return {
        checked: true,
        allSufficient: true,
        totalRequiredUnits: 0,
        totalMissingUnits: 0,
        estimatedKitCostUsd: 0,
        maxLeadTimeDays: 0,
        items: [],
        missingSkus: [],
        summaryText: 'Sin kit de refacciones asignado al activo.',
      };
    }

    const items: PartVerificationItem[] = [];
    const missingSkus: string[] = [];
    let totalRequiredUnits = 0;
    let totalMissingUnits = 0;
    let estimatedKitCostUsd = 0;
    let maxLeadTimeDays = 0;

    for (const req of requirements) {
      const part = this.byId.get(req.partId);
      const reqQty = Math.max(1, Math.round(req.requiredQty));
      totalRequiredUnits += reqQty;

      if (!part) {
        totalMissingUnits += reqQty;
        missingSkus.push(req.partId);
        items.push({
          partId: req.partId,
          sku: req.partId,
          name: 'Refacción no registrada en almacén',
          location: 'Sin asignar',
          requiredQty: reqQty,
          availableQty: 0,
          deficitQty: reqQty,
          leadTimeDays: 7,
          unitCostUsd: 0,
          sufficient: false,
        });
        maxLeadTimeDays = Math.max(maxLeadTimeDays, 7);
        continue;
      }

      const sufficient = part.hasSufficientStock(reqQty);
      const deficitQty = part.computeDeficit(reqQty);
      estimatedKitCostUsd += part.unitCostUsd * reqQty;

      if (!sufficient) {
        totalMissingUnits += deficitQty;
        missingSkus.push(part.sku);
        maxLeadTimeDays = Math.max(maxLeadTimeDays, part.leadTimeDays);
      }

      items.push({
        partId: part.id,
        sku: part.sku,
        name: part.name,
        location: part.location,
        requiredQty: reqQty,
        availableQty: part.stockQty,
        deficitQty,
        leadTimeDays: part.leadTimeDays,
        unitCostUsd: part.unitCostUsd,
        sufficient,
      });
    }

    const allSufficient = missingSkus.length === 0;
    const summaryText = allSufficient
      ? `Kit completo (${totalRequiredUnits} pzas). Refacciones disponibles en almacén para mantenimiento inmediato.`
      : `Déficit de ${totalMissingUnits} pzas en SKU(s): ${missingSkus.join(', ')}. Tiempo máx. de surtido: ${maxLeadTimeDays} días.`;

    return {
      checked: true,
      allSufficient,
      totalRequiredUnits,
      totalMissingUnits,
      estimatedKitCostUsd: Math.round(estimatedKitCostUsd * 100) / 100,
      maxLeadTimeDays,
      items,
      missingSkus,
      summaryText: summaryText.slice(0, BLUEPRINT_LIMITS.partsSummaryMaxLen),
    };
  }
}

/**
 * Clase base abstracta (POO): encapsula invariantes de vida útil, máquina de estados
 * de ciclos (Verde < 80%, Amarillo >= 80%, Rojo >= 100%) y contratos polimórficos.
 */
export abstract class IndustrialAsset {
  public readonly id: string;
  public readonly ownerId: string;
  public readonly code: string;
  public readonly name: string;
  public readonly subType: string;
  public readonly line: string;
  protected _currentCycles: number;
  protected _maxCycles: number;
  public readonly cycleTimeSec: number;
  public readonly requiredParts: PartRequirement[];
  public lastIngestionSource: string;
  public lastVerifiedStockOk: boolean;

  constructor(record: AssetRecord) {
    if (!BLUEPRINT_LIMITS.idPattern.test(record.code)) {
      throw new Error(`Código de equipo inválido: ${record.code}`);
    }
    if (record.maxCycles <= 0) {
      throw new Error(`El límite de ciclos debe ser mayor a 0 para ${record.code}`);
    }
    if (record.currentCycles < 0) {
      throw new Error(`Los ciclos actuales no pueden ser negativos para ${record.code}`);
    }

    this.id = record.id;
    this.ownerId = record.ownerId;
    this.code = record.code;
    this.name = record.name;
    this.subType = record.subType;
    this.line = record.line;
    this._currentCycles = Math.round(record.currentCycles);
    this._maxCycles = Math.round(record.maxCycles);
    this.cycleTimeSec = Math.max(0.1, record.cycleTimeSec);
    this.requiredParts = parsePartSpecs(record.requiredPartSpecs);
    this.lastIngestionSource = record.lastIngestionSource || 'MANUAL';
    this.lastVerifiedStockOk = record.lastVerifiedStockOk;
  }

  public abstract get assetType(): AssetType;
  public abstract getCategoryLabel(): string;
  public abstract getEngineeringSpecsLabel(): string;
  public abstract getMaintenanceProtocol(): string;
  public abstract estimateHourlyOutput(): number;
  public abstract getSpecificTelemetry(): { label: string; value: string };

  public get currentCycles(): number {
    return this._currentCycles;
  }

  public get maxCycles(): number {
    return this._maxCycles;
  }

  public get utilizationRatio(): number {
    return this._currentCycles / this._maxCycles;
  }

  public get utilizationPct(): number {
    return Math.round(this.utilizationRatio * 1000) / 10;
  }

  public get remainingCycles(): number {
    return Math.max(0, this._maxCycles - this._currentCycles);
  }

  public evaluateStatus(warningRatio = THRESHOLDS.WARNING_RATIO): AssetStatus {
    const ratio = this.utilizationRatio;
    if (ratio >= THRESHOLDS.CRITICAL_RATIO) {
      return 'critical';
    }
    if (ratio >= warningRatio) {
      return 'warning';
    }
    return 'nominal';
  }

  /**
   * Ingesta un incremento de ciclos validando invariantes, actualiza estado
   * y dispara verificación en BD de refacciones cuando alcanza el 100%.
   */
  public ingestCycles(
    delta: number,
    inventory: SparePartsInventory,
    source: IngestionSource,
    warningThresholdPct = DEFAULT_WARNING_THRESHOLD_PCT,
  ): IngestionOutcome {
    const cleanDelta = Math.round(delta);
    if (!Number.isFinite(cleanDelta) || cleanDelta <= 0) {
      throw new Error('El incremento de ciclos debe ser un entero positivo.');
    }

    const cleanWarningPct = normalizeWarningThresholdPct(warningThresholdPct);
    const warningRatio = cleanWarningPct / 100;

    const previousCycles = this._currentCycles;
    const previousStatus = this.evaluateStatus(warningRatio);

    this._currentCycles += cleanDelta;
    this.lastIngestionSource = source;

    const newStatus = this.evaluateStatus(warningRatio);
    const crossedWarning80 = previousStatus === 'nominal' && (newStatus === 'warning' || newStatus === 'critical');
    const crossedCritical100 = previousStatus !== 'critical' && newStatus === 'critical';

    let partsCheck: PartsCheckResult | null = null;
    if (newStatus === 'critical') {
      partsCheck = inventory.verifyRequirements(this.requiredParts);
      this.lastVerifiedStockOk = partsCheck.allSufficient;
    }

    let recommendedAction = 'Operación nominal continua. Monitoreo estándar.';
    if (newStatus === 'warning') {
      recommendedAction = `Alerta preventiva (≥${cleanWarningPct}%): programar ventana de mantenimiento y apartar kit de refacciones.`;
    } else if (newStatus === 'critical') {
      recommendedAction = partsCheck?.allSufficient
        ? 'Paro por límite 100%: refacciones verificadas en almacén. Ejecutar mantenimiento preventivo.'
        : `Paro crítico por límite 100%: déficit en almacén (${partsCheck?.missingSkus.join(', ') || 'sin stock'}). Reabastecer refacciones.`;
    }

    return {
      assetId: this.id,
      assetCode: this.code,
      assetType: this.assetType,
      previousCycles,
      newCycles: this._currentCycles,
      cyclesDelta: cleanDelta,
      previousStatus,
      newStatus,
      utilizationPct: this.utilizationPct,
      crossedWarning80,
      crossedCritical100,
      partsCheck,
      recommendedAction,
    };
  }

  public resetAfterMaintenance(): void {
    this._currentCycles = 0;
    this.lastIngestionSource = 'MANTENIMIENTO';
    this.lastVerifiedStockOk = true;
  }
}

/**
 * Subclase polimórfica para Moldes (inyección, soplado, troqueles progresivos).
 */
export class InjectionMold extends IndustrialAsset {
  public readonly cavities: number;

  constructor(record: AssetRecord) {
    super(record);
    this.cavities = Math.max(1, Math.round(record.cavities || 1));
  }

  public get assetType(): AssetType {
    return 'mold';
  }

  public getCategoryLabel(): string {
    return 'Molde de Producción';
  }

  public getEngineeringSpecsLabel(): string {
    return `${this.cavities} cavidades · ${this.cycleTimeSec}s/tiro`;
  }

  public getSpecificTelemetry(): { label: string; value: string } {
    return {
      label: 'Producción estimada',
      value: `${this.estimateHourlyOutput().toLocaleString('es-MX')} pzas/h`,
    };
  }

  public estimateHourlyOutput(): number {
    return Math.round((3600 / this.cycleTimeSec) * this.cavities);
  }

  public getMaintenanceProtocol(): string {
    return 'Desmontaje en banco, limpieza de colada caliente, calibración de botadores y revisión de sellos térmicos.';
  }
}

/**
 * Subclase polimórfica para Maquinaria Industrial (prensas inyectoras, CNC, estampado).
 */
export class ProductionMachine extends IndustrialAsset {
  public readonly tonnage: number;

  constructor(record: AssetRecord) {
    super(record);
    this.tonnage = Math.max(0, record.tonnage || 0);
  }

  public get assetType(): AssetType {
    return 'machine';
  }

  public getCategoryLabel(): string {
    return 'Maquinaria Industrial';
  }

  public getEngineeringSpecsLabel(): string {
    return `${this.tonnage} Ton · ${this.cycleTimeSec}s/ciclo`;
  }

  public getSpecificTelemetry(): { label: string; value: string } {
    return {
      label: 'Cadencia nominal',
      value: `${this.estimateHourlyOutput().toLocaleString('es-MX')} ciclos/h`,
    };
  }

  public estimateHourlyOutput(): number {
    return Math.round(3600 / this.cycleTimeSec);
  }

  public getMaintenanceProtocol(): string {
    return 'Inspección de circuito hidráulico, reemplazo de sellos/filtros, verificación de paralelismo de platos y lubricación.';
  }
}

/**
 * Factory Pattern: instancia la subclase concreta según assetType.
 */
export class AssetFactory {
  public static fromRecord(record: AssetRecord): IndustrialAsset {
    if (record.assetType === 'mold') {
      return new InjectionMold(record);
    }
    return new ProductionMachine(record);
  }
}

export function formatStatusLabel(
  status: AssetStatus,
  warningThresholdPct = DEFAULT_WARNING_THRESHOLD_PCT,
): string {
  switch (status) {
    case 'nominal':
      return 'Operativo';
    case 'warning':
      return `Preventivo ≥${normalizeWarningThresholdPct(warningThresholdPct)}%`;
    case 'critical':
      return 'Crítico 100%';
  }
}
