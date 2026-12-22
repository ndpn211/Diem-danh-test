import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  CloudUpload,
  Download,
  FolderOpen,
  GitCompare,
  HardDrive,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  Trash2,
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
  DEFAULT_MAX_BACKUPS,
  deleteBackupFromDrive,
  downloadBackupFromDrive,
  downloadSnapshotAsLocalFile,
  ensureBackupFolder,
  formatFileSize,
  getBackupFolderName,
  hasValidCachedDriveToken,
  listDriveBackups,
  parseBackupJsonFile,
  pruneOldDriveBackups,
  requestGoogleDriveToken,
  uploadBackupToDrive,
} from '../services/googleDriveBackup';
import { computeBackupDiff } from '../utils/backupDiff';
import { RestoreBackupSummary } from '../services/dataService';
import { ConfirmModal } from './ConfirmModal';

type ModalTab = 'backup' | 'diff';
type DiffMode = 'weekly' | 'monthly' | 'custom';

const CURRENT_SENTINEL = '__CURRENT__';
const AUTO_PRUNE_PREF_KEY = 'diem_danh_drive_auto_prune_12';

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

function getBackupTypeBadge(type: BackupKind): { label: string; className: string } {
  if (type === 'weekly') {
    return {
      label: 'Tuần',
      className: 'bg-m3-primary-container text-m3-on-primary-container',
    };
  }
  if (type === 'monthly') {
    return {
      label: 'Tháng',
      className: 'bg-m3-secondary-container text-m3-on-secondary-container',
    };
  }
  return {
    label: 'Thủ công',
    className: 'bg-m3-tertiary-container text-m3-on-tertiary-container',
  };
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
  const folderName = getBackupFolderName(workspaceId);

  const [activeTab, setActiveTab] = useState<ModalTab>('backup');
  const [showDriveSection, setShowDriveSection] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [backups, setBackups] = useState<BackupFileMeta[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [uploadingKind, setUploadingKind] = useState<BackupKind | null>(null);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [autoPrune, setAutoPrune] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(AUTO_PRUNE_PREF_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [pruning, setPruning] = useState(false);

  // Local JSON file inputs & diff snapshots (works immediately with zero OAuth / zero 403!)
  const restoreFileInputRef = useRef<HTMLInputElement | null>(null);
  const diffBaseFileInputRef = useRef<HTMLInputElement | null>(null);
  const diffTargetFileInputRef = useRef<HTMLInputElement | null>(null);
  const [localDiffBase, setLocalDiffBase] = useState<{ name: string; snapshot: BackupSnapshot } | null>(null);
  const [localDiffTarget, setLocalDiffTarget] = useState<{ name: string; snapshot: BackupSnapshot } | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  // Snapshot download cache (in-memory for current modal session)
  const [snapshotCache, setSnapshotCache] = useState<Record<string, BackupSnapshot>>({});

  // Diff state (Drive)
  const [diffMode, setDiffMode] = useState<DiffMode>('weekly');
  const [baseFileId, setBaseFileId] = useState<string>('');
  const [targetFileId, setTargetFileId] = useState<string>(CURRENT_SENTINEL);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);

  // Restore confirmation preview state
  const [restoreTargetMeta, setRestoreTargetMeta] = useState<BackupFileMeta | null>(null);
  const [restoreTargetSnapshot, setRestoreTargetSnapshot] = useState<BackupSnapshot | null>(null);
  const [restorePreparingId, setRestorePreparingId] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restoreStage, setRestoreStage] = useState('');

  // Delete confirmation state
  const [deleteTarget, setDeleteTarget] = useState<BackupFileMeta | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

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

  const latestWeekly = useMemo(
    () => backups.find((b) => b.backupType === 'weekly') || null,
    [backups]
  );
  const latestMonthly = useMemo(
    () => backups.find((b) => b.backupType === 'monthly') || null,
    [backups]
  );

  const handleToggleAutoPrune = () => {
    setAutoPrune((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(AUTO_PRUNE_PREF_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const refreshBackups = useCallback(
    async (activeToken: string, existingFolderId?: string | null) => {
      setLoadingList(true);
      setDriveError(null);
      try {
        let fid = existingFolderId || null;
        if (!fid) {
          const folder = await ensureBackupFolder(activeToken, workspaceId);
          fid = folder.id;
          setFolderId(fid);
        }
        const files = await listDriveBackups(activeToken, fid);
        setBackups(files);
        return { files, folderId: fid };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Không thể đọc danh sách sao lưu trên Google Drive.';
        setDriveError(msg);
        throw err;
      } finally {
        setLoadingList(false);
      }
    },
    [workspaceId]
  );

  // Auto-load if cached valid token already exists
  useEffect(() => {
    if (!open) return;
    if (token && folderId) {
      void refreshBackups(token, folderId).catch(() => {});
      return;
    }
    if (hasValidCachedDriveToken(userEmail)) {
      void (async () => {
        try {
          const t = await requestGoogleDriveToken(false);
          setToken(t);
          await refreshBackups(t, null);
        } catch {
          // Wait for explicit user click
        }
      })();
    }
  }, [open, userEmail, token, folderId, refreshBackups]);

  const handleConnectDrive = async (forceConsent = false) => {
    setConnecting(true);
    setDriveError(null);
    try {
      const t = await requestGoogleDriveToken(forceConsent);
      setToken(t);
      const { files } = await refreshBackups(t, null);
      onToast(`Đã kết nối Google Drive (${files.length} bản sao lưu trong ${folderName}).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Kết nối Google Drive không thành công.';
      if (!msg.includes('popup-closed-by-user')) {
        setDriveError(msg);
        onToast(msg, 'error');
      }
    } finally {
      setConnecting(false);
    }
  };

  const ensureSession = async (): Promise<{ token: string; folderId: string }> => {
    const activeToken = token && hasValidCachedDriveToken(userEmail)
      ? token
      : await requestGoogleDriveToken(false);
    if (activeToken !== token) setToken(activeToken);
    let activeFolderId = folderId;
    if (!activeFolderId) {
      const folder = await ensureBackupFolder(activeToken, workspaceId);
      activeFolderId = folder.id;
      setFolderId(activeFolderId);
    }
    return { token: activeToken, folderId: activeFolderId };
  };

  const fetchSnapshotCached = useCallback(
    async (fileId: string): Promise<BackupSnapshot> => {
      if (snapshotCache[fileId]) return snapshotCache[fileId];
      const { token: activeToken } = await ensureSession();
      const snap = await downloadBackupFromDrive(activeToken, fileId);
      setSnapshotCache((prev) => ({ ...prev, [fileId]: snap }));
      return snap;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [snapshotCache, token, folderId, userEmail, workspaceId]
  );

  const handleCreateBackup = async (backupType: BackupKind) => {
    setUploadingKind(backupType);
    setDriveError(null);
    try {
      const session = await ensureSession();
      // Read directly from browser state/cache — zero Firestore reads!
      const { snapshot, filename, periodKey } = buildBackupSnapshot({
        workspaceId,
        workspaceName,
        backupType,
        createdBy: userEmail,
        store,
      });

      const uploaded = await uploadBackupToDrive({
        token: session.token,
        folderId: session.folderId,
        filename,
        periodKey,
        snapshot,
        upsertByName: backupType !== 'manual',
      });

      // Cache uploaded snapshot locally for instant diff
      setSnapshotCache((prev) => ({ ...prev, [uploaded.id]: snapshot }));

      const { files } = await refreshBackups(session.token, session.folderId);
      let prunedCount = 0;
      if (autoPrune && files.length > DEFAULT_MAX_BACKUPS) {
        prunedCount = await pruneOldDriveBackups(session.token, files, DEFAULT_MAX_BACKUPS);
        if (prunedCount > 0) {
          await refreshBackups(session.token, session.folderId);
        }
      }

      const typeText =
        backupType === 'weekly'
          ? 'bản sao lưu tuần'
          : backupType === 'monthly'
          ? 'bản sao lưu tháng'
          : 'bản sao lưu thủ công';
      onToast(
        `Đã lưu ${typeText} (${filename})${prunedCount > 0 ? ` · Đã dọn ${prunedCount} bản cũ` : ''}.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sao lưu lên Google Drive thất bại.';
      if (!msg.includes('popup-closed-by-user')) {
        setDriveError(msg);
        onToast(msg, 'error');
      }
    } finally {
      setUploadingKind(null);
    }
  };

  const handleManualPrune = async () => {
    if (backups.length <= DEFAULT_MAX_BACKUPS) return;
    setPruning(true);
    try {
      const session = await ensureSession();
      const deleted = await pruneOldDriveBackups(session.token, backups, DEFAULT_MAX_BACKUPS);
      await refreshBackups(session.token, session.folderId);
      onToast(`Đã xóa ${deleted} bản sao lưu cũ, giữ lại ${DEFAULT_MAX_BACKUPS} bản gần nhất.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể dọn bản sao lưu cũ.';
      setDriveError(msg);
      onToast(msg, 'error');
    } finally {
      setPruning(false);
    }
  };

  const handleDownloadLocal = async (file: BackupFileMeta) => {
    try {
      const snap = await fetchSnapshotCached(file.id);
      downloadSnapshotAsLocalFile(snap, file.name);
      onToast(`Đã tải xuống ${file.name}.`, 'info');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể tải file sao lưu.';
      onToast(msg, 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    setDeletingId(target.id);
    try {
      const session = await ensureSession();
      await deleteBackupFromDrive(session.token, target.id);
      setSnapshotCache((prev) => {
        const next = { ...prev };
        delete next[target.id];
        return next;
      });
      await refreshBackups(session.token, session.folderId);
      onToast(`Đã xóa bản sao lưu ${target.name}.`, 'info');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể xóa bản sao lưu.';
      setDriveError(msg);
      onToast(msg, 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const handlePrepareRestore = async (file: BackupFileMeta) => {
    setRestorePreparingId(file.id);
    setDriveError(null);
    try {
      const snap = await fetchSnapshotCached(file.id);
      setRestoreTargetMeta(file);
      setRestoreTargetSnapshot(snap);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể đọc nội dung bản sao lưu để xem trước.';
      setDriveError(msg);
      onToast(msg, 'error');
    } finally {
      setRestorePreparingId(null);
    }
  };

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

  // Sync quick diff modes to file IDs
  useEffect(() => {
    if (activeTab !== 'diff') return;
    if (diffMode === 'weekly') {
      setBaseFileId(latestWeekly?.id || backups[0]?.id || '');
      setTargetFileId(CURRENT_SENTINEL);
    } else if (diffMode === 'monthly') {
      setBaseFileId(latestMonthly?.id || backups[0]?.id || '');
      setTargetFileId(CURRENT_SENTINEL);
    } else if (diffMode === 'custom') {
      if (!baseFileId && backups.length > 0) {
        setBaseFileId(backups[backups.length > 1 ? 1 : 0].id);
      }
      if (!targetFileId) {
        setTargetFileId(CURRENT_SENTINEL);
      }
    }
  }, [activeTab, diffMode, latestWeekly, latestMonthly, backups, baseFileId, targetFileId]);

  // Download needed snapshots when comparing
  useEffect(() => {
    if (!open || activeTab !== 'diff' || !token) return;
    const neededIds = [baseFileId, targetFileId].filter(
      (id) => id && id !== CURRENT_SENTINEL && !snapshotCache[id]
    );
    if (neededIds.length === 0) return;

    let cancelled = false;
    setDiffLoading(true);
    setDiffError(null);
    (async () => {
      try {
        for (const id of neededIds) {
          await fetchSnapshotCached(id);
          if (cancelled) return;
        }
      } catch (err) {
        if (!cancelled) {
          setDiffError(err instanceof Error ? err.message : 'Không thể tải dữ liệu bản sao lưu để so sánh.');
        }
      } finally {
        if (!cancelled) setDiffLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, activeTab, token, baseFileId, targetFileId, snapshotCache, fetchSnapshotCached]);

  const diffResult = useMemo(() => {
    if (localDiffBase) {
      const targetState = localDiffTarget ? localDiffTarget.snapshot.data : store;
      return computeBackupDiff(localDiffBase.snapshot.data, targetState);
    }
    if (!baseFileId || !targetFileId) return null;
    if (baseFileId === targetFileId) return null;
    const baseState = baseFileId === CURRENT_SENTINEL ? store : snapshotCache[baseFileId]?.data;
    const targetState = targetFileId === CURRENT_SENTINEL ? store : snapshotCache[targetFileId]?.data;
    if (!baseState || !targetState) return null;
    return computeBackupDiff(baseState, targetState);
  }, [localDiffBase, localDiffTarget, baseFileId, targetFileId, store, snapshotCache]);

  const openDiffWithFile = (file: BackupFileMeta) => {
    setDiffMode('custom');
    setBaseFileId(file.id);
    setTargetFileId(CURRENT_SENTINEL);
    setActiveTab('diff');
  };

  if (!open) return null;

  const isConnected = !!token;
  const isOverLimit = backups.length > DEFAULT_MAX_BACKUPS;

  const getFileOptionLabel = (b: BackupFileMeta) => {
    const typeLabel = getBackupTypeBadge(b.backupType).label;
    const countText = b.summary?.membersCount !== undefined ? ` · ${b.summary.membersCount} người` : '';
    return `[${typeLabel}] ${b.name} (${formatDateTimeVN(b.modifiedTime)}${countText})`;
  };

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-3 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Sao lưu Google Drive và xem thay đổi"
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

          {driveError && (
            <div className="rounded-2xl bg-m3-error-container text-m3-on-error-container p-3.5 text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="min-w-0 leading-relaxed break-words">{driveError}</div>
            </div>
          )}

          {/* TAB 1: BACKUP & RESTORE */}
          {activeTab === 'backup' && (
            <>
              {/* Current browser cache stats + Instant Local JSON Backup (Primary, Zero OAuth / Zero 403!) */}
              <div className="rounded-2xl bg-m3-surface p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-xs font-semibold text-m3-on-surface flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-m3-primary" />
                    <span>Sao lưu nhanh bằng file JSON (không cần cấp quyền Google · 0 lỗi 403)</span>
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

                {/* 3 Instant JSON Download buttons */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                  <button
                    type="button"
                    disabled={restoring}
                    onClick={() => handleLocalDownload('weekly')}
                    className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full bg-m3-primary text-m3-on-primary hover:bg-m3-primary-hover px-4 text-xs sm:text-sm font-semibold disabled:opacity-60 transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    <span>Tải JSON Tuần</span>
                  </button>
                  <button
                    type="button"
                    disabled={restoring}
                    onClick={() => handleLocalDownload('monthly')}
                    className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full bg-m3-secondary-container text-m3-on-secondary-container hover:brightness-95 px-4 text-xs sm:text-sm font-semibold disabled:opacity-60 transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    <span>Tải JSON Tháng</span>
                  </button>
                  <button
                    type="button"
                    disabled={restoring}
                    onClick={() => handleLocalDownload('manual')}
                    className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest px-4 text-xs sm:text-sm font-semibold disabled:opacity-60 transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    <span>Tải JSON Thủ công</span>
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

              {/* Optional Google Drive Direct Sync (collapsible so users never hit 403 accidentally) */}
              <div className="rounded-2xl bg-m3-surface/70 border border-m3-outline-variant/40 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowDriveSection((v) => !v)}
                  className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left text-xs font-semibold text-m3-on-surface-variant hover:text-m3-on-surface transition-colors"
                >
                  <span className="inline-flex items-center gap-2">
                    <FolderOpen className="w-4 h-4 text-m3-primary" />
                    <span>Tùy chọn nâng cao: Đồng bộ trực tiếp Google Drive ({folderName})</span>
                  </span>
                  <span className="text-[0.65rem] font-medium">
                    {showDriveSection ? 'Ẩn ▲' : 'Mở ▼'}
                  </span>
                </button>

                {showDriveSection && (
                  <div className="px-4 pb-4 pt-1 space-y-3 border-t border-m3-outline-variant/30">
                    {!isConnected ? (
                      <div className="text-center space-y-2.5 py-2">
                        <p className="text-[0.65rem] text-m3-on-surface-variant max-w-md mx-auto leading-relaxed">
                          Lưu ý: Project Firebase do AI Studio tạo có thể bị chặn quyền <code className="font-mono">drive.file</code> (lỗi 403). Nếu gặp lỗi này, hãy dùng mục <strong>Tải JSON</strong> ở trên.
                        </p>
                        <button
                          type="button"
                          disabled={connecting}
                          onClick={() => void handleConnectDrive(false)}
                          className="min-h-[40px] inline-flex items-center gap-2 rounded-full bg-m3-surface-high hover:bg-m3-surface-highest px-5 text-xs font-semibold text-m3-on-surface disabled:opacity-60 transition-colors"
                        >
                          {connecting ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <HardDrive className="w-3.5 h-3.5" />
                          )}
                          <span>{connecting ? 'Đang kết nối...' : 'Kết nối Google Drive'}</span>
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-[0.65rem] text-m3-primary font-semibold">
                            Đã kết nối thư mục {folderName}
                          </span>
                          <button
                            type="button"
                            disabled={loadingList}
                            onClick={() => void refreshBackups(token, folderId).catch(() => {})}
                            className="inline-flex items-center gap-1 rounded-full bg-m3-surface-high hover:bg-m3-surface-highest px-3 py-1 text-[0.65rem] font-medium text-m3-on-surface transition-colors"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
                            <span>Làm mới Drive</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <button
                            type="button"
                            disabled={!!uploadingKind || restoring}
                            onClick={() => void handleCreateBackup('weekly')}
                            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary text-m3-on-primary hover:bg-m3-primary-hover px-3 text-xs font-semibold disabled:opacity-60 transition-colors"
                          >
                            {uploadingKind === 'weekly' ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Calendar className="w-3.5 h-3.5" />
                            )}
                            <span>Upload Tuần</span>
                          </button>
                          <button
                            type="button"
                            disabled={!!uploadingKind || restoring}
                            onClick={() => void handleCreateBackup('monthly')}
                            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-secondary-container text-m3-on-secondary-container hover:brightness-95 px-3 text-xs font-semibold disabled:opacity-60 transition-colors"
                          >
                            {uploadingKind === 'monthly' ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <History className="w-3.5 h-3.5" />
                            )}
                            <span>Upload Tháng</span>
                          </button>
                          <button
                            type="button"
                            disabled={!!uploadingKind || restoring}
                            onClick={() => void handleCreateBackup('manual')}
                            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest px-3 text-xs font-semibold disabled:opacity-60 transition-colors"
                          >
                            {uploadingKind === 'manual' ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <CloudUpload className="w-3.5 h-3.5" />
                            )}
                            <span>Upload Thủ công</span>
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                          <label className="inline-flex items-center gap-2 text-[0.65rem] text-m3-on-surface-variant cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={autoPrune}
                              onChange={handleToggleAutoPrune}
                              className="h-4 w-4 rounded accent-[#4F6D5A]"
                            />
                            <span>Tự động giữ tối đa {DEFAULT_MAX_BACKUPS} bản gần nhất</span>
                          </label>
                          {isOverLimit && (
                            <button
                              type="button"
                              disabled={pruning}
                              onClick={() => void handleManualPrune()}
                              className="inline-flex items-center gap-1 rounded-full bg-m3-tertiary-container text-m3-on-tertiary-container px-3 py-1 text-[0.65rem] font-semibold hover:opacity-90 disabled:opacity-60 transition-opacity"
                            >
                              {pruning ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Trash2 className="w-3 h-3" />
                              )}
                              <span>Dọn {backups.length - DEFAULT_MAX_BACKUPS} bản cũ</span>
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Backup file list on Google Drive */}
              {isConnected && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 px-1">
                    <h3 className="text-sm font-semibold text-m3-on-surface">
                      Danh sách bản sao lưu trên Drive ({backups.length})
                    </h3>
                    <span className="text-[0.65rem] text-m3-on-surface-variant">
                      Tối đa khuyến nghị: {DEFAULT_MAX_BACKUPS} bản
                    </span>
                  </div>

                  {loadingList && backups.length === 0 ? (
                    <div className="rounded-2xl bg-m3-surface p-6 text-center text-xs text-m3-on-surface-variant flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-m3-primary" />
                      <span>Đang tải danh sách từ Google Drive...</span>
                    </div>
                  ) : backups.length === 0 ? (
                    <div className="rounded-2xl bg-m3-surface p-6 text-center text-xs text-m3-on-surface-variant">
                      Chưa có bản sao lưu nào trong <strong className="text-m3-on-surface">{folderName}</strong>. Hãy nhấn <strong>Sao lưu Tuần</strong> hoặc <strong>Sao lưu Thủ công</strong> ở trên để tạo bản đầu tiên.
                    </div>
                  ) : (
                    <ul className="space-y-2">
                      {backups.map((file) => {
                        const badge = getBackupTypeBadge(file.backupType);
                        const isPreparing = restorePreparingId === file.id;
                        const isDeleting = deletingId === file.id;
                        return (
                          <li
                            key={file.id}
                            className="rounded-2xl bg-m3-surface px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span
                                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[0.65rem] font-semibold ${badge.className}`}
                                >
                                  {badge.label}
                                </span>
                                <span className="text-xs sm:text-sm font-medium text-m3-on-surface break-all">
                                  {file.name}
                                </span>
                              </div>
                              <div className="mt-1 flex items-center gap-x-3 gap-y-0.5 flex-wrap text-[0.65rem] text-m3-on-surface-variant tabular-nums">
                                <span>{formatDateTimeVN(file.modifiedTime)}</span>
                                {file.summary?.membersCount !== undefined && (
                                  <span>{file.summary.membersCount} thành viên</span>
                                )}
                                {file.summary?.attendanceWeeksCount !== undefined && (
                                  <span>{file.summary.attendanceWeeksCount} tuần</span>
                                )}
                                <span>{formatFileSize(file.sizeBytes)}</span>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                              <button
                                type="button"
                                onClick={() => openDiffWithFile(file)}
                                className="min-h-[36px] inline-flex items-center gap-1 rounded-full bg-m3-surface-high hover:bg-m3-surface-highest px-3 text-[0.65rem] font-medium text-m3-on-surface transition-colors"
                                title="So sánh với dữ liệu hiện tại"
                              >
                                <GitCompare className="w-3.5 h-3.5 text-m3-primary" />
                                <span>So sánh</span>
                              </button>
                              <button
                                type="button"
                                disabled={isPreparing || restoring}
                                onClick={() => void handlePrepareRestore(file)}
                                className="min-h-[36px] inline-flex items-center gap-1 rounded-full bg-m3-primary-container hover:brightness-95 px-3 text-[0.65rem] font-semibold text-m3-on-primary-container disabled:opacity-60 transition-all"
                                title="Xem trước & Khôi phục lên Firestore"
                              >
                                {isPreparing ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <RotateCcw className="w-3.5 h-3.5" />
                                )}
                                <span>Khôi phục</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDownloadLocal(file)}
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full bg-m3-surface-high hover:bg-m3-surface-highest text-m3-on-surface-variant transition-colors"
                                title="Tải file JSON về máy"
                                aria-label={`Tải về ${file.name}`}
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => setDeleteTarget(file)}
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-m3-on-surface-variant hover:bg-m3-error-container hover:text-m3-on-error-container disabled:opacity-50 transition-colors"
                                title="Xóa bản sao lưu"
                                aria-label={`Xóa ${file.name}`}
                              >
                                {isDeleting ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </>
          )}

          {/* TAB 2: VIEW CHANGES (DIFF) — works offline with local JSON files OR connected Google Drive */}
          {activeTab === 'diff' && (
            <div className="space-y-4">
              {/* Local JSON file comparison card (Zero OAuth / Zero 403!) */}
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

              {/* Google Drive Quick Compare Modes (only shown when connected & no local base file chosen) */}
              {isConnected && !localDiffBase && (
              <div className="rounded-2xl bg-m3-surface p-4 space-y-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setDiffMode('weekly')}
                    className={`min-h-[38px] rounded-full px-4 text-xs font-semibold transition-colors ${
                      diffMode === 'weekly'
                        ? 'bg-m3-primary text-m3-on-primary'
                        : 'bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest'
                    }`}
                  >
                    So với tuần trước
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiffMode('monthly')}
                    className={`min-h-[38px] rounded-full px-4 text-xs font-semibold transition-colors ${
                      diffMode === 'monthly'
                        ? 'bg-m3-primary text-m3-on-primary'
                        : 'bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest'
                    }`}
                  >
                    So với tháng trước
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiffMode('custom')}
                    className={`min-h-[38px] rounded-full px-4 text-xs font-semibold transition-colors ${
                      diffMode === 'custom'
                        ? 'bg-m3-primary text-m3-on-primary'
                        : 'bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest'
                    }`}
                  >
                    Chọn 2 bản bất kỳ
                  </button>
                </div>

                {backups.length === 0 ? (
                  <p className="text-xs text-m3-on-surface-variant">
                    Chưa có bản sao lưu nào trên Google Drive để so sánh. Vui lòng tạo ít nhất 1 bản sao lưu trước.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[0.65rem] font-semibold text-m3-on-surface-variant mb-1">
                        Mốc gốc (Cũ hơn)
                      </label>
                      <select
                        value={baseFileId}
                        onChange={(e) => {
                          setDiffMode('custom');
                          setBaseFileId(e.target.value);
                        }}
                        className="w-full min-h-[42px] rounded-full bg-m3-surface-high px-3.5 text-xs text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                      >
                        <option value={CURRENT_SENTINEL}>
                          Dữ liệu hiện tại ({currentStats.membersCount} người)
                        </option>
                        {backups.map((b) => (
                          <option key={b.id} value={b.id}>
                            {getFileOptionLabel(b)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[0.65rem] font-semibold text-m3-on-surface-variant mb-1">
                        Mốc so sánh (Mới hơn)
                      </label>
                      <select
                        value={targetFileId}
                        onChange={(e) => {
                          setDiffMode('custom');
                          setTargetFileId(e.target.value);
                        }}
                        className="w-full min-h-[42px] rounded-full bg-m3-surface-high px-3.5 text-xs text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                      >
                        <option value={CURRENT_SENTINEL}>
                          Dữ liệu hiện tại ({currentStats.membersCount} người)
                        </option>
                        {backups.map((b) => (
                          <option key={b.id} value={b.id}>
                            {getFileOptionLabel(b)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {diffMode === 'weekly' && !latestWeekly && backups.length > 0 && (
                  <p className="text-[0.65rem] text-m3-tertiary">
                    Chưa có bản sao lưu loại <strong>Tuần</strong> — đang dùng bản sao lưu gần nhất để so sánh.
                  </p>
                )}
                {diffMode === 'monthly' && !latestMonthly && backups.length > 0 && (
                  <p className="text-[0.65rem] text-m3-tertiary">
                    Chưa có bản sao lưu loại <strong>Tháng</strong> — đang dùng bản sao lưu gần nhất để so sánh.
                  </p>
                )}
              </div>
              )}

              {diffError && (
                <div className="rounded-2xl bg-m3-error-container text-m3-on-error-container p-3.5 text-xs">
                  {diffError}
                </div>
              )}

              {diffLoading ? (
                <div className="rounded-2xl bg-m3-surface p-8 text-center text-xs text-m3-on-surface-variant flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-m3-primary" />
                  <span>Đang tải bản sao lưu và tính toán thay đổi trực tiếp trên trình duyệt...</span>
                </div>
              ) : baseFileId && targetFileId && baseFileId === targetFileId ? (
                <div className="rounded-2xl bg-m3-surface p-6 text-center text-xs text-m3-on-surface-variant">
                  Vui lòng chọn 2 mốc dữ liệu khác nhau để xem sự thay đổi.
                </div>
              ) : diffResult ? (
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
              ) : null}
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

      {/* Delete Backup Confirmation */}
      <ConfirmModal
        open={!!deleteTarget}
        title="Xóa bản sao lưu trên Drive?"
        description={`Bản sao lưu "${deleteTarget?.name ?? ''}" sẽ bị xóa vĩnh viễn khỏi thư mục ${folderName} trên Google Drive.`}
        confirmLabel="Xóa bản sao lưu"
        cancelLabel="Hủy"
        danger
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
