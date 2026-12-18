import { Link } from 'react-router-dom';
import { PhoneCall } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { preloadRoute } from '../../lib/routePreload';

export function Footer() {
  const { t } = useTranslation();

  return (
    <footer className="mt-12 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-6 text-xs text-[var(--color-text-secondary)] sm:px-6">
      <div className="mx-auto max-w-7xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <Link
              to="/help"
              onMouseEnter={() => preloadRoute('/help')}
              onFocus={() => preloadRoute('/help')}
              className="font-medium hover:text-[var(--color-primary)] hover:underline"
            >
              {t.footer.help}
            </Link>
            <Link
              to="/privacy"
              onMouseEnter={() => preloadRoute('/privacy')}
              onFocus={() => preloadRoute('/privacy')}
              className="font-medium hover:text-[var(--color-primary)] hover:underline"
            >
              {t.footer.privacy}
            </Link>
            <Link
              to="/terms"
              onMouseEnter={() => preloadRoute('/terms')}
              onFocus={() => preloadRoute('/terms')}
              className="font-medium hover:text-[var(--color-primary)] hover:underline"
            >
              {t.footer.terms}
            </Link>
            <Link
              to="/accessibility"
              onMouseEnter={() => preloadRoute('/accessibility')}
              onFocus={() => preloadRoute('/accessibility')}
              className="font-medium hover:text-[var(--color-primary)] hover:underline"
            >
              {t.footer.accessibility}
            </Link>
            <Link
              to="/design-system"
              onMouseEnter={() => preloadRoute('/design-system')}
              onFocus={() => preloadRoute('/design-system')}
              className="font-medium hover:text-[var(--color-primary)] hover:underline"
            >
              {t.nav.designSystem}
            </Link>
          </div>

          <a
            href="tel:112"
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] bg-[var(--color-sos-soft)] px-3 py-1.5 font-bold text-[var(--color-sos)] hover:underline"
          >
            <PhoneCall className="h-3.5 w-3.5" strokeWidth={1.75} />
            {t.controls.dial112}
          </a>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3">
          <span>{t.footer.officialNotice}</span>
          <span>{t.footer.lastUpdated}</span>
        </div>
      </div>
    </footer>
  );
}
