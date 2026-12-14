import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { collection, doc, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Boxes,
  CalendarClock,
  ClipboardList,
  Cpu,
  Factory,
  LogOut,
  Menu,
  OctagonAlert,
  Pause,
  Play,
  Plus,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { AiWearPredictionView } from './components/AiWearPredictionView';
import { AnalyticsView } from './components/AnalyticsView';
import { AssetDetailPanel } from './components/AssetDetailPanel';
import { CycleProgressMeter } from './components/CycleProgressMeter';
import { ExportAuditControls } from './components/ExportAuditControls';
import { IngestionSimulatorView } from './components/IngestionSimulatorView';
import { NewAssetModal, NewSparePartModal } from './components/Modals';
import { OopArchitectureView } from './components/OopArchitectureView';
import { PmPlanningView } from './components/PmPlanningView';
import { SparePartsView } from './components/SparePartsView';
import { StatusIndicator } from './components/StatusIndicator';
import { PlantAnalyticsEngine } from './domain/analytics';
import {
  AssetFactory,
  AssetRecord,
  AssetStatus,
  AssetType,
  CycleLogRecord,
  IngestionSource,
  MaintenanceOrderRecord,
  NotificationSettingRecord,
  OperationalShift,
  PmScheduleRecord,
  ReorderAlertRecord,
  SHIFT_OPERATORS,
  SHIFT_OPTIONS,
  SparePartRecord,
  SparePartsInventory,
  getDefaultOperatorForShift,
  getDefaultShiftForHour,
} from './domain/manufacturing';
import {
  OperationType,
  auth,
  db,
  handleFirestoreError,
  signInWithGoogle,
  signOutUser,
} from './firebase';
import {
  adjustSparePartStock,
  createAssetInFirestore,
  createPmScheduleInFirestore,
  createSparePartInFirestore,
  deleteAssetFromFirestore,
  deletePmScheduleFromFirestore,
  deleteSparePartFromFirestore,
  dispatchReorderAlert,
  executeMaintenanceReset,
  ingestCyclesForAsset,
  saveNotificationSettings,
  seedDemoPlant,
  updatePmScheduleInFirestore,
} from './services/plantFirestore';

type NavTab = 'monitor' | 'ingestion' | 'analytics' | 'prediction' | 'pm' | 'inventory' | 'oop';
type StatusFilter = 'all' | AssetStatus;
type TypeFilter = 'all' | AssetType;

const TAB_LABELS: Record<NavTab, string> = {
  monitor: 'Monitor de Equipos',
  ingestion: 'Ingesta y Simulador',
  analytics: 'Analítica y OEE',
  prediction: 'Predicción IA',
  pm: 'Planificación PM',
  inventory: 'Almacén de Refacciones',
  oop: 'Arquitectura POO',
};

function getTimestampMillis(ts: unknown): number {
  if (ts && typeof ts === 'object' && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [spareParts, setSpareParts] = useState<SparePartRecord[]>([]);
  const [cycleLogs, setCycleLogs] = useState<CycleLogRecord[]>([]);
  const [maintenanceOrders, setMaintenanceOrders] = useState<MaintenanceOrderRecord[]>([]);
  const [notificationSettings, setNotificationSettings] =
    useState<NotificationSettingRecord | null>(null);
  const [reorderAlerts, setReorderAlerts] = useState<ReorderAlertRecord[]>([]);
  const [pmSchedules, setPmSchedules] = useState<PmScheduleRecord[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [seeding, setSeeding] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>('monitor');
  const [activeShift, setActiveShift] = useState<OperationalShift>(() => getDefaultShiftForHour());
  const [activeOperator, setActiveOperator] = useState<string>(() =>
    getDefaultOperatorForShift(getDefaultShiftForHour()),
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');

  const [newAssetModalOpen, setNewAssetModalOpen] = useState(false);
  const [newPartModalOpen, setNewPartModalOpen] = useState(false);

  // Continuous live simulator state
  const [simRunning, setSimRunning] = useState(false);
  const [simAssetId, setSimAssetId] = useState<string>('ALL_ACTIVE');
  const [simCyclesPerTick, setSimCyclesPerTick] = useState<number>(200);
  const [simLastNotice, setSimLastNotice] = useState<string | null>(null);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setAssets([]);
        setSpareParts([]);
        setCycleLogs([]);
        setMaintenanceOrders([]);
        setNotificationSettings(null);
        setReorderAlerts([]);
        setPmSchedules([]);
        setSimRunning(false);
        setLoadingData(false);
      }
    });
    return unsub;
  }, []);

  // Firestore listeners gated on authReady && user?.uid
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid) return;
    setLoadingData(true);

    let loadedFlags = { assets: false, parts: false };
    const markLoaded = (key: 'assets' | 'parts') => {
      loadedFlags[key] = true;
      if (loadedFlags.assets && loadedFlags.parts) {
        setLoadingData(false);
      }
    };

    const assetsQuery = query(
      collection(db, 'assets'),
      where('ownerId', '==', uid),
      limit(50),
    );
    const unsubAssets = onSnapshot(
      assetsQuery,
      (snap) => {
        const list: AssetRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AssetRecord, 'id'>),
        }));
        list.sort((a, b) => a.code.localeCompare(b.code));
        setAssets(list);
        markLoaded('assets');
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'assets'),
    );

    const partsQuery = query(
      collection(db, 'spareParts'),
      where('ownerId', '==', uid),
      limit(60),
    );
    const unsubParts = onSnapshot(
      partsQuery,
      (snap) => {
        const list: SparePartRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SparePartRecord, 'id'>),
        }));
        list.sort((a, b) => a.sku.localeCompare(b.sku));
        setSpareParts(list);
        markLoaded('parts');
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'spareParts'),
    );

    const logsQuery = query(
      collection(db, 'cycleLogs'),
      where('ownerId', '==', uid),
      limit(40),
    );
    const unsubLogs = onSnapshot(
      logsQuery,
      (snap) => {
        const list: CycleLogRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<CycleLogRecord, 'id'>),
        }));
        list.sort((a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt));
        setCycleLogs(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'cycleLogs'),
    );

    const ordersQuery = query(
      collection(db, 'maintenanceOrders'),
      where('ownerId', '==', uid),
      limit(30),
    );
    const unsubOrders = onSnapshot(
      ordersQuery,
      (snap) => {
        const list: MaintenanceOrderRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<MaintenanceOrderRecord, 'id'>),
        }));
        list.sort((a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt));
        setMaintenanceOrders(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'maintenanceOrders'),
    );

    const unsubSettings = onSnapshot(
      doc(db, 'notificationSettings', uid),
      (snap) => {
        if (!snap.exists()) {
          setNotificationSettings(null);
          return;
        }
        setNotificationSettings({
          id: snap.id,
          ...(snap.data() as Omit<NotificationSettingRecord, 'id'>),
        });
      },
      (err) => handleFirestoreError(err, OperationType.GET, `notificationSettings/${uid}`),
    );

    const alertsQuery = query(
      collection(db, 'reorderAlerts'),
      where('ownerId', '==', uid),
      limit(30),
    );
    const unsubAlerts = onSnapshot(
      alertsQuery,
      (snap) => {
        const list: ReorderAlertRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ReorderAlertRecord, 'id'>),
        }));
        list.sort((a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt));
        setReorderAlerts(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'reorderAlerts'),
    );

    const pmQuery = query(
      collection(db, 'pmSchedules'),
      where('ownerId', '==', uid),
      limit(50),
    );
    const unsubPm = onSnapshot(
      pmQuery,
      (snap) => {
        const list: PmScheduleRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PmScheduleRecord, 'id'>),
        }));
        list.sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
        setPmSchedules(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'pmSchedules'),
    );

    return () => {
      unsubAssets();
      unsubParts();
      unsubLogs();
      unsubOrders();
      unsubSettings();
      unsubAlerts();
      unsubPm();
    };
  }, [authReady, uid]);

  const inventory = useMemo(() => new SparePartsInventory(spareParts), [spareParts]);

  // Keep selectedAssetId valid
  useEffect(() => {
    if (assets.length === 0) {
      setSelectedAssetId(null);
      return;
    }
    if (!selectedAssetId || !assets.some((a) => a.id === selectedAssetId)) {
      setSelectedAssetId(assets[0].id);
    }
  }, [assets, selectedAssetId]);

  const selectedAsset = useMemo(
    () => assets.find((a) => a.id === selectedAssetId) ?? null,
    [assets, selectedAssetId],
  );

  // Refs for simulator interval so we never write inside onSnapshot or recreate timers aggressively
  const simStateRef = useRef({
    assets,
    inventory,
    simAssetId,
    simCyclesPerTick,
    activeShift,
    activeOperator,
  });
  simStateRef.current = {
    assets,
    inventory,
    simAssetId,
    simCyclesPerTick,
    activeShift,
    activeOperator,
  };
  const simCursorRef = useRef(0);
  const simBusyRef = useRef(false);

  useEffect(() => {
    if (!simRunning || !uid) return;
    const timer = window.setInterval(async () => {
      if (simBusyRef.current) return;
      const {
        assets: curAssets,
        inventory: curInv,
        simAssetId: targetId,
        simCyclesPerTick: delta,
        activeShift: curShift,
        activeOperator: curOperator,
      } = simStateRef.current;

      const eligible =
        targetId === 'ALL_ACTIVE'
          ? curAssets.filter((a) => AssetFactory.fromRecord(a).evaluateStatus() !== 'critical')
          : curAssets.filter((a) => a.id === targetId && AssetFactory.fromRecord(a).evaluateStatus() !== 'critical');

      if (eligible.length === 0) {
        setSimRunning(false);
        setSimLastNotice('Simulador pausado: todos los equipos objetivo alcanzaron el 100% (paro por mantenimiento).');
        return;
      }

      const chosen = eligible[simCursorRef.current % eligible.length];
      simCursorRef.current += 1;
      simBusyRef.current = true;
      try {
        const outcome = await ingestCyclesForAsset(
          chosen,
          delta,
          curInv,
          'SIMULADOR',
          undefined,
          curShift,
          curOperator,
        );
        if (outcome.crossedCritical100) {
          setSimLastNotice(
            `${outcome.assetCode} alcanzó 100% (Rojo). ${outcome.partsCheck?.summaryText ?? ''}`,
          );
        } else if (outcome.crossedWarning80) {
          setSimLastNotice(
            `${outcome.assetCode} superó el 80% (Amarillo) con ${outcome.utilizationPct.toFixed(1)}%.`,
          );
        }
      } catch (err) {
        setSimRunning(false);
        setSimLastNotice(err instanceof Error ? err.message : 'Error en pulso de simulación.');
      } finally {
        simBusyRef.current = false;
      }
    }, 2500);

    return () => window.clearInterval(timer);
  }, [simRunning, uid]);

  // Derived KPI metrics
  const kpis = useMemo(() => {
    let machines = 0;
    let molds = 0;
    let warning = 0;
    let critical = 0;
    let blockedByStock = 0;

    for (const rec of assets) {
      if (rec.assetType === 'machine') machines++;
      else molds++;

      const domain = AssetFactory.fromRecord(rec);
      const st = domain.evaluateStatus();
      if (st === 'warning') warning++;
      if (st === 'critical') {
        critical++;
        const check = inventory.verifyRequirements(domain.requiredParts);
        if (!check.allSufficient) {
          blockedByStock++;
        }
      }
    }

    return {
      totalAssets: assets.length,
      machines,
      molds,
      warning,
      critical,
      blockedByStock,
    };
  }, [assets, inventory]);

  const weightedOee = useMemo(() => {
    const engine = new PlantAnalyticsEngine(assets, cycleLogs, maintenanceOrders, inventory);
    return engine.computeWeightedGlobalOee(activeShift);
  }, [assets, cycleLogs, maintenanceOrders, inventory, activeShift]);

  const filteredAssets = useMemo(() => {
    return assets.filter((rec) => {
      const domain = AssetFactory.fromRecord(rec);
      const st = domain.evaluateStatus();
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (typeFilter !== 'all' && rec.assetType !== typeFilter) return false;
      return true;
    });
  }, [assets, statusFilter, typeFilter]);

  const handleSignIn = async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'No se pudo iniciar sesión.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSeedDemo = async () => {
    if (!uid) return;
    setSeeding(true);
    try {
      await seedDemoPlant(uid);
    } finally {
      setSeeding(false);
    }
  };

  // Loading auth
  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm text-slate-500 font-medium">Conectando servicios de planta...</div>
      </div>
    );
  }

  // Unauthenticated gate
  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <header className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-8">
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            CicloMold MES
          </span>
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <span className="whitespace-nowrap shrink-0">Telemetría de Ciclos</span>
            <span className="whitespace-nowrap shrink-0">Reglas 80% / 100%</span>
            <span className="whitespace-nowrap shrink-0">Refacciones MRO</span>
            <span className="whitespace-nowrap shrink-0">Modelo POO</span>
          </nav>
          <button
            type="button"
            onClick={() => void handleSignIn()}
            disabled={signingIn}
            className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {signingIn ? 'Conectando...' : 'Conectar con Google'}
          </button>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-3xl w-full bg-white border border-slate-200 rounded-xl p-8 md:p-10">
            <p className="text-xs font-medium text-slate-500 mb-2">
              Control de Manufactura · Base de Datos Firestore en Tiempo Real
            </p>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-slate-900 mb-4 text-balance">
              Simulación e ingesta de ciclos de maquinaria y moldes con verificación de refacciones
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed mb-8">
              Inicia sesión para gestionar tu catálogo de máquinas y moldes, simular o ingestar lecturas de ciclos desde PLC, detectar alertas preventivas al 80% y validar disponibilidad real de refacciones en base de datos al alcanzar el 100%.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 py-6 border-y border-slate-100 mb-8">
              <div>
                <div className="flex items-center gap-2 text-amber-700 font-semibold text-sm mb-1">
                  <AlertTriangle className="w-4 h-4" />
                  <span>Umbral 80% Amarillo</span>
                </div>
                <p className="text-xs text-slate-600">
                  Cambia el estado del activo a preventivo al superar el 80% de su vida útil configurada.
                </p>
              </div>
              <div>
                <div className="flex items-center gap-2 text-red-700 font-semibold text-sm mb-1">
                  <OctagonAlert className="w-4 h-4" />
                  <span>Límite 100% Rojo</span>
                </div>
                <p className="text-xs text-slate-600">
                  Detiene operación y consulta Firestore para validar si existe stock del kit de refacciones.
                </p>
              </div>
              <div>
                <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm mb-1">
                  <Cpu className="w-4 h-4" />
                  <span>Dominio POO Estricto</span>
                </div>
                <p className="text-xs text-slate-600">
                  Jerarquía <span className="font-mono">IndustrialAsset</span> con subclases polimórficas para moldes y maquinaria.
                </p>
              </div>
            </div>

            {authError && (
              <p className="text-xs font-medium text-red-700 mb-4">{authError}</p>
            )}

            <button
              type="button"
              onClick={() => void handleSignIn()}
              disabled={signingIn}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              <span>{signingIn ? 'Iniciando sesión...' : 'Iniciar sesión con Google y Abrir Planta'}</span>
            </button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 bg-white border-r border-slate-200 shrink-0">
        <div className="h-16 px-5 flex items-center border-b border-slate-200">
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            CicloMold MES
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {(
            [
              { id: 'monitor', label: 'Monitor de Equipos', icon: Factory },
              { id: 'ingestion', label: 'Ingesta y Simulador', icon: Activity },
              { id: 'analytics', label: 'Analítica y OEE', icon: BarChart3 },
              { id: 'prediction', label: 'Predicción IA', icon: CalendarClock },
              { id: 'pm', label: 'Planificación PM', icon: ClipboardList },
              { id: 'inventory', label: 'Almacén Refacciones', icon: Boxes },
              { id: 'oop', label: 'Arquitectura POO', icon: Cpu },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <div className="text-xs">
            <div className="font-medium text-slate-900 truncate">
              {user.displayName || 'Ingeniero de Planta'}
            </div>
            <div className="text-slate-500 truncate">{user.email}</div>
          </div>
          <button
            type="button"
            onClick={() => void signOutUser()}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 bg-white h-full flex flex-col border-r border-slate-200 z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200">
              <span className="text-base font-bold text-slate-900">CicloMold MES</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-500"
                aria-label="Cerrar menú"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {(Object.keys(TAB_LABELS) as NavTab[]).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2 text-xs font-medium rounded-lg ${
                    activeTab === tab
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {TAB_LABELS[tab]}
                </button>
              ))}
            </nav>
            <div className="p-4 border-t border-slate-200">
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Cerrar sesión</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar with Operational Shift Selector */}
        <header className="min-h-16 bg-white border-b border-slate-200 px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 rounded-md"
              aria-label="Abrir navegación"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-400 hidden sm:inline">Planta</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-semibold text-slate-900 truncate">
                {TAB_LABELS[activeTab]}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 shrink-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-500 whitespace-nowrap hidden sm:inline">
                Turno:
              </span>
              <div
                className="inline-flex p-1 bg-slate-100 border border-slate-200 rounded-lg"
                role="group"
                aria-label="Selector de turno operativo"
              >
                {SHIFT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setActiveShift(opt.id);
                      setActiveOperator(getDefaultOperatorForShift(opt.id));
                    }}
                    title={`${opt.shortLabel} (${opt.window})`}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      activeShift === opt.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <label
                htmlFor="header-operator-select"
                className="text-xs font-medium text-slate-500 whitespace-nowrap hidden xl:inline"
              >
                Operador:
              </label>
              <select
                id="header-operator-select"
                value={activeOperator}
                onChange={(e) => setActiveOperator(e.target.value)}
                aria-label="Operador de turno activo"
                className="px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 whitespace-nowrap shrink-0"
              >
                {SHIFT_OPERATORS.map((op) => (
                  <option key={op.id} value={op.name}>
                    {op.name} ({op.defaultShift.slice(0, 3).toUpperCase()})
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => setNewAssetModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nuevo Equipo / Molde</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-[1440px] w-full mx-auto space-y-6">
          {/* KPI Strip */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
              <div className="p-5">
                <div className="text-xs text-slate-500 mb-1">Equipos y Moldes</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {kpis.totalAssets}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  {kpis.machines} máquinas · {kpis.molds} moldes
                </div>
              </div>

              <div className="p-5">
                <div className="text-xs text-slate-500 mb-1">Preventivo (≥80% Amarillo)</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-amber-700">
                  {kpis.warning}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  En ventana de programación PM
                </div>
              </div>

              <div className="p-5">
                <div className="text-xs text-slate-500 mb-1">Crítico (100% Rojo)</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-red-700">
                  {kpis.critical}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  Paro por límite alcanzado
                </div>
              </div>

              <div className="p-5">
                <div className="text-xs text-slate-500 mb-1">Paros sin Refacciones</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {kpis.blockedByStock}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  {spareParts.length} SKUs en catálogo MRO
                </div>
              </div>
            </div>

            {/* Weighted Global OEE & Per-Shift Availability / Performance / Quality Breakdown */}
            <div className="border-t border-slate-200 p-5 grid grid-cols-1 xl:grid-cols-12 gap-5 items-center bg-slate-50/40">
              <div className="xl:col-span-4 space-y-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500">
                    OEE Global Ponderado (Turnos Activos)
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 whitespace-nowrap">
                    {weightedOee.activeShiftsCount === 0
                      ? 'Sin turnos activos'
                      : `${weightedOee.activeShiftsCount} ${
                          weightedOee.activeShiftsCount === 1 ? 'turno' : 'turnos'
                        } (${weightedOee.activeShiftCodes.join(' · ')})`}
                  </span>
                </div>
                <div className="flex items-baseline gap-3">
                  <div
                    className={`text-2xl font-bold font-mono tabular-nums ${
                      assets.length === 0
                        ? 'text-slate-400'
                        : weightedOee.oee >= 85
                          ? 'text-emerald-700'
                          : weightedOee.oee >= 65
                            ? 'text-slate-900'
                            : 'text-red-700'
                    }`}
                  >
                    {weightedOee.oee.toFixed(1)}%
                  </div>
                  <div className="text-xs font-mono tabular-nums text-slate-700">
                    D {weightedOee.availability.toFixed(1)}% × R {weightedOee.performance.toFixed(1)}% × C{' '}
                    {weightedOee.quality.toFixed(1)}%
                  </div>
                </div>
                <div className="text-[11px] text-slate-500">
                  Ponderado por volumen de ciclos de los turnos con actividad registrada y el turno en curso.
                </div>
              </div>

              <div className="xl:col-span-8 grid grid-cols-1 md:grid-cols-3 gap-3">
                {weightedOee.shiftBreakdown.map((shiftItem) => (
                  <div
                    key={shiftItem.id}
                    className={`rounded-lg border p-3.5 transition-colors ${
                      shiftItem.isSelected
                        ? 'bg-white border-slate-900'
                        : shiftItem.isActive
                          ? 'bg-white border-slate-300'
                          : 'bg-slate-50 border-slate-200 opacity-80'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-mono font-bold text-slate-900">
                          {shiftItem.shortCode}
                        </span>
                        <span className="text-xs font-medium text-slate-700 truncate">
                          {shiftItem.label}
                        </span>
                      </div>
                      <span
                        className={`text-xs font-mono font-bold tabular-nums whitespace-nowrap ${
                          assets.length === 0
                            ? 'text-slate-400'
                            : shiftItem.oee >= 85
                              ? 'text-emerald-700'
                              : shiftItem.oee >= 65
                                ? 'text-slate-900'
                                : 'text-red-700'
                        }`}
                      >
                        OEE {shiftItem.oee.toFixed(1)}%
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-[11px] border-t border-slate-100 pt-2">
                      <div>
                        <div className="text-slate-500">Disp.</div>
                        <div className="font-mono font-semibold tabular-nums text-emerald-700">
                          {shiftItem.availability.toFixed(1)}%
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Rend.</div>
                        <div className="font-mono font-semibold tabular-nums text-sky-700">
                          {shiftItem.performance.toFixed(1)}%
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Cal.</div>
                        <div className="font-mono font-semibold tabular-nums text-slate-900">
                          {shiftItem.quality.toFixed(1)}%
                        </div>
                      </div>
                    </div>

                    <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 font-mono tabular-nums">
                      <span>{shiftItem.ingestedCycles.toLocaleString('es-MX')} ciclos</span>
                      <span className="font-sans">
                        {shiftItem.isSelected
                          ? 'Turno en curso'
                          : shiftItem.isActive
                            ? `${shiftItem.eventsCount} ev.`
                            : 'Sin actividad'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Export Plant Audit Bar */}
          {!loadingData && (assets.length > 0 || spareParts.length > 0) && (
            <ExportAuditControls
              userEmail={user.email ?? 'planta@ciclomold.local'}
              activeShift={activeShift}
              assets={assets}
              spareParts={spareParts}
              cycleLogs={cycleLogs}
              maintenanceOrders={maintenanceOrders}
              inventory={inventory}
            />
          )}

          {/* Live Simulator Notice */}
          {simLastNotice && (
            <div className="bg-white border border-slate-300 rounded-xl px-5 py-3 flex items-center justify-between gap-4 text-xs">
              <span className="font-medium text-slate-800">{simLastNotice}</span>
              <button
                type="button"
                onClick={() => setSimLastNotice(null)}
                className="text-slate-500 hover:text-slate-900 font-medium whitespace-nowrap shrink-0"
              >
                Ocultar
              </button>
            </div>
          )}

          {/* Loading or Empty Plant Seed Gate */}
          {loadingData ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 space-y-3">
              <div className="h-5 bg-slate-100 rounded w-56 animate-pulse" />
              <div className="h-4 bg-slate-100 rounded w-96 animate-pulse" />
              <div className="h-24 bg-slate-100 rounded w-full animate-pulse" />
            </div>
          ) : assets.length === 0 && spareParts.length === 0 && activeTab === 'monitor' ? (
            <section className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <h2 className="text-lg font-semibold text-slate-900 mb-2">
                Tu planta en Firestore está lista para inicializar
              </h2>
              <p className="text-sm text-slate-600 max-w-xl mx-auto mb-6">
                Carga una línea de manufactura de demostración con prensas inyectoras, moldes multicavidad y catálogo de refacciones (incluyendo casos en 84%, 96% y 100% con déficit de stock) o registra tus propios equipos.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  disabled={seeding}
                  onClick={() => void handleSeedDemo()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-50"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{seeding ? 'Cargando datos en Firestore...' : 'Inicializar Planta Demo'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setNewAssetModalOpen(true)}
                  className="px-4 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
                >
                  Registrar equipo manualmente
                </button>
              </div>
            </section>
          ) : (
            <>
              {activeTab === 'monitor' && (
                <div className="space-y-6">
                  {/* Workspace Filter & Quick Simulator Toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="inline-flex p-1 bg-slate-200/70 rounded-lg">
                        {(
                          [
                            { id: 'all', label: 'Todos' },
                            { id: 'nominal', label: 'Operativo' },
                            { id: 'warning', label: 'Preventivo ≥80%' },
                            { id: 'critical', label: 'Crítico 100%' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setStatusFilter(opt.id)}
                            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                              statusFilter === opt.id
                                ? 'bg-white text-slate-900 shadow-sm'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      <div className="inline-flex p-1 bg-slate-200/70 rounded-lg">
                        {(
                          [
                            { id: 'all', label: 'Maquinaria y Moldes' },
                            { id: 'machine', label: 'Maquinaria' },
                            { id: 'mold', label: 'Moldes' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setTypeFilter(opt.id)}
                            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                              typeFilter === opt.id
                                ? 'bg-white text-slate-900 shadow-sm'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={assets.length === 0}
                      onClick={() => setSimRunning((prev) => !prev)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
                        simRunning
                          ? 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
                          : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {simRunning ? (
                        <>
                          <Pause className="w-3.5 h-3.5" />
                          <span>Pausar Simulación (+{simCyclesPerTick}/2.5s)</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5" />
                          <span>Simular Ciclos en Vivo</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Two-column Monitor Split */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    {/* Left: Asset Selector List */}
                    <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
                      {filteredAssets.length === 0 ? (
                        <div className="p-8 text-center text-xs text-slate-500">
                          Ningún equipo coincide con el filtro seleccionado.
                        </div>
                      ) : (
                        filteredAssets.map((rec) => {
                          const domain = AssetFactory.fromRecord(rec);
                          const st = domain.evaluateStatus();
                          const isSelected = selectedAsset?.id === rec.id;
                          const check =
                            st === 'critical'
                              ? inventory.verifyRequirements(domain.requiredParts)
                              : null;

                          return (
                            <button
                              key={rec.id}
                              type="button"
                              onClick={() => setSelectedAssetId(rec.id)}
                              className={`w-full text-left p-5 transition-colors block ${
                                isSelected ? 'bg-slate-50' : 'bg-white hover:bg-slate-50/60'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-3 mb-2">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 text-xs text-slate-500 mb-0.5">
                                    <span className="font-mono font-semibold text-slate-800">
                                      {rec.code}
                                    </span>
                                    <span aria-hidden="true">·</span>
                                    <span className="truncate">{domain.getCategoryLabel()}</span>
                                  </div>
                                  <div className="text-sm font-semibold text-slate-900 truncate">
                                    {rec.name}
                                  </div>
                                </div>
                                <StatusIndicator status={st} compact />
                              </div>

                              <CycleProgressMeter
                                currentCycles={domain.currentCycles}
                                maxCycles={domain.maxCycles}
                                status={st}
                              />

                              {check && (
                                <div
                                  className={`mt-2 text-xs font-medium ${
                                    check.allSufficient ? 'text-emerald-700' : 'text-red-700'
                                  }`}
                                >
                                  {check.allSufficient
                                    ? 'BD Refacciones: Kit completo listo para PM'
                                    : `BD Refacciones: Faltan ${check.missingSkus.join(', ')}`}
                                </div>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>

                    {/* Right: Selected Asset Detail & Spare Parts Verification */}
                    <div className="lg:col-span-7">
                      {selectedAsset ? (
                        <AssetDetailPanel
                          assetRecord={selectedAsset}
                          spareParts={spareParts}
                          inventory={inventory}
                          openOrders={maintenanceOrders}
                          onIngestCycles={async (asset, delta, source, note) => {
                            await ingestCyclesForAsset(
                              asset,
                              delta,
                              inventory,
                              source,
                              note,
                              activeShift,
                              activeOperator,
                            );
                          }}
                          onExecuteMaintenance={async (asset, blockedOrderId) => {
                            const check = await executeMaintenanceReset(
                              asset,
                              inventory,
                              blockedOrderId,
                              activeShift,
                              activeOperator,
                            );
                            const autoEnabled = notificationSettings?.autoAlertsEnabled ?? true;
                            if (autoEnabled && uid) {
                              const effectiveSettings: NotificationSettingRecord = notificationSettings ?? {
                                id: uid,
                                ownerId: uid,
                                autoAlertsEnabled: true,
                                emailEnabled: false,
                                emailRecipients: user.email ?? '',
                                webhookEnabled: false,
                                webhookUrl: '',
                                webhookFormat: 'generic_json',
                                includeLeadTimeEstimate: true,
                                cooldownMinutes: 60,
                              };
                              for (const item of check.items) {
                                const partRec = spareParts.find((p) => p.id === item.partId);
                                if (!partRec) continue;
                                const nextStock = Math.max(0, partRec.stockQty - item.requiredQty);
                                if (nextStock <= partRec.minStock) {
                                  const outcome = await dispatchReorderAlert(
                                    { ...partRec, stockQty: nextStock },
                                    effectiveSettings,
                                    activeShift,
                                    'maintenance_consume',
                                    reorderAlerts,
                                  );
                                  if (outcome) {
                                    setSimLastNotice(
                                      `Alerta de reorden MRO (${partRec.sku}): ${outcome.responseDetail}`,
                                    );
                                  }
                                }
                              }
                            }
                          }}
                          onRestockPart={async (part, nextQty) => {
                            await adjustSparePartStock(part, nextQty, assets, inventory);
                            const autoEnabled = notificationSettings?.autoAlertsEnabled ?? true;
                            if (autoEnabled && uid && nextQty <= part.minStock && nextQty < part.stockQty) {
                              const effectiveSettings: NotificationSettingRecord = notificationSettings ?? {
                                id: uid,
                                ownerId: uid,
                                autoAlertsEnabled: true,
                                emailEnabled: false,
                                emailRecipients: user.email ?? '',
                                webhookEnabled: false,
                                webhookUrl: '',
                                webhookFormat: 'generic_json',
                                includeLeadTimeEstimate: true,
                                cooldownMinutes: 60,
                              };
                              const outcome = await dispatchReorderAlert(
                                { ...part, stockQty: nextQty },
                                effectiveSettings,
                                activeShift,
                                'stock_adjust',
                                reorderAlerts,
                              );
                              if (outcome) {
                                setSimLastNotice(
                                  `Alerta de reorden MRO (${part.sku}): ${outcome.responseDetail}`,
                                );
                              }
                            }
                          }}
                          onDeleteAsset={async (assetId) => {
                            await deleteAssetFromFirestore(assetId);
                          }}
                        />
                      ) : (
                        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
                          Selecciona un equipo o molde para inspeccionar su telemetría y refacciones.
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Maintenance Orders History */}
                  {maintenanceOrders.length > 0 && (
                    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                      <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Wrench className="w-4 h-4 text-slate-600" />
                          <h2 className="text-sm font-semibold text-slate-900">
                            Órdenes de Mantenimiento y Bloqueos por Refacciones
                          </h2>
                        </div>
                        <span className="text-xs font-mono tabular-nums text-slate-500">
                          {maintenanceOrders.length} registros
                        </span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                              <th className="py-2.5 px-4">Activo</th>
                              <th className="py-2.5 px-4 text-right">Ciclos al Paro</th>
                              <th className="py-2.5 px-4 text-right">Uso %</th>
                              <th className="py-2.5 px-4">Estado Orden</th>
                              <th className="py-2.5 px-4">Diagnóstico de Refacciones</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-xs">
                            {maintenanceOrders.map((ord) => (
                              <tr key={ord.id}>
                                <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                                  {ord.assetCode} — <span className="font-sans font-normal text-slate-700">{ord.assetName}</span>
                                </td>
                                <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">
                                  {ord.cyclesAtService.toLocaleString('es-MX')}
                                </td>
                                <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">
                                  {ord.triggerUtilizationPct.toFixed(1)}%
                                </td>
                                <td className="py-2.5 px-4 whitespace-nowrap">
                                  {ord.status === 'completed' ? (
                                    <span className="font-medium text-emerald-700">Completada</span>
                                  ) : (
                                    <span className="font-semibold text-red-700">Bloqueada por Stock</span>
                                  )}
                                </td>
                                <td className="py-2.5 px-4 text-slate-600">{ord.partsSummary}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}
                </div>
              )}

              {activeTab === 'ingestion' && (
                <IngestionSimulatorView
                  activeShift={activeShift}
                  activeOperator={activeOperator}
                  assets={assets}
                  cycleLogs={cycleLogs}
                  inventory={inventory}
                  simRunning={simRunning}
                  simAssetId={simAssetId}
                  simCyclesPerTick={simCyclesPerTick}
                  onToggleSim={() => setSimRunning((prev) => !prev)}
                  onChangeSimAsset={setSimAssetId}
                  onChangeSimCycles={setSimCyclesPerTick}
                  onIngestCycles={async (asset, delta, source, note) => {
                    await ingestCyclesForAsset(
                      asset,
                      delta,
                      inventory,
                      source,
                      note,
                      activeShift,
                      activeOperator,
                    );
                  }}
                />
              )}

              {activeTab === 'analytics' && (
                <AnalyticsView
                  activeShift={activeShift}
                  assets={assets}
                  cycleLogs={cycleLogs}
                  maintenanceOrders={maintenanceOrders}
                  inventory={inventory}
                />
              )}

              {activeTab === 'prediction' && (
                <AiWearPredictionView
                  activeShift={activeShift}
                  assets={assets}
                  cycleLogs={cycleLogs}
                  inventory={inventory}
                />
              )}

              {activeTab === 'pm' && (
                <PmPlanningView
                  ownerId={user.uid}
                  activeShift={activeShift}
                  assets={assets}
                  inventory={inventory}
                  pmSchedules={pmSchedules}
                  onCreateSchedule={async (input) => {
                    await createPmScheduleInFirestore(input);
                  }}
                  onUpdateSchedule={async (existing, patch) => {
                    await updatePmScheduleInFirestore(existing, patch);
                  }}
                  onDeleteSchedule={async (scheduleId) => {
                    await deletePmScheduleFromFirestore(scheduleId);
                  }}
                  onCompleteWithOverhaul={async (schedule, asset) => {
                    const openBlocked = maintenanceOrders.find(
                      (o) => o.assetId === asset.id && o.status === 'blocked_stock',
                    );
                    await executeMaintenanceReset(
                      asset,
                      inventory,
                      openBlocked?.id,
                      activeShift,
                      activeOperator,
                    );
                    await updatePmScheduleInFirestore(schedule, { status: 'completada' });
                    setSimLastNotice(
                      `PM completado para ${asset.code} por ${schedule.technicianName}: contador reiniciado a 0 ciclos.`,
                    );
                  }}
                />
              )}

              {activeTab === 'inventory' && (
                <SparePartsView
                  userEmail={user.email ?? ''}
                  activeShift={activeShift}
                  spareParts={spareParts}
                  assets={assets}
                  notificationSettings={notificationSettings}
                  reorderAlerts={reorderAlerts}
                  onAdjustStock={async (part, nextQty) => {
                    await adjustSparePartStock(part, nextQty, assets, inventory);
                    const autoEnabled = notificationSettings?.autoAlertsEnabled ?? true;
                    if (autoEnabled && uid && nextQty <= part.minStock && nextQty < part.stockQty) {
                      const effectiveSettings: NotificationSettingRecord = notificationSettings ?? {
                        id: uid,
                        ownerId: uid,
                        autoAlertsEnabled: true,
                        emailEnabled: false,
                        emailRecipients: user.email ?? '',
                        webhookEnabled: false,
                        webhookUrl: '',
                        webhookFormat: 'generic_json',
                        includeLeadTimeEstimate: true,
                        cooldownMinutes: 60,
                      };
                      const outcome = await dispatchReorderAlert(
                        { ...part, stockQty: nextQty },
                        effectiveSettings,
                        activeShift,
                        'stock_adjust',
                        reorderAlerts,
                      );
                      if (outcome) {
                        setSimLastNotice(
                          `Alerta de reorden MRO (${part.sku}): ${outcome.responseDetail}`,
                        );
                      }
                    }
                  }}
                  onDeletePart={async (partId) => {
                    await deleteSparePartFromFirestore(partId);
                  }}
                  onOpenNewPartModal={() => setNewPartModalOpen(true)}
                  onSaveNotificationSettings={async (input) => {
                    if (!uid) return;
                    await saveNotificationSettings(uid, input, notificationSettings !== null);
                  }}
                  onDispatchReorderAlert={async (part) => {
                    if (!uid) return null;
                    const effectiveSettings: NotificationSettingRecord = notificationSettings ?? {
                      id: uid,
                      ownerId: uid,
                      autoAlertsEnabled: true,
                      emailEnabled: true,
                      emailRecipients: user.email ?? '',
                      webhookEnabled: false,
                      webhookUrl: '',
                      webhookFormat: 'generic_json',
                      includeLeadTimeEstimate: true,
                      cooldownMinutes: 60,
                    };
                    return dispatchReorderAlert(
                      part,
                      effectiveSettings,
                      activeShift,
                      'manual_test',
                      reorderAlerts,
                    );
                  }}
                />
              )}

              {activeTab === 'oop' && (
                <OopArchitectureView assets={assets} inventory={inventory} />
              )}
            </>
          )}
        </main>
      </div>

      {/* Modals */}
      <NewAssetModal
        isOpen={newAssetModalOpen}
        spareParts={spareParts}
        onClose={() => setNewAssetModalOpen(false)}
        onSubmit={async (form) => {
          await createAssetInFirestore(
            {
              ownerId: user.uid,
              ...form,
            },
            inventory,
          );
        }}
      />

      <NewSparePartModal
        isOpen={newPartModalOpen}
        onClose={() => setNewPartModalOpen(false)}
        onSubmit={async (form) => {
          await createSparePartInFirestore({
            ownerId: user.uid,
            ...form,
          });
        }}
      />
    </div>
  );
}
