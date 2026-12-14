import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  OctagonAlert,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AssetFactory,
  AssetRecord,
  CycleLogRecord,
  OperationalShift,
  SparePartsInventory,
  formatShiftLabel,
} from '../domain/manufacturing';

interface AiWearPredictionViewProps {
  activeShift: OperationalShift;
  assets: AssetRecord[];
  cycleLogs: CycleLogRecord[];
  inventory: SparePartsInventory;
}

interface GeminiAssetPrediction {
  assetCode: string;
  estimatedDaysTo100: number;
  estimatedHoursTo100: number;
  estimatedTargetDateIso: string;
  predictedDailyCycles: number;
  confidenceLevel: 'alta' | 'media' | 'baja';
  riskLevel: 'critico' | 'alto' | 'moderado' | 'bajo';
  sparePartsRiskNote: string;
  recommendation: string;
}

interface GeminiPredictionResponse {
  model: string;
  generatedAtIso: string;
  plantSummary: string;
  predictions: GeminiAssetPrediction[];
}

function getLogIso(ts: unknown): string | undefined {
  if (
    ts &&
    typeof ts === 'object' &&
    'toDate' in ts &&
    typeof (ts as { toDate: () => Date }).toDate === 'function'
  ) {
    return (ts as { toDate: () => Date }).toDate().toISOString();
  }
  return undefined;
}

function RiskLabel({ risk }: { risk: GeminiAssetPrediction['riskLevel'] }) {
  if (risk === 'critico') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 whitespace-nowrap">
        <OctagonAlert className="w-3.5 h-3.5 text-red-600 shrink-0" />
        <span>Crítico</span>
      </span>
    );
  }
  if (risk === 'alto') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap">
        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
        <span>Alto</span>
      </span>
    );
  }
  if (risk === 'moderado') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800 whitespace-nowrap">
        <CalendarClock className="w-3.5 h-3.5 text-slate-600 shrink-0" />
        <span>Moderado</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
      <span>Bajo</span>
    </span>
  );
}

export function AiWearPredictionView({
  activeShift,
  assets,
  cycleLogs,
  inventory,
}: AiWearPredictionViewProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GeminiPredictionResponse | null>(null);

  const assetLookup = useMemo(() => {
    const map = new Map<string, AssetRecord>();
    for (const a of assets) {
      map.set(a.code, a);
    }
    return map;
  }, [assets]);

  const maxLeadTimeByCode = useMemo(() => {
    const map = new Map<string, number>();
    for (const rec of assets) {
      const domain = AssetFactory.fromRecord(rec);
      const check = inventory.verifyRequirements(domain.requiredParts);
      const maxLead = check.items.reduce((acc, item) => Math.max(acc, item.leadTimeDays), 0);
      map.set(rec.code, maxLead);
    }
    return map;
  }, [assets, inventory]);

  const runPrediction = async () => {
    if (assets.length === 0) return;
    setLoading(true);
    setError(null);

    try {
      const payload = {
        activeShift,
        currentDateIso: new Date().toISOString(),
        assets: assets.map((rec) => {
          const domain = AssetFactory.fromRecord(rec);
          const check = inventory.verifyRequirements(domain.requiredParts);
          return {
            code: rec.code,
            name: rec.name,
            assetType: rec.assetType,
            line: rec.line,
            currentCycles: domain.currentCycles,
            maxCycles: domain.maxCycles,
            cycleTimeSec: domain.cycleTimeSec,
            cavities: rec.cavities,
            tonnage: rec.tonnage,
            status: domain.evaluateStatus(),
            requiredPartsSummary: check.items.map((item) => ({
              sku: item.sku,
              name: item.name,
              requiredQty: item.requiredQty,
              availableQty: item.availableQty,
              leadTimeDays: item.leadTimeDays,
            })),
          };
        }),
        cycleLogs: cycleLogs.slice(0, 35).map((l) => ({
          assetCode: l.assetCode,
          cyclesDelta: l.cyclesDelta,
          utilizationPct: l.utilizationPct,
          source: l.source,
          shift: l.shift,
          timestampIso: getLogIso(l.createdAt),
        })),
      };

      const response = await fetch('/api/ai/predict-wear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = (await response.json()) as GeminiPredictionResponse & { error?: string };
      if (!response.ok) {
        throw new Error(data.error || `Error del servidor (${response.status})`);
      }

      setResult(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo obtener la predicción de Gemini.',
      );
    } finally {
      setLoading(false);
    }
  };

  const chartData = useMemo(() => {
    if (!result) return [];
    return result.predictions.map((p) => ({
      code: p.assetCode,
      daysTo100: Math.round(p.estimatedDaysTo100 * 10) / 10,
      maxLeadTimeDays: maxLeadTimeByCode.get(p.assetCode) ?? 0,
    }));
  }, [result, maxLeadTimeByCode]);

  if (assets.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
        <h2 className="text-base font-semibold text-slate-900 mb-1">
          Sin equipos para predecir desgaste
        </h2>
        <p className="text-xs text-slate-500">
          Registra maquinaria o moldes (o carga la planta demo) para ejecutar el modelo predictivo con Gemini.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Control Header */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Predicción de Vida Útil al 100% con Gemini
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Estima en días exactos cuándo cada máquina o molde alcanzará el 100% de desgaste según su ritmo histórico, considerando el turno {formatShiftLabel(activeShift)} y el lead time de refacciones.
            </p>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void runPrediction()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {loading ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Analizando con Gemini...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>{result ? 'Recalcular Predicción IA' : 'Estimar Días al 100% con Gemini'}</span>
              </>
            )}
          </button>
        </div>

        {error && (
          <div className="mt-4 pt-4 border-t border-slate-100 flex items-start gap-2 text-xs font-medium text-red-700">
            <OctagonAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* Loading Skeleton */}
      {loading && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="h-4 bg-slate-100 rounded w-1/3 animate-pulse" />
          <div className="h-16 bg-slate-100 rounded w-full animate-pulse" />
          <div className="h-56 bg-slate-100 rounded w-full animate-pulse" />
        </div>
      )}

      {/* Initial Empty Prompt */}
      {!loading && !result && !error && (
        <section className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <CalendarClock className="w-8 h-8 text-slate-400 mx-auto mb-3" />
          <h3 className="text-sm font-semibold text-slate-900 mb-1">
            Modelo Predictivo Listo ({assets.length} activos · {cycleLogs.length} eventos históricos)
          </h3>
          <p className="text-xs text-slate-500 max-w-lg mx-auto mb-5">
            Pulsa el botón para enviar el historial de ciclos, cadencia por segundo y stock de refacciones a Gemini y obtener la fecha estimada en días de cada paro al 100%.
          </p>
          <button
            type="button"
            onClick={() => void runPrediction()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Ejecutar Modelo Predictivo</span>
          </button>
        </section>
      )}

      {/* Prediction Results */}
      {!loading && result && (
        <>
          {/* Executive Summary */}
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Diagnóstico Ejecutivo del Modelo
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {new Date(result.generatedAtIso).toLocaleString('es-MX')} · {result.predictions.length} activos
              </span>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed">{result.plantSummary}</p>
          </section>

          {/* Chart: Estimated Days to 100% vs Spare Parts Lead Time */}
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="mb-4">
              <h3 className="text-sm font-semibold text-slate-900">
                Días Estimados al 100% vs Lead Time de Refacciones
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Cuando los días restantes hasta 100% son menores al lead time de compra, existe riesgo de paro prolongado por falta de refacciones.
              </p>
            </div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="code"
                    tick={{ fontSize: 11, fill: '#0F172A', fontWeight: 600 }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `${v}d`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#E2E8F0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                    formatter={(value, name) => [`${Number(value ?? 0).toFixed(1)} días`, String(name ?? '')]}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  <Bar
                    dataKey="daysTo100"
                    name="Días est. al 100% (Gemini)"
                    fill="#0F172A"
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="maxLeadTimeDays"
                    name="Lead time refacciones (días)"
                    fill="#D97706"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Detailed Prediction Table */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Proyección Exacta por Maquinaria y Molde
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                Base: ritmo histórico y cadencia nominal
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Activo</th>
                    <th className="py-3 px-4 text-right">Uso %</th>
                    <th className="py-3 px-4 text-right">Ritmo Est.</th>
                    <th className="py-3 px-4 text-right">Días al 100%</th>
                    <th className="py-3 px-4">Fecha Estimada</th>
                    <th className="py-3 px-4">Riesgo / Confianza</th>
                    <th className="py-3 px-4">Refacciones y Recomendación IA</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {result.predictions.map((pred) => {
                    const rec = assetLookup.get(pred.assetCode);
                    const pct =
                      rec && rec.maxCycles > 0 ? (rec.currentCycles / rec.maxCycles) * 100 : 0;

                    return (
                      <tr key={pred.assetCode} className="align-top hover:bg-slate-50/60">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-mono font-semibold text-slate-900">
                            {pred.assetCode}
                          </div>
                          {rec && (
                            <div className="text-slate-500 max-w-[180px] truncate">
                              {rec.name}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                          {pct.toFixed(1)}%
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {Math.round(pred.predictedDailyCycles).toLocaleString('es-MX')} c/d
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                          {pred.estimatedDaysTo100 <= 0
                            ? '0.0 días (100%)'
                            : `${pred.estimatedDaysTo100.toFixed(1)} días`}
                          <div className="font-normal text-slate-500">
                            {pred.estimatedHoursTo100.toFixed(1)} h
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                          {pred.estimatedTargetDateIso}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <RiskLabel risk={pred.riskLevel} />
                          <div className="text-slate-500 mt-0.5 capitalize">
                            Confianza {pred.confidenceLevel}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-700 max-w-md space-y-1">
                          <div className="font-medium text-slate-900">
                            {pred.sparePartsRiskNote}
                          </div>
                          <div className="text-slate-600">{pred.recommendation}</div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
