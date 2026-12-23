import React, { useState } from 'react';
import { Download, Share, PlusSquare, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { useBackButton } from '../hooks/useBackButton';

export const PWAInstallButton: React.FC<{ variant?: 'compact' | 'full' }> = ({ variant = 'full' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useBackButton(showIOSGuide, () => setShowIOSGuide(false));

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          variant === 'full'
            ? 'w-full min-h-[44px] flex items-center justify-center gap-2 rounded-full bg-m3-primary px-5 py-2.5 text-sm font-medium text-m3-on-primary hover:bg-m3-primary-hover transition-colors whitespace-nowrap'
            : 'flex items-center gap-1.5 rounded-full bg-m3-surface-high px-3.5 py-1.5 text-xs font-medium text-m3-on-surface hover:bg-m3-surface-highest transition-colors whitespace-nowrap shrink-0'
        }
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>Cài đặt ứng dụng</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            variant === 'full'
              ? 'w-full min-h-[44px] flex items-center justify-center gap-2 rounded-full bg-m3-surface-high px-5 py-2.5 text-sm font-medium text-m3-on-surface hover:bg-m3-surface-highest transition-colors whitespace-nowrap'
              : 'flex items-center gap-1.5 rounded-full bg-m3-surface-high px-3.5 py-1.5 text-xs font-medium text-m3-on-surface hover:bg-m3-surface-highest transition-colors whitespace-nowrap shrink-0'
          }
        >
          <Share className="w-4 h-4 shrink-0" />
          <span>Thêm vào Màn hình chính</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4">
            <div className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl bg-m3-surface-low text-m3-on-surface p-6 shadow-xl m3-transition">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-base font-semibold text-m3-on-surface">
                    Cài đặt trên iPhone / iPad
                  </h3>
                  <p className="mt-1 text-xs text-m3-on-surface-variant">
                    Mở ứng dụng toàn màn hình như app riêng
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="min-h-[38px] min-w-[38px] -m-1.5 flex items-center justify-center rounded-full text-m3-on-surface-variant hover:bg-m3-surface-high transition-colors"
                  aria-label="Đóng hướng dẫn"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <ol className="mt-4 space-y-3 text-sm text-m3-on-surface">
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-m3-primary-container text-xs font-semibold text-m3-on-primary-container">
                    1
                  </span>
                  <span>
                    Nhấn nút <strong className="inline-flex items-center gap-1"><Share className="w-3.5 h-3.5" /> Chia sẻ</strong> ở thanh dưới cùng Safari.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-m3-primary-container text-xs font-semibold text-m3-on-primary-container">
                    2
                  </span>
                  <span>
                    Cuộn xuống và chọn <strong className="inline-flex items-center gap-1"><PlusSquare className="w-3.5 h-3.5" /> Thêm vào MH chính</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-m3-primary-container text-xs font-semibold text-m3-on-primary-container">
                    3
                  </span>
                  <span>
                    Nhấn <strong>Thêm</strong> ở góc phải trên để hoàn tất.
                  </span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full min-h-[44px] rounded-full bg-m3-primary py-2.5 text-sm font-medium text-m3-on-primary hover:bg-m3-primary-hover transition-colors"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="print-hidden fixed bottom-20 md:bottom-4 left-4 right-4 md:right-auto z-50 flex items-center gap-2 rounded-2xl bg-m3-tertiary-container text-m3-on-tertiary-container px-4 py-2.5 text-xs font-medium shadow-lg">
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>Đang ngoại tuyến — Dữ liệu lưu tạm và tự động đồng bộ khi có mạng.</span>
    </div>
  );
};
