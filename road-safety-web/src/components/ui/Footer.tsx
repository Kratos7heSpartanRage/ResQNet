import { useState } from 'react';
import { Link } from 'react-router-dom';
import { PhoneCall } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { Modal } from './Modal';

type InfoDocKey = 'help' | 'privacy' | 'terms' | 'accessibility' | null;

const INFO_CONTENT: Record<Exclude<InfoDocKey, null>, { title: string; body: string }> = {
  help: {
    title: 'Help & Emergency Usage',
    body: 'Tap "Report an Accident" on the home page to alert nearby ambulances immediately without creating an account. Add optional injury counts or photos afterwards. If you have no internet data, dial 112 directly.',
  },
  privacy: {
    title: 'Privacy Policy',
    body: 'Exact accident GPS coordinates and optional callback phone numbers are encrypted and revealed only to the ambulance or trauma responder assigned to your case, and masked automatically once the incident closes.',
  },
  terms: {
    title: 'Terms of Use',
    body: 'ResQNet is an emergency road-safety dispatch service. Misuse or intentional false alarms may be logged and flagged under applicable emergency response regulations.',
  },
  accessibility: {
    title: 'Accessibility Statement (GIGW 3.0 & WCAG 2.1 AA)',
    body: 'This portal supports keyboard navigation, skip-to-content links, screen-reader live regions, EN/HI switching, A-/A/A+ text scaling, high-contrast mode, and reduced-motion preferences.',
  },
};

export function Footer() {
  const { t } = useTranslation();
  const [openDoc, setOpenDoc] = useState<InfoDocKey>(null);

  return (
    <footer className="mt-12 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-6 text-xs text-[var(--color-text-secondary)] sm:px-6">
      <div className="mx-auto max-w-7xl space-y-4">
        {openDoc && (
          <Modal
            open={true}
            title={INFO_CONTENT[openDoc].title}
            onClose={() => setOpenDoc(null)}
          >
            <p className="text-sm text-[var(--color-text)]">
              {INFO_CONTENT[openDoc].body}
            </p>
          </Modal>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => setOpenDoc('help')}
              className="cursor-pointer font-medium hover:text-[var(--color-primary)] hover:underline"
            >
              {t.footer.help}
            </button>
            <button
              type="button"
              onClick={() => setOpenDoc('privacy')}
              className="cursor-pointer font-medium hover:text-[var(--color-primary)] hover:underline"
            >
              {t.footer.privacy}
            </button>
            <button
              type="button"
              onClick={() => setOpenDoc('terms')}
              className="cursor-pointer font-medium hover:text-[var(--color-primary)] hover:underline"
            >
              {t.footer.terms}
            </button>
            <button
              type="button"
              onClick={() => setOpenDoc('accessibility')}
              className="cursor-pointer font-medium hover:text-[var(--color-primary)] hover:underline"
            >
              {t.footer.accessibility}
            </button>
            <Link
              to="/design-system"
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
