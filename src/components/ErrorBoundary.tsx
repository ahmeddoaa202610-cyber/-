import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'Unexpected error',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Application ErrorBoundary caught:', error, info);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        dir="rtl"
        className="flex min-h-dvh w-full items-center justify-center bg-[#09090D] px-4 py-8 text-white"
      >
        <div className="w-full max-w-md space-y-4 rounded-3xl border border-zinc-800 bg-[#13131A] p-6 text-center shadow-2xl">
          <h1 className="text-lg font-bold text-white">حدث خطأ غير متوقع</h1>
          <p className="text-sm leading-6 text-zinc-300">
            يرجى تحديث الصفحة لإعادة تشغيل التطبيق بشكل آمن.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm font-bold text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100"
          >
            <RefreshCw className="h-4 w-4 shrink-0 text-zinc-900" />
            <span>تحديث الصفحة</span>
          </button>
        </div>
      </div>
    );
  }
}
