import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, PhoneCall, ShieldAlert } from 'lucide-react';
import { useTranslation } from '../i18n/useTranslation';
import { IsometricHeroCanvas } from './IsometricHeroCanvas';

interface LaunchIntroOverlayProps {
  onComplete: () => void;
  durationMs?: number;
}

export function LaunchIntroOverlay({
  onComplete,
  durationMs = 3400,
}: LaunchIntroOverlayProps) {
  const { language } = useTranslation();
  const isHi = language === 'hi';
  const [progress, setProgress] = useState(0);

  const prefersReduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const effectiveDuration = prefersReduced ? 900 : durationMs;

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
      transition={{ duration: 0.3, ease: 'easeOut' }}
      className="gov-backdrop fixed inset-0 z-50 flex flex-col justify-between overflow-y-auto px-4 py-5 sm:px-6 sm:py-8"
    >
      {/* Top Government Brand Bar + Instant Bypass */}
      <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <svg
            width="38"
            height="38"
            viewBox="0 0 40 40"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect width="40" height="40" rx="8" fill="#1E3A8A" />
            <circle cx="20" cy="20" r="11" stroke="#FFFFFF" strokeWidth="1.75" />
            <path d="M17.5 13H22.5V17.5H27V22.5H22.5V27H17.5V22.5H13V17.5H17.5V13Z" fill="#FFFFFF" />
          </svg>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xl font-extrabold tracking-tight text-[var(--color-primary)]">
                ResQNet
              </span>
              <span className="rounded-[var(--radius-pill)] bg-[var(--color-primary)]/10 px-2 py-0.5 text-[11px] font-bold text-[var(--color-primary)]">
                112
              </span>
            </div>
            <p className="text-xs text-[var(--color-text-secondary)]">
              {isHi
                ? 'सड़क परिवहन एवं आपातकालीन चिकित्सा सेवा'
                : 'Ministry of Road Transport & Emergency Care'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onComplete}
          className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-[var(--radius-pill)] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2 text-xs font-bold text-[var(--color-primary)] shadow-[var(--shadow-sm)] transition hover:bg-[var(--color-surface-subtle)]"
        >
          {isHi ? 'सीधे पोर्टल खोलें' : 'Skip to Portal'}
          <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
      </div>

      {/* Main Isometric City Dispatch Launch Sequence */}
      <div className="mx-auto my-auto w-full max-w-7xl py-4">
        <IsometricHeroCanvas initialScenarioIndex={1}>
          <div className="inline-flex items-center gap-2 rounded-[var(--radius-pill)] border border-[var(--color-sos)]/30 bg-[var(--color-sos-soft)] px-3 py-1 text-xs font-bold text-[var(--color-sos)]">
            <span className="h-2 w-2 rounded-full bg-[var(--color-sos)] animate-ping" />
            {isHi ? 'लाइव डिस्पैच नेटवर्क सक्रिय' : 'Live Dispatch Network Active'}
          </div>

          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--color-text)] sm:text-4xl">
            {isHi
              ? 'आपातकालीन सड़क सुरक्षा डिस्पैच'
              : 'Emergency Care that Saves Crash Victims'}
          </h1>

          <p className="text-sm leading-relaxed text-[var(--color-text-secondary)] sm:text-base">
            {isHi
              ? 'बिना लॉगिन के 1-टैप SOS। निकटतम सत्यापित एम्बुलेंस और ट्रॉमा स्वयंसेवकों से तुरंत जुड़ाव।'
              : 'Zero-login 1-tap SOS connecting bystanders, nearest ambulances, trauma volunteers, and control rooms in real time.'}
          </p>

          {/* Auto-launch Progress Bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--color-text-secondary)]">
              <span>
                {isHi ? 'मुख्य पृष्ठ लोड हो रहा है...' : 'Opening Emergency Portal...'}
              </span>
              <span>{Math.round(progress)}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-[var(--radius-pill)] bg-[var(--color-surface-subtle)]">
              <div
                className="h-full rounded-[var(--radius-pill)] bg-[var(--color-primary)] transition-[width] duration-75"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>

          {/* Emergency SOS immediate bypass */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={onComplete}
              className="inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-[var(--radius-input)] bg-[var(--color-sos)] px-5 py-2.5 text-sm font-extrabold text-white shadow-[var(--shadow-sm)] transition hover:bg-[var(--color-sos-hover)]"
            >
              <ShieldAlert className="h-4 w-4" strokeWidth={2} />
              {isHi ? 'दुर्घटना की रिपोर्ट करें (अभी खोलें)' : 'Report Accident Now'}
            </button>
            <a
              href="tel:112"
              className="inline-flex min-h-12 items-center gap-1.5 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-4 py-2.5 text-xs font-bold text-[var(--color-primary)] hover:bg-[var(--color-surface)]"
            >
              <PhoneCall className="h-3.5 w-3.5" strokeWidth={1.75} />
              {isHi ? 'आपातकाल? 112 डायल करें' : 'Emergency? Dial 112'}
            </a>
          </div>
        </IsometricHeroCanvas>
      </div>

      {/* Bottom Tricolour Accent */}
      <div className="mx-auto w-full max-w-7xl space-y-2">
        <div className="tricolour-strip rounded-full" aria-hidden="true" />
        <p className="text-center text-[11px] font-medium text-[var(--color-text-secondary)]">
          {isHi
            ? 'आधिकारिक सड़क सुरक्षा एवं आपातकालीन डिस्पैच पोर्टल'
            : 'Official Road Safety & Emergency Trauma Dispatch Portal'}
        </p>
      </div>
    </motion.div>
  );
}
