import { useState } from 'react';
import { Ambulance, Layers, ShieldAlert } from 'lucide-react';
import { BystanderView } from './views/BystanderView';
import { OpsDashboardView } from './views/OpsDashboardView';
import { ResponderView } from './views/ResponderView';

export type AppTab = 'bystander' | 'responder' | 'ops';

const TABS: Array<{
  id: AppTab;
  label: string;
  subtitle: string;
  Icon: typeof ShieldAlert;
}> = [
  {
    id: 'bystander',
    label: 'Bystander SOS',
    subtitle: 'No-login <2s Emergency Report',
    Icon: ShieldAlert,
  },
  {
    id: 'responder',
    label: 'Responder Console',
    subtitle: 'Ambulance & Trauma Pro Dispatch',
    Icon: Ambulance,
  },
  {
    id: 'ops',
    label: 'Ops & Grid Readiness',
    subtitle: 'H3 Min-2 Coverage & Optimization',
    Icon: Layers,
  },
];

export function App({ initialTab = 'bystander' }: { initialTab?: AppTab }) {
  const [activeTab, setActiveTab] = useState<AppTab>(initialTab);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <img src="/icon.svg" alt="ResQNet logo" className="h-9 w-9 rounded-lg" />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-black tracking-tight text-white">
                  ResQNet
                </h1>
                <span className="rounded bg-red-500/20 px-2 py-0.5 text-[10px] font-bold tracking-wider text-red-300 uppercase">
                  Golden Hour Dispatch
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Road Crash Emergency Response &amp; H3 Readiness Platform
              </p>
            </div>
          </div>

          <nav
            role="tablist"
            aria-label="ResQNet workspaces"
            className="flex flex-wrap gap-2"
          >
            {TABS.map(({ id, label, Icon }) => {
              const selected = activeTab === id;
              return (
                <button
                  key={id}
                  role="tab"
                  type="button"
                  aria-selected={selected}
                  onClick={() => setActiveTab(id)}
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                    selected
                      ? id === 'bystander'
                        ? 'border-red-400 bg-red-600 text-white'
                        : id === 'responder'
                          ? 'border-sky-400 bg-sky-600 text-white'
                          : 'border-emerald-400 bg-emerald-600 text-white'
                      : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-600 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {activeTab === 'bystander' && <BystanderView />}
        {activeTab === 'responder' && <ResponderView />}
        {activeTab === 'ops' && <OpsDashboardView />}
      </main>
    </div>
  );
}

export default App;
