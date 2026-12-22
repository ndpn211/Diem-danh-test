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
        <div className="text-sm font-medium text-slate-900">{title}</div>
        <div className="mt-0.5 text-xs text-slate-500 leading-relaxed">{description}</div>
      </div>
      <span
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
          checked ? 'bg-[#1E3A5F]' : 'bg-slate-300'
        }`}
      >
        <span
          className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0.5'
          }`}
        />
      </span>
    </button>
  );

  return (
    <div className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-0 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Tùy chỉnh hiển thị và cỡ chữ"
        className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white shadow-xl border border-slate-200"
      >
        {/* Drag affordance on mobile */}
        <div className="sm:hidden flex justify-center pt-2.5">
          <div className="w-10 h-1 rounded-full bg-slate-300" />
        </div>

        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 bg-white border-b border-slate-100 px-5 py-3.5">
          <h2 className="text-base font-semibold text-slate-900">
            Hiển thị &amp; Cỡ chữ
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-6">
          {/* Font Size Control */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Type className="w-4 h-4 text-[#1E3A5F]" />
                <span>Tăng / giảm cỡ chữ</span>
              </div>
              <span className="font-mono text-sm font-semibold tabular-nums text-[#1E3A5F]">
                {prefs.fontScale}%
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={onDecreaseFont}
                disabled={prefs.fontScale <= MIN_FONT_SCALE}
                className="min-h-[46px] flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 active:bg-slate-100 disabled:opacity-40 transition-colors"
                aria-label="Giảm cỡ chữ"
              >
                <Minus className="w-4 h-4" />
                <span>A-</span>
              </button>
              <button
                type="button"
                onClick={() => onSetFontScale(100)}
                className="min-h-[46px] flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors tabular-nums"
              >
                100%
              </button>
              <button
                type="button"
                onClick={onIncreaseFont}
                disabled={prefs.fontScale >= MAX_FONT_SCALE}
                className="min-h-[46px] flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 active:bg-slate-100 disabled:opacity-40 transition-colors"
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
                    className={`min-h-[36px] rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#1E3A5F] border-[#1E3A5F] text-white'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            {/* Live Preview */}
            <div className="rounded-xl border border-slate-200 bg-[#F7F8FA] p-3">
              <div className="text-[11px] font-medium text-slate-500 mb-1">
                Xem trước cỡ chữ
              </div>
              <div className="text-base font-semibold text-slate-900">
                Nguyễn Minh Khôi
              </div>
              <div className="text-xs text-slate-600 mt-0.5">
                Tổ 1 · Gia đình trẻ ·{' '}
                {prefs.shortMeetingLabels ? 'Bàn-Chúa · NCSS' : 'Nhóm Bàn-Chúa · Đọc NCSS'}
              </div>
            </div>
          </div>

          {/* Mobile View Optimizations */}
          <div className="pt-4 border-t border-slate-100 space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-1">
              <Smartphone className="w-4 h-4 text-[#1E3A5F]" />
              <span>Tối ưu xem trên điện thoại</span>
            </div>

            <div className="divide-y divide-slate-100">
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
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Mặc định</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-6 rounded-lg bg-[#1E3A5F] text-sm font-medium text-white hover:bg-[#162C49] transition-colors"
            >
              Xong
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
