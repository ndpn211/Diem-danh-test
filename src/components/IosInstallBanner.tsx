import React, { useEffect, useState } from 'react';
import { ArrowDown, Check, Copy, Share, X } from 'lucide-react';

const DISMISS_STORAGE_KEY = 'ios_install_banner_dismissed_at';
const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

type IosBrowserMode = 'safari' | 'other';

function detectIosInstallContext(): IosBrowserMode | null {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return null;

  const ua = navigator.userAgent || '';
  const isIosDevice =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!isIosDevice) return null;

  const isStandalone =
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone) ||
    window.matchMedia?.('(display-mode: standalone)').matches;
  if (isStandalone) return null;

  // Non-Safari browsers or in-app webviews on iOS
  const isOtherBrowser =
    /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|FBAN|FBAV|FB_IAB|Instagram|Line\/|Zalo|MicroMessenger/i.test(
      ua
    );
  const isSafari = /Safari/i.test(ua) && !isOtherBrowser;

  return isSafari ? 'safari' : 'other';
}

interface IosInstallBannerProps {
  onToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const IosInstallBanner: React.FC<IosInstallBannerProps> = ({ onToast }) => {
  const [browserMode, setBrowserMode] = useState<IosBrowserMode | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    try {
      const dismissedRaw = localStorage.getItem(DISMISS_STORAGE_KEY);
      if (dismissedRaw) {
        const dismissedAt = Number(dismissedRaw);
        if (Number.isFinite(dismissedAt) && Date.now() - dismissedAt < DISMISS_TTL_MS) {
          return;
        }
      }
    } catch {
      // Ignore storage access errors in private mode
    }

    const mode = detectIosInstallContext();
    if (mode) setBrowserMode(mode);
  }, []);

  if (!browserMode) return null;

  const handleDismiss = () => {
    setBrowserMode(null);
    try {
      localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now()));
    } catch {
      // Ignore storage errors
    }
  };

  const handleCopyLink = async () => {
    const url = window.location.href;
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        ok = true;
      }
    } catch {
      ok = false;
    }

    if (!ok) {
      try {
        const input = document.createElement('textarea');
        input.value = url;
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.focus();
        input.select();
        ok = document.execCommand('copy');
        document.body.removeChild(input);
      } catch {
        ok = false;
      }
    }

    if (ok) {
      setCopied(true);
      onToast?.('Đã sao chép link. Hãy mở bằng Safari để cài Điểm Danh PN.', 'success');
      window.setTimeout(() => setCopied(false), 2500);
    } else {
      onToast?.('Không thể tự sao chép. Vui lòng copy link trên thanh địa chỉ.', 'error');
    }
  };

  return (
    <div
      role="region"
      aria-label="Hướng dẫn cài đặt ứng dụng trên iOS"
      className="print-hidden fixed left-2.5 right-2.5 z-50 md:hidden bottom-[calc(4.75rem+env(safe-area-inset-bottom))]"
    >
      <div className="mx-auto max-w-md rounded-2xl bg-m3-surface-lowest dark:bg-m3-surface-high border border-m3-primary/30 shadow-xl px-3.5 py-3 text-m3-on-surface">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-m3-primary-container text-m3-on-primary-container flex items-center justify-center shrink-0 mt-0.5">
            <Share className="w-4 h-4" />
          </div>

          <div className="flex-1 min-w-0">
            <div className="text-xs font-bold text-m3-on-surface leading-snug">
              Cài &ldquo;Điểm Danh PN&rdquo; lên iPhone/iPad
            </div>

            {browserMode === 'safari' ? (
              <p className="mt-0.5 text-[0.7rem] leading-relaxed text-m3-on-variant">
                Nhấn biểu tượng <strong className="text-m3-on-surface">Chia sẻ</strong> ở thanh dưới
                {' → '}chọn <strong className="text-m3-on-surface">Thêm vào Màn hình chính</strong>.
              </p>
            ) : (
              <div className="mt-0.5 space-y-2">
                <p className="text-[0.7rem] leading-relaxed text-m3-on-variant">
                  Trình duyệt này không hỗ trợ cài trực tiếp. Hãy sao chép link và mở bằng{' '}
                  <strong className="text-m3-on-surface">Safari</strong> để cài app.
                </p>
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-m3-primary text-m3-on-primary px-3 py-1.5 text-[0.7rem] font-semibold hover:bg-m3-primary-hover m3-transition"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Đã sao chép link' : 'Sao chép link mở Safari'}</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Đóng hướng dẫn cài đặt"
            className="w-7 h-7 -mr-1 -mt-1 flex items-center justify-center rounded-full text-m3-on-variant hover:bg-m3-surface-high shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {browserMode === 'safari' && (
          <div className="mt-1.5 flex justify-center text-m3-primary">
            <ArrowDown className="w-4 h-4 animate-bounce" />
          </div>
        )}
      </div>
    </div>
  );
};
