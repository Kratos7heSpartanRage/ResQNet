import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { LaunchIntroOverlay } from './components/LaunchIntroOverlay';
import { ErrorBoundary, Footer, Header, LiveBackdrop, ToastContainer } from './components/ui';
import { preloadAllRoutes } from './lib/routePreload';
import { useUiStore } from './store/uiStore';

const BystanderView = lazy(() => import('./views/BystanderView'));
const ResponderView = lazy(() => import('./views/ResponderView'));
const OpsDashboardView = lazy(() => import('./views/OpsDashboardView'));
const DesignSystemView = lazy(() => import('./views/DesignSystemView'));
const HelpPage = lazy(() => import('./views/InfoPages').then((m) => ({ default: m.HelpPage })));
const PrivacyPage = lazy(() => import('./views/InfoPages').then((m) => ({ default: m.PrivacyPage })));
const TermsPage = lazy(() => import('./views/InfoPages').then((m) => ({ default: m.TermsPage })));
const AccessibilityPage = lazy(() =>
  import('./views/InfoPages').then((m) => ({ default: m.AccessibilityPage })),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 2,
      staleTime: 15_000,
    },
  },
});

function AnimatedRoutes() {
  const location = useLocation();

  return (
    <motion.div
      key={location.pathname}
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
    >
      <Suspense fallback={null}>
        <Routes location={location}>
          <Route path="/" element={<BystanderView />} />
          <Route path="/responder" element={<ResponderView />} />
          <Route path="/ops" element={<OpsDashboardView />} />
          <Route path="/design-system" element={<DesignSystemView />} />
          <Route path="/help" element={<HelpPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/accessibility" element={<AccessibilityPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </motion.div>
  );
}

export function App() {
  const theme = useUiStore((s) => s.theme);
  const fontScale = useUiStore((s) => s.fontScale);
  const [showIntro, setShowIntro] = useState<boolean>(() => {
    try {
      return !localStorage.getItem('resqnet_bystander_session_v1');
    } catch {
      return true;
    }
  });

  const handleCloseIntro = useCallback(() => {
    setShowIntro(false);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('theme-dark', 'theme-high-contrast');
    if (theme === 'dark') root.classList.add('theme-dark');
    if (theme === 'high-contrast') root.classList.add('theme-high-contrast');
  }, [theme]);

  useEffect(() => {
    const root = document.documentElement;
    root.style.fontSize =
      fontScale === 'sm' ? '15px' : fontScale === 'lg' ? '18px' : '16px';
  }, [fontScale]);

  useEffect(() => preloadAllRoutes(), []);

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <MotionConfig reducedMotion="user">
          <BrowserRouter>
            <div className="gov-backdrop flex min-h-screen flex-col">
              <LiveBackdrop />
              <Header />
              <main
                id="main-content"
                className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6"
              >
                <AnimatedRoutes />
              </main>
              <Footer />
              <ToastContainer />
              <AnimatePresence>
                {showIntro && <LaunchIntroOverlay onComplete={handleCloseIntro} />}
              </AnimatePresence>
            </div>
          </BrowserRouter>
        </MotionConfig>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default App;
