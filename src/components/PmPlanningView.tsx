import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  OctagonAlert,
  Pencil,
  Play,
  Plus,
  Trash2,
  UserCheck,
  Wrench,
} from 'lucide-react';
import {
  AssetFactory,
  AssetRecord,
  DEFAULT_PM_TECHNICIANS,
  OperationalShift,
  PmSchedulePriority,
  PmScheduleRecord,
  PmScheduleStatus,
  SHIFT_OPTIONS,
  SparePartsInventory,
  formatShiftLabel,
} from '../domain/manufacturing';
import {
  CreatePmScheduleInput,
  UpdatePmScheduleInput,
} from '../services/plantFirestore';
import { StatusIndicator } from './StatusIndicator';

interface PmPlanningViewProps {
  ownerId: string;
  activeShift: OperationalShift;
  assets: AssetRecord[];
  inventory: SparePartsInventory;
  pmSchedules: PmScheduleRecord[];
  onCreateSchedule: (input: CreatePmScheduleInput) => Promise<void>;
  onUpdateSchedule: (existing: PmScheduleRecord, patch: UpdatePmScheduleInput) => Promise<void>;
  onDeleteSchedule: (scheduleId: string) => Promise<void>;
  onCompleteWithOverhaul: (schedule: PmScheduleRecord, asset: AssetRecord) => Promise<void>;
}

function addDaysIso(daysFromNow: number): string {
  const dt = new Date();
  dt.setDate(dt.getDate() + Math.max(0, daysFromNow));
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDateHeading(dateIso: string): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  if (!y || !m || !d) return dateIso;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('es-MX', {
    weekday: 'long',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function PriorityLabel({ priority }: { priority: PmSchedulePriority }) {
  if (priority === 'critica') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 whitespace-nowrap">
        <OctagonAlert className="w-3.5 h-3.5 text-red-600 shrink-0" />
        <span>Crítica (100%)</span>
      </span>
    );
  }
  if (priority === 'preventiva_80') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 whitespace-nowrap">
        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
        <span>Preventiva (≥80%)</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 whitespace-nowrap">
      <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
      <span>Rutinaria</span>
    </span>
  );
}

function ScheduleStatusLabel({ status }: { status: PmScheduleStatus }) {
  if (status === 'completada') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
        <span>Completada</span>
      </span>
    );
  }
  if (status === 'en_progreso') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 whitespace-nowrap">
        <Wrench className="w-3.5 h-3.5 text-sky-600 shrink-0" />
        <span>En Progreso</span>
      </span>
    );
  }
  if (status === 'cancelada') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 whitespace-nowrap">
        <span>Cancelada</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-800 whitespace-nowrap">
      <Calendar className="w-3.5 h-3.5 text-slate-600 shrink-0" />
      <span>Programada</span>
    </span>
  );
}

export function PmPlanningView({
  ownerId,
  activeShift,
  assets,
  inventory,
  pmSchedules,
  onCreateSchedule,
  onUpdateSchedule,
  onDeleteSchedule,
  onCompleteWithOverhaul,
}: PmPlanningViewProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<PmScheduleRecord | null>(null);
  const [selectedAssetId, setSelectedAssetId] = useState<string>(assets[0]?.id ?? '');
  const [scheduledDate, setScheduledDate] = useState<string>(() => addDaysIso(0));
  const [shift, setShift] = useState<OperationalShift>(activeShift);
  const [estimatedHours, setEstimatedHours] = useState<number>(3);
  const [technicianName, setTechnicianName] = useState<string>(DEFAULT_PM_TECHNICIANS[0].name);
  const [technicianSpecialty, setTechnicianSpecialty] = useState<string>(
    DEFAULT_PM_TECHNICIANS[0].specialty,
  );
  const [priority, setPriority] = useState<PmSchedulePriority>('preventiva_80');
  const [notes, setNotes] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  const [statusFilter, setStatusFilter] = useState<'active' | 'all' | 'completada' | 'cancelada'>(
    'active',
  );
  const [techFilter, setTechFilter] = useState<string>('ALL');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyScheduleId, setBusyScheduleId] = useState<string | null>(null);

  const assetMap = useMemo(() => {
    const map = new Map<string, AssetRecord>();
    for (const a of assets) map.set(a.id, a);
    return map;
  }, [assets]);

  // Sort assets by wear priority (critical -> warning -> nominal, highest % first)
  const prioritizedAssets = useMemo(() => {
    return assets
      .map((rec) => {
        const domain = AssetFactory.fromRecord(rec);
        const status = domain.evaluateStatus();
        const cyclesPerHour = domain.cycleTimeSec > 0 ? 3600 / domain.cycleTimeSec : 200;
        const hoursLeft =
          cyclesPerHour > 0 ? Math.round((domain.remainingCycles / cyclesPerHour) * 10) / 10 : 0;
        const bomCheck = inventory.verifyRequirements(domain.requiredParts);
        const openPm = pmSchedules.find(
          (s) =>
            s.assetId === rec.id &&
            (s.status === 'programada' || s.status === 'en_progreso'),
        );
        return {
          rec,
          domain,
          status,
          hoursLeft,
          bomCheck,
          openPm,
        };
      })
      .sort((a, b) => b.domain.utilizationPct - a.domain.utilizationPct);
  }, [assets, inventory, pmSchedules]);

  // Summary metrics
  const summary = useMemo(() => {
    const programmed = pmSchedules.filter((s) => s.status === 'programada').length;
    const inProgress = pmSchedules.filter((s) => s.status === 'en_progreso').length;
    const openHours = pmSchedules
      .filter((s) => s.status === 'programada' || s.status === 'en_progreso')
      .reduce((acc, s) => acc + (s.estimatedHours || 0), 0);
    const urgentWithoutPm = prioritizedAssets.filter(
      (item) => (item.status === 'critical' || item.status === 'warning') && !item.openPm,
    ).length;

    return { programmed, inProgress, openHours, urgentWithoutPm };
  }, [pmSchedules, prioritizedAssets]);

  // Technician workload summary
  const technicianWorkload = useMemo(() => {
    const map = new Map<
      string,
      { name: string; specialty: string; openCount: number; completedCount: number; hours: number }
    >();
    for (const tech of DEFAULT_PM_TECHNICIANS) {
      map.set(tech.name, {
        name: tech.name,
        specialty: tech.specialty,
        openCount: 0,
        completedCount: 0,
        hours: 0,
      });
    }
    for (const s of pmSchedules) {
      const existing = map.get(s.technicianName) ?? {
        name: s.technicianName,
        specialty: s.technicianSpecialty,
        openCount: 0,
        completedCount: 0,
        hours: 0,
      };
      if (s.status === 'programada' || s.status === 'en_progreso') {
        existing.openCount += 1;
        existing.hours += s.estimatedHours || 0;
      } else if (s.status === 'completada') {
        existing.completedCount += 1;
      }
      map.set(s.technicianName, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.openCount - a.openCount || b.hours - a.hours);
  }, [pmSchedules]);

  const uniqueTechnicians = useMemo(() => {
    const names = new Set<string>(DEFAULT_PM_TECHNICIANS.map((t) => t.name));
    for (const s of pmSchedules) names.add(s.technicianName);
    return Array.from(names);
  }, [pmSchedules]);

  const filteredSchedules = useMemo(() => {
    return pmSchedules
      .filter((s) => {
        if (statusFilter === 'active') {
          if (s.status !== 'programada' && s.status !== 'en_progreso') return false;
        } else if (statusFilter !== 'all' && s.status !== statusFilter) {
          return false;
        }
        if (techFilter !== 'ALL' && s.technicianName !== techFilter) return false;
        return true;
      })
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
  }, [pmSchedules, statusFilter, techFilter]);

  const groupedByDate = useMemo(() => {
    const groups = new Map<string, PmScheduleRecord[]>();
    for (const item of filteredSchedules) {
      const arr = groups.get(item.scheduledDate) ?? [];
      arr.push(item);
      groups.set(item.scheduledDate, arr);
    }
    return Array.from(groups.entries()).sort(([d1], [d2]) => d1.localeCompare(d2));
  }, [filteredSchedules]);

  const openNewFormForAsset = (rec?: AssetRecord) => {
    const target = rec ?? prioritizedAssets[0]?.rec ?? assets[0];
    if (!target) return;
    const domain = AssetFactory.fromRecord(target);
    const st = domain.evaluateStatus();
    const cyclesPerHour = domain.cycleTimeSec > 0 ? 3600 / domain.cycleTimeSec : 200;
    const hoursLeft = cyclesPerHour > 0 ? domain.remainingCycles / cyclesPerHour : 0;
    const suggestedDays = st === 'critical' ? 0 : Math.min(14, Math.max(0, Math.floor(hoursLeft / 24)));
    const suggestedTech =
      target.assetType === 'mold' ? DEFAULT_PM_TECHNICIANS[1] : DEFAULT_PM_TECHNICIANS[0];

    setEditingSchedule(null);
    setSelectedAssetId(target.id);
    setScheduledDate(addDaysIso(suggestedDays));
    setShift(activeShift);
    setEstimatedHours(target.assetType === 'mold' ? 4 : 3);
    setTechnicianName(suggestedTech.name);
    setTechnicianSpecialty(suggestedTech.specialty);
    setPriority(
      st === 'critical' ? 'critica' : st === 'warning' ? 'preventiva_80' : 'rutinaria',
    );
    setNotes(
      st === 'critical'
        ? 'Paro al 100% alcanzado. Reemplazo completo de kit MRO y reinicio de contador.'
        : st === 'warning'
          ? 'Inspección preventiva umbral ≥80% y preparación de kit antes de paro crítico.'
          : 'Mantenimiento preventivo programado de rutina.',
    );
    setActionError(null);
    setFormOpen(true);
  };

  const openEditForm = (schedule: PmScheduleRecord) => {
    setEditingSchedule(schedule);
    setSelectedAssetId(schedule.assetId);
    setScheduledDate(schedule.scheduledDate);
    setShift(schedule.shift);
    setEstimatedHours(schedule.estimatedHours);
    setTechnicianName(schedule.technicianName);
    setTechnicianSpecialty(schedule.technicianSpecialty);
    setPriority(schedule.priority);
    setNotes(schedule.notes);
    setActionError(null);
    setFormOpen(true);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);

    if (technicianName.trim().length < 2) {
      setActionError('Ingresa el nombre del técnico asignado (mínimo 2 caracteres).');
      return;
    }

    setSubmitting(true);
    try {
      if (editingSchedule) {
        await onUpdateSchedule(editingSchedule, {
          scheduledDate,
          shift,
          estimatedHours,
          technicianName,
          technicianSpecialty,
          priority,
          notes,
        });
      } else {
        const targetAsset = assetMap.get(selectedAssetId);
        if (!targetAsset) {
          throw new Error('Selecciona una máquina o molde válido.');
        }
        const domain = AssetFactory.fromRecord(targetAsset);
        await onCreateSchedule({
          ownerId,
          asset: targetAsset,
          scheduledDate,
          shift,
          estimatedHours,
          technicianName,
          technicianSpecialty,
          priority,
          utilizationPctAtSchedule: domain.utilizationPct,
          notes,
        });
      }
      setFormOpen(false);
      setEditingSchedule(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'No se pudo guardar la programación PM.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusUpdate = async (schedule: PmScheduleRecord, nextStatus: PmScheduleStatus) => {
    setActionError(null);
    setBusyScheduleId(schedule.id);
    try {
      await onUpdateSchedule(schedule, { status: nextStatus });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Error al actualizar el estado del PM.');
    } finally {
      setBusyScheduleId(null);
    }
  };

  const handleCompleteOverhaul = async (schedule: PmScheduleRecord) => {
    const asset = assetMap.get(schedule.assetId);
    if (!asset) {
      setActionError('El activo asociado ya no existe en el catálogo.');
      return;
    }
    setActionError(null);
    setBusyScheduleId(schedule.id);
    try {
      await onCompleteWithOverhaul(schedule, asset);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'No se pudo ejecutar el overhaul del activo.',
      );
    } finally {
      setBusyScheduleId(null);
    }
  };

  if (assets.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
        <h2 className="text-base font-semibold text-slate-900 mb-1">
          Sin equipos para planificar mantenimiento
        </h2>
        <p className="text-xs text-slate-500">
          Registra maquinaria o moldes (o carga la planta demo) para calendarizar intervenciones PM y asignar técnicos.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Summary KPI Bar */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-6 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Planificación de Mantenimiento Preventivo (PM)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Calendariza intervenciones y asigna técnicos según el nivel de desgaste actual de moldes y maquinaria.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openNewFormForAsset()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Programar Intervención PM</span>
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <div className="p-5">
            <div className="text-xs text-slate-500 mb-1">Intervenciones Programadas</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              {summary.programmed}
            </div>
            <div className="text-xs text-slate-500 mt-1">Pendientes de inicio</div>
          </div>
          <div className="p-5">
            <div className="text-xs text-slate-500 mb-1">En Ejecución</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-sky-700">
              {summary.inProgress}
            </div>
            <div className="text-xs text-slate-500 mt-1">Técnicos trabajando en piso</div>
          </div>
          <div className="p-5">
            <div className="text-xs text-slate-500 mb-1">Equipos ≥80% Sin PM</div>
            <div
              className={`text-2xl font-bold font-mono tabular-nums ${
                summary.urgentWithoutPm > 0 ? 'text-red-700' : 'text-emerald-700'
              }`}
            >
              {summary.urgentWithoutPm}
            </div>
            <div className="text-xs text-slate-500 mt-1">Requieren fecha asignada</div>
          </div>
          <div className="p-5">
            <div className="text-xs text-slate-500 mb-1">Carga Técnica Abierta</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              {summary.openHours.toFixed(1)} h
            </div>
            <div className="text-xs text-slate-500 mt-1">Horas de paro planificado</div>
          </div>
        </div>
      </section>

      {actionError && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-5 py-3 flex items-center gap-2 text-xs font-medium text-red-800">
          <OctagonAlert className="w-4 h-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Scheduler Form (Create / Reschedule) */}
      {formOpen && (
        <section className="bg-white border border-slate-300 rounded-xl p-6">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200 mb-5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                {editingSchedule
                  ? `Reprogramar PM — ${editingSchedule.assetCode}`
                  : 'Calendarizar Nueva Intervención PM'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Asigna fecha, turno operativo, técnico responsable y duración estimada.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                setEditingSchedule(null);
              }}
              className="text-xs font-medium text-slate-500 hover:text-slate-900"
            >
              Cerrar
            </button>
          </div>

          <form onSubmit={(e) => void handleSubmitForm(e)} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Máquina o Molde
                </label>
                <select
                  disabled={Boolean(editingSchedule)}
                  value={selectedAssetId}
                  onChange={(e) => setSelectedAssetId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-slate-900 disabled:bg-slate-50"
                >
                  {prioritizedAssets.map(({ rec, domain }) => (
                    <option key={rec.id} value={rec.id}>
                      {rec.code} · {domain.utilizationPct.toFixed(1)}% uso — {rec.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Fecha de Intervención
                </label>
                <input
                  type="date"
                  required
                  value={scheduledDate}
                  onChange={(e) => setScheduledDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Turno Operativo
                </label>
                <select
                  value={shift}
                  onChange={(e) => setShift(e.target.value as OperationalShift)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
                >
                  {SHIFT_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.shortLabel} ({opt.window})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Técnico Sugerido
                </label>
                <select
                  value={
                    DEFAULT_PM_TECHNICIANS.some((t) => t.name === technicianName)
                      ? technicianName
                      : 'CUSTOM'
                  }
                  onChange={(e) => {
                    const found = DEFAULT_PM_TECHNICIANS.find((t) => t.name === e.target.value);
                    if (found) {
                      setTechnicianName(found.name);
                      setTechnicianSpecialty(found.specialty);
                    }
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
                >
                  {DEFAULT_PM_TECHNICIANS.map((t) => (
                    <option key={t.name} value={t.name}>
                      {t.name}
                    </option>
                  ))}
                  <option value="CUSTOM">Otro técnico personalizado</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nombre Técnico Asignado
                </label>
                <input
                  type="text"
                  required
                  value={technicianName}
                  onChange={(e) => setTechnicianName(e.target.value)}
                  placeholder="Nombre completo"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Especialidad
                </label>
                <input
                  type="text"
                  required
                  value={technicianSpecialty}
                  onChange={(e) => setTechnicianSpecialty(e.target.value)}
                  placeholder="Ej. Hidráulica / Moldes"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Prioridad
                  </label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as PmSchedulePriority)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
                  >
                    <option value="critica">Crítica</option>
                    <option value="preventiva_80">Prev. ≥80%</option>
                    <option value="rutinaria">Rutinaria</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Horas Est.
                  </label>
                  <input
                    type="number"
                    min={0.5}
                    max={72}
                    step={0.5}
                    required
                    value={estimatedHours}
                    onChange={(e) => setEstimatedHours(Number(e.target.value))}
                    className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Alcance de Intervención / Notas Técnicas
              </label>
              <input
                type="text"
                maxLength={300}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Cambio de sellos, limpieza de cavidades, verificación de colada..."
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setFormOpen(false);
                  setEditingSchedule(null);
                }}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
              >
                {submitting
                  ? 'Guardando en Firestore...'
                  : editingSchedule
                    ? 'Actualizar Programación'
                    : 'Confirmar Fecha y Técnico'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Two-Column Split: Wear Priority Queue + Calendar Schedule */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Wear Priority & Technician Workload */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Prioridad por Desgaste Actual
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Ordenado de mayor urgencia a menor desgaste.
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {prioritizedAssets.length} activos
              </span>
            </div>

            <div className="divide-y divide-slate-100">
              {prioritizedAssets.map(({ rec, domain, status, hoursLeft, bomCheck, openPm }) => (
                <div key={rec.id} className="p-4 space-y-2.5 hover:bg-slate-50/50">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-slate-900">{rec.code}</span>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono tabular-nums font-semibold text-slate-700">
                          {domain.utilizationPct.toFixed(1)}%
                        </span>
                      </div>
                      <div className="text-xs font-medium text-slate-800 truncate">{rec.name}</div>
                    </div>
                    <StatusIndicator status={status} compact />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                    <span className="font-mono tabular-nums">
                      {domain.remainingCycles === 0
                        ? '0 ciclos restantes'
                        : `${domain.remainingCycles.toLocaleString('es-MX')} ciclos (~${hoursLeft.toFixed(1)} h)`}
                    </span>
                    <span
                      className={
                        bomCheck.allSufficient ? 'text-emerald-700 font-medium' : 'text-red-700 font-medium'
                      }
                    >
                      {bomCheck.allSufficient
                        ? 'Kit MRO completo'
                        : `Faltan: ${bomCheck.missingSkus.join(', ')}`}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    {openPm ? (
                      <span className="text-[11px] font-medium text-slate-700 truncate">
                        PM {openPm.scheduledDate} · {openPm.technicianName}
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-400">Sin intervención asignada</span>
                    )}
                    <button
                      type="button"
                      onClick={() => openNewFormForAsset(rec)}
                      className="px-2.5 py-1 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-100 whitespace-nowrap shrink-0"
                    >
                      {openPm ? '+ Nueva fecha' : 'Programar PM'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Technician Workload */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-slate-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                Asignación de Técnicos y Carga Horaria
              </h3>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {technicianWorkload.map((tech) => (
                <div key={tech.name} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 truncate">{tech.name}</div>
                    <div className="text-slate-500 truncate">{tech.specialty}</div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="font-semibold text-slate-900">
                      {tech.openCount} abiertas · {tech.hours.toFixed(1)} h
                    </div>
                    <div className="text-slate-500">{tech.completedCount} completadas</div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Right: Calendar Agenda of PM Interventions */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex p-1 bg-slate-100 border border-slate-200 rounded-lg">
              {(
                [
                  { id: 'active', label: 'Activas' },
                  { id: 'all', label: 'Todas' },
                  { id: 'completada', label: 'Completadas' },
                  { id: 'cancelada', label: 'Canceladas' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <select
              value={techFilter}
              onChange={(e) => setTechFilter(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
              aria-label="Filtrar agenda por técnico"
            >
              <option value="ALL">Todos los técnicos</option>
              {uniqueTechnicians.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          {groupedByDate.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <Calendar className="w-8 h-8 text-slate-300 mx-auto" />
              <div className="text-sm font-medium text-slate-800">
                Sin intervenciones en la agenda con este filtro
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Selecciona cualquier máquina o molde en la cola de prioridad izquierda o pulsa Programar PM para calendarizar una intervención y asignar técnico.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {groupedByDate.map(([dateIso, items]) => (
                <div key={dateIso} className="p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-slate-600" />
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-700 capitalize">
                        {formatDateHeading(dateIso)}
                      </h4>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-slate-500">
                      {items.length} {items.length === 1 ? 'intervención' : 'intervenciones'}
                    </span>
                  </div>

                  <div className="space-y-3">
                    {items.map((sched) => {
                      const liveAsset = assetMap.get(sched.assetId);
                      const liveDomain = liveAsset ? AssetFactory.fromRecord(liveAsset) : null;
                      const bomCheck = liveDomain
                        ? inventory.verifyRequirements(liveDomain.requiredParts)
                        : null;
                      const busy = busyScheduleId === sched.id;

                      return (
                        <div
                          key={sched.id}
                          className="border border-slate-200 rounded-lg p-4 space-y-3 bg-slate-50/40"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className="font-mono font-bold text-slate-900">
                                  {sched.assetCode}
                                </span>
                                <span className="text-slate-700 font-medium">{sched.assetName}</span>
                              </div>
                              <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                                <span>
                                  Técnico: <strong className="text-slate-800">{sched.technicianName}</strong> ({sched.technicianSpecialty})
                                </span>
                                <span>·</span>
                                <span>{formatShiftLabel(sched.shift)}</span>
                                <span>·</span>
                                <span className="font-mono tabular-nums">{sched.estimatedHours} h est.</span>
                              </div>
                            </div>

                            <div className="flex flex-col items-end gap-1 shrink-0">
                              <ScheduleStatusLabel status={sched.status} />
                              <PriorityLabel priority={sched.priority} />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-2 border-t border-slate-200/70">
                            <div className="flex flex-wrap items-center gap-3 text-slate-600">
                              <span className="font-mono tabular-nums">
                                Desgaste al agendar: {sched.utilizationPctAtSchedule.toFixed(1)}%
                                {liveDomain ? ` (Actual: ${liveDomain.utilizationPct.toFixed(1)}%)` : ''}
                              </span>
                              {bomCheck && (
                                <span
                                  className={
                                    bomCheck.allSufficient
                                      ? 'text-emerald-700 font-medium'
                                      : 'text-red-700 font-semibold'
                                  }
                                >
                                  {bomCheck.allSufficient
                                    ? 'Kit MRO listo'
                                    : `Faltan: ${bomCheck.missingSkus.join(', ')}`}
                                </span>
                              )}
                            </div>
                          </div>

                          {sched.notes && (
                            <p className="text-xs text-slate-600 bg-white border border-slate-200 rounded-md px-3 py-2">
                              {sched.notes}
                            </p>
                          )}

                          {/* Actions */}
                          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                            {sched.status === 'programada' && (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleStatusUpdate(sched, 'en_progreso')}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-40"
                                >
                                  <Play className="w-3 h-3" />
                                  <span>Iniciar PM</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => openEditForm(sched)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                                >
                                  <Pencil className="w-3 h-3" />
                                  <span>Reprogramar</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleStatusUpdate(sched, 'cancelada')}
                                  className="px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                                >
                                  Cancelar
                                </button>
                              </>
                            )}

                            {sched.status === 'en_progreso' && (
                              <>
                                {liveAsset && (
                                  <button
                                    type="button"
                                    disabled={busy || (bomCheck !== null && !bomCheck.allSufficient)}
                                    onClick={() => void handleCompleteOverhaul(sched)}
                                    title={
                                      bomCheck && !bomCheck.allSufficient
                                        ? `Requiere surtir refacciones faltantes (${bomCheck.missingSkus.join(', ')})`
                                        : 'Consume kit MRO, reinicia ciclos del activo a 0 y marca PM completada'
                                    }
                                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-40"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>Completar PM + Overhaul (0 ciclos)</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleStatusUpdate(sched, 'completada')}
                                  className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40"
                                >
                                  Cerrar Inspección (sin reset)
                                </button>
                              </>
                            )}

                            {sched.status !== 'completada' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void onDeleteSchedule(sched.id)}
                                className="p-1.5 text-slate-400 hover:text-red-600"
                                aria-label={`Eliminar programación ${sched.assetCode}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
