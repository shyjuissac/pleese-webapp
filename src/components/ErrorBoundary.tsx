import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
  error: Error | null;
}

export default class ErrorBoundary extends React.Component<
  { children: React.ReactNode; label?: string },
  State
> {
  state: State = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Route error:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex items-center justify-center h-full p-8">
          <div className="card p-8 max-w-md text-center">
            <div className="w-14 h-14 rounded-2xl bg-rose-50 flex items-center justify-center mx-auto mb-4">
              <AlertCircle size={26} className="text-rose-400" />
            </div>
            <h2 className="text-base font-semibold text-slate-800 mb-2">
              {this.props.label ?? 'This section could not load'}
            </h2>
            <p className="text-sm text-slate-500 mb-1">
              An unexpected error occurred while rendering this page.
            </p>
            {this.state.error?.message && (
              <p className="text-xs text-slate-400 font-mono mb-4 break-all">
                {this.state.error.message}
              </p>
            )}
            <button
              className="btn-primary"
              onClick={() => this.setState({ hasError: false, error: null })}
            >
              <RefreshCw size={14} /> Try again
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
