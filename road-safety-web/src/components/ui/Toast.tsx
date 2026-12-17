import { X } from 'lucide-react';
import { useUiStore } from '../../store/uiStore';

const BORDER_BY_VARIANT = {
  info: 'border-[var(--color-info)]',
  success: 'border-[var(--color-success)]',
  warning: 'border-[var(--color-warning)]',
  danger: 'border-[var(--color-sos)]',
} as const;

export function ToastContainer() {
  const toasts = useUiStore((s) => s.toasts);
  const dismissToast = useUiStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Notifications"
      className="fixed right-4 bottom-4 z-50 flex w-full max-w-sm flex-col gap-2"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className={`flex items-start justify-between gap-3 rounded-[var(--radius-card)] border-l-4 border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5 shadow-[var(--shadow-md)] ${BORDER_BY_VARIANT[toast.variant]}`}
        >
          <div className="text-sm">
            <p className="font-bold text-[var(--color-text)]">{toast.title}</p>
            {toast.message && (
              <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">
                {toast.message}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            aria-label="Dismiss notification"
            className="cursor-pointer rounded p-1 text-[var(--color-text-secondary)] hover:text-[var(--color-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
