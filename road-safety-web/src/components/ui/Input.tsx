import type { InputHTMLAttributes } from 'react';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  helperText?: string;
  error?: string;
}

export function Input({
  label,
  helperText,
  error,
  id,
  className = '',
  ...props
}: InputProps) {
  const inputId = id ?? `input-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

  return (
    <label htmlFor={inputId} className="block text-sm font-medium text-[var(--color-text)]">
      <span className="mb-1.5 block">{label}</span>
      <input
        id={inputId}
        aria-invalid={Boolean(error)}
        className={`min-h-12 w-full rounded-[var(--radius-input)] border bg-[var(--color-surface)] px-3.5 py-2.5 text-base text-[var(--color-text)] placeholder:font-normal placeholder:text-[var(--color-placeholder)] ${
          error ? 'border-[var(--color-sos)]' : 'border-[var(--color-border)]'
        } ${className}`}
        {...props}
      />
      {error && (
        <span role="alert" className="mt-1 block text-xs font-medium text-[var(--color-sos)]">
          {error}
        </span>
      )}
      {!error && helperText && (
        <span className="mt-1 block text-xs text-[var(--color-text-secondary)]">
          {helperText}
        </span>
      )}
    </label>
  );
}
