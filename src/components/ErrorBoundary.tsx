import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'Đã xảy ra lỗi không mong muốn.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('App ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-m3-bg p-6">
          <div className="w-full max-w-md bg-m3-surface-low rounded-3xl p-6 sm:p-7 text-center shadow-sm">
            <h1 className="text-lg font-semibold text-m3-on-surface">Đã xảy ra sự cố hiển thị</h1>
            <p className="mt-2 text-sm text-m3-on-surface-variant leading-relaxed">
              Ứng dụng gặp lỗi tạm thời khi đồng bộ hoặc hiển thị dữ liệu. Vui lòng tải lại trang.
            </p>
            <button
              onClick={() => window.location.reload()}
              className="mt-5 min-h-[44px] px-6 py-2.5 rounded-full bg-m3-primary text-m3-on-primary text-sm font-medium hover:bg-m3-primary-hover transition-colors"
            >
              Tải lại ứng dụng
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
