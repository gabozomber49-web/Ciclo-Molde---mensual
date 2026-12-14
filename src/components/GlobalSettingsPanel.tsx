import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, RotateCcw, Save, SlidersHorizontal } from 'lucide-react';
import {
  AssetFactory,
  AssetRecord,
  DEFAULT_WARNING_THRESHOLD_PCT,
  MANUFACTURER_THRESHOLD_PRESETS,
  MAX_WARNING_THRESHOLD_PCT,
  MIN_WARNING_THRESHOLD_PCT,
  PlantSettingRecord,
  formatStatusLabel,
  normalizeWarningThresholdPct,
} from '../domain/manufacturing';
import { SavePlantSettingInput } from '../services/plantFirestore';
import { StatusIndicator } from './StatusIndicator';

interface GlobalSettingsPanelProps {
  assets: AssetRecord[];
  plantSettings: PlantSettingRecord | null;
  activeWarningThresholdPct: number;
  onSavePlantSettings: (input: SavePlantSettingInput) => Promise<number>;
}

export function GlobalSettingsPanel({
  assets,
  plantSettings,
  activeWarningThresholdPct,
  onSavePlantSettings,
}: GlobalSettingsPanelProps) {
  const [thresholdPct, setThresholdPct] = useState<number>(activeWarningThresholdPct);
  const [manufacturerProfile, setManufacturerProfile] = useState<string>(
    plantSettings?.manufacturerProfile ?? 'Estándar Industrial ISO / General',
  );
  const [thresholdNotes, setThresholdNotes] = useState<string>(
    plantSettings?.thresholdNotes ?? '',
  );
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    message: string;
  } | null>(null);

  useEffect(() => {
    setThresholdPct(activeWarningThresholdPct);
    if (plantSettings) {
      setManufacturerProfile(plantSettings.manufacturerProfile);
      setThresholdNotes(plantSettings.thresholdNotes);
    }
  }, [activeWarningThresholdPct, plantSettings]);

  const normalizedDraft = normalizeWarningThresholdPct(thresholdPct);
  const hasChanges =
    normalizedDraft !== activeWarningThresholdPct ||
    manufacturerProfile.trim() !== (plantSettings?.manufacturerProfile ?? 'Estándar Industrial ISO / General') ||
    thresholdNotes.trim() !== (plantSettings?.thresholdNotes ?? '');

  const impactPreview = useMemo(() => {
    const activeRatio = activeWarningThresholdPct / 100;
    const draftRatio = normalizedDraft / 100;

    let nominalCount = 0;
    let warningCount = 0;
    let criticalCount = 0;
    let changedAssetsCount = 0;

    const rows = assets.map((rec) => {
      const domain = AssetFactory.fromRecord(rec);
      const currentStatus = domain.evaluateStatus(activeRatio);
      const nextStatus = domain.evaluateStatus(draftRatio);

      if (nextStatus === 'nominal') nominalCount++;
      else if (nextStatus === 'warning') warningCount++;
      else criticalCount++;

      const changed = currentStatus !== nextStatus;
      if (changed) changedAssetsCount++;

      return {
        id: rec.id,
        code: rec.code,
        name: rec.name,
        category: domain.getCategoryLabel(),
        utilizationPct: domain.utilizationPct,
        triggerCycles: Math.ceil(domain.maxCycles * draftRatio),
        maxCycles: domain.maxCycles,
        currentStatus,
        nextStatus,
        changed,
      };
    });

    return {
      nominalCount,
      warningCount,
      criticalCount,
      changedAssetsCount,
      rows,
    };
  }, [assets, activeWarningThresholdPct, normalizedDraft]);

  const handleSelectPreset = (preset: (typeof MANUFACTURER_THRESHOLD_PRESETS)[number]) => {
    setThresholdPct(preset.pct);
    setManufacturerProfile(preset.label);
    setFeedback(null);
  };

  const handleResetDefault = () => {
    setThresholdPct(DEFAULT_WARNING_THRESHOLD_PCT);
    setManufacturerProfile('Estándar Industrial ISO / General');
    setThresholdNotes('');
    setFeedback(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const syncedCount = await onSavePlantSettings({
        warningThresholdPct: normalizedDraft,
        manufacturerProfile: manufacturerProfile.trim() || 'Personalizado OEM',
        thresholdNotes: thresholdNotes.trim(),
      });
      setFeedback({
        type: 'ok',
        message:
          syncedCount > 0
            ? `Umbral preventivo global actualizado a ${normalizedDraft}% y sincronizado en ${syncedCount} ${syncedCount === 1 ? 'activo' : 'activos'} de planta.`
            : `Umbral preventivo global guardado en ${normalizedDraft}% para toda la planta.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        message:
          err instanceof Error
            ? err.message
            : 'No se pudo guardar la configuración global en Firestore.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Active Threshold Summary */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-6 border-b border-slate-200 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-600" />
              <span>Parámetros Globales de Planta · Evaluación POO y Firestore</span>
            </div>
            <h2 className="text-base font-semibold text-slate-900">
              Umbral Dinámico de Alerta Preventiva (Estado Amarillo)
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Ajusta el porcentaje de vida útil a partir del cual maquinaria y moldes entran en alerta preventiva según las especificaciones de cada fabricante. El cambio actualiza en vivo indicadores KPI, medidores de ciclos, gráficas de analítica, planificación PM y reportes de auditoría.
            </p>
          </div>

          <div className="text-right font-mono tabular-nums shrink-0">
            <div className="text-xs font-sans text-slate-500">Umbral activo en planta</div>
            <div className="text-2xl font-bold text-amber-700">
              ≥{activeWarningThresholdPct}%
            </div>
            <div className="text-[11px] font-sans text-slate-500">
              Paro crítico fijo en 100%
            </div>
          </div>
        </div>

        {/* Form Controls */}
        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Slider + Numeric Input */}
            <div className="lg:col-span-6 space-y-4">
              <div className="flex items-baseline justify-between gap-4">
                <label
                  htmlFor="global-warning-threshold-range"
                  className="text-xs font-semibold text-slate-800"
                >
                  Porcentaje de Alerta Preventiva ({MIN_WARNING_THRESHOLD_PCT}% – {MAX_WARNING_THRESHOLD_PCT}%)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="global-warning-threshold-number"
                    type="number"
                    min={MIN_WARNING_THRESHOLD_PCT}
                    max={MAX_WARNING_THRESHOLD_PCT}
                    step={1}
                    value={thresholdPct}
                    onChange={(e) => {
                      const val = Number.parseInt(e.target.value, 10);
                      setThresholdPct(Number.isFinite(val) ? val : MIN_WARNING_THRESHOLD_PCT);
                      setFeedback(null);
                    }}
                    className="w-20 px-2.5 py-1.5 text-sm font-mono font-bold tabular-nums text-right text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                    aria-label="Porcentaje numérico de umbral preventivo"
                  />
                  <span className="text-sm font-mono font-semibold text-slate-600">%</span>
                </div>
              </div>

              <input
                id="global-warning-threshold-range"
                type="range"
                min={MIN_WARNING_THRESHOLD_PCT}
                max={MAX_WARNING_THRESHOLD_PCT}
                step={1}
                value={normalizedDraft}
                onChange={(e) => {
                  setThresholdPct(Number.parseInt(e.target.value, 10));
                  setManufacturerProfile('Personalizado por Ingeniería de Planta');
                  setFeedback(null);
                }}
                className="w-full accent-slate-900 cursor-pointer"
              />

              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
                <span>50% (Conservador)</span>
                <span>75%</span>
                <span>80% (Estándar)</span>
                <span>95% (Límite)</span>
              </div>

              {/* Semantic Zone Breakdown */}
              <div className="grid grid-cols-3 border border-slate-200 rounded-lg divide-x divide-slate-200 text-xs">
                <div className="p-3">
                  <div className="text-emerald-700 font-semibold">Operativo</div>
                  <div className="font-mono tabular-nums text-slate-700 mt-0.5">
                    0% – {normalizedDraft - 1}%
                  </div>
                </div>
                <div className="p-3 bg-amber-50/40">
                  <div className="text-amber-700 font-semibold">Preventivo</div>
                  <div className="font-mono tabular-nums text-slate-900 font-semibold mt-0.5">
                    {normalizedDraft}% – 99.9%
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-red-700 font-semibold">Paro Crítico</div>
                  <div className="font-mono tabular-nums text-slate-700 mt-0.5">
                    ≥100%
                  </div>
                </div>
              </div>
            </div>

            {/* Manufacturer Profile & Notes */}
            <div className="lg:col-span-6 space-y-4">
              <div>
                <label
                  htmlFor="manufacturer-profile-input"
                  className="block text-xs font-semibold text-slate-800 mb-1.5"
                >
                  Especificación / Perfil del Fabricante
                </label>
                <input
                  id="manufacturer-profile-input"
                  type="text"
                  maxLength={80}
                  required
                  value={manufacturerProfile}
                  onChange={(e) => {
                    setManufacturerProfile(e.target.value);
                    setFeedback(null);
                  }}
                  placeholder="Ej. Hasco / DME Colada Caliente 75%"
                  className="w-full px-3 py-2 text-xs text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div>
                <label
                  htmlFor="threshold-notes-input"
                  className="block text-xs font-semibold text-slate-800 mb-1.5"
                >
                  Justificación Técnica / Requisito del Fabricante (Opcional)
                </label>
                <textarea
                  id="threshold-notes-input"
                  rows={3}
                  maxLength={240}
                  value={thresholdNotes}
                  onChange={(e) => {
                    setThresholdNotes(e.target.value);
                    setFeedback(null);
                  }}
                  placeholder="Ej. El fabricante de moldes de colada caliente exige inspección de boquillas y sellos al 75% de tiros nominales."
                  className="w-full px-3 py-2 text-xs text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>
            </div>
          </div>

          {/* OEM Presets */}
          <div className="pt-4 border-t border-slate-100">
            <div className="text-xs font-semibold text-slate-800 mb-2.5">
              Perfiles Predefinidos por Tipo de Fabricante y Herramental
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
              {MANUFACTURER_THRESHOLD_PRESETS.map((preset) => {
                const selected = normalizedDraft === preset.pct;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset)}
                    className={`text-left p-3.5 rounded-lg border transition-colors ${
                      selected
                        ? 'bg-slate-50 border-slate-900'
                        : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/50'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2 mb-1">
                      <span className="font-mono tabular-nums text-sm font-bold text-slate-900">
                        ≥{preset.pct}%
                      </span>
                      {selected && (
                        <span className="text-[11px] font-medium text-slate-900">Activo</span>
                      )}
                    </div>
                    <div className="text-xs font-semibold text-slate-900 leading-snug">
                      {preset.label}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                      {preset.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Actions & Feedback */}
          <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs text-slate-600">
              {hasChanges ? (
                <span>
                  Cambios pendientes: umbral propuesto{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    ≥{normalizedDraft}%
                  </span>{' '}
                  ({impactPreview.changedAssetsCount}{' '}
                  {impactPreview.changedAssetsCount === 1 ? 'equipo cambiaría' : 'equipos cambiarían'} de estado).
                </span>
              ) : (
                <span>La configuración global está sincronizada con Firestore.</span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleResetDefault}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restablecer 80% ISO</span>
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Guardando...' : 'Aplicar Umbral Global'}</span>
              </button>
            </div>
          </div>

          {feedback && (
            <div
              className={`flex items-center gap-2 text-xs font-medium ${
                feedback.type === 'ok' ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              {feedback.type === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
              <span>{feedback.message}</span>
            </div>
          )}
        </form>
      </section>

      {/* Live Plant Impact Preview */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Simulación de Impacto en Flota Actual (Umbral ≥{normalizedDraft}%)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Recálculo en vivo de ciclos límite de alerta y clasificación preventiva antes de confirmar.
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
            <span className="text-emerald-700 font-semibold">
              {impactPreview.nominalCount} Operativos
            </span>
            <span className="text-slate-300">/</span>
            <span className="text-amber-700 font-semibold">
              {impactPreview.warningCount} Preventivos
            </span>
            <span className="text-slate-300">/</span>
            <span className="text-red-700 font-semibold">
              {impactPreview.criticalCount} Críticos
            </span>
          </div>
        </div>

        {impactPreview.rows.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Registra equipos o carga la planta demo para previsualizar el impacto del umbral en tus activos.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Código</th>
                  <th className="py-2.5 px-4">Maquinaria / Molde</th>
                  <th className="py-2.5 px-4 text-right">Uso Actual</th>
                  <th className="py-2.5 px-4 text-right">Disparo Preventivo ({normalizedDraft}%)</th>
                  <th className="py-2.5 px-4">Estado Actual ({activeWarningThresholdPct}%)</th>
                  <th className="py-2.5 px-4">Nuevo Estado ({normalizedDraft}%)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {impactPreview.rows.map((row) => (
                  <tr
                    key={row.id}
                    className={row.changed ? 'bg-amber-50/40' : 'hover:bg-slate-50/60'}
                  >
                    <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {row.code}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{row.name}</div>
                      <div className="text-slate-500">{row.category}</div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {row.utilizationPct.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                      {row.triggerCycles.toLocaleString('es-MX')} /{' '}
                      {row.maxCycles.toLocaleString('es-MX')}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap text-slate-600">
                      {formatStatusLabel(row.currentStatus, activeWarningThresholdPct)}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <StatusIndicator
                          status={row.nextStatus}
                          warningThresholdPct={normalizedDraft}
                          compact
                        />
                        {row.changed && (
                          <span className="text-[11px] font-medium text-amber-800">
                            Cambia
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
