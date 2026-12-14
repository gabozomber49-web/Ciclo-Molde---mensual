import { AlertTriangle, CheckCircle2, OctagonAlert } from 'lucide-react';
import {
  AssetStatus,
  DEFAULT_WARNING_THRESHOLD_PCT,
  formatStatusLabel,
} from '../domain/manufacturing';

interface StatusIndicatorProps {
  status: AssetStatus;
  compact?: boolean;
  warningThresholdPct?: number;
}

export function StatusIndicator({
  status,
  compact = false,
  warningThresholdPct = DEFAULT_WARNING_THRESHOLD_PCT,
}: StatusIndicatorProps) {
  if (status === 'critical') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 whitespace-nowrap shrink-0">
        <OctagonAlert className="w-4 h-4 text-red-600 shrink-0" />
        <span>{compact ? 'Crítico' : formatStatusLabel(status, warningThresholdPct)}</span>
      </span>
    );
  }
  if (status === 'warning') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap shrink-0">
        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
        <span>{compact ? 'Preventivo' : formatStatusLabel(status, warningThresholdPct)}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 whitespace-nowrap shrink-0">
      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
      <span>{formatStatusLabel(status, warningThresholdPct)}</span>
    </span>
  );
}
