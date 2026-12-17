import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from 'lucide-react';

export type AlertVariant = 'info' | 'success' | 'warning' | 'danger';

const STYLES: Record<AlertVariant, { box: string; Icon: typeof Info }> = {
  info: {
    box: 'border-[var(--color-info)]/40 bg-[var(--color-info-soft)] text-[var(--color-text)]',
    Icon: Info,
  },
  success: {
    box: 'border-[var(--color-success)]/40 bg-[var(--color-success-soft)] text-[var(--color-text)]',
    Icon: CheckCircle2,
  },
  warning: {
    box: 'border-[var(--color-warning)]/40 bg-[var(--color-warning-soft)] text-[var(--color-text)]',
    Icon: AlertTriangle,
  },
  danger: {
    box: 'border-[var(--color-sos)]/50 bg-[var(--color-sos-soft)] text-[var(--color-text)]',
    Icon: ShieldAlert,
  },
};

export function Alert({
  variant = 'info',
  title,
  children,
  action,
  role = variant === 'danger' || variant === 'warning' ? 'alert' : 'status',
}: {
  variant?: AlertVariant;
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
  role?: 'alert' | 'status';
}) {
  const { box, Icon } = STYLES[variant];
  return (
    <div
      role={role}
      aria-live={role === 'alert' ? 'assertive' : 'polite'}
      className={`flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border px-4 py-3 text-sm ${box}`}
    >
      <div className="flex items-start gap-2.5">
        <Icon className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          {title && <p className="font-bold">{title}</p>}
          {children && <div className="text-xs sm:text-sm">{children}</div>}
        </div>
      </div>
      {action}
    </div>
  );
}
