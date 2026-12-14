import React, { useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Minus,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  AssetFactory,
  AssetRecord,
  NotificationSettingRecord,
  OperationalShift,
  ReorderAlertRecord,
  SparePartRecord,
} from '../domain/manufacturing';
import {
  DispatchReorderOutcome,
  SaveNotificationSettingInput,
} from '../services/plantFirestore';
import { MroNotificationsPanel } from './MroNotificationsPanel';

interface SparePartsViewProps {
  userEmail: string;
  activeShift: OperationalShift;
  spareParts: SparePartRecord[];
  assets: AssetRecord[];
  notificationSettings: NotificationSettingRecord | null;
  reorderAlerts: ReorderAlertRecord[];
  onAdjustStock: (part: SparePartRecord, nextQty: number) => Promise<void>;
  onDeletePart: (partId: string) => Promise<void>;
  onOpenNewPartModal: () => void;
  onSaveNotificationSettings: (input: SaveNotificationSettingInput) => Promise<void>;
  onDispatchReorderAlert: (part: SparePartRecord) => Promise<DispatchReorderOutcome | null>;
}

export function SparePartsView({
  userEmail,
  activeShift,
  spareParts,
  assets,
  notificationSettings,
  reorderAlerts,
  onAdjustStock,
  onDeletePart,
  onOpenNewPartModal,
  onSaveNotificationSettings,
  onDispatchReorderAlert,
}: SparePartsViewProps) {
  const [subTab, setSubTab] = useState<'catalog' | 'notifications'>('catalog');
  const [queryText, setQueryText] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const lowStockCount = spareParts.filter((p) => p.stockQty <= p.minStock).length;

  const filtered = spareParts.filter((part) => {
    const q = queryText.trim().toLowerCase();
    if (!q) return true;
    return (
      part.sku.toLowerCase().includes(q) ||
      part.name.toLowerCase().includes(q) ||
      part.category.toLowerCase().includes(q) ||
      part.location.toLowerCase().includes(q)
    );
  });

  // Compute how many critical assets depend on each spare part
  const criticalDemandsByPart = new Map<string, { totalNeeded: number; assetCodes: string[] }>();
  for (const assetRec of assets) {
    const asset = AssetFactory.fromRecord(assetRec);
    if (asset.evaluateStatus() === 'critical') {
      for (const req of asset.requiredParts) {
        const current = criticalDemandsByPart.get(req.partId) ?? { totalNeeded: 0, assetCodes: [] };
        current.totalNeeded += req.requiredQty;
        current.assetCodes.push(asset.code);
        criticalDemandsByPart.set(req.partId, current);
      }
    }
  }

  const handleStockChange = async (part: SparePartRecord, nextQty: number) => {
    setBusyId(part.id);
    try {
      await onAdjustStock(part, Math.max(0, nextQty));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation between Inventory & Reorder Notification Settings */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('catalog')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'catalog'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Catálogo MRO ({spareParts.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('notifications')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'notifications'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            <span>Alertas Correo / Webhook ({lowStockCount})</span>
          </button>
        </div>

        {subTab === 'catalog' && lowStockCount > 0 && (
          <button
            type="button"
            onClick={() => setSubTab('notifications')}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 transition-colors whitespace-nowrap shrink-0"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            <span>
              {lowStockCount} {lowStockCount === 1 ? 'refacción en punto de reorden' : 'refacciones en punto de reorden'} · Configurar alertas
            </span>
          </button>
        )}
      </div>

      {subTab === 'notifications' ? (
        <MroNotificationsPanel
          userEmail={userEmail}
          activeShift={activeShift}
          spareParts={spareParts}
          settings={notificationSettings}
          reorderAlerts={reorderAlerts}
          onSaveSettings={onSaveNotificationSettings}
          onDispatchAlert={onDispatchReorderAlert}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-6 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Base de Datos de Refacciones (Almacén MRO)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Consultada automáticamente cuando un equipo o molde alcanza 100% de sus ciclos límite.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Buscar SKU, nombre o rack..."
                  value={queryText}
                  onChange={(e) => setQueryText(e.target.value)}
                  className="pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg w-60 focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>
              <button
                type="button"
                onClick={onOpenNewPartModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Nueva Refacción</span>
              </button>
            </div>
          </div>

      {filtered.length === 0 ? (
        <div className="p-10 text-center">
          <p className="text-sm text-slate-600 mb-4">
            {spareParts.length === 0
              ? 'No hay refacciones registradas en Firestore.'
              : 'No se encontraron refacciones con ese filtro.'}
          </p>
          {spareParts.length === 0 && (
            <button
              type="button"
              onClick={onOpenNewPartModal}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
            >
              Registrar primera refacción
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">SKU</th>
                <th className="py-3 px-4">Descripción</th>
                <th className="py-3 px-4">Ubicación</th>
                <th className="py-3 px-4 text-right">Stock</th>
                <th className="py-3 px-4 text-right">Mínimo</th>
                <th className="py-3 px-4 text-right">Costo USD</th>
                <th className="py-3 px-4">Demanda Crítica</th>
                <th className="py-3 px-4 text-right">Ajuste Rápido</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.map((part) => {
                const demand = criticalDemandsByPart.get(part.id);
                const lowStock = part.stockQty <= part.minStock;
                const deficitForCritical = demand ? Math.max(0, demand.totalNeeded - part.stockQty) : 0;

                return (
                  <tr key={part.id} className="hover:bg-slate-50/60">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {part.sku}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{part.name}</div>
                      <div className="text-slate-500">{part.category} · Lead time {part.leadTimeDays}d</div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{part.location}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      <span className={part.stockQty === 0 ? 'text-red-700' : lowStock ? 'text-amber-700' : 'text-slate-900'}>
                        {part.stockQty}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500">
                      {part.minStock}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      ${part.unitCostUsd.toFixed(2)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {demand ? (
                        deficitForCritical > 0 ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Faltan {deficitForCritical} ({demand.assetCodes.join(', ')})</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Cubre {demand.assetCodes.join(', ')}</span>
                          </span>
                        )
                      ) : (
                        <span className="text-slate-400">Sin paro activo</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={busyId === part.id || part.stockQty === 0}
                          onClick={() => void handleStockChange(part, part.stockQty - 1)}
                          className="p-1.5 border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-40"
                          aria-label={`Restar 1 a ${part.sku}`}
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busyId === part.id}
                          onClick={() => void handleStockChange(part, part.stockQty + 1)}
                          className="p-1.5 border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-40"
                          aria-label={`Sumar 1 a ${part.sku}`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busyId === part.id}
                          onClick={() => void handleStockChange(part, part.stockQty + 5)}
                          className="px-2 py-1 text-xs font-mono font-medium border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-40"
                        >
                          +5
                        </button>
                        <button
                          type="button"
                          disabled={busyId === part.id}
                          onClick={() => void onDeletePart(part.id)}
                          className="p-1.5 text-slate-400 hover:text-red-600 ml-1"
                          aria-label={`Eliminar ${part.sku}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
        </div>
      )}
    </div>
  );
}
