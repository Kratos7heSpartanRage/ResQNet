export type PillTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info';

const TONE_CLASSES: Record<PillTone, string> = {
  neutral: 'bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)] border-[var(--color-border)]',
  primary: 'bg-[var(--color-primary)]/10 text-[var(--color-primary)] border-[var(--color-primary)]/30',
  success: 'bg-[var(--color-success-soft)] text-[var(--color-success)] border-[var(--color-success)]/30',
  warning: 'bg-[var(--color-warning-soft)] text-[var(--color-warning)] border-[var(--color-warning)]/30',
  danger: 'bg-[var(--color-sos-soft)] text-[var(--color-sos)] border-[var(--color-sos)]/30',
  info: 'bg-[var(--color-info-soft)] text-[var(--color-info)] border-[var(--color-info)]/30',
};

export function toneForStatus(status: string): PillTone {
  switch (status) {
    case 'CRITICAL':
    case 'SUSPENDED':
    case 'FAILED':
    case 'UNDERSTAFFED':
      return 'danger';
    case 'HIGH':
    case 'ALERTING':
    case 'ON_BREAK':
    case 'MAINTENANCE':
    case 'PENDING':
      return 'warning';
    case 'AVAILABLE':
    case 'VERIFIED':
    case 'RESOLVED':
    case 'UPLOADED':
    case 'READY':
      return 'success';
    case 'DISPATCHED':
    case 'EN_ROUTE':
    case 'EN_ROUTE_TO_SCENE':
    case 'ARRIVED_ON_SCENE':
    case 'ON_SCENE':
    case 'TRANSPORTING':
      return 'info';
    default:
      return 'neutral';
  }
}

export function StatusPill({
  label,
  tone,
  className = '',
}: {
  label: string;
  tone?: PillTone;
  className?: string;
}) {
  const resolvedTone = tone ?? toneForStatus(label);
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-[var(--radius-pill)] border px-2.5 py-0.5 text-xs font-semibold tracking-wide ${TONE_CLASSES[resolvedTone]} ${className}`}
    >
      {label.replace(/_/g, ' ')}
    </span>
  );
}
