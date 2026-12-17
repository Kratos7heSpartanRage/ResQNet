import type { SelectHTMLAttributes, ReactNode } from 'react';

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  children: ReactNode;
}

export function Select({ label, id, className = '', children, ...props }: SelectProps) {
  const selectId = id ?? `select-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <label htmlFor={selectId} className="block text-sm font-medium text-[var(--color-text)]">
      <span className="mb-1.5 block">{label}</span>
      <select
        id={selectId}
        className={`min-h-12 w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] ${className}`}
        {...props}
      >
        {children}
      </select>
    </label>
  );
}
