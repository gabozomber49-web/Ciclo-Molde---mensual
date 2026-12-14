import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  OctagonAlert,
  PackageCheck,
  PackageX,
  Play,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  AssetFactory,
  AssetRecord,
  DEFAULT_WARNING_THRESHOLD_PCT,
  IngestionSource,
  MaintenanceOrderRecord,
  SparePartRecord,
  SparePartsInventory,
  normalizeWarningThresholdPct,
} from '../domain/manufacturing';
import { CycleProgressMeter } from './CycleProgressMeter';
import { StatusIndicator } from './StatusIndicator';

interface AssetDetailPanelProps {
  assetRecord: AssetRecord;
  spareParts: SparePartRecord[];
  inventory: SparePartsInventory;
  openOrders: MaintenanceOrderRecord[];
  warningThresholdPct?: number;
  onIngestCycles: (
    asset: AssetRecord,
    delta: number,
    source: IngestionSource,
    note?: string,
  ) => Promise<void>;
  onExecuteMaintenance: (
    asset: AssetRecord,
    openBlockedOrderId?: string,
  ) => Promise<void>;
  onRestockPart: (part: SparePartRecord, nextQty: number) => Promise<void>;
  onDeleteAsset: (assetId: string) => Promise<void>;
}

export function AssetDetailPanel({
  assetRecord,
  spareParts,
  inventory,
  openOrders,
  warningThresholdPct = DEFAULT_WARNING_THRESHOLD_PCT,
  onIngestCycles,
  onExecuteMaintenance,
  onRestockPart,
  onDeleteAsset,
}: AssetDetailPanelProps) {
  const [customDelta, setCustomDelta] = useState('250');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  const normalizedThreshold = normalizeWarningThresholdPct(warningThresholdPct);
  const warningRatio = normalizedThreshold / 100;

  const domainAsset = AssetFactory.fromRecord(assetRecord);
  const status = domainAsset.evaluateStatus(warningRatio);
  const partsCheck = inventory.verifyRequirements(domainAsset.requiredParts);
  const specificMetric = domainAsset.getSpecificTelemetry();
  const blockedOrder = openOrders.find(
    (o) => o.assetId === assetRecord.id && o.status === 'blocked_stock',
  );

  const cyclesToWarning = Math.max(
    0,
    Math.ceil(domainAsset.maxCycles * warningRatio) - domainAsset.currentCycles,
  );
  const cyclesTo100 = Math.max(
    0,
    domainAsset.maxCycles - domainAsset.currentCycles,
  );

  const handleIngest = async (delta: number, source: IngestionSource, label: string) => {
    if (delta <= 0) return;
    setBusyAction(label);
    setFeedback(null);
    try {
      await onIngestCycles(assetRecord, delta, source);
      const nextCycles = domainAsset.currentCycles + delta;
      const nextRatio = nextCycles / domainAsset.maxCycles;
      if (nextRatio >= 1) {
        setFeedback({
          type: partsCheck.allSufficient ? 'warn' : 'err',
          text: partsCheck.allSufficient
            ? 'Activo alcanzó 100% (Rojo). Verificación en BD: refacciones suficientes para mantenimiento.'
            : `Activo alcanzó 100% (Rojo). Déficit en BD de refacciones: ${partsCheck.missingSkus.join(', ')}.`,
        });
      } else if (nextRatio >= warningRatio) {
        setFeedback({
          type: 'warn',
          text: `Umbral preventivo ${normalizedThreshold}% (Amarillo) alcanzado. Programar ventana de mantenimiento.`,
        });
      } else {
        setFeedback({
          type: 'ok',
          text: `Ingestados +${delta.toLocaleString('es-MX')} ciclos correctamente.`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al ingestar ciclos.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleMaintenance = async () => {
    setBusyAction('maintenance');
    setFeedback(null);
    try {
      await onExecuteMaintenance(assetRecord, blockedOrder?.id);
      setFeedback({
        type: 'ok',
        text: 'Mantenimiento ejecutado, refacciones descontadas de BD y contador reiniciado a 0.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo completar el mantenimiento.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestockMissing = async () => {
    setBusyAction('restock');
    setFeedback(null);
    try {
      for (const item of partsCheck.items) {
        if (!item.sufficient) {
          const partRec = spareParts.find((p) => p.id === item.partId);
          if (partRec) {
            await onRestockPart(partRec, partRec.stockQty + item.deficitQty);
          }
        }
      }
      setFeedback({
        type: 'ok',
        text: 'Stock faltante reabastecido en Firestore. El activo ya cuenta con refacciones suficientes.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al reabastecer refacciones.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
      {/* Header */}
      <div className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
              <span className="font-mono font-semibold text-slate-700">{assetRecord.code}</span>
              <span aria-hidden="true">·</span>
              <span>{domainAsset.getCategoryLabel()}</span>
              <span aria-hidden="true">·</span>
              <span>{assetRecord.line}</span>
            </div>
            <h2 className="text-lg font-semibold text-slate-900">{assetRecord.name}</h2>
          </div>
          <div className="flex items-center gap-3">
            <StatusIndicator status={status} warningThresholdPct={normalizedThreshold} />
            <button
              type="button"
              onClick={() => void onDeleteAsset(assetRecord.id)}
              className="p-1.5 text-slate-400 hover:text-red-600 rounded-md transition-colors"
              title="Eliminar activo"
              aria-label="Eliminar activo"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        <CycleProgressMeter
          currentCycles={domainAsset.currentCycles}
          maxCycles={domainAsset.maxCycles}
          status={status}
          warningThresholdPct={normalizedThreshold}
        />

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-5 pt-5 border-t border-slate-100">
          <div>
            <span className="block text-xs text-slate-500">Especificación</span>
            <span className="text-sm font-medium text-slate-900 font-mono tabular-nums">
              {domainAsset.getEngineeringSpecsLabel()}
            </span>
          </div>
          <div>
            <span className="block text-xs text-slate-500">{specificMetric.label}</span>
            <span className="text-sm font-medium text-slate-900 font-mono tabular-nums">
              {specificMetric.value}
            </span>
          </div>
          <div>
            <span className="block text-xs text-slate-500">Ciclos restantes</span>
            <span className="text-sm font-medium text-slate-900 font-mono tabular-nums">
              {domainAsset.remainingCycles.toLocaleString('es-MX')}
            </span>
          </div>
          <div>
            <span className="block text-xs text-slate-500">Última fuente</span>
            <span className="text-sm font-medium text-slate-900 font-mono">
              {assetRecord.lastIngestionSource}
            </span>
          </div>
        </div>
      </div>

      {/* Simulation & Cycle Ingestion Controls */}
      <div className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Simulación e Ingesta Directa de Ciclos
          </h3>
          <span className="text-xs text-slate-500">
            {normalizedThreshold}% = {Math.ceil(domainAsset.maxCycles * warningRatio).toLocaleString('es-MX')} · 100% ={' '}
            {domainAsset.maxCycles.toLocaleString('es-MX')}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 mb-4">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleIngest(100, 'SIMULADOR', '+100')}
            className="px-3 py-1.5 text-xs font-mono font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            +100 ciclos
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleIngest(500, 'SIMULADOR', '+500')}
            className="px-3 py-1.5 text-xs font-mono font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            +500 ciclos
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleIngest(1500, 'PLC_INGESTA', '+1500')}
            className="px-3 py-1.5 text-xs font-mono font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            +1,500 (PLC)
          </button>
          {cyclesToWarning > 0 && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleIngest(cyclesToWarning, 'SIMULADOR', 'toWarning')}
              className="px-3 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              Simular {normalizedThreshold}% (+{cyclesToWarning.toLocaleString('es-MX')})
            </button>
          )}
          {cyclesTo100 > 0 && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleIngest(cyclesTo100, 'SIMULADOR', 'to100')}
              className="px-3 py-1.5 text-xs font-medium text-red-800 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              Simular 100% (+{cyclesTo100.toLocaleString('es-MX')})
            </button>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const val = Number.parseInt(customDelta, 10);
            if (Number.isFinite(val) && val > 0) {
              void handleIngest(val, 'MANUAL', 'custom');
            }
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <input
            type="number"
            min={1}
            max={1000000}
            value={customDelta}
            onChange={(e) => setCustomDelta(e.target.value)}
            className="w-36 px-3 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
            aria-label="Cantidad de ciclos a ingestar"
          />
          <button
            type="submit"
            disabled={busyAction !== null}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{busyAction ? 'Procesando...' : 'Ingestar Ciclos'}</span>
          </button>
        </form>

        {feedback && (
          <div
            className={`mt-3 text-xs font-medium flex items-start gap-2 ${
              feedback.type === 'err'
                ? 'text-red-700'
                : feedback.type === 'warn'
                  ? 'text-amber-700'
                  : 'text-emerald-700'
            }`}
          >
            {feedback.type === 'err' ? (
              <OctagonAlert className="w-4 h-4 shrink-0 mt-0.5" />
            ) : feedback.type === 'warn' ? (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}
      </div>

      {/* Spare Parts Verification in Database (BOM check at 100%) */}
      <div className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Verificación de Refacciones en Base de Datos
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {domainAsset.getMaintenanceProtocol()}
            </p>
          </div>
          {status === 'critical' ? (
            partsCheck.allSufficient ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 whitespace-nowrap shrink-0">
                <PackageCheck className="w-4 h-4" />
                <span>Stock verificado: Suficiente</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 whitespace-nowrap shrink-0">
                <PackageX className="w-4 h-4" />
                <span>Stock insuficiente ({partsCheck.totalMissingUnits} pzas)</span>
              </span>
            )
          ) : (
            <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
              Verificación automática activa al llegar a 100%
            </span>
          )}
        </div>

        {partsCheck.items.length === 0 ? (
          <p className="text-xs text-slate-500 py-3">
            Este equipo no tiene refacciones configuradas en su lista de materiales (BOM).
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2 pr-4">SKU</th>
                  <th className="py-2 pr-4">Refacción</th>
                  <th className="py-2 pr-4">Ubicación</th>
                  <th className="py-2 pr-4 text-right">Requerido</th>
                  <th className="py-2 pr-4 text-right">En BD</th>
                  <th className="py-2 text-right">Diagnóstico</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {partsCheck.items.map((item) => (
                  <tr key={item.partId} className="h-10">
                    <td className="py-2 pr-4 font-mono font-medium text-slate-800 whitespace-nowrap">
                      {item.sku}
                    </td>
                    <td className="py-2 pr-4 text-slate-700">{item.name}</td>
                    <td className="py-2 pr-4 text-slate-500 whitespace-nowrap">{item.location}</td>
                    <td className="py-2 pr-4 text-right font-mono tabular-nums text-slate-900">
                      {item.requiredQty}
                    </td>
                    <td className="py-2 pr-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {item.availableQty}
                    </td>
                    <td className="py-2 text-right whitespace-nowrap">
                      {item.sufficient ? (
                        <span className="font-medium text-emerald-700">Disponible</span>
                      ) : (
                        <span className="font-semibold text-red-700">
                          Faltan {item.deficitQty} ({item.leadTimeDays}d)
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 mt-4 pt-4 border-t border-slate-100">
          <div className="text-xs text-slate-600">
            Costo estimado de kit:{' '}
            <span className="font-mono tabular-nums font-semibold text-slate-900">
              ${partsCheck.estimatedKitCostUsd.toFixed(2)} USD
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!partsCheck.allSufficient && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleRestockMissing()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <PackageCheck className="w-3.5 h-3.5" />
                <span>Reabastecer Faltantes</span>
              </button>
            )}
            <button
              type="button"
              disabled={busyAction !== null || !partsCheck.allSufficient || domainAsset.currentCycles === 0}
              onClick={() => void handleMaintenance()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>Ejecutar Mantenimiento y Consumir Kit</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
