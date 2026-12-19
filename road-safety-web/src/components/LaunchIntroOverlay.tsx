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
  durationMs = 3800,
}: LaunchIntroOverlayProps) {
  const { language } = useTranslation();
  const isHi = language === 'hi';
  const [progress, setProgress] = useState(0);

  const prefersReduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const effectiveDuration = prefersReduced ? 1200 : durationMs;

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
      exit={{ opacity: 0, scale: 0.99 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="fixed inset-0 z-50 flex h-dvh w-screen flex-col justify-between overflow-hidden bg-[var(--color-bg)] px-4 py-4 sm:px-6 sm:py-6"
    >
      {/* Minimal Brand Header + Skip */}
      <div className="mx-auto flex w-full max-w-5xl shrink-0 items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <svg
            width="34"
            height="34"
            viewBox="0 0 40 40"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect width="40" height="40" rx="8" fill="#1E3A8A" />
            <circle cx="20" cy="20" r="11" stroke="#FFFFFF" strokeWidth="1.75" />
            <path d="M17.5 13H22.5V17.5H27V22.5H22.5V27H17.5V22.5H13V17.5H17.5V13Z" fill="#FFFFFF" />
          </svg>
          <span className="text-lg font-extrabold tracking-tight text-[var(--color-primary)]">
            ResQNet
          </span>
          <span className="rounded-[var(--radius-pill)] bg-[var(--color-sos-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--color-sos)]">
            112
          </span>
        </div>

        <button
          type="button"
          onClick={onComplete}
          className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-[var(--radius-pill)] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-1.5 text-xs font-bold text-[var(--color-primary)] shadow-[var(--shadow-sm)] transition hover:bg-[var(--color-surface-subtle)]"
        >
          {isHi ? 'आगे बढ़ें' : 'Skip'}
          <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
      </div>

      {/* Pure Isometric City Dispatch Animation (Centered, Zero Extra Writing) */}
      <div className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 items-center justify-center py-3 sm:py-4">
        <IsometricHeroCanvas
          minimal
          initialScenarioIndex={1}
          className="h-full max-h-[560px] w-full"
        />
      </div>

      {/* Sleek Bottom Loading Line */}
      <div className="mx-auto w-full max-w-5xl shrink-0 space-y-2">
        <div className="h-1.5 w-full overflow-hidden rounded-[var(--radius-pill)] bg-[var(--color-surface-subtle)]">
          <div
            className="h-full rounded-[var(--radius-pill)] bg-[var(--color-primary)] transition-[width] duration-75"
            style={{ width: `${progress}%` }}
          />
        </div>
        <div className="tricolour-strip rounded-full" aria-hidden="true" />
      </div>
    </motion.div>
  );
}
