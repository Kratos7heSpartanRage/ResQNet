import { Component, type ErrorInfo, type ReactNode } from 'react';
import { PhoneCall, RefreshCw, ShieldAlert } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  public state: State = { hasError: false, message: '' };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('ResQNet UI boundary caught error:', error, info.componentStack);
  }

  public render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <div
        role="alert"
        className="mx-auto my-12 max-w-lg rounded-[var(--radius-card)] border border-[var(--color-sos)] bg-[var(--color-surface)] p-6 shadow-[var(--shadow-md)]"
      >
        <div className="flex items-center gap-2 text-[var(--color-sos)]">
          <ShieldAlert className="h-6 w-6" />
          <h2 className="text-lg font-bold">Emergency Portal Fallback</h2>
        </div>
        <p className="mt-2 text-sm text-[var(--color-text-secondary)]">
          An unexpected error occurred ({this.state.message || 'UI render issue'}). You can reload or call 112 directly.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-[var(--radius-input)] bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-white"
          >
            <RefreshCw className="h-4 w-4" />
            Reload Page
          </button>
          <a
            href="tel:112"
            className="inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-input)] bg-[var(--color-sos)] px-4 py-2 text-sm font-semibold text-white"
          >
            <PhoneCall className="h-4 w-4" />
            Dial 112
          </a>
        </div>
      </div>
    );
  }
}
