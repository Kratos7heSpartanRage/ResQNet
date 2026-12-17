import { Check } from 'lucide-react';

export interface StepItem {
  id: string;
  label: string;
}

export function Stepper({
  steps,
  activeStepId,
  ariaLabel = 'Progress',
}: {
  steps: readonly StepItem[];
  activeStepId: string;
  ariaLabel?: string;
}) {
  const activeIdx = steps.findIndex((s) => s.id === activeStepId);

  return (
    <ol
      aria-label={ariaLabel}
      className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-6"
    >
      {steps.map((step, idx) => {
        const isCurrent = step.id === activeStepId;
        const isDone = activeIdx > idx;
        return (
          <li
            key={step.id}
            aria-current={isCurrent ? 'step' : undefined}
            className={`flex items-center justify-center gap-1.5 rounded-[var(--radius-input)] border px-2.5 py-2 text-center text-xs font-semibold transition ${
              isCurrent
                ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-white'
                : isDone
                  ? 'border-[var(--color-success)]/40 bg-[var(--color-success-soft)] text-[var(--color-success)]'
                  : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)]'
            }`}
          >
            {isDone && <Check className="h-3.5 w-3.5 shrink-0" />}
            <span>{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
}
