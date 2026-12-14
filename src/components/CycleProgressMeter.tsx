import {
  AssetStatus,
  DEFAULT_WARNING_THRESHOLD_PCT,
  normalizeWarningThresholdPct,
} from '../domain/manufacturing';

interface CycleProgressMeterProps {
  currentCycles: number;
  maxCycles: number;
  status: AssetStatus;
  showLabels?: boolean;
  warningThresholdPct?: number;
}

export function CycleProgressMeter({
  currentCycles,
  maxCycles,
  status,
  showLabels = true,
  warningThresholdPct = DEFAULT_WARNING_THRESHOLD_PCT,
}: CycleProgressMeterProps) {
  const normalizedThreshold = normalizeWarningThresholdPct(warningThresholdPct);
  const pct = maxCycles > 0 ? (currentCycles / maxCycles) * 100 : 0;
  const clampedWidth = Math.min(100, Math.max(0, pct));

  const barColor =
    status === 'critical'
      ? 'bg-red-600'
      : status === 'warning'
        ? 'bg-amber-500'
        : 'bg-emerald-600';

  const textColor =
    status === 'critical'
      ? 'text-red-700'
      : status === 'warning'
        ? 'text-amber-700'
        : 'text-slate-900';

  return (
    <div className="w-full">
      {showLabels && (
        <div className="flex items-baseline justify-between gap-4 mb-1.5">
          <div className="font-mono tabular-nums text-xs text-slate-600">
            <span className="font-semibold text-slate-900">
              {currentCycles.toLocaleString('es-MX')}
            </span>
            <span className="text-slate-400"> / </span>
            <span>{maxCycles.toLocaleString('es-MX')} ciclos</span>
          </div>
          <span className={`font-mono tabular-nums text-xs font-semibold ${textColor}`}>
            {pct.toFixed(1)}%
          </span>
        </div>
      )}
      <div className="relative h-2.5 w-full bg-slate-100 rounded-sm overflow-hidden border border-slate-200/80">
        <div
          className={`h-full transition-all duration-200 ${barColor}`}
          style={{ width: `${clampedWidth}%` }}
        />
        <div
          className="absolute top-0 bottom-0 w-px bg-amber-700/70"
          style={{ left: `${normalizedThreshold}%` }}
          title={`Umbral preventivo ${normalizedThreshold}%`}
        />
      </div>
    </div>
  );
}
