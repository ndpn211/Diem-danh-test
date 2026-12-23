import React from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useBackButton } from '../hooks/useBackButton';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Hủy',
  danger = false,
  onConfirm,
  onCancel,
}) => {
  useBackButton(open, onCancel);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-3 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-[95vw] sm:w-full sm:max-w-sm max-h-[85dvh] overflow-y-auto rounded-3xl bg-m3-surface-low text-m3-on-surface p-5 sm:p-6 shadow-xl m3-transition"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            {danger && (
              <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-m3-error-container text-m3-on-error-container">
                <AlertTriangle className="w-5 h-5" />
              </div>
            )}
            <div>
              <h3 className="text-base font-semibold text-m3-on-surface">{title}</h3>
              <p className="mt-1.5 text-sm text-m3-on-surface-variant leading-relaxed">{description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[38px] min-w-[38px] -m-1.5 flex items-center justify-center rounded-full text-m3-on-surface-variant hover:bg-m3-surface-high transition-colors shrink-0"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[42px] px-5 py-2 rounded-full bg-m3-surface-high text-sm font-medium text-m3-on-surface hover:bg-m3-surface-highest transition-colors"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`min-h-[42px] px-5 py-2 rounded-full text-sm font-medium transition-colors ${
              danger
                ? 'bg-m3-error text-white hover:opacity-90'
                : 'bg-m3-primary text-m3-on-primary hover:bg-m3-primary-hover'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
