import React, { useEffect, useState } from 'react';
import { type User } from 'firebase/auth';
import {
  AlertTriangle,
  Cloud,
  CloudOff,
  Database,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import { BOOTSTRAP_ADMIN_EMAIL } from '../services/firebase';
import { isValidEmail } from '../services/dataService';
import { UserPermissionDoc, UserRoleType, WorkspaceMeta } from '../types';
import { SyncStatus } from '../hooks/useAppData';
import { PWAInstallButton } from './PWAInstallButton';
import { ConfirmModal } from './ConfirmModal';

interface AccountModalProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  workspace: WorkspaceMeta | null;
  syncStatus: SyncStatus;
  isAdmin: boolean;
  isLeader: boolean;
  isViewer: boolean;
  isPasscodeViewer?: boolean;
  viewerPassword?: string;
  isUnauthorized: boolean;
  assignedGroups: string[];
  allGroups: string[];
  userPermissions: UserPermissionDoc[];
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onEnterPasscodeViewer?: (password: string) => { ok: boolean; error?: string };
  onExitPasscodeViewer?: () => void;
  onSaveViewerPassword?: (password: string) => Promise<boolean>;
  onSaveUserPermission: (perm: UserPermissionDoc) => Promise<boolean>;
  onDeleteUserPermission: (email: string) => Promise<boolean>;
  onResetLocalDemo: () => void;
  onOpenDisplaySettings?: () => void;
  onOpenExcelImport?: () => void;
  onLoadDefault112?: () => Promise<void>;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  open,
  onClose,
  user,
  workspace,
  syncStatus,
  isAdmin,
  isLeader,
  isViewer,
  isPasscodeViewer = false,
  viewerPassword = '115',
  isUnauthorized,
  assignedGroups,
  allGroups,
  userPermissions,
  onSignIn,
  onSignOut,
  onEnterPasscodeViewer,
  onExitPasscodeViewer,
  onSaveViewerPassword,
  onSaveUserPermission,
  onDeleteUserPermission,
  onResetLocalDemo,
  onOpenDisplaySettings,
  onOpenExcelImport,
  onLoadDefault112,
}) => {
  const [emailInput, setEmailInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [roleInput, setRoleInput] = useState<UserRoleType>('leader');
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [editingEmail, setEditingEmail] = useState<string | null>(null);
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<string | null>(null);

  // Passcode viewer entry state
  const [viewerPwdInput, setViewerPwdInput] = useState('');
  const [showViewerPwdInput, setShowViewerPwdInput] = useState(false);
  const [viewerPwdErr, setViewerPwdErr] = useState('');

  // Admin viewer password config state
  const [adminPwdDraft, setAdminPwdDraft] = useState(viewerPassword);
  const [showAdminPwd, setShowAdminPwd] = useState(false);
  const [savingAdminPwd, setSavingAdminPwd] = useState(false);
  const [adminPwdErr, setAdminPwdErr] = useState('');

  useEffect(() => {
    setAdminPwdDraft(viewerPassword);
  }, [viewerPassword, open]);

  if (!open) return null;

  const handleEnterPasscode = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onEnterPasscodeViewer) return;
    const res = onEnterPasscodeViewer(viewerPwdInput);
    if (res.ok) {
      setViewerPwdInput('');
      setViewerPwdErr('');
      onClose();
    } else {
      setViewerPwdErr(res.error || 'Mật khẩu không đúng.');
    }
  };

  const handleSaveAdminPwd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveViewerPassword) return;
    const trimmed = adminPwdDraft.trim();
    if (!trimmed) {
      setAdminPwdErr('Mật khẩu không được để trống.');
      return;
    }
    setAdminPwdErr('');
    setSavingAdminPwd(true);
    try {
      await onSaveViewerPassword(trimmed);
    } finally {
      setSavingAdminPwd(false);
    }
  };

  const resetForm = () => {
    setEmailInput('');
    setNameInput('');
    setRoleInput('leader');
    setSelectedGroups([]);
    setEditingEmail(null);
    setFormErr('');
  };

  const toggleGroup = (group: string) => {
    setSelectedGroups((prev) =>
      prev.includes(group) ? prev.filter((g) => g !== group) : [...prev, group]
    );
  };

  const handleEditPerm = (perm: UserPermissionDoc) => {
    setEditingEmail(perm.email);
    setEmailInput(perm.email);
    setNameInput(perm.displayName || '');
    setRoleInput(perm.email === BOOTSTRAP_ADMIN_EMAIL ? 'admin' : perm.role);
    setSelectedGroups(perm.role === 'leader' ? [...perm.assignedGroups] : []);
    setFormErr('');
  };

  const handleSubmitPerm = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = emailInput.trim().toLowerCase();
    if (!isValidEmail(cleaned)) {
      setFormErr('Email Google chưa đúng định dạng (vd: to1@gmail.com).');
      return;
    }
    const finalRole: UserRoleType = cleaned === BOOTSTRAP_ADMIN_EMAIL ? 'admin' : roleInput;
    if (finalRole === 'leader' && selectedGroups.length === 0) {
      setFormErr('Vui lòng chọn ít nhất 1 Tổ phụ trách cho Tổ trưởng.');
      return;
    }

    setFormErr('');
    setBusy(true);
    try {
      const ok = await onSaveUserPermission({
        email: cleaned,
        role: finalRole,
        assignedGroups: finalRole === 'leader' ? selectedGroups : [],
        displayName: nameInput.trim(),
      });
      if (ok) resetForm();
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokeTarget) return;
    const email = revokeTarget;
    setRevokeTarget(null);
    setBusy(true);
    try {
      await onDeleteUserPermission(email);
      if (editingEmail === email) resetForm();
    } finally {
      setBusy(false);
    }
  };

  const hasRootInList = userPermissions.some((p) => p.email === BOOTSTRAP_ADMIN_EMAIL);
  const displayedPermissions: UserPermissionDoc[] = hasRootInList
    ? userPermissions
    : [
        {
          email: BOOTSTRAP_ADMIN_EMAIL,
          role: 'admin',
          assignedGroups: [],
          displayName: 'Quản trị viên gốc',
        },
        ...userPermissions,
      ];

  const roleSummaryLabel = isAdmin
    ? 'Quản trị viên (Toàn quyền)'
    : isLeader
    ? `Tổ trưởng — ${assignedGroups.length > 0 ? assignedGroups.join(', ') : 'Chưa phân tổ'}`
    : isPasscodeViewer
    ? 'Chỉ xem — Mật khẩu dùng chung (Không được chỉnh sửa)'
    : isViewer
    ? 'Chỉ xem (Không được chỉnh sửa)'
    : isUnauthorized
    ? 'Chưa được cấp quyền'
    : 'Chế độ Khách (cục bộ)';

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-2.5 sm:p-4">
      <div className="w-[95vw] sm:w-full sm:max-w-xl max-h-[85dvh] overflow-y-auto rounded-2xl bg-white shadow-xl border border-slate-200">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 bg-white border-b border-slate-100 px-4 sm:px-6 py-3.5 sm:py-4">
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

        <div className="p-4 sm:p-6 space-y-4 sm:space-y-5">
          {/* Status Summary */}
          <div className="flex items-start gap-3 pb-4 border-b border-slate-100">
            <div
              className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                isUnauthorized
                  ? 'bg-amber-100 text-amber-800'
                  : syncStatus.mode === 'cloud'
                  ? 'bg-[#E8F0FE] text-[#1E3A8A]'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {isUnauthorized ? (
                <Lock className="w-5 h-5" />
              ) : syncStatus.mode === 'cloud' ? (
                <Cloud className="w-5 h-5" />
              ) : (
                <CloudOff className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-slate-900">
                {user ? user.displayName || 'Tài khoản Google' : 'Chế độ Khách (cục bộ)'}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 break-all">
                {user
                  ? user.email
                  : 'Dữ liệu hiện lưu ngay trên thiết bị này. Đăng nhập Google để đồng bộ realtime.'}
              </div>
              <div
                className={`mt-1.5 text-xs font-semibold ${
                  isUnauthorized
                    ? 'text-amber-800'
                    : isAdmin
                    ? 'text-[#1E3A5F]'
                    : isLeader
                    ? 'text-emerald-800'
                    : isViewer
                    ? 'text-slate-700'
                    : 'text-slate-600'
                }`}
              >
                Vai trò: {roleSummaryLabel}
              </div>
              {workspace && !isUnauthorized && (
                <div className="mt-0.5 text-[11px] text-slate-500">
                  Kho dữ liệu: {workspace.name}
                </div>
              )}
            </div>
          </div>

          {isUnauthorized && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950 leading-relaxed">
              Tài khoản chưa được cấp quyền. Vui lòng liên hệ Quản trị viên (
              <strong className="font-semibold">{BOOTSTRAP_ADMIN_EMAIL}</strong>) để được phân tổ.
            </div>
          )}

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

          {/* Auth CTA & Admin Data Actions */}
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

              {isPasscodeViewer ? (
                <button
                  type="button"
                  onClick={() => {
                    onExitPasscodeViewer?.();
                    onClose();
                  }}
                  className="w-full min-h-[42px] flex items-center justify-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-900 hover:bg-amber-100 transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Thoát chế độ Chỉ xem</span>
                </button>
              ) : (
                <>
                  {onEnterPasscodeViewer && (
                    <form
                      onSubmit={handleEnterPasscode}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5"
                    >
                      <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                        <KeyRound className="w-3.5 h-3.5 text-[#1E3A5F]" />
                        <span>Vào xem bằng mật khẩu (Chỉ xem)</span>
                      </label>
                      <div className="flex items-center gap-2">
                        <div className="relative flex-1 min-w-0">
                          <input
                            type={showViewerPwdInput ? 'text' : 'password'}
                            value={viewerPwdInput}
                            onChange={(e) => {
                              setViewerPwdInput(e.target.value);
                              if (viewerPwdErr) setViewerPwdErr('');
                            }}
                            maxLength={64}
                            placeholder="Nhập mật khẩu..."
                            autoComplete="off"
                            className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white pl-3 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                          />
                          <button
                            type="button"
                            onClick={() => setShowViewerPwdInput((v) => !v)}
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700"
                            aria-label={showViewerPwdInput ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                          >
                            {showViewerPwdInput ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                        <button
                          type="submit"
                          className="min-h-[40px] shrink-0 rounded-lg bg-slate-800 px-4 text-xs sm:text-sm font-medium text-white hover:bg-slate-900 transition-colors whitespace-nowrap"
                        >
                          Vào xem
                        </button>
                      </div>
                      {viewerPwdErr && (
                        <p className="text-xs font-medium text-red-700">{viewerPwdErr}</p>
                      )}
                    </form>
                  )}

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
                </>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {isAdmin && onLoadDefault112 && (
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
              {isAdmin && onOpenExcelImport && (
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
              {isPasscodeViewer && (
                <button
                  type="button"
                  onClick={() => {
                    onExitPasscodeViewer?.();
                    onClose();
                  }}
                  className="w-full min-h-[42px] flex items-center justify-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-900 hover:bg-amber-100 transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Thoát chế độ Chỉ xem</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-lg border border-red-200 bg-red-50/50 px-4 py-2.5 text-sm font-medium text-red-700 hover:bg-red-50 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                <span>Đăng xuất</span>
              </button>
            </div>
          )}

          {/* RBAC Account & Group Assignment Manager (Admin Only) */}
          {isAdmin && (
            <div className="pt-4 border-t border-slate-200 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#1E3A5F]" />
                  <h3 className="text-sm font-semibold text-slate-900">
                    Quản lý tài khoản &amp; Phân tổ
                  </h3>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {displayedPermissions.length} tài khoản
                </span>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                <strong>Tổ trưởng</strong> chỉ được điểm danh đúng tổ phụ trách (các tổ khác và tab Thống kê chỉ xem).{' '}
                <strong>Chỉ xem</strong> được xem toàn bộ dữ liệu và xuất báo cáo nhưng không thể chỉnh sửa.
              </p>

              <form onSubmit={handleSubmitPerm} className="space-y-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Email Google <span className="text-red-600">*</span>
                    </label>
                    <input
                      type="email"
                      value={emailInput}
                      disabled={editingEmail !== null}
                      onChange={(e) => setEmailInput(e.target.value)}
                      placeholder="vd: to1@gmail.com"
                      className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 disabled:bg-slate-100 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Tên gợi nhớ (tuỳ chọn)
                    </label>
                    <input
                      type="text"
                      value={nameInput}
                      maxLength={80}
                      onChange={(e) => setNameInput(e.target.value)}
                      placeholder="vd: Anh Minh — Tổ 1"
                      className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Vai trò
                  </label>
                  <select
                    value={roleInput}
                    disabled={editingEmail === BOOTSTRAP_ADMIN_EMAIL}
                    onChange={(e) => setRoleInput(e.target.value as UserRoleType)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 disabled:bg-slate-100 focus:border-[#1E3A5F] focus:outline-none"
                  >
                    <option value="viewer">Chỉ xem (viewer)</option>
                    <option value="leader">Tổ trưởng (leader)</option>
                    <option value="admin">Quản trị viên (admin)</option>
                  </select>
                </div>

                {roleInput === 'leader' && editingEmail !== BOOTSTRAP_ADMIN_EMAIL && (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-[11px] font-semibold text-slate-600">
                        Tổ phụ trách ({selectedGroups.length} đã chọn)
                      </label>
                      {selectedGroups.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedGroups([])}
                          className="text-[11px] text-[#1E3A5F] hover:underline"
                        >
                          Bỏ chọn
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-[160px] overflow-y-auto p-1.5 bg-white rounded-lg border border-slate-200">
                      {allGroups.map((g) => {
                        const checked = selectedGroups.includes(g);
                        return (
                          <label
                            key={g}
                            className={`min-h-[40px] flex items-center gap-2 px-2.5 py-2 rounded-md text-xs font-medium cursor-pointer select-none transition-colors ${
                              checked
                                ? 'bg-[#E8F0FE] text-[#1E3A8A]'
                                : 'text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleGroup(g)}
                              className="h-4 w-4 rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F]"
                            />
                            <span className="truncate">{g}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                {formErr && <p className="text-xs font-medium text-red-700">{formErr}</p>}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={busy}
                    className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 text-sm font-medium text-white hover:bg-[#162C49] disabled:opacity-50"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{editingEmail ? 'Cập nhật quyền' : 'Thêm / Cập nhật'}</span>
                  </button>
                  {editingEmail && (
                    <button
                      type="button"
                      onClick={resetForm}
                      className="min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Hủy sửa
                    </button>
                  )}
                </div>
              </form>

              <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-white">
                {displayedPermissions.map((perm) => {
                  const isRoot = perm.email === BOOTSTRAP_ADMIN_EMAIL;
                  return (
                    <li
                      key={perm.email}
                      className="flex items-start justify-between gap-2 px-3.5 py-2.5 text-sm"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-slate-900 break-all">
                          {perm.email}
                          {perm.displayName && (
                            <span className="ml-1.5 text-xs font-normal text-slate-500">
                              ({perm.displayName})
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-600">
                          {perm.role === 'admin' ? (
                            <span className="font-semibold text-[#1E3A5F]">
                              Quản trị viên{isRoot ? ' gốc (mặc định)' : ''}
                            </span>
                          ) : perm.role === 'viewer' ? (
                            <span className="font-medium text-slate-700">
                              Chỉ xem · Toàn bộ dữ liệu (không chỉnh sửa)
                            </span>
                          ) : (
                            <span>
                              <strong className="font-medium text-emerald-800">Tổ trưởng</strong>
                              {' · '}
                              {perm.assignedGroups.length > 0
                                ? perm.assignedGroups.join(', ')
                                : 'Chưa gán tổ'}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        {!isRoot && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleEditPerm(perm)}
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#1E3A5F]"
                            aria-label={`Chỉnh sửa ${perm.email}`}
                            title="Sửa phân quyền"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                        )}
                        {!isRoot && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setRevokeTarget(perm.email)}
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-700"
                            aria-label={`Thu hồi quyền ${perm.email}`}
                            title="Thu hồi quyền"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>

              {/* Shared Viewer Password Setting (Admin Only, stored at settings/appConfig) */}
              {onSaveViewerPassword && (
                <form
                  onSubmit={handleSaveAdminPwd}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5"
                >
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#1E3A5F]" />
                    <h4 className="text-xs sm:text-sm font-semibold text-slate-900">
                      Mật khẩu chế độ Chỉ xem (dùng chung)
                    </h4>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Lưu tại Firestore <code className="font-mono text-slate-700">settings/appConfig</code>. Nếu chưa đặt sẽ dùng mặc định <strong>115</strong>. Để người xem đọc dữ liệu Cloud thời gian thực, hãy thêm email Google với vai trò <strong>Chỉ xem</strong> ở bảng trên.
                  </p>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1 min-w-0">
                      <input
                        type={showAdminPwd ? 'text' : 'password'}
                        value={adminPwdDraft}
                        onChange={(e) => {
                          setAdminPwdDraft(e.target.value);
                          if (adminPwdErr) setAdminPwdErr('');
                        }}
                        maxLength={64}
                        placeholder="Nhập mật khẩu chỉ xem..."
                        className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white pl-3 pr-9 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAdminPwd((v) => !v)}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700"
                        aria-label={showAdminPwd ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      >
                        {showAdminPwd ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                    <button
                      type="submit"
                      disabled={savingAdminPwd}
                      className="min-h-[40px] shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 text-xs sm:text-sm font-medium text-white hover:bg-[#162C49] disabled:opacity-50 whitespace-nowrap"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{savingAdminPwd ? 'Đang lưu...' : 'Lưu'}</span>
                    </button>
                  </div>
                  {adminPwdErr && (
                    <p className="text-xs font-medium text-red-700">{adminPwdErr}</p>
                  )}
                </form>
              )}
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

      <ConfirmModal
        open={!!revokeTarget}
        title="Thu hồi quyền tài khoản?"
        description={`Tài khoản "${revokeTarget ?? ''}" sẽ không còn quyền truy cập dữ liệu Điểm Danh Tân Phú cho đến khi được cấp quyền lại.`}
        confirmLabel="Thu hồi quyền"
        cancelLabel="Hủy"
        danger
        onConfirm={() => void handleConfirmRevoke()}
        onCancel={() => setRevokeTarget(null)}
      />
    </div>
  );
};
