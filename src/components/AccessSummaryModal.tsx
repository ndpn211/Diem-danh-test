import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Loader2,
  Monitor,
  Pencil,
  RefreshCw,
  Smartphone,
  X,
} from 'lucide-react';
import {
  AccessLogEntry,
  ACTIVE_WINDOW_MS,
  fetchAccessSummary,
  formatExactTimeVN,
  formatRelativeTimeVN,
} from '../services/accessLogService';
import { useBackButton } from '../hooks/useBackButton';

interface AccessSummaryModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AccessSummaryModal: React.FC<AccessSummaryModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [entries, setEntries] = useState<AccessLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useBackButton(isOpen, onClose);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchAccessSummary();
      setEntries(list);
      setNowMs(Date.now());
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient')) {
        setError(
          'Chưa có quyền đọc system/accessSummary. Hãy cập nhật Firestore Rules từ file firestore.rules lên Firebase Console.'
        );
      } else {
        setError('Không thể tải dữ liệu truy cập. Vui lòng thử lại.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    void loadData();
  }, [isOpen, loadData]);

  if (!isOpen) return null;

  const activeCount = entries.filter((e) => nowMs - e.thoiGianVao <= ACTIVE_WINDOW_MS).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[88vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-m3-surface-lowest dark:bg-m3-surface text-m3-on-surface shadow-2xl overflow-hidden m3-transition"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-m3-outline-variant/60 flex items-center justify-between gap-3 bg-m3-surface-low/60">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-m3-primary-container text-m3-on-primary-container flex items-center justify-center shrink-0">
              <Activity className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold text-m3-on-surface truncate">
                  Truy cập gần đây
                </h2>
                {activeCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 text-[0.625rem] font-semibold whitespace-nowrap shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    {activeCount} đang hoạt động
                  </span>
                )}
              </div>
              <p className="text-[0.65rem] text-m3-on-variant truncate">
                100 lượt mới nhất · Chỉ đọc 1 lần khi mở (không real-time)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="min-h-[34px] inline-flex items-center gap-1.5 rounded-full bg-m3-surface-high hover:bg-m3-surface-highest px-3 text-[0.6875rem] font-medium text-m3-on-surface disabled:opacity-50 m3-transition whitespace-nowrap"
              title="Làm mới thủ công"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Làm mới</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 inline-flex items-center justify-center rounded-full hover:bg-m3-surface-high text-m3-on-variant m3-transition"
              aria-label="Đóng"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
          {loading && entries.length === 0 ? (
            <div className="py-10 flex flex-col items-center justify-center gap-2 text-m3-on-variant">
              <Loader2 className="w-6 h-6 animate-spin text-m3-primary" />
              <span className="text-xs">Đang đọc system/accessSummary...</span>
            </div>
          ) : error ? (
            <div className="rounded-2xl bg-m3-error-container text-m3-on-error-container p-3.5 text-xs leading-relaxed">
              {error}
            </div>
          ) : entries.length === 0 ? (
            <div className="py-10 text-center space-y-1">
              <p className="text-sm font-medium text-m3-on-surface">Chưa có lượt truy cập nào</p>
              <p className="text-xs text-m3-on-variant">
                Dữ liệu sẽ tự ghi nhận khi có người mở phiên mới trên ứng dụng.
              </p>
            </div>
          ) : (
            entries.map((entry, idx) => {
              const isRecentActive = nowMs - entry.thoiGianVao <= ACTIVE_WINDOW_MS;
              const isMobile = entry.thietBi === 'Mobile';
              return (
                <div
                  key={`${entry.thoiGianVao}-${idx}`}
                  className="flex items-center justify-between gap-3 rounded-2xl bg-m3-surface-low/80 px-3.5 py-2.5 border border-m3-outline-variant/40"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                        isRecentActive
                          ? 'bg-emerald-500 ring-4 ring-emerald-500/20'
                          : 'bg-m3-outline-variant'
                      }`}
                      title={isRecentActive ? 'Vào trong vòng 15 phút gần đây' : 'Phiên trước đó'}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs sm:text-sm font-semibold text-m3-on-surface truncate">
                          {entry.ten}
                        </span>
                        <span className="inline-flex items-center rounded-full bg-m3-surface-high px-2 py-0.5 text-[0.625rem] font-medium text-m3-on-variant whitespace-nowrap">
                          {entry.vaiTro}
                        </span>
                        {entry.daChinhSua && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 px-2 py-0.5 text-[0.625rem] font-semibold whitespace-nowrap">
                            <Pencil className="w-2.5 h-2.5 shrink-0" />
                            <span>Đã chỉnh sửa</span>
                          </span>
                        )}
                      </div>
                      <div
                        className="text-[0.65rem] text-m3-on-variant mt-0.5"
                        title={formatExactTimeVN(entry.thoiGianVao)}
                      >
                        {formatRelativeTimeVN(entry.thoiGianVao, nowMs)} · {formatExactTimeVN(entry.thoiGianVao)}
                      </div>
                    </div>
                  </div>

                  <div className="inline-flex items-center gap-1 rounded-full bg-m3-surface px-2.5 py-1 text-[0.65rem] font-medium text-m3-on-variant shrink-0 border border-m3-outline-variant/40">
                    {isMobile ? (
                      <Smartphone className="w-3 h-3 text-m3-primary shrink-0" />
                    ) : (
                      <Monitor className="w-3 h-3 text-m3-on-variant shrink-0" />
                    )}
                    <span>{entry.thietBi}</span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer note */}
        <div className="px-5 py-2.5 border-t border-m3-outline-variant/40 bg-m3-surface-low/50 text-[0.625rem] text-m3-on-variant flex items-center justify-between gap-2">
          <span>Chấm xanh: vào trong vòng 15 phút gần nhất</span>
          <span className="tabular-nums">{entries.length}/100 lượt</span>
        </div>
      </div>
    </div>
  );
};
