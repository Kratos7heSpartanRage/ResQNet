import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from '../i18n/useTranslation';
import { IsometricHeroCanvas } from './IsometricHeroCanvas';

interface LaunchIntroOverlayProps {
  onComplete: () => void;
  durationMs?: number;
}

export function LaunchIntroOverlay({
  onComplete,
  durationMs = 4500,
}: LaunchIntroOverlayProps) {
  const { language, t } = useTranslation();
  const isHi = language === 'hi';
  const [progress, setProgress] = useState(0);

  const prefersReduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const effectiveDuration = prefersReduced ? 1400 : durationMs;

  useEffect(() => {
    const start = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const pct = Math.min(100, ((now - start) / effectiveDuration) * 100);
      setProgress(pct);
      if (pct < 100) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    const doneTimer = window.setTimeout(onComplete, effectiveDuration);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onComplete();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(doneTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [effectiveDuration, onComplete]);

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="ResQNet emergency portal launch"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 1.015, filter: 'blur(4px)' }}
      transition={{ duration: 0.45, ease: 'easeInOut' }}
      className="fixed inset-0 z-50 flex h-dvh w-screen flex-col justify-between overflow-hidden bg-[var(--color-bg)] px-4 py-4 sm:px-6 sm:py-5"
    >
      {/* Unobtrusive Top-Right Skip Control */}
      <div className="mx-auto flex w-full max-w-6xl shrink-0 justify-end">
        <button
          type="button"
          onClick={onComplete}
          className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-[var(--radius-pill)] border border-[var(--color-border)] bg-[var(--color-surface)]/80 px-3.5 py-1 text-xs font-bold text-[var(--color-primary)] backdrop-blur-xs transition hover:bg-[var(--color-surface-subtle)]"
        >
          {isHi ? 'आगे बढ़ें' : 'Skip'}
          <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
      </div>

      {/* Large Full-Bleed Isometric City Dispatch Animation */}
      <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 items-center justify-center">
        <IsometricHeroCanvas
          minimal
          initialScenarioIndex={1}
          className="h-full w-full"
        />
      </div>

      {/* Staggered Government Banner Directly Below the Animation */}
      <div className="mx-auto w-full max-w-2xl shrink-0 space-y-3 pb-1 text-center">
        <motion.div
          initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, delay: prefersReduced ? 0 : 1.1, ease: 'easeOut' }}
          className="flex flex-col items-center gap-2"
        >
          <div className="flex items-center gap-3">
            <svg
              width="40"
              height="40"
              viewBox="0 0 40 40"
              fill="none"
              aria-hidden="true"
              className="shrink-0 shadow-[var(--shadow-sm)]"
            >
              <rect width="40" height="40" rx="8" fill="#1E3A8A" />
              <circle cx="20" cy="20" r="11" stroke="#FFFFFF" strokeWidth="1.75" />
              <path d="M17.5 13H22.5V17.5H27V22.5H22.5V27H17.5V22.5H13V17.5H17.5V13Z" fill="#FFFFFF" />
            </svg>
            <span className="text-3xl font-extrabold tracking-tight text-[var(--color-primary)] sm:text-4xl">
              {t.brand.name}
            </span>
            <span className="rounded-[var(--radius-pill)] bg-[var(--color-sos-soft)] px-2.5 py-0.5 text-xs font-extrabold text-[var(--color-sos)]">
              112
            </span>
          </div>

          <div className="tricolour-strip max-w-xs rounded-full" aria-hidden="true" />
        </motion.div>

        <motion.div
          initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, delay: prefersReduced ? 0 : 1.85, ease: 'easeOut' }}
          className="space-y-0.5"
        >
          <p className="text-sm font-bold tracking-wide text-[var(--color-text)] sm:text-base">
            {t.brand.department}
          </p>
          <p className="text-xs text-[var(--color-text-secondary)] sm:text-sm">
            {t.brand.tagline}
          </p>
        </motion.div>

        {/* Sleek Bottom Progress Bar */}
        <div className="mx-auto max-w-md pt-1">
          <div className="h-1 w-full overflow-hidden rounded-[var(--radius-pill)] bg-[var(--color-surface-subtle)]">
            <div
              className="h-full rounded-[var(--radius-pill)] bg-[var(--color-primary)] transition-[width] duration-75"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      </div>
    </motion.div>
  );
}
