import { NavLink } from 'react-router-dom';
import { Ambulance, Layers, PhoneCall, ShieldAlert, SunMoon } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { preloadRoute } from '../../lib/routePreload';
import { useUiStore, type AppTheme, type FontScale } from '../../store/uiStore';

const FONT_SCALES: Array<{ id: FontScale; label: string; aria: string }> = [
  { id: 'sm', label: 'A-', aria: 'Decrease text size' },
  { id: 'base', label: 'A', aria: 'Default text size' },
  { id: 'lg', label: 'A+', aria: 'Increase text size' },
];

export function Header() {
  const { t, language, setLanguage } = useTranslation();
  const theme = useUiStore((s) => s.theme);
  const setTheme = useUiStore((s) => s.setTheme);
  const fontScale = useUiStore((s) => s.fontScale);
  const setFontScale = useUiStore((s) => s.setFontScale);

  const cycleTheme = () => {
    const order: AppTheme[] = ['light', 'dark', 'high-contrast'];
    const next = order[(order.indexOf(theme) + 1) % order.length]!;
    setTheme(next);
  };

  const themeLabel =
    theme === 'light'
      ? t.controls.themeLight
      : theme === 'dark'
        ? t.controls.themeDark
        : t.controls.themeContrast;

  const navItems = [
    { to: '/', label: t.nav.bystander, Icon: ShieldAlert },
    { to: '/responder', label: t.nav.responder, Icon: Ambulance },
    { to: '/ops', label: t.nav.ops, Icon: Layers },
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-[var(--radius-input)] focus:bg-[var(--color-primary)] focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-white"
      >
        {t.brand.skipToContent}
      </a>

      {/* GIGW Accessibility & Language Bar */}
      <div className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-4 py-1.5 text-xs">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
          <span className="font-medium text-[var(--color-text-secondary)]">
            {t.brand.department}
          </span>

          <div className="flex flex-wrap items-center gap-3">
            <a
              href="tel:112"
              className="inline-flex items-center gap-1 font-bold text-[var(--color-sos)] hover:underline"
            >
              <PhoneCall className="h-3.5 w-3.5" strokeWidth={1.75} />
              {t.controls.dial112}
            </a>

            <div className="flex items-center gap-1" role="group" aria-label={t.controls.textSize}>
              {FONT_SCALES.map((fs) => (
                <button
                  key={fs.id}
                  type="button"
                  aria-label={fs.aria}
                  aria-pressed={fontScale === fs.id}
                  onClick={() => setFontScale(fs.id)}
                  className={`cursor-pointer rounded px-1.5 py-0.5 font-bold ${
                    fontScale === fs.id
                      ? 'bg-[var(--color-primary)] text-white'
                      : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-border)]/40'
                  }`}
                >
                  {fs.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={cycleTheme}
              aria-label={`Switch display theme (current: ${themeLabel})`}
              className="inline-flex cursor-pointer items-center gap-1 rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-0.5 font-semibold text-[var(--color-text)] hover:bg-[var(--color-surface-subtle)]"
            >
              <SunMoon className="h-3.5 w-3.5" strokeWidth={1.75} />
              {themeLabel}
            </button>

            <button
              type="button"
              onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
              aria-label={t.controls.languageLabel}
              className="cursor-pointer rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-0.5 font-bold text-[var(--color-primary)] hover:bg-[var(--color-surface-subtle)]"
            >
              {language === 'en' ? 'हिन्दी' : 'English'}
            </button>
          </div>
        </div>
      </div>

      {/* Main Brand & Role Navigation */}
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <NavLink to="/" className="flex items-center gap-3">
          {/* National Emblem / Government Shield Placeholder */}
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
                {t.brand.name}
              </span>
              <span className="rounded-[var(--radius-pill)] bg-[var(--color-primary)]/10 px-2 py-0.5 text-[11px] font-bold text-[var(--color-primary)]">
                112
              </span>
            </div>
            <p className="text-xs text-[var(--color-text-secondary)]">
              {t.brand.tagline}
            </p>
          </div>
        </NavLink>

        <nav aria-label="Primary workspaces" className="flex flex-wrap items-center gap-2">
          {navItems.map(({ to, label, Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              onMouseEnter={() => preloadRoute(to)}
              onFocus={() => preloadRoute(to)}
              className={({ isActive }) =>
                `inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-input)] border px-3.5 py-2 text-sm font-semibold transition ${
                  isActive
                    ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-white shadow-[var(--shadow-sm)]'
                    : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] hover:bg-[var(--color-surface-subtle)]'
                }`
              }
            >
              <Icon className="h-4 w-4" strokeWidth={1.75} />
              {label}
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="tricolour-strip" aria-hidden="true" />
    </header>
  );
}
