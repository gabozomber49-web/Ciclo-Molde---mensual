import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AssetRecord,
  AssetType,
  CycleLogRecord,
  MaintenanceOrderRecord,
  OperationalShift,
  SparePartsInventory,
  formatShiftLabel,
} from '../domain/manufacturing';
import { PlantAnalyticsEngine } from '../domain/analytics';
import { StatusIndicator } from './StatusIndicator';

interface AnalyticsViewProps {
  activeShift: OperationalShift;
  assets: AssetRecord[];
  cycleLogs: CycleLogRecord[];
  maintenanceOrders: MaintenanceOrderRecord[];
  inventory: SparePartsInventory;
}

const SERIES_PALETTE = ['#0F172A', '#0284C7', '#D97706', '#DC2626', '#16A34A', '#64748B'];

const SLICE_SWATCH_CLASS: Record<string, string> = {
  productive: 'bg-emerald-600',
  critical_stop: 'bg-red-600',
  stock_wait: 'bg-red-800',
  speed_setup: 'bg-amber-600',
  quality_loss: 'bg-sky-600',
};

export function AnalyticsView({
  activeShift,
  assets,
  cycleLogs,
  maintenanceOrders,
  inventory,
}: AnalyticsViewProps) {
  const [typeFilter, setTypeFilter] = useState<'all' | AssetType>('all');

  const engine = useMemo(
    () => new PlantAnalyticsEngine(assets, cycleLogs, maintenanceOrders, inventory),
    [assets, cycleLogs, maintenanceOrders, inventory],
  );

  const liveOee = useMemo(() => engine.computeLiveOee(), [engine]);
  const shiftOee = useMemo(() => engine.computeShiftOee(activeShift), [engine, activeShift]);
  const oeeHistory = useMemo(() => engine.buildOeeHistory(), [engine]);
  const shiftData = useMemo(() => engine.buildShiftPerformance(typeFilter), [engine, typeFilter]);
  const wearSnapshots = useMemo(() => engine.buildWearSnapshots(typeFilter), [engine, typeFilter]);
  const wearTrajectory = useMemo(() => engine.buildWearTrajectory(typeFilter), [engine, typeFilter]);
  const oeeDistribution = useMemo(
    () => engine.buildOeeAndDowntimeDistribution(activeShift, typeFilter),
    [engine, activeShift, typeFilter],
  );
  const operatorPerformance = useMemo(
    () => engine.buildOperatorPerformance(typeFilter),
    [engine, typeFilter],
  );

  const totalIngestedInShifts = shiftData.reduce((acc, s) => acc + s.totalCycles, 0);

  if (assets.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
        <h2 className="text-base font-semibold text-slate-900 mb-1">
          Sin datos de planta para graficar
        </h2>
        <p className="text-xs text-slate-500">
          Registra maquinaria o moldes (o carga la planta demo) para visualizar OEE, ciclos por turno y tendencias de desgaste.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Filter Toolbar & Live OEE Breakdown */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Analítica Operativa: OEE, Turnos y Desgaste
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Turno activo: <span className="font-semibold text-slate-800">{formatShiftLabel(activeShift)}</span> ·{' '}
            {shiftOee.ingestedCycles.toLocaleString('es-MX')} ciclos en {shiftOee.eventsCount} eventos.
          </p>
        </div>

        <div className="inline-flex p-1 bg-slate-200/70 rounded-lg">
          {(
            [
              { id: 'all', label: 'Maquinaria y Moldes' },
              { id: 'machine', label: 'Solo Maquinaria' },
              { id: 'mold', label: 'Solo Moldes' },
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

      {/* Live OEE Factor Strip */}
      <section className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-5">
          <div className="text-xs text-slate-500 mb-1">OEE · {formatShiftLabel(activeShift).split(' (')[0]}</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {shiftOee.oee.toFixed(1)}%
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Global planta: {liveOee.oee.toFixed(1)}%
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500 mb-1">Disponibilidad (Turno)</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {shiftOee.availability.toFixed(1)}%
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Impactada por paros 100% y faltantes
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500 mb-1">Rendimiento (Turno)</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {shiftOee.performance.toFixed(1)}%
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {shiftOee.ingestedCycles.toLocaleString('es-MX')} ciclos registrados
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500 mb-1">Calidad Estimada</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {shiftOee.quality.toFixed(1)}%
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Sensibilidad por desgaste &gt;80%
          </div>
        </div>
      </section>

      {/* Row 1: Historical OEE + Cycles per Shift */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Chart 1: OEE Histórico */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-baseline justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                OEE Histórico y Factores (7 días)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Evolución diaria de OEE, Disponibilidad, Rendimiento y Calidad hasta el estado actual.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
              Meta 85.0%
            </span>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={oeeHistory} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="oeeFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0F172A" stopOpacity={0.14} />
                    <stop offset="95%" stopColor="#0F172A" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="period"
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `${v}%`}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#E2E8F0',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                  formatter={(value, name) => [
                    `${Number(value ?? 0).toFixed(1)}%`,
                    String(name ?? ''),
                  ]}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <ReferenceLine
                  y={85}
                  stroke="#16A34A"
                  strokeDasharray="4 4"
                  label={{ value: 'Meta 85%', position: 'insideTopRight', fill: '#16A34A', fontSize: 10 }}
                />
                <Area
                  type="monotone"
                  dataKey="oee"
                  name="OEE %"
                  stroke="#0F172A"
                  strokeWidth={2.5}
                  fill="url(#oeeFill)"
                />
                <Line
                  type="monotone"
                  dataKey="availability"
                  name="Disponibilidad"
                  stroke="#16A34A"
                  strokeWidth={1.75}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="performance"
                  name="Rendimiento"
                  stroke="#0284C7"
                  strokeWidth={1.75}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="quality"
                  name="Calidad"
                  stroke="#D97706"
                  strokeWidth={1.5}
                  strokeDasharray="3 3"
                  dot={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Chart 2: Rendimiento de Ciclos por Turno */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-baseline justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Rendimiento de Ciclos por Turno (8h)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Ciclos ingestados reales por maquinaria y moldes frente a la meta nominal por turno.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-600 whitespace-nowrap">
              {totalIngestedInShifts.toLocaleString('es-MX')} ciclos reg.
            </span>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={shiftData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="shift"
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => Number(v).toLocaleString('es-MX')}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#E2E8F0',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                  formatter={(value, name) => [
                    `${Number(value ?? 0).toLocaleString('es-MX')} ciclos`,
                    String(name ?? ''),
                  ]}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <Bar
                  dataKey="machineCycles"
                  name="Maquinaria (ingestado)"
                  stackId="real"
                  fill="#0F172A"
                  radius={[0, 0, 0, 0]}
                />
                <Bar
                  dataKey="moldCycles"
                  name="Moldes (ingestado)"
                  stackId="real"
                  fill="#0284C7"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="targetCycles"
                  name="Capacidad Nominal (8h)"
                  fill="#CBD5E1"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Row 2: OEE & Downtime Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Donut: Plant-wide OEE vs Downtime Distribution */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-baseline justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Distribución de OEE y Tiempos Muertos
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Reparto porcentual del tiempo programado ({oeeDistribution.totalScheduledHours.toFixed(0)} h / turno) en el turno activo.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-red-700 font-medium whitespace-nowrap">
              -{oeeDistribution.totalDowntimeHours.toFixed(1)} h muertas
            </span>
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={oeeDistribution.slices}
                  dataKey="percentage"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={56}
                  outerRadius={86}
                  paddingAngle={2}
                >
                  {oeeDistribution.slices.map((slice) => (
                    <Cell key={slice.id} fill={slice.color} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#E2E8F0',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                  formatter={(value, name) => [
                    `${Number(value ?? 0).toFixed(1)}%`,
                    String(name ?? ''),
                  ]}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-3 pt-3 border-t border-slate-100 space-y-2">
            {oeeDistribution.slices.map((slice) => (
              <div key={slice.id} className="flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-2.5 h-2.5 rounded-sm shrink-0 ${SLICE_SWATCH_CLASS[slice.id] ?? 'bg-slate-400'}`}
                  />
                  <span className="text-slate-700 truncate">{slice.name}</span>
                </div>
                <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
                  <span className="text-slate-500">{slice.hoursPerShift.toFixed(1)} h</span>
                  <span className="font-semibold text-slate-900 w-12 text-right">
                    {slice.percentage.toFixed(1)}%
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Stacked Bar: Per-Asset Productive OEE vs Downtime Hours */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-baseline justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Tiempo Productivo (OEE) vs Tiempos Muertos por Activo (8h / turno)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Desglose en horas de operación efectiva frente a paros al 100%, espera de refacciones y pérdidas de velocidad o calidad.
              </p>
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={oeeDistribution.byAsset}
                margin={{ top: 10, right: 12, left: -12, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="code"
                  tick={{ fontSize: 11, fill: '#0F172A', fontWeight: 600 }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 8]}
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `${v}h`}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#E2E8F0',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                  formatter={(value, name) => [
                    `${Number(value ?? 0).toFixed(2)} h`,
                    String(name ?? ''),
                  ]}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <Bar
                  dataKey="productiveHours"
                  name="OEE Productivo Neto"
                  stackId="shift"
                  fill="#16A34A"
                />
                <Bar
                  dataKey="criticalStopHours"
                  name="Paro 100% (PM)"
                  stackId="shift"
                  fill="#DC2626"
                />
                <Bar
                  dataKey="stockWaitHours"
                  name="Espera Refacciones"
                  stackId="shift"
                  fill="#991B1B"
                />
                <Bar
                  dataKey="speedAndSetupLossHours"
                  name="Microparos / Velocidad"
                  stackId="shift"
                  fill="#D97706"
                />
                <Bar
                  dataKey="qualityLossHours"
                  name="Pérdida Calidad"
                  stackId="shift"
                  fill="#0284C7"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Row 3: Wear Trends (Trajectory + Current Utilization Comparison) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Chart 3: Tendencia de Desgaste hacia 80% y 100% */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-baseline justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Tendencia de Desgaste y Cruce de Umbrales (80% / 100%)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {cycleLogs.length >= 2
                  ? 'Evolución real registrada en bitácora de ingestas hacia los límites de mantenimiento.'
                  : 'Proyección de desgaste acumulado para los próximos 4 turnos según el tiempo de ciclo.'}
              </p>
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={wearTrajectory.points} margin={{ top: 10, right: 16, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="step"
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 115]}
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `${v}%`}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#E2E8F0',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                  formatter={(value, name) => [
                    `${Number(value ?? 0).toFixed(1)}%`,
                    String(name ?? ''),
                  ]}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <ReferenceLine
                  y={80}
                  stroke="#D97706"
                  strokeDasharray="4 4"
                  label={{ value: '80% Amarillo', position: 'insideTopLeft', fill: '#B45309', fontSize: 10 }}
                />
                <ReferenceLine
                  y={100}
                  stroke="#DC2626"
                  strokeDasharray="4 4"
                  label={{ value: '100% Rojo', position: 'insideTopLeft', fill: '#B91C1C', fontSize: 10 }}
                />
                {wearTrajectory.assetCodes.map((code, idx) => (
                  <Line
                    key={code}
                    type="monotone"
                    dataKey={code}
                    name={code}
                    stroke={SERIES_PALETTE[idx % SERIES_PALETTE.length]}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                    activeDot={{ r: 5 }}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Chart 4: Nivel de Desgaste Actual por Activo */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-slate-900">
              Desgaste Actual por Equipo y Molde
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Color semántico por umbral: verde (&lt;80%), amarillo (≥80%), rojo (100%).
            </p>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={wearSnapshots}
                layout="vertical"
                margin={{ top: 5, right: 20, left: 10, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                <XAxis
                  type="number"
                  domain={[0, 110]}
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  tickFormatter={(v) => `${v}%`}
                />
                <YAxis
                  type="category"
                  dataKey="code"
                  width={76}
                  tick={{ fontSize: 11, fill: '#0F172A', fontWeight: 600 }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#E2E8F0',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                  formatter={(value) => [
                    `${Number(value ?? 0).toFixed(1)}% uso`,
                    'Desgaste',
                  ]}
                />
                <ReferenceLine x={80} stroke="#D97706" strokeDasharray="3 3" />
                <ReferenceLine x={100} stroke="#DC2626" strokeDasharray="3 3" />
                <Bar dataKey="utilizationPct" name="Desgaste %" radius={[0, 4, 4, 0]}>
                  {wearSnapshots.map((entry) => (
                    <Cell
                      key={entry.id}
                      fill={
                        entry.status === 'critical'
                          ? '#DC2626'
                          : entry.status === 'warning'
                            ? '#D97706'
                            : '#16A34A'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Wear Forecast Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">
            Pronóstico de Desgaste y Horas Restantes al Límite 100%
          </h3>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {wearSnapshots.length} activos analizados
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Código</th>
                <th className="py-2.5 px-4">Equipo / Molde</th>
                <th className="py-2.5 px-4">Estado</th>
                <th className="py-2.5 px-4 text-right">Desgaste %</th>
                <th className="py-2.5 px-4 text-right">Ciclos para 80%</th>
                <th className="py-2.5 px-4 text-right">Ciclos para 100%</th>
                <th className="py-2.5 px-4 text-right">Vida Restante Est.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {wearSnapshots.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50/60">
                  <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                    {item.code}
                  </td>
                  <td className="py-2.5 px-4">
                    <div className="font-medium text-slate-900">{item.name}</div>
                    <div className="text-slate-500">{item.categoryLabel}</div>
                  </td>
                  <td className="py-2.5 px-4 whitespace-nowrap">
                    <StatusIndicator status={item.status} compact />
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                    {item.utilizationPct.toFixed(1)}%
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                    {item.cyclesToWarning80 === 0
                      ? 'Alcanzado'
                      : item.cyclesToWarning80.toLocaleString('es-MX')}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                    {item.cyclesToCritical100 === 0
                      ? '0 (Paro)'
                      : item.cyclesToCritical100.toLocaleString('es-MX')}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                    {item.estimatedHoursTo100 === 0 ? '0.0 h' : `${item.estimatedHoursTo100.toFixed(1)} h`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Operator Shift Performance linked to Firestore cycleLogs */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Rendimiento Individual por Operador de Turno
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Productividad acumulada, activos operados e incidencias de umbral vinculadas directamente a la bitácora de ciclos en Firestore.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
            {operatorPerformance.length}{' '}
            {operatorPerformance.length === 1 ? 'operador registrado' : 'operadores registrados'}
          </span>
        </div>

        {operatorPerformance.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Aún no hay registros de ciclos en Firestore para calcular el rendimiento por operador. Usa el simulador o ingesta lecturas desde un turno activo.
          </div>
        ) : (
          <div className="p-6 space-y-6">
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={operatorPerformance}
                  margin={{ top: 10, right: 16, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="operatorName"
                    tick={{ fontSize: 11, fill: '#0F172A' }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => Number(v).toLocaleString('es-MX')}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#E2E8F0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                    formatter={(value, name) => [
                      `${Number(value ?? 0).toLocaleString('es-MX')} ciclos`,
                      String(name ?? ''),
                    ]}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  <Bar
                    dataKey="machineCycles"
                    name="Ciclos Maquinaria"
                    stackId="operator"
                    fill="#0F172A"
                    radius={[0, 0, 0, 0]}
                  />
                  <Bar
                    dataKey="moldCycles"
                    name="Ciclos Moldes"
                    stackId="operator"
                    fill="#0284C7"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="border border-slate-200 rounded-lg overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-4">Operador</th>
                    <th className="py-2.5 px-4">Turno Principal</th>
                    <th className="py-2.5 px-4 text-right">Activos</th>
                    <th className="py-2.5 px-4 text-right">Eventos</th>
                    <th className="py-2.5 px-4 text-right">Prom./Evento</th>
                    <th className="py-2.5 px-4 text-right">Alertas ≥80% / 100%</th>
                    <th className="py-2.5 px-4 text-right">Ciclos Totales</th>
                    <th className="py-2.5 px-4 text-right">Eficiencia Est.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {operatorPerformance.map((row) => (
                    <tr key={row.operatorName} className="hover:bg-slate-50/60">
                      <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                        {row.operatorName}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                        {formatShiftLabel(row.primaryShift).split(' (')[0]}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                        {row.uniqueAssetsCount}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                        {row.eventsCount}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                        {row.avgCyclesPerEvent.toLocaleString('es-MX')}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        <span className="text-amber-700 font-medium">{row.warningHits}</span>
                        <span className="text-slate-400 mx-1">/</span>
                        <span className={row.criticalHits > 0 ? 'text-red-700 font-semibold' : 'text-slate-600'}>
                          {row.criticalHits}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {row.totalCycles.toLocaleString('es-MX')}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                        <span
                          className={
                            row.efficiencyPct >= 90
                              ? 'text-emerald-700'
                              : row.efficiencyPct >= 80
                                ? 'text-slate-900'
                                : 'text-amber-700'
                          }
                        >
                          {row.efficiencyPct.toFixed(1)}%
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
