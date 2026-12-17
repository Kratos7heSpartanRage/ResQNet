export function Skeleton({ className = 'h-6 w-full' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-[var(--radius-input)] bg-[var(--color-border)]/60 ${className}`}
    />
  );
}
