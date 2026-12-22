import React from 'react';
import { Minus, Plus, RotateCcw, Smartphone, Type, X } from 'lucide-react';
import {
  DisplayPreferences,
  MAX_FONT_SCALE,
  MIN_FONT_SCALE,
} from '../hooks/useDisplayPrefs';

interface DisplaySettingsModalProps {
  open: boolean;
  onClose: () => void;
  prefs: DisplayPreferences;
  onIncreaseFont: () => void;
  onDecreaseFont: () => void;
  onSetFontScale: (scale: number) => void;
  onUpdatePrefs: (patch: Partial<DisplayPreferences>) => void;
  onResetPrefs: () => void;
}

const FONT_PRESETS = [
  { label: 'Nhỏ', value: 90 },
  { label: 'Mặc định', value: 100 },
  { label: 'Lớn', value: 115 },
  { label: 'Rất lớn', value: 125 },
];

export const DisplaySettingsModal: React.FC<DisplaySettingsModalProps> = ({
  open,
  onClose,
  prefs,
  onIncreaseFont,
  onDecreaseFont,
  onSetFontScale,
  onUpdatePrefs,
  onResetPrefs,
}) => {
  if (!open) return null;

  const ToggleRow: React.FC<{
    title: string;
    description: string;
    checked: boolean;
    onChange: (next: boolean) => void;
  }> = ({ title, description, checked, onChange }) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="w-full min-h-[52px] flex items-center justify-between gap-4 py-3 text-left"
    >
      <div className="min-w-0">
        <div className="text-sm font-medium text-m3-on-surface">{title}</div>
        <div className="mt-0.5 text-xs text-m3-on-surface-variant leading-relaxed">{description}</div>
      </div>
      <span
        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
          checked ? 'bg-m3-primary' : 'bg-m3-surface-highest'
        }`}
      >
        <span
          className={`inline-block h-5 w-5 rounded-full transition-transform shadow-sm ${
            checked
              ? 'translate-x-6 bg-m3-on-primary'
              : 'translate-x-1 bg-m3-outline'
          }`}
        />
      </span>
    </button>
  );

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-3 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Tùy chỉnh hiển thị và cỡ chữ"
        className="w-[95vw] sm:w-full sm:max-w-md max-h-[85dvh] overflow-y-auto rounded-3xl bg-m3-surface-low text-m3-on-surface shadow-xl m3-transition"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 bg-m3-surface-low border-b border-m3-outline-variant/50 px-5 sm:px-6 py-4">
          <h2 className="text-base font-semibold text-m3-on-surface">
            Hiển thị &amp; Cỡ chữ
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center rounded-full text-m3-on-surface-variant hover:bg-m3-surface-high transition-colors"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-6">
          {/* Font Size Control */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-m3-on-surface">
                <Type className="w-4 h-4 text-m3-primary" />
                <span>Tăng / giảm cỡ chữ</span>
              </div>
              <span className="font-mono text-sm font-semibold tabular-nums text-m3-primary">
                {prefs.fontScale}%
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={onDecreaseFont}
                disabled={prefs.fontScale <= MIN_FONT_SCALE}
                className="min-h-[46px] flex items-center justify-center gap-1.5 rounded-full bg-m3-surface-high text-sm font-semibold text-m3-on-surface hover:bg-m3-surface-highest disabled:opacity-40 transition-colors"
                aria-label="Giảm cỡ chữ"
              >
                <Minus className="w-4 h-4" />
                <span>A-</span>
              </button>
              <button
                type="button"
                onClick={() => onSetFontScale(100)}
                className="min-h-[46px] flex items-center justify-center rounded-full bg-m3-surface text-xs font-semibold text-m3-on-surface-variant hover:bg-m3-surface-high transition-colors tabular-nums"
              >
                100%
              </button>
              <button
                type="button"
                onClick={onIncreaseFont}
                disabled={prefs.fontScale >= MAX_FONT_SCALE}
                className="min-h-[46px] flex items-center justify-center gap-1.5 rounded-full bg-m3-surface-high text-sm font-semibold text-m3-on-surface hover:bg-m3-surface-highest disabled:opacity-40 transition-colors"
                aria-label="Tăng cỡ chữ"
              >
                <span>A+</span>
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Presets */}
            <div className="grid grid-cols-4 gap-1.5">
              {FONT_PRESETS.map((preset) => {
                const active = prefs.fontScale === preset.value;
                return (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => onSetFontScale(preset.value)}
                    className={`min-h-[38px] rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-m3-primary-container text-m3-on-primary-container'
                        : 'bg-m3-surface text-m3-on-surface-variant hover:bg-m3-surface-high'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            {/* Live Preview */}
            <div className="rounded-2xl bg-m3-surface p-3.5">
              <div className="text-[11px] font-medium text-m3-on-surface-variant mb-1">
                Xem trước cỡ chữ
              </div>
              <div className="text-base font-semibold text-m3-on-surface">
                Nguyễn Minh Khôi
              </div>
              <div className="text-xs text-m3-on-surface-variant mt-0.5">
                Tổ 1 · Gia đình trẻ ·{' '}
                {prefs.shortMeetingLabels ? 'Bàn-Chúa · NCSS' : 'Nhóm Bàn-Chúa · Đọc NCSS'}
              </div>
            </div>
          </div>

          {/* Mobile View Optimizations */}
          <div className="pt-4 border-t border-m3-outline-variant/50 space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-m3-on-surface mb-1">
              <Smartphone className="w-4 h-4 text-m3-primary" />
              <span>Tối ưu xem trên điện thoại</span>
            </div>

            <div className="divide-y divide-m3-outline-variant/40">
              <ToggleRow
                title="Chế độ gọn gàng"
                description="Thu gọn khoảng đệm thẻ và bảng để hiển thị được nhiều người hơn trên màn hình điện thoại."
                checked={prefs.compactMobile}
                onChange={(v) => onUpdatePrefs({ compactMobile: v })}
              />
              <ToggleRow
                title="Rút gọn tên buổi nhóm"
                description="Dùng tên ngắn (Bàn-Chúa, Tư gia, Tổ nhỏ, NCSS...) trên nút điểm danh di động để không bị xuống dòng."
                checked={prefs.shortMeetingLabels}
                onChange={(v) => onUpdatePrefs({ shortMeetingLabels: v })}
              />
              <ToggleRow
                title="Ghim cột đầu khi cuộn ngang"
                description="Giữ cố định cột Họ tên / Hạng mục khi vuốt ngang bảng Thống kê, Điểm danh và Thực hiện."
                checked={prefs.stickyFirstCol}
                onChange={(v) => onUpdatePrefs({ stickyFirstCol: v })}
              />
              <ToggleRow
                title="Tab Thực hiện dạng thẻ di động"
                description="Hiển thị danh sách chăm sóc dạng thẻ lớn dễ chạm một tay trên điện thoại (vẫn đánh STT 1, 2, 3...)."
                checked={prefs.mobileFollowUpCards}
                onChange={(v) => onUpdatePrefs({ mobileFollowUpCards: v })}
              />
            </div>
          </div>

          {/* Footer */}
          <div className="pt-2 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onResetPrefs}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-full bg-m3-surface-high px-4 text-xs font-medium text-m3-on-surface hover:bg-m3-surface-highest transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Mặc định</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-6 rounded-full bg-m3-primary text-sm font-medium text-m3-on-primary hover:bg-m3-primary-hover transition-colors"
            >
              Xong
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
