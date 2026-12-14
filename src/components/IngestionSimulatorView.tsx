import React, { useState } from 'react';
import { Play, Pause, Upload, CheckCircle2, AlertTriangle, OctagonAlert } from 'lucide-react';
import {
  AssetFactory,
  AssetRecord,
  CycleLogRecord,
  DEFAULT_WARNING_THRESHOLD_PCT,
  IngestionSource,
  OperationalShift,
  SparePartsInventory,
  formatShiftLabel,
  normalizeWarningThresholdPct,
} from '../domain/manufacturing';
import { StatusIndicator } from './StatusIndicator';

interface IngestionSimulatorViewProps {
  activeShift: OperationalShift;
  activeOperator: string;
  warningThresholdPct?: number;
  assets: AssetRecord[];
  cycleLogs: CycleLogRecord[];
  inventory: SparePartsInventory;
  simRunning: boolean;
  simAssetId: string;
  simCyclesPerTick: number;
  onToggleSim: () => void;
  onChangeSimAsset: (id: string) => void;
  onChangeSimCycles: (val: number) => void;
  onIngestCycles: (
    asset: AssetRecord,
    delta: number,
    source: IngestionSource,
    note?: string,
  ) => Promise<void>;
}

interface ParsedBatchLine {
  lineNumber: number;
  code: string;
  delta: number;
  source: IngestionSource;
  assetRecord?: AssetRecord;
  error?: string;
}

const SAMPLE_PLC_BATCH = `INY-250A, 1900, PLC_INGESTA
PRE-400H, 450, PLC_INGESTA
MOL-CAR8, 8200, PLC_INGESTA`;

export function IngestionSimulatorView({
  activeShift,
  activeOperator,
  warningThresholdPct = DEFAULT_WARNING_THRESHOLD_PCT,
  assets,
  cycleLogs,
  inventory,
  simRunning,
  simAssetId,
  simCyclesPerTick,
  onToggleSim,
  onChangeSimAsset,
  onChangeSimCycles,
  onIngestCycles,
}: IngestionSimulatorViewProps) {
  const normalizedThreshold = normalizeWarningThresholdPct(warningThresholdPct);
  const [batchText, setBatchText] = useState(SAMPLE_PLC_BATCH);
  const [batchProcessing, setBatchProcessing] = useState(false);
  const [batchSummary, setBatchSummary] = useState<string | null>(null);

  const parsedLines: ParsedBatchLine[] = batchText
    .split('\n')
    .map((raw, idx) => ({ raw: raw.trim(), idx }))
    .filter((entry) => entry.raw.length > 0)
    .map(({ raw, idx }) => {
      const parts = raw.split(',').map((p) => p.trim());
      const code = (parts[0] ?? '').toUpperCase();
      const delta = Number.parseInt(parts[1] ?? '', 10);
      const rawSource = (parts[2] ?? 'PLC_INGESTA').toUpperCase();
      const source: IngestionSource =
        rawSource === 'SIMULADOR' || rawSource === 'MANUAL' || rawSource === 'PLC_INGESTA'
          ? rawSource
          : 'PLC_INGESTA';
      const assetRecord = assets.find((a) => a.code.toUpperCase() === code);

      let error: string | undefined;
      if (!assetRecord) {
        error = `Código ${code || '?'} no encontrado en planta`;
      } else if (!Number.isFinite(delta) || delta <= 0) {
        error = 'Delta de ciclos debe ser entero positivo';
      }

      return {
        lineNumber: idx + 1,
        code,
        delta: Number.isFinite(delta) ? delta : 0,
        source,
        assetRecord,
        error,
      };
    });

  const validLines = parsedLines.filter((l) => !l.error && l.assetRecord);

  const handleIngestBatch = async () => {
    if (validLines.length === 0) return;
    setBatchProcessing(true);
    setBatchSummary(null);
    let processed = 0;
    let reachedWarning = 0;
    let reachedCritical = 0;

    try {
      for (const line of validLines) {
        if (!line.assetRecord) continue;
        const domainAsset = AssetFactory.fromRecord(line.assetRecord);
        const outcome = domainAsset.ingestCycles(
          line.delta,
          inventory,
          line.source,
          normalizedThreshold,
        );
        if (outcome.newStatus === 'warning') reachedWarning++;
        if (outcome.newStatus === 'critical') reachedCritical++;
        await onIngestCycles(
          line.assetRecord,
          line.delta,
          line.source,
          `Ingesta batch línea ${line.lineNumber}`,
        );
        processed++;
      }
      setBatchSummary(
        `Ingestados ${processed} registros PLC/lote. ${reachedWarning} en preventivo (≥${normalizedThreshold}%), ${reachedCritical} en crítico (100% con verificación de refacciones).`,
      );
    } catch (err) {
      setBatchSummary(
        err instanceof Error ? err.message : 'Error durante la ingesta por lote.',
      );
    } finally {
      setBatchProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Live Continuous Simulator */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Simulador Continuo de Producción
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Emite pulsos de ciclos cada 2.5s hacia Firestore asignados al turno{' '}
              <span className="font-semibold text-slate-800">{formatShiftLabel(activeShift)}</span>{' '}
              · Operador:{' '}
              <span className="font-semibold text-slate-800">{activeOperator}</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleSim}
            disabled={assets.length === 0}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
              simRunning
                ? 'bg-red-600 text-white hover:bg-red-700'
                : 'bg-slate-900 text-white hover:bg-slate-800'
            }`}
          >
            {simRunning ? (
              <>
                <Pause className="w-4 h-4" />
                <span>Pausar Simulador</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4" />
                <span>Iniciar Simulación</span>
              </>
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-slate-100">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Equipo o Molde objetivo
            </label>
            <select
              value={simAssetId}
              onChange={(e) => onChangeSimAsset(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
            >
              <option value="ALL_ACTIVE">Todos los activos por debajo del 100%</option>
              {assets.map((asset) => {
                const pct = Math.round((asset.currentCycles / asset.maxCycles) * 100);
                return (
                  <option key={asset.id} value={asset.id}>
                    {asset.code} — {asset.name} ({pct}%)
                  </option>
                );
              })}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Ciclos inyectados por pulso (cada 2.5s)
            </label>
            <div className="flex items-center gap-2">
              {[50, 200, 500, 1200].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => onChangeSimCycles(val)}
                  className={`px-3 py-2 text-xs font-mono tabular-nums rounded-lg border transition-colors ${
                    simCyclesPerTick === val
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  +{val}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Batch PLC / CSV Ingestion */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Ingesta por Lotes desde PLC / Telemetría CSV
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Formato por línea: <span className="font-mono">CODIGO_EQUIPO, DELTA_CICLOS, FUENTE</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => setBatchText(SAMPLE_PLC_BATCH)}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Cargar ejemplo PLC
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div>
            <textarea
              rows={6}
              value={batchText}
              onChange={(e) => setBatchText(e.target.value)}
              className="w-full p-3 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              placeholder="INY-250A, 1500, PLC_INGESTA"
            />
            <div className="flex items-center justify-between mt-3">
              <span className="text-xs text-slate-500">
                {validLines.length} de {parsedLines.length} líneas válidas
              </span>
              <button
                type="button"
                disabled={batchProcessing || validLines.length === 0}
                onClick={() => void handleIngestBatch()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{batchProcessing ? 'Ingestando lote...' : 'Procesar e Ingestar Lote'}</span>
              </button>
            </div>
            {batchSummary && (
              <p className="mt-3 text-xs font-medium text-slate-800">{batchSummary}</p>
            )}
          </div>

          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700">
              Previsualización de Reglas (POO) antes de Persistir
            </div>
            <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto">
              {parsedLines.length === 0 ? (
                <p className="p-4 text-xs text-slate-500">Ingresa líneas CSV para previsualizar transiciones.</p>
              ) : (
                parsedLines.map((line) => {
                  if (line.error || !line.assetRecord) {
                    return (
                      <div key={line.lineNumber} className="px-4 py-2.5 text-xs text-red-700 flex items-center justify-between">
                        <span className="font-mono">{line.code || `Línea ${line.lineNumber}`}</span>
                        <span>{line.error}</span>
                      </div>
                    );
                  }
                  const previewAsset = AssetFactory.fromRecord(line.assetRecord);
                  const outcome = previewAsset.ingestCycles(
                    line.delta,
                    inventory,
                    line.source,
                    normalizedThreshold,
                  );
                  return (
                    <div key={line.lineNumber} className="px-4 py-2.5 text-xs flex items-center justify-between gap-3">
                      <div>
                        <span className="font-mono font-semibold text-slate-900">{outcome.assetCode}</span>
                        <span className="text-slate-500 ml-2 font-mono tabular-nums">
                          {outcome.previousCycles.toLocaleString('es-MX')} → {outcome.newCycles.toLocaleString('es-MX')} ({outcome.utilizationPct}%)
                        </span>
                      </div>
                      <StatusIndicator
                        status={outcome.newStatus}
                        warningThresholdPct={normalizedThreshold}
                        compact
                      />
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Immutable Cycle Ingestion Logs */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">
            Bitácora de Ingesta y Evaluaciones de Umbral
          </h2>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            Últimos {cycleLogs.length} eventos
          </span>
        </div>

        {cycleLogs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Aún no hay ingestas registradas. Usa el simulador o ingesta un lote para ver la trazabilidad.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Activo</th>
                  <th className="py-2.5 px-4">Turno</th>
                  <th className="py-2.5 px-4">Operador</th>
                  <th className="py-2.5 px-4">Fuente</th>
                  <th className="py-2.5 px-4 text-right">Delta</th>
                  <th className="py-2.5 px-4 text-right">Acumulado</th>
                  <th className="py-2.5 px-4 text-right">Uso %</th>
                  <th className="py-2.5 px-4">Estado</th>
                  <th className="py-2.5 px-4">Refacciones / Nota</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {cycleLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {log.assetCode}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 capitalize whitespace-nowrap">
                      {log.shift ?? 'estándar'}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                      {log.operatorName ?? 'Histórico'}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {log.source}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                      +{log.cyclesDelta.toLocaleString('es-MX')}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">
                      {log.newCycles.toLocaleString('es-MX')}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {log.utilizationPct.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <StatusIndicator
                        status={log.resultingStatus}
                        warningThresholdPct={normalizedThreshold}
                        compact
                      />
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 max-w-md truncate" title={log.note}>
                      {log.stockVerified && (
                        <span className={`inline-flex items-center gap-1 mr-1.5 font-medium ${log.stockSufficient ? 'text-emerald-700' : 'text-red-700'}`}>
                          {log.stockSufficient ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : log.resultingStatus === 'critical' ? (
                            <OctagonAlert className="w-3.5 h-3.5" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5" />
                          )}
                        </span>
                      )}
                      {log.note}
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
