const ROUTE_IMPORTERS: Record<string, () => Promise<unknown>> = {
  '/': () => import('../views/BystanderView'),
  '/responder': () => import('../views/ResponderView'),
  '/ops': () => import('../views/OpsDashboardView'),
  '/design-system': () => import('../views/DesignSystemView'),
  '/help': () => import('../views/InfoPages'),
  '/privacy': () => import('../views/InfoPages'),
  '/terms': () => import('../views/InfoPages'),
  '/accessibility': () => import('../views/InfoPages'),
};

export function preloadRoute(path: string): void {
  const loader = ROUTE_IMPORTERS[path];
  if (loader) {
    void loader();
  }
}

export function preloadAllRoutes(): () => void {
  const run = () => {
    void Promise.allSettled([
      import('../views/BystanderView'),
      import('../views/ResponderView'),
      import('../views/OpsDashboardView'),
      import('../views/InfoPages'),
      import('../views/DesignSystemView'),
      import('../components/IsometricHeroCanvas'),
    ]);
  };

  if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
    const id = window.requestIdleCallback(run, { timeout: 600 });
    return () => window.cancelIdleCallback(id);
  }

  const timer = globalThis.setTimeout(run, 150);
  return () => globalThis.clearTimeout(timer);
}
