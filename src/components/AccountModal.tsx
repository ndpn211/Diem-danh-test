import React, { useState } from 'react';
import { type User } from 'firebase/auth';
import {
  AlertTriangle,
  Cloud,
  CloudOff,
  Database,
  FileSpreadsheet,
  LogIn,
  LogOut,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Type,
  UploadCloud,
  X,
} from 'lucide-react';
import { MAX_LEADERS } from '../services/firebase';
import { isValidEmail } from '../services/dataService';
import { WorkspaceMeta } from '../types';
import { SyncStatus } from '../hooks/useAppData';
import { PWAInstallButton } from './PWAInstallButton';

interface AccountModalProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  workspace: WorkspaceMeta | null;
  syncStatus: SyncStatus;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSaveLeaders: (emails: string[]) => Promise<void>;
  onPushLocalToCloud: () => Promise<void>;
  onResetLocalDemo: () => void;
  onOpenDisplaySettings?: () => void;
  isBootstrapAdmin?: boolean;
  onOpenExcelImport?: () => void;
  onLoadDefault112?: () => Promise<void>;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  open,
  onClose,
  user,
  workspace,
  syncStatus,
  onSignIn,
  onSignOut,
  onSaveLeaders,
  onPushLocalToCloud,
  onResetLocalDemo,
  onOpenDisplaySettings,
  isBootstrapAdmin = false,
  onOpenExcelImport,
  onLoadDefault112,
}) => {
  const [newEmail, setNewEmail] = useState('');
  const [emailErr, setEmailErr] = useState('');
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const leaderEmails = workspace?.leaderEmails ?? [];
  const canManageLeaders = !!user && !!workspace && syncStatus.isWorkspaceOwner;

  const handleAddLeader = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newEmail.trim().toLowerCase();
    if (!isValidEmail(cleaned)) {
      setEmailErr('Email chưa đúng định dạng.');
      return;
    }
    if (leaderEmails.includes(cleaned)) {
      setEmailErr('Email này đã có trong danh sách phụ trách.');
      return;
    }
    if (leaderEmails.length >= MAX_LEADERS) {
      setEmailErr(`Chỉ hỗ trợ tối đa ${MAX_LEADERS} người phụ trách.`);
      return;
    }
    setEmailErr('');
    setBusy(true);
    try {
      await onSaveLeaders([...leaderEmails, cleaned]);
      setNewEmail('');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveLeader = async (email: string) => {
    if (!workspace || email === workspace.ownerEmail) return;
    setBusy(true);
    try {
      await onSaveLeaders(leaderEmails.filter((e) => e !== email));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-0 sm:p-4">
      <div className="w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white shadow-xl border border-slate-200">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 bg-white border-b border-slate-100 px-6 py-4">
          <h2 className="text-base font-semibold text-slate-900">Tài khoản &amp; Đồng bộ</h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Status Summary */}
          <div className="flex items-start gap-3 pb-5 border-b border-slate-100">
            <div
              className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                syncStatus.mode === 'cloud'
                  ? 'bg-[#E8F0FE] text-[#1E3A8A]'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {syncStatus.mode === 'cloud' ? (
                <Cloud className="w-5 h-5" />
              ) : (
                <CloudOff className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-slate-900">
                {user ? user.displayName || 'Tài khoản phụ trách' : 'Chế độ Khách (cục bộ)'}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 break-all">
                {user
                  ? user.email
                  : 'Dữ liệu hiện lưu ngay trên thiết bị này. Đăng nhập Google để đồng bộ realtime.'}
              </div>
              {workspace && (
                <div className="mt-1.5 text-xs font-medium text-[#1E3A5F]">
                  Kho dữ liệu: {workspace.name}
                  {!syncStatus.isSharedWorkspace && (
                    <span className="text-amber-700 font-normal">
                      {' '}
                      · Chưa được mời vào nhóm Tân Phú (đang dùng kho riêng)
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {syncStatus.error && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-900">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="font-semibold">{syncStatus.error.summary}</div>
                  <p className="mt-1 text-red-800 leading-relaxed break-words">
                    {syncStatus.error.detail}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Auth CTA */}
          {!user ? (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => void onSignIn()}
                className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-lg bg-[#1E3A5F] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#162C49] transition-colors"
              >
                <LogIn className="w-4 h-4" />
                <span>Đăng nhập Google (Đồng bộ Cloud)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onResetLocalDemo();
                  onClose();
                }}
                className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Khôi phục dữ liệu mẫu cục bộ</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {isBootstrapAdmin && onLoadDefault112 && (
                <button
                  type="button"
                  disabled={syncStatus.syncing}
                  onClick={() => void onLoadDefault112()}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-lg bg-[#1E3A5F] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#162C49] disabled:opacity-60 transition-colors"
                >
                  <Database className="w-4 h-4 shrink-0" />
                  <span>
                    {syncStatus.syncing
                      ? 'Đang đồng bộ 112 thành viên...'
                      : 'Nạp dữ liệu mặc định (112 người)'}
                  </span>
                </button>
              )}
              {isBootstrapAdmin && onOpenExcelImport && (
                <button
                  type="button"
                  disabled={syncStatus.syncing}
                  onClick={onOpenExcelImport}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-lg border border-[#1E3A5F]/30 bg-[#E8F0FE]/50 px-4 py-2.5 text-sm font-medium text-[#1E3A5F] hover:bg-[#E8F0FE] disabled:opacity-60 transition-colors"
                >
                  <FileSpreadsheet className="w-4 h-4 shrink-0" />
                  <span>Nhập dữ liệu từ Excel (.xlsx / .csv)</span>
                </button>
              )}
              {!isBootstrapAdmin && (
                <button
                  type="button"
                  disabled={syncStatus.syncing}
                  onClick={() => void onPushLocalToCloud()}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60 transition-colors"
                >
                  <UploadCloud className="w-4 h-4" />
                  <span>
                    {syncStatus.syncing
                      ? 'Đang đồng bộ...'
                      : 'Đẩy dữ liệu cục bộ lên Cloud'}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-lg border border-red-200 bg-red-50/50 px-4 py-2.5 text-sm font-medium text-red-700 hover:bg-red-50 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                <span>Đăng xuất (chuyển về Khách)</span>
              </button>
            </div>
          )}

          {/* Leader Management (max 10) */}
          {canManageLeaders && workspace && (
            <div className="pt-4 border-t border-slate-100 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#1E3A5F]" />
                  <h3 className="text-sm font-semibold text-slate-900">
                    Người phụ trách đồng bộ
                  </h3>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {leaderEmails.length}/{MAX_LEADERS}
                </span>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                Thêm Gmail của các anh/chị phụ trách (tối đa 10 người) để cùng điểm danh, chỉnh sửa và xem báo cáo thời gian thực có lưu đệm offline.
              </p>

              <form onSubmit={handleAddLeader} className="flex gap-2">
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="vd: phutrach@gmail.com"
                  className="flex-1 min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                />
                <button
                  type="submit"
                  disabled={busy || leaderEmails.length >= MAX_LEADERS}
                  className="min-h-[42px] flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 text-sm font-medium text-white hover:bg-[#162C49] disabled:opacity-50 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>Thêm</span>
                </button>
              </form>
              {emailErr && <p className="text-xs text-red-700">{emailErr}</p>}

              <ul className="divide-y divide-slate-100 border-t border-slate-100">
                {leaderEmails.map((em) => {
                  const isOwnerEmail = em === workspace.ownerEmail;
                  return (
                    <li
                      key={em}
                      className="flex items-center justify-between gap-2 py-2.5 text-sm"
                    >
                      <div className="min-w-0 truncate">
                        <span className="text-slate-800">{em}</span>
                        {isOwnerEmail && (
                          <span className="ml-2 text-xs text-slate-500">· Quản trị viên</span>
                        )}
                      </div>
                      {!isOwnerEmail && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRemoveLeader(em)}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-700 transition-colors"
                          aria-label={`Gỡ ${em}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Display & Font Size Settings Shortcut */}
          {onOpenDisplaySettings && (
            <div className="pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={onOpenDisplaySettings}
                className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors"
              >
                <Type className="w-4 h-4 text-[#1E3A5F]" />
                <span>Tùy chỉnh hiển thị &amp; cỡ chữ</span>
              </button>
            </div>
          )}

          {/* PWA Install Option */}
          <div className="pt-4 border-t border-slate-100">
            <PWAInstallButton variant="full" />
          </div>
        </div>
      </div>
    </div>
  );
};
