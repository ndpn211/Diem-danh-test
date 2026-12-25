import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CloudUpload,
  Download,
  GitCompare,
  HardDrive,
  Loader2,
  RotateCcw,
  Upload,
  UserMinus,
  UserPen,
  UserPlus,
  X,
} from 'lucide-react';
import { LocalStoreState, WorkspaceMeta } from '../types';
import {
  BackupFileMeta,
  BackupKind,
  BackupSnapshot,
  buildBackupSnapshot,
  downloadSnapshotAsLocalFile,
  parseBackupJsonFile,
} from '../services/googleDriveBackup';
import { computeBackupDiff } from '../utils/backupDiff';
import { RestoreBackupSummary } from '../services/dataService';
import { useBackButton } from '../hooks/useBackButton';

type ModalTab = 'backup' | 'diff';

interface GoogleDriveBackupModalProps {
  open: boolean;
  onClose: () => void;
  workspace: WorkspaceMeta | null;
  userEmail: string;
  store: LocalStoreState;
  onRestore: (
    data: LocalStoreState,
    onProgress?: (stage: string) => void
  ) => Promise<RestoreBackupSummary>;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

function formatDateTimeVN(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso || '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

export const GoogleDriveBackupModal: React.FC<GoogleDriveBackupModalProps> = ({
  open,
  onClose,
  workspace,
  userEmail,
  store,
  onRestore,
  onToast,
}) => {
  const workspaceId = workspace?.id || 'tan-phu';
  const workspaceName = workspace?.name || 'PN Tân Phú';

  const [activeTab, setActiveTab] = useState<ModalTab>('backup');

  // Local JSON file inputs & diff snapshots
  const restoreFileInputRef = useRef<HTMLInputElement | null>(null);
  const diffBaseFileInputRef = useRef<HTMLInputElement | null>(null);
  const diffTargetFileInputRef = useRef<HTMLInputElement | null>(null);
  const [localDiffBase, setLocalDiffBase] = useState<{ name: string; snapshot: BackupSnapshot } | null>(null);
  const [localDiffTarget, setLocalDiffTarget] = useState<{ name: string; snapshot: BackupSnapshot } | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [diffError, setDiffError] = useState<string | null>(null);

  // Restore confirmation preview state
  const [restoreTargetMeta, setRestoreTargetMeta] = useState<BackupFileMeta | null>(null);
  const [restoreTargetSnapshot, setRestoreTargetSnapshot] = useState<BackupSnapshot | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restoreStage, setRestoreStage] = useState('');

  useBackButton(open, () => {
    if (!restoring) onClose();
  });
  useBackButton(Boolean(restoreTargetMeta && restoreTargetSnapshot), () => {
    if (!restoring) {
      setRestoreTargetMeta(null);
      setRestoreTargetSnapshot(null);
    }
  });

  const handleLocalDownload = (backupType: BackupKind) => {
    setLocalError(null);
    const { snapshot, filename } = buildBackupSnapshot({
      workspaceId,
      workspaceName,
      backupType,
      createdBy: userEmail,
      store,
    });
    downloadSnapshotAsLocalFile(snapshot, filename);
    onToast(`Đã tải xuống file sao lưu "${filename}" (0 lượt đọc Firestore).`);
  };

  const handlePickRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLocalError(null);
    try {
      const snap = await parseBackupJsonFile(file, workspaceId, workspaceName);
      setRestoreTargetMeta({
        id: `local_${Date.now()}`,
        name: file.name,
        backupType: snap.backupType,
        periodKey: '',
        createdTime: snap.createdAt,
        modifiedTime: snap.createdAt,
        sizeBytes: file.size,
        summary: snap.summary,
      });
      setRestoreTargetSnapshot(snap);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể đọc file sao lưu JSON.';
      setLocalError(msg);
      onToast(msg, 'error');
    }
  };

  const handlePickDiffFile = async (
    slot: 'base' | 'target',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setDiffError(null);
    setLocalError(null);
    try {
      const snap = await parseBackupJsonFile(file, workspaceId, workspaceName);
      if (slot === 'base') {
        setLocalDiffBase({ name: file.name, snapshot: snap });
      } else {
        setLocalDiffTarget({ name: file.name, snapshot: snap });
      }
      onToast(`Đã nạp "${file.name}" để so sánh.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể đọc file JSON để so sánh.';
      setDiffError(msg);
      onToast(msg, 'error');
    }
  };

  const currentStats = useMemo(
    () => ({
      membersCount: store.members.length,
      activeCount: store.members.filter((m) => m.isActive !== false).length,
      attendanceWeeksCount: Object.keys(store.attendance).length,
      targetsYearsCount: Object.keys(store.targets).length,
      followupsCount: Object.keys(store.followups).length,
    }),
    [store]
  );

  const handleConfirmRestore = async () => {
    if (!restoreTargetSnapshot || restoring) return;
    setRestoring(true);
    setRestoreStage('Đang chuẩn bị khôi phục...');
    try {
      await onRestore(restoreTargetSnapshot.data, (stage) => setRestoreStage(stage));
      setRestoreTargetMeta(null);
      setRestoreTargetSnapshot(null);
    } catch {
      // Error already shown by useAppData toast
    } finally {
      setRestoring(false);
      setRestoreStage('');
    }
  };

  const diffResult = useMemo(() => {
    if (!localDiffBase) return null;
    const targetState = localDiffTarget ? localDiffTarget.snapshot.data : store;
    return computeBackupDiff(localDiffBase.snapshot.data, targetState);
  }, [localDiffBase, localDiffTarget, store]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-3 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Sao lưu và xem thay đổi"
        className="w-[96vw] sm:w-full sm:max-w-3xl max-h-[88dvh] flex flex-col rounded-3xl bg-m3-surface-low text-m3-on-surface shadow-xl overflow-hidden m3-transition"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 bg-m3-surface-low border-b border-m3-outline-variant/50 px-5 sm:px-6 py-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-m3-primary-container text-m3-on-primary-container flex items-center justify-center shrink-0">
              <HardDrive className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-m3-on-surface truncate">
                Sao lưu &amp; Xem thay đổi ({workspaceName})
              </h2>
              <p className="text-[0.65rem] text-m3-on-surface-variant truncate">
                0 lượt đọc Firestore · File JSON dùng ngay (lưu vào máy / Files / Drive / iCloud)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={restoring}
            className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center rounded-full text-m3-on-surface-variant hover:bg-m3-surface-high disabled:opacity-40 transition-colors"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Hidden local file inputs */}
        <input
          ref={restoreFileInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => void handlePickRestoreFile(e)}
        />
        <input
          ref={diffBaseFileInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => void handlePickDiffFile('base', e)}
        />
        <input
          ref={diffTargetFileInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => void handlePickDiffFile('target', e)}
        />

        {/* Sub-tabs */}
        <div className="px-5 sm:px-6 pt-3 pb-2 bg-m3-surface-low border-b border-m3-outline-variant/40 shrink-0">
          <div className="inline-flex p-1 rounded-full bg-m3-surface gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('backup')}
              className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-full px-4 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'backup'
                  ? 'bg-m3-primary text-m3-on-primary'
                  : 'text-m3-on-surface-variant hover:text-m3-on-surface'
              }`}
            >
              <CloudUpload className="w-4 h-4" />
              <span>Sao lưu &amp; Khôi phục</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('diff')}
              className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-full px-4 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'diff'
                  ? 'bg-m3-primary text-m3-on-primary'
                  : 'text-m3-on-surface-variant hover:text-m3-on-surface'
              }`}
            >
              <GitCompare className="w-4 h-4" />
              <span>Xem thay đổi</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
          {localError && (
            <div className="rounded-2xl bg-m3-error-container text-m3-on-error-container p-3.5 text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="min-w-0 leading-relaxed break-words">{localError}</div>
            </div>
          )}

          {/* TAB 1: BACKUP & RESTORE */}
          {activeTab === 'backup' && (
            <div className="rounded-2xl bg-m3-surface p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-xs font-semibold text-m3-on-surface flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-m3-primary" />
                  <span>Sao lưu nhanh bằng file JSON (0 lượt đọc Firestore)</span>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                <div className="rounded-xl bg-m3-surface-low px-3 py-2">
                  <div className="text-lg font-bold tabular-nums text-m3-on-surface">
                    {currentStats.membersCount}
                  </div>
                  <div className="text-[0.65rem] text-m3-on-surface-variant">Thành viên</div>
                </div>
                <div className="rounded-xl bg-m3-surface-low px-3 py-2">
                  <div className="text-lg font-bold tabular-nums text-m3-on-surface">
                    {currentStats.attendanceWeeksCount}
                  </div>
                  <div className="text-[0.65rem] text-m3-on-surface-variant">Tuần điểm danh</div>
                </div>
                <div className="rounded-xl bg-m3-surface-low px-3 py-2">
                  <div className="text-lg font-bold tabular-nums text-m3-on-surface">
                    {currentStats.targetsYearsCount}
                  </div>
                  <div className="text-[0.65rem] text-m3-on-surface-variant">Năm mục tiêu</div>
                </div>
                <div className="rounded-xl bg-m3-surface-low px-3 py-2">
                  <div className="text-lg font-bold tabular-nums text-m3-on-surface">
                    {currentStats.followupsCount}
                  </div>
                  <div className="text-[0.65rem] text-m3-on-surface-variant">Mục chăm sóc</div>
                </div>
              </div>

              {/* Instant JSON Download button */}
              <div className="pt-1">
                <button
                  type="button"
                  disabled={restoring}
                  onClick={() => handleLocalDownload('manual')}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full bg-m3-primary text-m3-on-primary hover:bg-m3-primary-hover px-5 text-xs sm:text-sm font-semibold disabled:opacity-60 transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>Tải file sao lưu JSON</span>
                </button>
              </div>

              {/* Local JSON Restore action */}
              <div className="pt-2 border-t border-m3-outline-variant/40 flex items-center justify-between gap-3 flex-wrap">
                <p className="text-[0.65rem] text-m3-on-surface-variant">
                  Lưu file tải về vào <strong>Google Drive / iCloud / Files</strong> trên điện thoại để cất trữ lâu dài.
                </p>
                <button
                  type="button"
                  disabled={restoring}
                  onClick={() => restoreFileInputRef.current?.click()}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-full bg-m3-primary-container text-m3-on-primary-container hover:brightness-95 px-4 text-xs font-semibold disabled:opacity-60 transition-all shrink-0"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Chọn file JSON để Khôi phục</span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: VIEW CHANGES (DIFF) */}
          {activeTab === 'diff' && (
            <div className="space-y-4">
              <div className="rounded-2xl bg-m3-surface p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-xs font-semibold text-m3-on-surface flex items-center gap-1.5">
                    <GitCompare className="w-4 h-4 text-m3-primary" />
                    <span>So sánh từ file sao lưu JSON trên máy</span>
                  </div>
                  {(localDiffBase || localDiffTarget) && (
                    <button
                      type="button"
                      onClick={() => {
                        setLocalDiffBase(null);
                        setLocalDiffTarget(null);
                      }}
                      className="text-[0.65rem] font-medium text-m3-primary hover:underline"
                    >
                      Xóa file đã chọn
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="rounded-xl bg-m3-surface-low p-3 space-y-2">
                    <div className="text-[0.65rem] font-semibold text-m3-on-surface-variant">
                      Mốc gốc (Bản cũ hơn)
                    </div>
                    <button
                      type="button"
                      onClick={() => diffBaseFileInputRef.current?.click()}
                      className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container text-m3-on-primary-container px-3 text-xs font-semibold hover:brightness-95 transition-all"
                    >
                      <Upload className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        {localDiffBase ? localDiffBase.name : 'Chọn file JSON cũ'}
                      </span>
                    </button>
                  </div>

                  <div className="rounded-xl bg-m3-surface-low p-3 space-y-2">
                    <div className="text-[0.65rem] font-semibold text-m3-on-surface-variant">
                      Mốc so sánh (Mặc định: Hiện tại)
                    </div>
                    <button
                      type="button"
                      onClick={() => diffTargetFileInputRef.current?.click()}
                      className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-surface-high text-m3-on-surface px-3 text-xs font-medium hover:bg-m3-surface-highest transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        {localDiffTarget
                          ? localDiffTarget.name
                          : `Dữ liệu hiện tại (${currentStats.membersCount} người)`}
                      </span>
                    </button>
                  </div>
                </div>
              </div>

              {diffError && (
                <div className="rounded-2xl bg-m3-error-container text-m3-on-error-container p-3.5 text-xs">
                  {diffError}
                </div>
              )}

              {diffResult && (
                <div className="space-y-4">
                  {/* Summary Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="rounded-2xl bg-m3-primary-container/60 p-3.5">
                      <div className="flex items-center gap-1.5 text-[0.65rem] font-semibold text-m3-on-primary-container">
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Mới thêm</span>
                      </div>
                      <div className="mt-1 text-2xl font-bold tabular-nums text-m3-on-primary-container">
                        +{diffResult.addedMembers.length}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-m3-error-container/70 p-3.5">
                      <div className="flex items-center gap-1.5 text-[0.65rem] font-semibold text-m3-on-error-container">
                        <UserMinus className="w-3.5 h-3.5" />
                        <span>Bị xóa</span>
                      </div>
                      <div className="mt-1 text-2xl font-bold tabular-nums text-m3-on-error-container">
                        -{diffResult.removedMembers.length}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-m3-tertiary-container/80 p-3.5">
                      <div className="flex items-center gap-1.5 text-[0.65rem] font-semibold text-m3-on-tertiary-container">
                        <UserPen className="w-3.5 h-3.5" />
                        <span>Sửa thông tin</span>
                      </div>
                      <div className="mt-1 text-2xl font-bold tabular-nums text-m3-on-tertiary-container">
                        {diffResult.modifiedMembers.length}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-m3-secondary-container/85 p-3.5">
                      <div className="flex items-center gap-1.5 text-[0.65rem] font-semibold text-m3-on-secondary-container">
                        <GitCompare className="w-3.5 h-3.5" />
                        <span>Lượt điểm danh</span>
                      </div>
                      <div className="mt-1 text-2xl font-bold tabular-nums text-m3-on-secondary-container">
                        {diffResult.attendance.totalSlotChanges}
                      </div>
                    </div>
                  </div>

                  {diffResult.totalChanges === 0 && (
                    <div className="rounded-2xl bg-m3-surface p-6 text-center text-sm text-m3-on-surface-variant">
                      Không phát hiện thay đổi nào giữa 2 mốc dữ liệu này.
                    </div>
                  )}

                  {/* Added Members */}
                  {diffResult.addedMembers.length > 0 && (
                    <div className="rounded-2xl bg-m3-surface p-4 space-y-2.5">
                      <h4 className="text-xs sm:text-sm font-semibold text-m3-on-surface flex items-center gap-2">
                        <UserPlus className="w-4 h-4 text-m3-primary" />
                        <span>Thành viên mới thêm ({diffResult.addedMembers.length})</span>
                      </h4>
                      <ul className="divide-y divide-m3-outline-variant/40">
                        {diffResult.addedMembers.map((m) => (
                          <li
                            key={m.id}
                            className="py-2 flex items-center justify-between gap-2 text-xs sm:text-sm"
                          >
                            <span className="font-medium text-m3-on-surface">{m.fullName}</span>
                            <span className="text-[0.65rem] text-m3-on-surface-variant shrink-0">
                              {m.group} · {m.category}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Removed Members */}
                  {diffResult.removedMembers.length > 0 && (
                    <div className="rounded-2xl bg-m3-surface p-4 space-y-2.5">
                      <h4 className="text-xs sm:text-sm font-semibold text-m3-on-surface flex items-center gap-2">
                        <UserMinus className="w-4 h-4 text-m3-error" />
                        <span>Thành viên bị xóa ({diffResult.removedMembers.length})</span>
                      </h4>
                      <ul className="divide-y divide-m3-outline-variant/40">
                        {diffResult.removedMembers.map((m) => (
                          <li
                            key={m.id}
                            className="py-2 flex items-center justify-between gap-2 text-xs sm:text-sm"
                          >
                            <span className="font-medium text-m3-on-surface line-through opacity-80">
                              {m.fullName}
                            </span>
                            <span className="text-[0.65rem] text-m3-on-surface-variant shrink-0">
                              {m.group} · {m.category}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Modified Members */}
                  {diffResult.modifiedMembers.length > 0 && (
                    <div className="rounded-2xl bg-m3-surface p-4 space-y-2.5">
                      <h4 className="text-xs sm:text-sm font-semibold text-m3-on-surface flex items-center gap-2">
                        <UserPen className="w-4 h-4 text-m3-tertiary" />
                        <span>Thành viên thay đổi thông tin ({diffResult.modifiedMembers.length})</span>
                      </h4>
                      <ul className="divide-y divide-m3-outline-variant/40">
                        {diffResult.modifiedMembers.map((m) => (
                          <li key={m.id} className="py-2.5 space-y-1">
                            <div className="text-xs sm:text-sm font-medium text-m3-on-surface">
                              {m.fullName}{' '}
                              <span className="text-[0.65rem] font-normal text-m3-on-surface-variant">
                                ({m.group})
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {m.changes.map((ch) => (
                                <span
                                  key={ch.field}
                                  className="inline-flex items-center gap-1 rounded-full bg-m3-tertiary-container/70 text-m3-on-tertiary-container px-2.5 py-0.5 text-[0.65rem]"
                                >
                                  <span className="font-semibold">{ch.label}:</span>
                                  <span className="opacity-80">{ch.from}</span>
                                  <ArrowRight className="w-3 h-3 shrink-0" />
                                  <span className="font-semibold">{ch.to}</span>
                                </span>
                              ))}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Attendance Changes */}
                  {diffResult.attendance.totalSlotChanges > 0 && (
                    <div className="rounded-2xl bg-m3-surface p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <h4 className="text-xs sm:text-sm font-semibold text-m3-on-surface">
                          Thay đổi điểm danh ({diffResult.attendance.changedWeeksCount} tuần)
                        </h4>
                        <div className="flex items-center gap-2 text-[0.65rem] font-semibold tabular-nums">
                          <span className="rounded-full bg-m3-primary-container text-m3-on-primary-container px-2.5 py-0.5">
                            +{diffResult.attendance.totalAdded} tích có mặt
                          </span>
                          <span className="rounded-full bg-m3-error-container text-m3-on-error-container px-2.5 py-0.5">
                            -{diffResult.attendance.totalRemoved} bỏ tích
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {diffResult.attendance.byMeeting
                          .filter((mt) => mt.total > 0)
                          .map((mt) => (
                            <div
                              key={mt.key}
                              className="rounded-xl bg-m3-surface-low px-3 py-2 flex items-center justify-between gap-2 text-xs"
                            >
                              <span className="font-medium text-m3-on-surface">{mt.label}</span>
                              <span className="tabular-nums font-semibold shrink-0 flex items-center gap-2">
                                {mt.added > 0 && (
                                  <span className="text-m3-primary">+{mt.added}</span>
                                )}
                                {mt.removed > 0 && (
                                  <span className="text-m3-error">-{mt.removed}</span>
                                )}
                              </span>
                            </div>
                          ))}
                      </div>

                      {diffResult.attendance.byWeek.length > 0 && (
                        <div className="pt-2 border-t border-m3-outline-variant/40">
                          <div className="text-[0.65rem] font-semibold text-m3-on-surface-variant mb-1.5">
                            Theo tuần:
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {diffResult.attendance.byWeek.slice(0, 12).map((w) => (
                              <span
                                key={w.weekKey}
                                className="inline-flex items-center gap-1 rounded-full bg-m3-surface-high px-2.5 py-1 text-[0.65rem] tabular-nums"
                              >
                                <span className="font-mono font-semibold text-m3-on-surface">
                                  {w.weekKey}
                                </span>
                                <span className="text-m3-on-surface-variant">
                                  ({w.total} lượt)
                                </span>
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Follow-ups & Targets subtle footer */}
                  {(diffResult.followupsDelta.added > 0 ||
                    diffResult.followupsDelta.removed > 0 ||
                    diffResult.targetsDelta.baseYears !== diffResult.targetsDelta.currentYears) && (
                    <div className="rounded-2xl bg-m3-surface px-4 py-3 text-xs text-m3-on-surface-variant flex flex-wrap gap-x-4 gap-y-1">
                      <span>
                        Chăm sóc: {diffResult.followupsDelta.baseCount} →{' '}
                        {diffResult.followupsDelta.currentCount} (+{diffResult.followupsDelta.added} / -{diffResult.followupsDelta.removed})
                      </span>
                      <span>
                        Mục tiêu: {diffResult.targetsDelta.baseYears} →{' '}
                        {diffResult.targetsDelta.currentYears} năm
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Restore Preview & Confirmation Dialog */}
      {restoreTargetMeta && restoreTargetSnapshot && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-3 sm:p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Xác nhận khôi phục dữ liệu"
            className="w-[95vw] sm:w-full sm:max-w-md rounded-3xl bg-m3-surface-low text-m3-on-surface p-5 sm:p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-m3-error-container text-m3-on-error-container flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-m3-on-surface">
                  Xác nhận khôi phục dữ liệu?
                </h3>
                <p className="mt-1 text-xs text-m3-on-surface-variant leading-relaxed">
                  Thao tác này sẽ <strong>ghi đè toàn bộ</strong> dữ liệu hiện tại trên Firestore bằng bản sao lưu đã chọn.
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-m3-surface p-4 space-y-2 text-xs">
              <div className="font-semibold text-m3-on-surface break-all">
                {restoreTargetMeta.name}
              </div>
              <div className="text-m3-on-surface-variant">
                Ngày tạo: <strong className="text-m3-on-surface">{formatDateTimeVN(restoreTargetSnapshot.createdAt)}</strong>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1 tabular-nums">
                <div className="rounded-xl bg-m3-surface-low px-3 py-2">
                  <div className="text-[0.65rem] text-m3-on-surface-variant">Thành viên</div>
                  <div className="font-bold text-m3-on-surface">
                    {restoreTargetSnapshot.summary.membersCount}{' '}
                    <span className="font-normal text-[0.65rem] text-m3-on-surface-variant">
                      (hiện có {currentStats.membersCount})
                    </span>
                  </div>
                </div>
                <div className="rounded-xl bg-m3-surface-low px-3 py-2">
                  <div className="text-[0.65rem] text-m3-on-surface-variant">Tuần điểm danh</div>
                  <div className="font-bold text-m3-on-surface">
                    {restoreTargetSnapshot.summary.attendanceWeeksCount}{' '}
                    <span className="font-normal text-[0.65rem] text-m3-on-surface-variant">
                      (hiện có {currentStats.attendanceWeeksCount})
                    </span>
                  </div>
                </div>
                <div className="rounded-xl bg-m3-surface-low px-3 py-2">
                  <div className="text-[0.65rem] text-m3-on-surface-variant">Năm mục tiêu</div>
                  <div className="font-bold text-m3-on-surface">
                    {restoreTargetSnapshot.summary.targetsYearsCount}
                  </div>
                </div>
                <div className="rounded-xl bg-m3-surface-low px-3 py-2">
                  <div className="text-[0.65rem] text-m3-on-surface-variant">Mục chăm sóc</div>
                  <div className="font-bold text-m3-on-surface">
                    {restoreTargetSnapshot.summary.followupsCount}
                  </div>
                </div>
              </div>
            </div>

            {restoring && (
              <div className="rounded-xl bg-m3-primary-container/50 px-3.5 py-2.5 text-xs font-medium text-m3-on-primary-container flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>{restoreStage || 'Đang khôi phục...'}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={restoring}
                onClick={() => {
                  setRestoreTargetMeta(null);
                  setRestoreTargetSnapshot(null);
                }}
                className="min-h-[42px] px-5 rounded-full bg-m3-surface-high text-sm font-medium text-m3-on-surface hover:bg-m3-surface-highest disabled:opacity-50 transition-colors"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={restoring}
                onClick={() => void handleConfirmRestore()}
                className="min-h-[42px] px-5 rounded-full bg-m3-error text-white text-sm font-semibold hover:opacity-90 disabled:opacity-60 inline-flex items-center gap-1.5 transition-opacity"
              >
                {restoring ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RotateCcw className="w-4 h-4" />
                )}
                <span>{restoring ? 'Đang khôi phục...' : 'Khôi phục ngay'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
