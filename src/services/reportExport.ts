import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { PlantAnalyticsEngine } from '../domain/analytics';
import {
  AssetFactory,
  AssetRecord,
  CycleLogRecord,
  DEFAULT_WARNING_THRESHOLD_PCT,
  MaintenanceOrderRecord,
  OperationalShift,
  SparePartRecord,
  SparePartsInventory,
  formatShiftLabel,
  formatStatusLabel,
  normalizeWarningThresholdPct,
} from '../domain/manufacturing';

export interface PlantAuditPayload {
  generatedByEmail: string;
  activeShift: OperationalShift;
  warningThresholdPct?: number;
  assets: AssetRecord[];
  spareParts: SparePartRecord[];
  cycleLogs: CycleLogRecord[];
  maintenanceOrders: MaintenanceOrderRecord[];
  inventory: SparePartsInventory;
}

function formatIsoDateSlug(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}_${hh}${min}`;
}

function escapeCsvCell(value: string | number | boolean): string {
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatCsvRow(cells: Array<string | number | boolean>): string {
  return cells.map(escapeCsvCell).join(',');
}

function buildSummaryMetrics(payload: PlantAuditPayload) {
  const warningThresholdPct = normalizeWarningThresholdPct(
    payload.warningThresholdPct ?? DEFAULT_WARNING_THRESHOLD_PCT,
  );
  const warningRatio = warningThresholdPct / 100;

  const engine = new PlantAnalyticsEngine(
    payload.assets,
    payload.cycleLogs,
    payload.maintenanceOrders,
    payload.inventory,
    warningThresholdPct,
  );
  const oee = engine.computeLiveOee();
  const shiftOee = engine.computeShiftOee(payload.activeShift);
  const shiftLabel = formatShiftLabel(payload.activeShift);

  let warningCount = 0;
  let criticalCount = 0;
  let blockedStockCount = 0;

  const assetRows = payload.assets.map((rec) => {
    const domain = AssetFactory.fromRecord(rec);
    const status = domain.evaluateStatus(warningRatio);
    if (status === 'warning') warningCount++;
    if (status === 'critical') criticalCount++;

    const bomCheck = payload.inventory.verifyRequirements(domain.requiredParts);
    if (status === 'critical' && !bomCheck.allSufficient) {
      blockedStockCount++;
    }

    return {
      code: rec.code,
      name: rec.name,
      category: domain.getCategoryLabel(),
      className: domain.assetType === 'mold' ? 'InjectionMold' : 'ProductionMachine',
      line: rec.line,
      specs: domain.getEngineeringSpecsLabel(),
      currentCycles: domain.currentCycles,
      maxCycles: domain.maxCycles,
      utilizationPct: domain.utilizationPct,
      status,
      statusLabel: formatStatusLabel(status, warningThresholdPct),
      bomAllSufficient: bomCheck.allSufficient,
      bomSummary: bomCheck.summaryText,
      source: rec.lastIngestionSource,
    };
  });

  const criticalActiveRows = assetRows.filter((r) => r.status === 'critical');

  return {
    warningThresholdPct,
    oee,
    shiftOee,
    shiftLabel,
    totalAssets: payload.assets.length,
    warningCount,
    criticalCount,
    blockedStockCount,
    assetRows,
    criticalActiveRows,
  };
}

/**
 * Genera y descarga un reporte de auditoría de planta en formato CSV (UTF-8 con BOM).
 */
export function exportPlantAuditCsv(payload: PlantAuditPayload): string {
  const now = new Date();
  const timestamp = now.toLocaleString('es-MX');
  const summary = buildSummaryMetrics(payload);

  const lines: string[] = [];

  lines.push(formatCsvRow(['REPORTE DE AUDITORÍA DE PLANTA — CICLOMOLD MES']));
  lines.push(formatCsvRow(['Fecha de emisión', timestamp]));
  lines.push(formatCsvRow(['Generado por', payload.generatedByEmail]));
  lines.push(formatCsvRow(['Turno operativo activo', summary.shiftLabel]));
  lines.push('');

  lines.push(formatCsvRow(['RESUMEN EJECUTIVO Y OEE']));
  lines.push(
    formatCsvRow([
      'Total Equipos/Moldes',
      `Preventivo (>=${summary.warningThresholdPct}%)`,
      'Crítico (100%)',
      'Paros sin Refacciones',
      'OEE Global %',
      'OEE Turno Activo %',
      'Ciclos en Turno Activo',
      'Disponibilidad %',
      'Rendimiento %',
      'Calidad %',
    ]),
  );
  lines.push(
    formatCsvRow([
      summary.totalAssets,
      summary.warningCount,
      summary.criticalCount,
      summary.blockedStockCount,
      summary.oee.oee.toFixed(1),
      summary.shiftOee.oee.toFixed(1),
      summary.shiftOee.ingestedCycles,
      summary.shiftOee.availability.toFixed(1),
      summary.shiftOee.performance.toFixed(1),
      summary.shiftOee.quality.toFixed(1),
    ]),
  );
  lines.push('');

  lines.push(formatCsvRow(['ESTADO DE MAQUINARIA Y MOLDES']));
  lines.push(
    formatCsvRow([
      'Código',
      'Nombre',
      'Categoría',
      'Clase POO',
      'Línea',
      'Especificación',
      'Ciclos Actuales',
      'Límite Ciclos',
      'Uso %',
      'Estado',
      'Refacciones Listas',
      'Diagnóstico BOM',
      'Última Fuente',
    ]),
  );
  for (const row of summary.assetRows) {
    lines.push(
      formatCsvRow([
        row.code,
        row.name,
        row.category,
        row.className,
        row.line,
        row.specs,
        row.currentCycles,
        row.maxCycles,
        row.utilizationPct.toFixed(1),
        row.statusLabel,
        row.bomAllSufficient ? 'Sí' : 'No (Déficit)',
        row.bomSummary,
        row.source,
      ]),
    );
  }
  lines.push('');

  lines.push(formatCsvRow(['PAROS CRÍTICOS Y ÓRDENES DE MANTENIMIENTO']));
  lines.push(
    formatCsvRow([
      'Código Activo',
      'Nombre Activo',
      'Ciclos al Paro',
      'Uso %',
      'Estado Orden',
      'Diagnóstico de Refacciones',
    ]),
  );
  for (const ord of payload.maintenanceOrders) {
    lines.push(
      formatCsvRow([
        ord.assetCode,
        ord.assetName,
        ord.cyclesAtService,
        ord.triggerUtilizationPct.toFixed(1),
        ord.status === 'completed' ? 'Completada' : 'Bloqueada por Stock',
        ord.partsSummary,
      ]),
    );
  }
  if (payload.maintenanceOrders.length === 0 && summary.criticalActiveRows.length === 0) {
    lines.push(formatCsvRow(['Sin paros ni órdenes registradas en este periodo.']));
  }
  lines.push('');

  lines.push(formatCsvRow(['INVENTARIO DE REFACCIONES (MRO)']));
  lines.push(
    formatCsvRow([
      'SKU',
      'Descripción',
      'Categoría',
      'Ubicación',
      'Stock Actual',
      'Stock Mínimo',
      'Costo Unitario USD',
      'Lead Time (días)',
      'Condición Stock',
    ]),
  );
  for (const part of payload.spareParts) {
    const condition =
      part.stockQty === 0
        ? 'Agotado'
        : part.stockQty <= part.minStock
          ? 'Bajo Mínimo'
          : 'Óptimo';
    lines.push(
      formatCsvRow([
        part.sku,
        part.name,
        part.category,
        part.location,
        part.stockQty,
        part.minStock,
        part.unitCostUsd.toFixed(2),
        part.leadTimeDays,
        condition,
      ]),
    );
  }

  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const filename = `auditoria-planta-${formatIsoDateSlug(now)}.csv`;

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);

  return filename;
}

/**
 * Genera y descarga un reporte ejecutivo de auditoría de planta en formato PDF (A4).
 */
export function exportPlantAuditPdf(payload: PlantAuditPayload): string {
  const now = new Date();
  const timestamp = now.toLocaleString('es-MX');
  const summary = buildSummaryMetrics(payload);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const getLastY = () =>
    (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 40;

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text('CicloMold MES — Reporte de Auditoría de Planta', 14, 18);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Fecha: ${timestamp}   |   Turno activo: ${summary.shiftLabel}   |   Responsable: ${payload.generatedByEmail}`,
    14,
    24,
  );

  // Executive KPI Summary Table
  autoTable(doc, {
    startY: 29,
    head: [
      [
        'Equipos / Moldes',
        `Preventivo (>=${summary.warningThresholdPct}%)`,
        'Crítico (100%)',
        'Bloqueados Stock',
        'OEE Turno Activo',
        'Ciclos Turno',
      ],
    ],
    body: [
      [
        String(summary.totalAssets),
        String(summary.warningCount),
        String(summary.criticalCount),
        String(summary.blockedStockCount),
        `${summary.shiftOee.oee.toFixed(1)}% (Global ${summary.oee.oee.toFixed(1)}%)`,
        summary.shiftOee.ingestedCycles.toLocaleString('es-MX'),
      ],
    ],
    styles: { fontSize: 8.5, cellPadding: 2.5, textColor: [15, 23, 42] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    margin: { left: 14, right: 14 },
  });

  // Section 1: Machinery & Molds
  let nextY = getLastY() + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('1. Estado de Maquinaria y Moldes', 14, nextY);

  autoTable(doc, {
    startY: nextY + 3,
    head: [['Código', 'Activo', 'Tipo', 'Ciclos / Límite', 'Uso %', 'Estado', 'Refacciones BOM']],
    body: summary.assetRows.map((r) => [
      r.code,
      r.name,
      r.category,
      `${r.currentCycles.toLocaleString('es-MX')} / ${r.maxCycles.toLocaleString('es-MX')}`,
      `${r.utilizationPct.toFixed(1)}%`,
      r.statusLabel,
      r.bomAllSufficient ? 'Completas' : 'Déficit en BD',
    ]),
    styles: { fontSize: 8, cellPadding: 2.2, textColor: [30, 41, 59] },
    headStyles: { fillColor: [51, 65, 85], textColor: [255, 255, 255] },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 5) {
        const val = String(data.cell.raw);
        if (val.includes('Crítico')) {
          data.cell.styles.textColor = [185, 28, 28];
          data.cell.styles.fontStyle = 'bold';
        } else if (val.includes('Preventivo')) {
          data.cell.styles.textColor = [180, 83, 9];
          data.cell.styles.fontStyle = 'bold';
        } else {
          data.cell.styles.textColor = [21, 128, 61];
        }
      }
    },
    margin: { left: 14, right: 14 },
  });

  // Section 2: Critical Stops & Maintenance Orders
  nextY = getLastY() + 8;
  if (nextY > 250) {
    doc.addPage();
    nextY = 18;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('2. Paros Críticos Activos y Órdenes de Mantenimiento', 14, nextY);

  const stoppagesBody: string[][] = [
    ...summary.criticalActiveRows.map((c) => [
      c.code,
      c.name,
      c.currentCycles.toLocaleString('es-MX'),
      'Paro Activo (100%)',
      c.bomSummary,
    ]),
    ...payload.maintenanceOrders.map((o) => [
      o.assetCode,
      o.assetName,
      o.cyclesAtService.toLocaleString('es-MX'),
      o.status === 'completed' ? 'Orden Completada' : 'Bloqueada por Stock',
      o.partsSummary,
    ]),
  ];

  autoTable(doc, {
    startY: nextY + 3,
    head: [['Código', 'Equipo / Molde', 'Ciclos', 'Estatus', 'Detalle / Refacciones']],
    body:
      stoppagesBody.length > 0
        ? stoppagesBody
        : [['—', 'Sin paros activos ni órdenes registradas', '0', 'Nominal', 'Operación continua']],
    styles: { fontSize: 8, cellPadding: 2.2, textColor: [30, 41, 59] },
    headStyles: { fillColor: [51, 65, 85], textColor: [255, 255, 255] },
    columnStyles: { 4: { cellWidth: 68 } },
    margin: { left: 14, right: 14 },
  });

  // Section 3: Spare Parts Inventory
  nextY = getLastY() + 8;
  if (nextY > 245) {
    doc.addPage();
    nextY = 18;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('3. Inventario de Refacciones en Base de Datos (MRO)', 14, nextY);

  autoTable(doc, {
    startY: nextY + 3,
    head: [['SKU', 'Descripción', 'Ubicación', 'Stock', 'Mín.', 'Costo USD', 'Lead', 'Estado']],
    body:
      payload.spareParts.length > 0
        ? payload.spareParts.map((p) => [
            p.sku,
            p.name,
            p.location,
            String(p.stockQty),
            String(p.minStock),
            `$${p.unitCostUsd.toFixed(2)}`,
            `${p.leadTimeDays}d`,
            p.stockQty === 0 ? 'Agotado' : p.stockQty <= p.minStock ? 'Bajo Mínimo' : 'Óptimo',
          ])
        : [['—', 'Sin refacciones registradas', '—', '0', '0', '$0.00', '0d', '—']],
    styles: { fontSize: 8, cellPadding: 2.2, textColor: [30, 41, 59] },
    headStyles: { fillColor: [51, 65, 85], textColor: [255, 255, 255] },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 7) {
        const val = String(data.cell.raw);
        if (val === 'Agotado') {
          data.cell.styles.textColor = [185, 28, 28];
          data.cell.styles.fontStyle = 'bold';
        } else if (val === 'Bajo Mínimo') {
          data.cell.styles.textColor = [180, 83, 9];
        }
      }
    },
    margin: { left: 14, right: 14 },
  });

  // Page footer
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Auditoría CicloMold MES · Página ${i} de ${totalPages}`,
      14,
      doc.internal.pageSize.getHeight() - 8,
    );
  }

  const filename = `auditoria-planta-${formatIsoDateSlug(now)}.pdf`;
  doc.save(filename);
  return filename;
}
