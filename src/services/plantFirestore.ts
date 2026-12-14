import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertChannel,
  AlertDispatchStatus,
  AlertTriggerSource,
  AssetFactory,
  AssetRecord,
  AssetStatus,
  AssetType,
  BLUEPRINT_LIMITS,
  DEFAULT_WARNING_THRESHOLD_PCT,
  IndustrialAsset,
  IngestionOutcome,
  IngestionSource,
  NotificationSettingRecord,
  OperationalShift,
  PartRequirement,
  PartsCheckResult,
  PmSchedulePriority,
  PmScheduleRecord,
  PmScheduleStatus,
  ReorderAlertRecord,
  SparePartRecord,
  SparePartsInventory,
  WebhookFormat,
  getDefaultOperatorForShift,
  getDefaultShiftForHour,
  normalizeWarningThresholdPct,
  sanitizeIdSegment,
  serializePartSpecs,
} from '../domain/manufacturing';
import { OperationType, auth, db, handleFirestoreError } from '../firebase';

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, BLUEPRINT_LIMITS.idMaxLen);
}

export interface CreateAssetInput {
  ownerId: string;
  code: string;
  name: string;
  assetType: AssetType;
  subType: string;
  line: string;
  currentCycles: number;
  maxCycles: number;
  cycleTimeSec: number;
  cavities: number;
  tonnage: number;
  requiredParts: PartRequirement[];
}

export interface CreateSparePartInput {
  ownerId: string;
  sku: string;
  name: string;
  category: string;
  stockQty: number;
  minStock: number;
  unitCostUsd: number;
  location: string;
  leadTimeDays: number;
}

export async function createAssetInFirestore(
  input: CreateAssetInput,
  inventory: SparePartsInventory,
  warningThresholdPct = DEFAULT_WARNING_THRESHOLD_PCT,
): Promise<string> {
  const assetId = makeDocId('ast');
  const code = sanitizeIdSegment(input.code.toUpperCase(), BLUEPRINT_LIMITS.codeMaxLen);
  if (code.length < BLUEPRINT_LIMITS.codeMinLen) {
    throw new Error('El código debe tener al menos 2 caracteres alfanuméricos.');
  }

  const maxCycles = Math.max(1, Math.round(input.maxCycles));
  const currentCycles = Math.max(0, Math.round(input.currentCycles));
  const ratio = currentCycles / maxCycles;
  const warningRatio = normalizeWarningThresholdPct(warningThresholdPct) / 100;
  const status: AssetStatus = ratio >= 1 ? 'critical' : ratio >= warningRatio ? 'warning' : 'nominal';

  let lastVerifiedStockOk = true;
  if (status === 'critical') {
    const check = inventory.verifyRequirements(input.requiredParts);
    lastVerifiedStockOk = check.allSufficient;
  }

  const payload = {
    ownerId: input.ownerId,
    code,
    name: input.name.trim().slice(0, BLUEPRINT_LIMITS.nameMaxLen),
    assetType: input.assetType,
    subType: input.subType.trim().slice(0, BLUEPRINT_LIMITS.subTypeMaxLen),
    line: input.line.trim().slice(0, BLUEPRINT_LIMITS.lineMaxLen),
    currentCycles,
    maxCycles,
    status,
    cycleTimeSec: Math.max(0.5, Number(input.cycleTimeSec) || 12),
    cavities: input.assetType === 'mold' ? Math.max(1, Math.round(input.cavities || 1)) : 0,
    tonnage: input.assetType === 'machine' ? Math.max(1, Number(input.tonnage) || 100) : 0,
    requiredPartSpecs: serializePartSpecs(input.requiredParts),
    lastIngestionSource: 'MANUAL',
    lastVerifiedStockOk,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'assets', assetId), payload);
    await batch.commit();
    return assetId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `assets/${assetId}`);
  }
}

export async function createSparePartInFirestore(input: CreateSparePartInput): Promise<string> {
  const partId = makeDocId('prt');
  const sku = sanitizeIdSegment(input.sku.toUpperCase(), BLUEPRINT_LIMITS.skuMaxLen);
  if (sku.length < BLUEPRINT_LIMITS.skuMinLen) {
    throw new Error('El SKU debe tener al menos 2 caracteres alfanuméricos.');
  }

  const payload = {
    ownerId: input.ownerId,
    sku,
    name: input.name.trim().slice(0, BLUEPRINT_LIMITS.nameMaxLen),
    category: input.category.trim().slice(0, BLUEPRINT_LIMITS.categoryMaxLen),
    stockQty: Math.max(0, Math.round(input.stockQty)),
    minStock: Math.max(0, Math.round(input.minStock)),
    unitCostUsd: Math.max(0, Number(input.unitCostUsd) || 0),
    location: input.location.trim().slice(0, BLUEPRINT_LIMITS.locationMaxLen),
    leadTimeDays: Math.max(0, Math.round(input.leadTimeDays)),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'spareParts', partId), payload);
    await batch.commit();
    return partId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `spareParts/${partId}`);
  }
}

export async function adjustSparePartStock(
  part: SparePartRecord,
  newStockQty: number,
  relatedAssets: AssetRecord[],
  inventory: SparePartsInventory,
): Promise<void> {
  const cleanQty = Math.max(0, Math.round(newStockQty));
  const updatedRecords: SparePartRecord[] = inventory.getAll().map((p) =>
    p.id === part.id
      ? {
          id: p.id,
          ownerId: p.ownerId,
          sku: p.sku,
          name: p.name,
          category: p.category,
          stockQty: cleanQty,
          minStock: p.minStock,
          unitCostUsd: p.unitCostUsd,
          location: p.location,
          leadTimeDays: p.leadTimeDays,
        }
      : {
          id: p.id,
          ownerId: p.ownerId,
          sku: p.sku,
          name: p.name,
          category: p.category,
          stockQty: p.stockQty,
          minStock: p.minStock,
          unitCostUsd: p.unitCostUsd,
          location: p.location,
          leadTimeDays: p.leadTimeDays,
        },
  );
  const nextInventory = new SparePartsInventory(updatedRecords);

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'spareParts', part.id), {
      stockQty: cleanQty,
      updatedAt: serverTimestamp(),
    });

    // Re-evaluate any critical assets referencing this part so UI readiness syncs immediately
    for (const assetRec of relatedAssets) {
      const domainAsset = AssetFactory.fromRecord(assetRec);
      if (domainAsset.evaluateStatus() === 'critical') {
        const usesPart = domainAsset.requiredParts.some((req) => req.partId === part.id);
        if (usesPart) {
          const check = nextInventory.verifyRequirements(domainAsset.requiredParts);
          if (check.allSufficient !== assetRec.lastVerifiedStockOk) {
            batch.update(doc(db, 'assets', assetRec.id), {
              lastVerifiedStockOk: check.allSufficient,
              updatedAt: serverTimestamp(),
            });
          }
        }
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `spareParts/${part.id}`);
  }
}

export async function ingestCyclesForAsset(
  assetRecord: AssetRecord,
  cyclesDelta: number,
  inventory: SparePartsInventory,
  source: IngestionSource,
  customNote?: string,
  shift: OperationalShift = getDefaultShiftForHour(),
  operatorName?: string,
  warningThresholdPct = DEFAULT_WARNING_THRESHOLD_PCT,
): Promise<IngestionOutcome> {
  const cleanWarningPct = normalizeWarningThresholdPct(warningThresholdPct);
  const domainAsset: IndustrialAsset = AssetFactory.fromRecord(assetRecord);
  const outcome = domainAsset.ingestCycles(cyclesDelta, inventory, source, cleanWarningPct);
  const cleanOperator = (operatorName?.trim() || getDefaultOperatorForShift(shift)).slice(0, 80);

  const logId = makeDocId('log');
  const noteText = (
    customNote?.trim() ||
    (outcome.newStatus === 'critical'
      ? outcome.partsCheck?.summaryText || 'Límite 100% alcanzado; verificación de refacciones ejecutada.'
      : outcome.newStatus === 'warning'
        ? `Umbral preventivo ${cleanWarningPct}% superado. Preparar orden de mantenimiento.`
        : `Ingesta de ${outcome.cyclesDelta} ciclos vía ${source}.`)
  ).slice(0, BLUEPRINT_LIMITS.noteMaxLen);

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'assets', assetRecord.id), {
      currentCycles: outcome.newCycles,
      status: outcome.newStatus,
      lastIngestionSource: source,
      lastVerifiedStockOk: outcome.partsCheck ? outcome.partsCheck.allSufficient : assetRecord.lastVerifiedStockOk,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'cycleLogs', logId), {
      ownerId: assetRecord.ownerId,
      assetId: assetRecord.id,
      assetCode: assetRecord.code,
      assetType: assetRecord.assetType,
      cyclesDelta: outcome.cyclesDelta,
      previousCycles: outcome.previousCycles,
      newCycles: outcome.newCycles,
      utilizationPct: outcome.utilizationPct,
      resultingStatus: outcome.newStatus,
      source,
      stockVerified: outcome.partsCheck !== null,
      stockSufficient: outcome.partsCheck ? outcome.partsCheck.allSufficient : true,
      note: noteText,
      shift,
      operatorName: cleanOperator,
      createdAt: serverTimestamp(),
    });

    if (outcome.crossedCritical100 && outcome.partsCheck && !outcome.partsCheck.allSufficient) {
      const orderId = makeDocId('ord');
      batch.set(doc(db, 'maintenanceOrders', orderId), {
        ownerId: assetRecord.ownerId,
        assetId: assetRecord.id,
        assetCode: assetRecord.code,
        assetName: assetRecord.name.slice(0, BLUEPRINT_LIMITS.nameMaxLen),
        triggerUtilizationPct: outcome.utilizationPct,
        status: 'blocked_stock',
        partsSummary: outcome.partsCheck.summaryText.slice(0, BLUEPRINT_LIMITS.partsSummaryMaxLen),
        cyclesAtService: outcome.newCycles,
        shift,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return outcome;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `assets/${assetRecord.id}`);
  }
}

export async function executeMaintenanceReset(
  assetRecord: AssetRecord,
  inventory: SparePartsInventory,
  openBlockedOrderId?: string,
  shift: OperationalShift = getDefaultShiftForHour(),
  operatorName?: string,
): Promise<PartsCheckResult> {
  const domainAsset = AssetFactory.fromRecord(assetRecord);
  const check = inventory.verifyRequirements(domainAsset.requiredParts);
  const cleanOperator = (operatorName?.trim() || getDefaultOperatorForShift(shift)).slice(0, 80);

  if (!check.allSufficient) {
    throw new Error(
      `No hay refacciones suficientes para ejecutar el mantenimiento: faltan ${check.missingSkus.join(', ')}.`,
    );
  }

  const cyclesAtService = domainAsset.currentCycles;
  const utilizationAtService = domainAsset.utilizationPct;
  domainAsset.resetAfterMaintenance();

  const logId = makeDocId('log');

  try {
    const batch = writeBatch(db);

    // 1. Consume required spare parts from inventory
    for (const item of check.items) {
      const part = inventory.findById(item.partId);
      if (part) {
        const nextStock = part.consume(item.requiredQty);
        batch.update(doc(db, 'spareParts', part.id), {
          stockQty: nextStock,
          updatedAt: serverTimestamp(),
        });
      }
    }

    // 2. Reset asset cycles to 0 and status back to nominal
    batch.update(doc(db, 'assets', assetRecord.id), {
      currentCycles: 0,
      status: 'nominal',
      lastIngestionSource: 'MANTENIMIENTO',
      lastVerifiedStockOk: true,
      updatedAt: serverTimestamp(),
    });

    // 3. Append maintenance audit log
    batch.set(doc(db, 'cycleLogs', logId), {
      ownerId: assetRecord.ownerId,
      assetId: assetRecord.id,
      assetCode: assetRecord.code,
      assetType: assetRecord.assetType,
      cyclesDelta: 0,
      previousCycles: cyclesAtService,
      newCycles: 0,
      utilizationPct: 0,
      resultingStatus: 'nominal',
      source: 'MANTENIMIENTO',
      stockVerified: true,
      stockSufficient: true,
      note: `Mantenimiento completado a los ${cyclesAtService.toLocaleString('es-MX')} ciclos. Kit consumido (${check.totalRequiredUnits} pzas).`.slice(
        0,
        BLUEPRINT_LIMITS.noteMaxLen,
      ),
      shift,
      operatorName: cleanOperator,
      createdAt: serverTimestamp(),
    });

    // 4. Close blocked order or create completed maintenance order
    if (openBlockedOrderId) {
      batch.update(doc(db, 'maintenanceOrders', openBlockedOrderId), {
        status: 'completed',
        partsSummary: `Mantenimiento ejecutado. Consumidas ${check.totalRequiredUnits} pzas ($${check.estimatedKitCostUsd.toFixed(2)} USD).`.slice(
          0,
          BLUEPRINT_LIMITS.partsSummaryMaxLen,
        ),
        updatedAt: serverTimestamp(),
      });
    } else {
      const orderId = makeDocId('ord');
      batch.set(doc(db, 'maintenanceOrders', orderId), {
        ownerId: assetRecord.ownerId,
        assetId: assetRecord.id,
        assetCode: assetRecord.code,
        assetName: assetRecord.name.slice(0, BLUEPRINT_LIMITS.nameMaxLen),
        triggerUtilizationPct: utilizationAtService,
        status: 'completed',
        partsSummary: `Overhaul preventivo ejecutado. Kit de ${check.totalRequiredUnits} pzas ($${check.estimatedKitCostUsd.toFixed(2)} USD).`.slice(
          0,
          BLUEPRINT_LIMITS.partsSummaryMaxLen,
        ),
        cyclesAtService,
        shift,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return check;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `assets/${assetRecord.id}`);
  }
}

export async function deleteAssetFromFirestore(assetId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'assets', assetId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `assets/${assetId}`);
  }
}

export async function deleteSparePartFromFirestore(partId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'spareParts', partId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `spareParts/${partId}`);
  }
}

/**
 * Inicializa datos de planta realistas (4 equipos/moldes + 5 refacciones + 1 meta = 10 docs)
 * protegido por documento centinela plantMeta/{uid}.
 */
export async function seedDemoPlant(uid: string): Promise<boolean> {
  const metaRef = doc(db, 'plantMeta', uid);
  try {
    const existingMeta = await getDoc(metaRef);
    if (existingMeta.exists()) {
      return false;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `plantMeta/${uid}`);
  }

  const pSealId = `prt_seal_${uid.slice(0, 6)}`;
  const pHeaterId = `prt_heat_${uid.slice(0, 6)}`;
  const pEjectorId = `prt_ejec_${uid.slice(0, 6)}`;
  const pFilterId = `prt_filt_${uid.slice(0, 6)}`;
  const pGuideId = `prt_guid_${uid.slice(0, 6)}`;

  const parts: Array<{ id: string; data: Omit<SparePartRecord, 'id'> }> = [
    {
      id: pSealId,
      data: {
        ownerId: uid,
        sku: 'SEL-VITON-250',
        name: 'Kit de Sellos Hidráulicos Viton',
        category: 'Hidráulica',
        stockQty: 6,
        minStock: 2,
        unitCostUsd: 185,
        location: 'Rack A-02',
        leadTimeDays: 3,
      },
    },
    {
      id: pHeaterId,
      data: {
        ownerId: uid,
        sku: 'RES-BANDA-480',
        name: 'Resistencia Banda Cerámica 480W',
        category: 'Térmica / Colada',
        stockQty: 4,
        minStock: 2,
        unitCostUsd: 92,
        location: 'Rack B-01',
        leadTimeDays: 2,
      },
    },
    {
      id: pEjectorId,
      data: {
        ownerId: uid,
        sku: 'BOT-H13-12MM',
        name: 'Juego de Pines Botadores H13 (x8)',
        category: 'Herramental / Moldes',
        stockQty: 0,
        minStock: 2,
        unitCostUsd: 240,
        location: 'Gabinete M-04',
        leadTimeDays: 6,
      },
    },
    {
      id: pFilterId,
      data: {
        ownerId: uid,
        sku: 'FIL-HYD-10MIC',
        name: 'Cartucho Filtro Hidráulico 10 Micras',
        category: 'Hidráulica',
        stockQty: 8,
        minStock: 3,
        unitCostUsd: 64,
        location: 'Rack A-05',
        leadTimeDays: 1,
      },
    },
    {
      id: pGuideId,
      data: {
        ownerId: uid,
        sku: 'BUJ-BRZ-40',
        name: 'Bujes Autolubricantes Bronce-Grafito',
        category: 'Guiado / Moldes',
        stockQty: 5,
        minStock: 2,
        unitCostUsd: 115,
        location: 'Gabinete M-02',
        leadTimeDays: 4,
      },
    },
  ];

  const assets: Array<{ id: string; data: Omit<AssetRecord, 'id'> }> = [
    {
      id: `ast_iny250_${uid.slice(0, 6)}`,
      data: {
        ownerId: uid,
        code: 'INY-250A',
        name: 'Prensa Inyectora Engel Victory 250T',
        assetType: 'machine',
        subType: 'Inyección Hidráulica 250T',
        line: 'Nave 1 · Celda Automotriz',
        currentCycles: 6200,
        maxCycles: 10000,
        status: 'nominal',
        cycleTimeSec: 18,
        cavities: 0,
        tonnage: 250,
        requiredPartSpecs: [`${pSealId}|1`, `${pFilterId}|2`],
        lastIngestionSource: 'PLC_INGESTA',
        lastVerifiedStockOk: true,
      },
    },
    {
      id: `ast_molcar_${uid.slice(0, 6)}`,
      data: {
        ownerId: uid,
        code: 'MOL-CAR8',
        name: 'Molde Carcasa Sensor ABS 8 Cavidades',
        assetType: 'mold',
        subType: 'Molde Colada Caliente 8x',
        line: 'Nave 1 · Celda Automotriz',
        currentCycles: 42000,
        maxCycles: 50000,
        status: 'warning',
        cycleTimeSec: 14,
        cavities: 8,
        tonnage: 0,
        requiredPartSpecs: [`${pHeaterId}|2`, `${pGuideId}|2`],
        lastIngestionSource: 'PLC_INGESTA',
        lastVerifiedStockOk: true,
      },
    },
    {
      id: `ast_pre400_${uid.slice(0, 6)}`,
      data: {
        ownerId: uid,
        code: 'PRE-400H',
        name: 'Prensa Hidráulica Estampado 400T',
        assetType: 'machine',
        subType: 'Estampado Progresivo 400T',
        line: 'Nave 2 · Línea Chasis',
        currentCycles: 9600,
        maxCycles: 10000,
        status: 'warning',
        cycleTimeSec: 9,
        cavities: 0,
        tonnage: 400,
        requiredPartSpecs: [`${pSealId}|2`, `${pFilterId}|1`],
        lastIngestionSource: 'SIMULADOR',
        lastVerifiedStockOk: true,
      },
    },
    {
      id: `ast_molcon_${uid.slice(0, 6)}`,
      data: {
        ownerId: uid,
        code: 'MOL-CON4',
        name: 'Molde Conector Alta Tensión 4 Cavidades',
        assetType: 'mold',
        subType: 'Molde Precisión PEEK 4x',
        line: 'Nave 2 · Línea EV',
        currentCycles: 25000,
        maxCycles: 25000,
        status: 'critical',
        cycleTimeSec: 22,
        cavities: 4,
        tonnage: 0,
        requiredPartSpecs: [`${pEjectorId}|1`, `${pHeaterId}|1`],
        lastIngestionSource: 'PLC_INGESTA',
        lastVerifiedStockOk: false,
      },
    },
  ];

  try {
    const batch = writeBatch(db);
    for (const part of parts) {
      batch.set(doc(db, 'spareParts', part.id), {
        ...part.data,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const asset of assets) {
      batch.set(doc(db, 'assets', asset.id), {
        ...asset.data,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    batch.set(metaRef, {
      ownerId: uid,
      demoSeeded: true,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `plantMeta/${uid}`);
  }
}

export interface SaveNotificationSettingInput {
  autoAlertsEnabled: boolean;
  emailEnabled: boolean;
  emailRecipients: string;
  webhookEnabled: boolean;
  webhookUrl: string;
  webhookFormat: WebhookFormat;
  includeLeadTimeEstimate: boolean;
  cooldownMinutes: number;
}

export async function saveNotificationSettings(
  uid: string,
  input: SaveNotificationSettingInput,
  existsInDb: boolean,
): Promise<void> {
  const ref = doc(db, 'notificationSettings', uid);
  const cleanRecipients = input.emailRecipients.trim().slice(0, 300);
  const cleanWebhookUrl = input.webhookUrl.trim().slice(0, 350);
  const cleanCooldown = Math.min(1440, Math.max(0, Math.round(input.cooldownMinutes || 0)));

  try {
    const batch = writeBatch(db);
    if (!existsInDb) {
      batch.set(ref, {
        ownerId: uid,
        autoAlertsEnabled: Boolean(input.autoAlertsEnabled),
        emailEnabled: Boolean(input.emailEnabled),
        emailRecipients: cleanRecipients,
        webhookEnabled: Boolean(input.webhookEnabled),
        webhookUrl: cleanWebhookUrl,
        webhookFormat: input.webhookFormat,
        includeLeadTimeEstimate: Boolean(input.includeLeadTimeEstimate),
        cooldownMinutes: cleanCooldown,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(ref, {
        autoAlertsEnabled: Boolean(input.autoAlertsEnabled),
        emailEnabled: Boolean(input.emailEnabled),
        emailRecipients: cleanRecipients,
        webhookEnabled: Boolean(input.webhookEnabled),
        webhookUrl: cleanWebhookUrl,
        webhookFormat: input.webhookFormat,
        includeLeadTimeEstimate: Boolean(input.includeLeadTimeEstimate),
        cooldownMinutes: cleanCooldown,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `notificationSettings/${uid}`);
  }
}

export async function recordReorderAlert(input: {
  ownerId: string;
  part: SparePartRecord;
  channel: AlertChannel;
  dispatchStatus: AlertDispatchStatus;
  targetSummary: string;
  responseDetail: string;
  triggerSource: AlertTriggerSource;
  shift: OperationalShift;
}): Promise<string> {
  const alertId = makeDocId('alt');
  const skuClean = sanitizeIdSegment(input.part.sku.toUpperCase(), BLUEPRINT_LIMITS.skuMaxLen);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'reorderAlerts', alertId), {
      ownerId: input.ownerId,
      partId: input.part.id,
      partSku: skuClean,
      partName: input.part.name.slice(0, BLUEPRINT_LIMITS.nameMaxLen),
      stockQty: Math.max(0, Math.round(input.part.stockQty)),
      minStock: Math.max(0, Math.round(input.part.minStock)),
      leadTimeDays: Math.max(0, Math.round(input.part.leadTimeDays)),
      channel: input.channel,
      dispatchStatus: input.dispatchStatus,
      targetSummary: input.targetSummary.slice(0, 200),
      responseDetail: input.responseDetail.slice(0, 300),
      triggerSource: input.triggerSource,
      shift: input.shift,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return alertId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `reorderAlerts/${alertId}`);
  }
}

export interface DispatchReorderOutcome {
  channel: AlertChannel;
  dispatchStatus: AlertDispatchStatus;
  responseDetail: string;
  targetSummary: string;
  emailFallbackRequired: boolean;
}

export async function dispatchReorderAlert(
  part: SparePartRecord,
  settings: NotificationSettingRecord,
  shift: OperationalShift,
  triggerSource: AlertTriggerSource,
  recentAlerts: ReorderAlertRecord[],
): Promise<DispatchReorderOutcome | null> {
  const user = auth.currentUser;
  if (!user) return null;

  // Respect cooldown for automatic triggers
  if (triggerSource !== 'manual_test' && settings.cooldownMinutes > 0) {
    const nowMs = Date.now();
    const cooldownMs = settings.cooldownMinutes * 60 * 1000;
    const recentForPart = recentAlerts.find((a) => {
      if (a.partId !== part.id) return false;
      const ts = a.createdAt as { toMillis?: () => number } | undefined;
      if (!ts || typeof ts.toMillis !== 'function') return false;
      return nowMs - ts.toMillis() < cooldownMs;
    });
    if (recentForPart) {
      return null;
    }
  }

  const useEmail = settings.emailEnabled && settings.emailRecipients.trim().length > 0;
  const useWebhook = settings.webhookEnabled && settings.webhookUrl.trim().length > 0;

  const channel: AlertChannel =
    useEmail && useWebhook
      ? 'email_and_webhook'
      : useEmail
        ? 'email'
        : useWebhook
          ? 'webhook'
          : 'in_app';

  const targetParts: string[] = [];
  if (useEmail) targetParts.push(`Correo: ${settings.emailRecipients.trim()}`);
  if (useWebhook) {
    try {
      const host = new URL(settings.webhookUrl.trim()).host;
      targetParts.push(`Webhook (${settings.webhookFormat}): ${host}`);
    } catch {
      targetParts.push(`Webhook (${settings.webhookFormat})`);
    }
  }
  const targetSummary =
    targetParts.length > 0
      ? targetParts.join(' | ').slice(0, 200)
      : 'Bitácora interna de planta';

  let dispatchStatus: AlertDispatchStatus = 'logged';
  let responseDetail = 'Punto de reorden mínimo detectado y registrado en bitácora MRO.';
  let emailFallbackRequired = false;

  if (useEmail || useWebhook) {
    try {
      const idToken = await user.getIdToken();
      const resp = await fetch('/api/alerts/reorder/dispatch', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          part: {
            sku: part.sku,
            name: part.name,
            category: part.category,
            location: part.location,
            stockQty: part.stockQty,
            minStock: part.minStock,
            leadTimeDays: part.leadTimeDays,
            unitCostUsd: part.unitCostUsd,
          },
          shift,
          triggerSource,
          config: {
            emailEnabled: useEmail,
            emailRecipients: settings.emailRecipients.trim(),
            webhookEnabled: useWebhook,
            webhookUrl: settings.webhookUrl.trim(),
            webhookFormat: settings.webhookFormat,
            includeLeadTimeEstimate: settings.includeLeadTimeEstimate,
          },
        }),
      });

      const body = (await resp.json()) as {
        overallStatus?: AlertDispatchStatus;
        summary?: string;
        emailFallbackRequired?: boolean;
        error?: string;
      };

      if (!resp.ok) {
        dispatchStatus = 'failed';
        responseDetail = body.error || `Error HTTP ${resp.status} al despachar alerta.`;
      } else {
        dispatchStatus = body.overallStatus ?? 'sent';
        responseDetail = body.summary || 'Alerta de reorden despachada.';
        emailFallbackRequired = Boolean(body.emailFallbackRequired);
      }
    } catch (err) {
      dispatchStatus = 'failed';
      responseDetail =
        err instanceof Error ? err.message : 'Error de red al despachar la notificación.';
    }
  }

  await recordReorderAlert({
    ownerId: user.uid,
    part,
    channel,
    dispatchStatus,
    targetSummary,
    responseDetail,
    triggerSource,
    shift,
  });

  return {
    channel,
    dispatchStatus,
    responseDetail,
    targetSummary,
    emailFallbackRequired,
  };
}

export interface CreatePmScheduleInput {
  ownerId: string;
  asset: AssetRecord;
  scheduledDate: string;
  shift: OperationalShift;
  estimatedHours: number;
  technicianName: string;
  technicianSpecialty: string;
  priority: PmSchedulePriority;
  utilizationPctAtSchedule: number;
  notes: string;
}

export async function createPmScheduleInFirestore(
  input: CreatePmScheduleInput,
): Promise<string> {
  const scheduleId = makeDocId('pms');
  const assetCode = sanitizeIdSegment(input.asset.code.toUpperCase(), BLUEPRINT_LIMITS.codeMaxLen);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'pmSchedules', scheduleId), {
      ownerId: input.ownerId,
      assetId: input.asset.id,
      assetCode,
      assetName: input.asset.name.trim().slice(0, BLUEPRINT_LIMITS.nameMaxLen),
      assetType: input.asset.assetType,
      scheduledDate: input.scheduledDate,
      shift: input.shift,
      estimatedHours: Math.min(72, Math.max(0.5, Number(input.estimatedHours) || 2)),
      technicianName: input.technicianName.trim().slice(0, 80),
      technicianSpecialty: input.technicianSpecialty.trim().slice(0, 80),
      priority: input.priority,
      status: 'programada' satisfies PmScheduleStatus,
      utilizationPctAtSchedule: Math.max(0, Math.round(input.utilizationPctAtSchedule * 10) / 10),
      notes: input.notes.trim().slice(0, 300),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return scheduleId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `pmSchedules/${scheduleId}`);
  }
}

export interface UpdatePmScheduleInput {
  scheduledDate?: string;
  shift?: OperationalShift;
  estimatedHours?: number;
  technicianName?: string;
  technicianSpecialty?: string;
  priority?: PmSchedulePriority;
  status?: PmScheduleStatus;
  notes?: string;
}

export async function updatePmScheduleInFirestore(
  existing: PmScheduleRecord,
  patch: UpdatePmScheduleInput,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'pmSchedules', existing.id), {
      scheduledDate: patch.scheduledDate ?? existing.scheduledDate,
      shift: patch.shift ?? existing.shift,
      estimatedHours:
        patch.estimatedHours !== undefined
          ? Math.min(72, Math.max(0.5, Number(patch.estimatedHours) || 2))
          : existing.estimatedHours,
      technicianName: (patch.technicianName ?? existing.technicianName).trim().slice(0, 80),
      technicianSpecialty: (patch.technicianSpecialty ?? existing.technicianSpecialty).trim().slice(0, 80),
      priority: patch.priority ?? existing.priority,
      status: patch.status ?? existing.status,
      notes: (patch.notes ?? existing.notes).trim().slice(0, 300),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pmSchedules/${existing.id}`);
  }
}

export async function deletePmScheduleFromFirestore(scheduleId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'pmSchedules', scheduleId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `pmSchedules/${scheduleId}`);
  }
}

export interface SavePlantSettingInput {
  warningThresholdPct: number;
  manufacturerProfile: string;
  thresholdNotes: string;
}

export async function savePlantSettings(
  uid: string,
  input: SavePlantSettingInput,
  existsInDb: boolean,
  relatedAssets: AssetRecord[],
): Promise<number> {
  const ref = doc(db, 'plantSettings', uid);
  const cleanPct = normalizeWarningThresholdPct(input.warningThresholdPct);
  const warningRatio = cleanPct / 100;
  const cleanProfile = (input.manufacturerProfile.trim() || 'Estándar Industrial ISO / General').slice(0, 80);
  const cleanNotes = input.thresholdNotes.trim().slice(0, 240);

  try {
    const batch = writeBatch(db);
    if (!existsInDb) {
      batch.set(ref, {
        ownerId: uid,
        warningThresholdPct: cleanPct,
        manufacturerProfile: cleanProfile,
        thresholdNotes: cleanNotes,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(ref, {
        warningThresholdPct: cleanPct,
        manufacturerProfile: cleanProfile,
        thresholdNotes: cleanNotes,
        updatedAt: serverTimestamp(),
      });
    }

    let updatedAssetsCount = 0;
    for (const rec of relatedAssets) {
      const domain = AssetFactory.fromRecord(rec);
      const nextStatus = domain.evaluateStatus(warningRatio);
      if (nextStatus !== rec.status) {
        batch.update(doc(db, 'assets', rec.id), {
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
        updatedAssetsCount++;
      }
    }

    await batch.commit();
    return updatedAssetsCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `plantSettings/${uid}`);
  }
}

