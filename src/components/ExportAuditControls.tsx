import React, { useState } from 'react';
import { Check, FileSpreadsheet, FileText } from 'lucide-react';
import {
  AssetRecord,
  CycleLogRecord,
  MaintenanceOrderRecord,
  OperationalShift,
  SparePartRecord,
  SparePartsInventory,
  formatShiftLabel,
} from '../domain/manufacturing';
import { exportPlantAuditCsv, exportPlantAuditPdf } from '../services/reportExport';

interface ExportAuditControlsProps {
  userEmail: string;
  activeShift: OperationalShift;
  warningThresholdPct?: number;
  assets: AssetRecord[];
  spareParts: SparePartRecord[];
  cycleLogs: CycleLogRecord[];
  maintenanceOrders: MaintenanceOrderRecord[];
  inventory: SparePartsInventory;
}

export function ExportAuditControls({
  userEmail,
  activeShift,
  warningThresholdPct,
  assets,
  spareParts,
  cycleLogs,
  maintenanceOrders,
  inventory,
}: ExportAuditControlsProps) {
  const [exportedLabel, setExportedLabel] = useState<string | null>(null);
  const disabled = assets.length === 0 && spareParts.length === 0;

  const notifyExport = (label: string) => {
    setExportedLabel(label);
    window.setTimeout(() => {
      setExportedLabel((prev) => (prev === label ? null : prev));
    }, 3500);
  };

  const handlePdf = () => {
    const file = exportPlantAuditPdf({
      generatedByEmail: userEmail,
      activeShift,
      warningThresholdPct,
      assets,
      spareParts,
      cycleLogs,
      maintenanceOrders,
      inventory,
    });
    notifyExport(`PDF generado: ${file}`);
  };

  const handleCsv = () => {
    const file = exportPlantAuditCsv({
      generatedByEmail: userEmail,
      activeShift,
      warningThresholdPct,
      assets,
      spareParts,
      cycleLogs,
      maintenanceOrders,
      inventory,
    });
    notifyExport(`CSV generado: ${file}`);
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-5 py-3">
      <div className="text-xs text-slate-600">
        <span className="font-semibold text-slate-900">Auditoría de Planta · {formatShiftLabel(activeShift)}:</span>{' '}
        Incluye OEE del turno, maquinaria/moldes, paros críticos y refacciones MRO.
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {exportedLabel && (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 mr-2 whitespace-nowrap">
            <Check className="w-3.5 h-3.5" />
            <span>{exportedLabel}</span>
          </span>
        )}
        <button
          type="button"
          disabled={disabled}
          onClick={handleCsv}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
        >
          <FileSpreadsheet className="w-3.5 h-3.5 text-slate-600" />
          <span>Exportar CSV</span>
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={handlePdf}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
        >
          <FileText className="w-3.5 h-3.5" />
          <span>Exportar PDF</span>
        </button>
      </div>
    </div>
  );
}
