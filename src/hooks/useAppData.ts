import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  buildSeedAttendance,
  buildSeedStore,
  SEED_MEMBERS,
  SEED_TARGETS_2026,
  SEED_TARGETS_2027,
} from '../data/seedData';
import {
  auth,
  BOOTSTRAP_ADMIN_EMAIL,
  formatFirestoreErrorForUser,
  signInWithGoogle,
  signOutUser,
  type SyncErrorInfo,
  testConnection,
} from '../services/firebase';
import {
  batchImportToCloud,
  type BatchImportProgress,
  type BatchImportSummary,
  deleteFollowUpCloud,
  deleteMembersCloud,
  type ExcelImportMode,
  resolveUserWorkspace,
  saveAttendanceWeekCloud,
  saveFollowUpCloud,
  saveMemberCloud,
  saveTargetsCloud,
  seedDefaultTanPhuToCloud,
  subscribeWorkspace,
  updateWorkspaceLeaders,
  uploadLocalBundleToCloud,
} from '../services/dataService';
import type { ParsedImportResult } from '../utils/excelImport';
import {
  AttendanceWeekDoc,
  createEmptyTargets,
  DEFAULT_GROUPS,
  FollowUpItem,
  LocalStoreState,
  Member,
  TargetYearDoc,
  toggleMeetingBit,
  WorkspaceMeta,
} from '../types';
import { getWeekInfoFromKey, shiftWeekKey } from '../utils/dates';

const LOCAL_STORAGE_KEY = 'diem_danh_tan_phu_v2';

function readLocalStore(): LocalStoreState {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) {
      const seeded = buildSeedStore();
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    const parsed = JSON.parse(raw) as Partial<LocalStoreState>;
    return {
      members: Array.isArray(parsed.members) ? parsed.members : [],
      attendance: parsed.attendance && typeof parsed.attendance === 'object' ? parsed.attendance : {},
      targets: parsed.targets && typeof parsed.targets === 'object' ? parsed.targets : { 2026: createEmptyTargets(2026) },
      followups: parsed.followups && typeof parsed.followups === 'object' ? parsed.followups : {},
    };
  } catch {
    return buildSeedStore();
  }
}

function writeLocalStore(data: LocalStoreState) {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Quota or private browsing ignore
  }
}

export interface SyncStatus {
  mode: 'guest' | 'cloud';
  loading: boolean;
  syncing: boolean;
  isSharedWorkspace: boolean;
  isWorkspaceOwner: boolean;
  error: SyncErrorInfo | null;
}

export function useAppData() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [workspace, setWorkspace] = useState<WorkspaceMeta | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    mode: 'guest',
    loading: true,
    syncing: false,
    isSharedWorkspace: false,
    isWorkspaceOwner: false,
    error: null,
  });

  const [store, setStore] = useState<LocalStoreState>(() => readLocalStore());
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  const showToast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToast({ message, type });
  }, []);

  const reportWriteError = useCallback(
    (err: unknown, actionLabel: string) => {
      const info = formatFirestoreErrorForUser(err, actionLabel);
      setSyncStatus((prev) => ({ ...prev, error: info }));
      showToast(`${info.summary} — ${info.detail}`, 'error');
    },
    [showToast]
  );

  const clearSyncError = useCallback(() => {
    setSyncStatus((prev) => ({ ...prev, error: null }));
  }, []);

  useEffect(() => {
    if (!toast) return;
    const duration = toast.type === 'error' ? 7000 : 3200;
    const t = window.setTimeout(() => setToast(null), duration);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Startup Firestore connectivity check
  useEffect(() => {
    void testConnection();
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Bridge guest localStorage vs Cloud Firestore realtime listeners
  useEffect(() => {
    if (!authReady) return;

    if (!user || !user.email) {
      setWorkspace(null);
      setStore(readLocalStore());
      setSyncStatus({
        mode: 'guest',
        loading: false,
        syncing: false,
        isSharedWorkspace: false,
        isWorkspaceOwner: false,
        error: null,
      });
      return;
    }

    let active = true;
    let unsubscribeData: (() => void) | null = null;

    setSyncStatus((prev) => ({ ...prev, loading: true, error: null }));

    (async () => {
      try {
        const resolved = await resolveUserWorkspace(user.uid, user.email!);
        if (!active) return;

        setWorkspace(resolved.workspace);
        setSyncStatus({
          mode: 'cloud',
          loading: false,
          syncing: false,
          isSharedWorkspace: resolved.isShared,
          isWorkspaceOwner: resolved.isOwner,
          error: null,
        });

        unsubscribeData = subscribeWorkspace(
          resolved.workspace.id,
          (meta) => {
            if (!active) return;
            setWorkspace(meta);
          },
          (members) => {
            if (!active) return;
            setStore((prev) => ({ ...prev, members }));
          },
          (attendance) => {
            if (!active) return;
            setStore((prev) => ({ ...prev, attendance }));
          },
          (targets) => {
            if (!active) return;
            setStore((prev) => ({ ...prev, targets }));
          },
          (followups) => {
            if (!active) return;
            setStore((prev) => ({ ...prev, followups }));
          },
          (err) => {
            if (!active) return;
            setSyncStatus((prev) => ({
              ...prev,
              error: formatFirestoreErrorForUser(err, 'Đọc/đồng bộ dữ liệu Cloud'),
            }));
          }
        );
      } catch (err) {
        if (!active) return;
        const info = formatFirestoreErrorForUser(err, 'Kết nối kho dữ liệu Cloud');
        setSyncStatus({
          mode: 'guest',
          loading: false,
          syncing: false,
          isSharedWorkspace: false,
          isWorkspaceOwner: false,
          error: info,
        });
        showToast(`${info.summary} — ${info.detail}`, 'error');
      }
    })();

    return () => {
      active = false;
      if (unsubscribeData) unsubscribeData();
    };
  }, [authReady, user]);

  // Helper to persist local changes only in guest mode
  const mutateLocal = useCallback((updater: (prev: LocalStoreState) => LocalStoreState) => {
    setStore((prev) => {
      const next = updater(prev);
      writeLocalStore(next);
      return next;
    });
  }, []);

  const allGroups = Array.from(
    new Set([
      ...DEFAULT_GROUPS.slice(0, 4),
      ...store.members.map((m) => m.group).filter(Boolean),
      'Người mới',
      'Chưa phân tổ',
    ])
  ).sort((a, b) => {
    const ma = a.match(/^Tổ\s+(\d+)$/i);
    const mb = b.match(/^Tổ\s+(\d+)$/i);
    if (ma && mb) return Number(ma[1]) - Number(mb[1]);
    if (ma) return -1;
    if (mb) return 1;
    if (a === 'Người mới') return -1;
    if (b === 'Người mới') return 1;
    return a.localeCompare(b, 'vi');
  });

  // ---------- Actions ----------
  const handleSignIn = useCallback(async () => {
    try {
      await signInWithGoogle();
      showToast('Đăng nhập Google thành công — đang đồng bộ dữ liệu.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!msg.includes('popup-closed-by-user')) {
        showToast('Không thể đăng nhập Google. Vui lòng thử lại.', 'error');
      }
    }
  }, [showToast]);

  const handleSignOut = useCallback(async () => {
    try {
      await signOutUser();
      showToast('Đã chuyển về chế độ Khách cục bộ.', 'info');
    } catch {
      showToast('Đăng xuất không thành công.', 'error');
    }
  }, [showToast]);

  const saveMember = useCallback(
    async (member: Member, isNew: boolean) => {
      if (user && workspace && syncStatus.mode === 'cloud') {
        try {
          await saveMemberCloud(workspace.id, user.uid, member, isNew);
          clearSyncError();
          showToast(isNew ? 'Đã thêm thành viên.' : 'Đã cập nhật thành viên.');
        } catch (err) {
          reportWriteError(err, isNew ? 'Thêm thành viên' : 'Cập nhật thành viên');
        }
        return;
      }
      mutateLocal((prev) => {
        const list = isNew
          ? [...prev.members, member]
          : prev.members.map((m) => (m.id === member.id ? member : m));
        list.sort((a, b) => a.fullName.localeCompare(b.fullName, 'vi'));
        return { ...prev, members: list };
      });
      showToast(isNew ? 'Đã thêm thành viên (lưu cục bộ).' : 'Đã cập nhật thành viên.');
    },
    [user, workspace, syncStatus.mode, mutateLocal, showToast, clearSyncError, reportWriteError]
  );

  const deleteMembers = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      if (user && workspace && syncStatus.mode === 'cloud') {
        try {
          await deleteMembersCloud(workspace.id, ids);
          clearSyncError();
          showToast(`Đã xóa ${ids.length} thành viên.`);
        } catch (err) {
          reportWriteError(err, 'Xóa thành viên');
        }
        return;
      }
      mutateLocal((prev) => {
        const nextMembers = prev.members.filter((m) => !idSet.has(m.id));
        const nextAtt: Record<string, AttendanceWeekDoc> = {};
        Object.entries(prev.attendance).forEach(([wk, doc]) => {
          const nextRecs: Record<string, number> = {};
          Object.entries(doc.records).forEach(([mid, mask]) => {
            if (!idSet.has(mid)) nextRecs[mid] = mask;
          });
          nextAtt[wk] = { ...doc, records: nextRecs };
        });
        return { ...prev, members: nextMembers, attendance: nextAtt };
      });
      showToast(`Đã xóa ${ids.length} thành viên.`);
    },
    [user, workspace, syncStatus.mode, mutateLocal, showToast, clearSyncError, reportWriteError]
  );

  const toggleAttendance = useCallback(
    async (weekKey: string, memberId: string, bit: number) => {
      const info = getWeekInfoFromKey(weekKey);
      const previousDoc = store.attendance[weekKey];
      const currentDoc = previousDoc ?? {
        weekKey,
        year: info.year,
        month: info.month,
        records: {},
      };
      const nextMask = toggleMeetingBit(currentDoc.records[memberId], bit);
      const nextRecords = { ...currentDoc.records };
      if (nextMask === 0) {
        delete nextRecords[memberId];
      } else {
        nextRecords[memberId] = nextMask;
      }
      const nextDoc: AttendanceWeekDoc = {
        ...currentDoc,
        weekKey,
        year: info.year,
        month: info.month,
        records: nextRecords,
      };

      // Optimistic local update for zero-latency mobile tapping
      setStore((prev) => {
        const next = {
          ...prev,
          attendance: { ...prev.attendance, [weekKey]: nextDoc },
        };
        if (syncStatus.mode === 'guest') writeLocalStore(next);
        return next;
      });

      if (user && workspace && syncStatus.mode === 'cloud') {
        try {
          await saveAttendanceWeekCloud(workspace.id, user.uid, nextDoc);
          clearSyncError();
        } catch (err) {
          // Revert optimistic state if write was rejected
          setStore((prev) => {
            const nextAtt = { ...prev.attendance };
            if (previousDoc) nextAtt[weekKey] = previousDoc;
            else delete nextAtt[weekKey];
            return { ...prev, attendance: nextAtt };
          });
          reportWriteError(err, 'Ghi điểm danh');
        }
      }
    },
    [store.attendance, user, workspace, syncStatus.mode, clearSyncError, reportWriteError]
  );

  const bulkSetAttendance = useCallback(
    async (weekKey: string, memberIds: string[], bit: number, present: boolean) => {
      if (memberIds.length === 0) return;
      const info = getWeekInfoFromKey(weekKey);
      const previousDoc = store.attendance[weekKey];
      const currentDoc = previousDoc ?? {
        weekKey,
        year: info.year,
        month: info.month,
        records: {},
      };
      const nextRecords = { ...currentDoc.records };
      memberIds.forEach((mid) => {
        const cur = nextRecords[mid] ?? 0;
        const updated = present ? cur | bit : cur & ~bit;
        if (updated === 0) delete nextRecords[mid];
        else nextRecords[mid] = updated;
      });
      const nextDoc: AttendanceWeekDoc = {
        weekKey,
        year: info.year,
        month: info.month,
        records: nextRecords,
      };

      setStore((prev) => {
        const next = {
          ...prev,
          attendance: { ...prev.attendance, [weekKey]: nextDoc },
        };
        if (syncStatus.mode === 'guest') writeLocalStore(next);
        return next;
      });

      if (user && workspace && syncStatus.mode === 'cloud') {
        try {
          await saveAttendanceWeekCloud(workspace.id, user.uid, nextDoc);
          clearSyncError();
        } catch (err) {
          setStore((prev) => {
            const nextAtt = { ...prev.attendance };
            if (previousDoc) nextAtt[weekKey] = previousDoc;
            else delete nextAtt[weekKey];
            return { ...prev, attendance: nextAtt };
          });
          reportWriteError(err, 'Điểm danh hàng loạt');
          return;
        }
      }
      showToast(
        present
          ? `Đã đánh dấu có mặt cho ${memberIds.length} thành viên.`
          : `Đã bỏ chọn cho ${memberIds.length} thành viên.`
      );
    },
    [store.attendance, user, workspace, syncStatus.mode, showToast, clearSyncError, reportWriteError]
  );

  const copyPreviousWeek = useCallback(
    async (weekKey: string) => {
      const prevKey = shiftWeekKey(weekKey, -1);
      const prevDoc = store.attendance[prevKey];
      if (!prevDoc || Object.keys(prevDoc.records).length === 0) {
        showToast('Tuần trước chưa có dữ liệu điểm danh để sao chép.', 'info');
        return;
      }
      const previousDoc = store.attendance[weekKey];
      const info = getWeekInfoFromKey(weekKey);
      const nextDoc: AttendanceWeekDoc = {
        weekKey,
        year: info.year,
        month: info.month,
        records: { ...prevDoc.records },
      };

      setStore((prev) => {
        const next = { ...prev, attendance: { ...prev.attendance, [weekKey]: nextDoc } };
        if (syncStatus.mode === 'guest') writeLocalStore(next);
        return next;
      });

      if (user && workspace && syncStatus.mode === 'cloud') {
        try {
          await saveAttendanceWeekCloud(workspace.id, user.uid, nextDoc);
          clearSyncError();
        } catch (err) {
          setStore((prev) => {
            const nextAtt = { ...prev.attendance };
            if (previousDoc) nextAtt[weekKey] = previousDoc;
            else delete nextAtt[weekKey];
            return { ...prev, attendance: nextAtt };
          });
          reportWriteError(err, 'Chép điểm danh tuần trước');
          return;
        }
      }
      showToast(`Đã sao chép dữ liệu từ ${getWeekInfoFromKey(prevKey).shortLabel}.`);
    },
    [store.attendance, user, workspace, syncStatus.mode, showToast, clearSyncError, reportWriteError]
  );

  const saveTargets = useCallback(
    async (targetDoc: TargetYearDoc) => {
      if (user && workspace && syncStatus.mode === 'cloud') {
        try {
          await saveTargetsCloud(workspace.id, user.uid, targetDoc);
          clearSyncError();
          showToast(`Đã lưu mục tiêu năm ${targetDoc.year}.`);
        } catch (err) {
          reportWriteError(err, `Lưu mục tiêu năm ${targetDoc.year}`);
        }
        return;
      }
      mutateLocal((prev) => ({
        ...prev,
        targets: { ...prev.targets, [targetDoc.year]: targetDoc },
      }));
      showToast(`Đã lưu mục tiêu năm ${targetDoc.year} (cục bộ).`);
    },
    [user, workspace, syncStatus.mode, mutateLocal, showToast, clearSyncError, reportWriteError]
  );

  const saveFollowUp = useCallback(
    async (item: FollowUpItem) => {
      const previousItem = store.followups[item.id];
      const exists = !!previousItem;
      setStore((prev) => {
        const next = {
          ...prev,
          followups: { ...prev.followups, [item.id]: item },
        };
        if (syncStatus.mode === 'guest') writeLocalStore(next);
        return next;
      });

      if (user && workspace && syncStatus.mode === 'cloud') {
        try {
          await saveFollowUpCloud(workspace.id, user.uid, item, !exists);
          clearSyncError();
        } catch (err) {
          setStore((prev) => {
            const nextFu = { ...prev.followups };
            if (previousItem) nextFu[item.id] = previousItem;
            else delete nextFu[item.id];
            return { ...prev, followups: nextFu };
          });
          reportWriteError(err, 'Lưu mục chăm sóc');
        }
      }
    },
    [store.followups, user, workspace, syncStatus.mode, clearSyncError, reportWriteError]
  );

  const deleteFollowUp = useCallback(
    async (id: string) => {
      const previousItem = store.followups[id];
      setStore((prev) => {
        const nextFollowups = { ...prev.followups };
        delete nextFollowups[id];
        const next = { ...prev, followups: nextFollowups };
        if (syncStatus.mode === 'guest') writeLocalStore(next);
        return next;
      });
      if (user && workspace && syncStatus.mode === 'cloud') {
        try {
          await deleteFollowUpCloud(workspace.id, id);
          clearSyncError();
          showToast('Đã xóa mục chăm sóc.');
        } catch (err) {
          if (previousItem) {
            setStore((prev) => ({
              ...prev,
              followups: { ...prev.followups, [id]: previousItem },
            }));
          }
          reportWriteError(err, 'Xóa mục chăm sóc');
        }
      } else {
        showToast('Đã xóa mục chăm sóc.');
      }
    },
    [store.followups, user, workspace, syncStatus.mode, showToast, clearSyncError, reportWriteError]
  );

  const saveLeaders = useCallback(
    async (emails: string[]) => {
      if (!workspace || !user) return;
      try {
        const updated = await updateWorkspaceLeaders(workspace.id, workspace.ownerEmail, emails);
        setWorkspace((prev) => (prev ? { ...prev, leaderEmails: updated } : prev));
        clearSyncError();
        showToast(`Đã cập nhật danh sách phụ trách (${updated.length}/10).`);
      } catch (err) {
        reportWriteError(err, 'Cập nhật danh sách phụ trách');
      }
    },
    [workspace, user, showToast, clearSyncError, reportWriteError]
  );

  const pushLocalSeedToCloud = useCallback(async () => {
    if (!user || !workspace) return;
    setSyncStatus((prev) => ({ ...prev, syncing: true }));
    try {
      const localSeed = readLocalStore();
      const existingMemberIds = new Set(store.members.map((m) => m.id));
      const existingFollowUpIds = new Set(Object.keys(store.followups));
      await uploadLocalBundleToCloud(
        workspace.id,
        user.uid,
        localSeed.members,
        localSeed.attendance,
        localSeed.targets,
        localSeed.followups,
        existingMemberIds,
        existingFollowUpIds
      );
      clearSyncError();
      showToast('Đã đồng bộ dữ liệu mẫu/cục bộ lên Cloud.');
    } catch (err) {
      reportWriteError(err, 'Đẩy dữ liệu từ máy lên Cloud');
    } finally {
      setSyncStatus((prev) => ({ ...prev, syncing: false }));
    }
  }, [user, workspace, store.members, store.followups, showToast, clearSyncError, reportWriteError]);

  const resetLocalDemoData = useCallback(() => {
    if (syncStatus.mode === 'cloud') return;
    const seeded = buildSeedStore();
    writeLocalStore(seeded);
    setStore(seeded);
    showToast('Đã khôi phục dữ liệu mẫu cục bộ.', 'info');
  }, [syncStatus.mode, showToast]);

  const isBootstrapAdmin =
    !!user?.email &&
    user.email.trim().toLowerCase() === BOOTSTRAP_ADMIN_EMAIL &&
    syncStatus.mode === 'cloud' &&
    !!workspace;

  const importExcelData = useCallback(
    async (
      parsed: ParsedImportResult,
      mode: ExcelImportMode,
      onProgress: (p: BatchImportProgress) => void
    ): Promise<
      { ok: true; summary: BatchImportSummary } | { ok: false; error: SyncErrorInfo }
    > => {
      if (!isBootstrapAdmin || !user || !workspace) {
        const denied: SyncErrorInfo = {
          action: 'Nhập dữ liệu từ Excel',
          summary: 'Chỉ Quản trị viên mới có quyền nhập dữ liệu Excel',
          detail: `Vui lòng đăng nhập đúng tài khoản Quản trị viên (${BOOTSTRAP_ADMIN_EMAIL}) để thực hiện thao tác này.`,
          isPermissionDenied: true,
        };
        setSyncStatus((prev) => ({ ...prev, error: denied }));
        showToast(denied.summary, 'error');
        return { ok: false, error: denied };
      }

      setSyncStatus((prev) => ({ ...prev, syncing: true }));
      try {
        const summary = await batchImportToCloud({
          workspaceId: workspace.id,
          uid: user.uid,
          mode,
          members: parsed.members,
          attendanceWeeks: parsed.attendanceWeeks,
          attendanceRowCount: parsed.attendanceRows.length,
          targetYears: parsed.targetYears,
          targetRowCount: parsed.targetRows.length,
          existingAttendance: store.attendance,
          existingTargets: store.targets,
          onProgress,
        });
        clearSyncError();
        showToast(
          `Đã nhập thành công ${parsed.totalValidRows} dòng dữ liệu lên Firebase Firestore.`
        );
        return { ok: true, summary };
      } catch (err) {
        const info = formatFirestoreErrorForUser(err, 'Nhập dữ liệu từ Excel');
        setSyncStatus((prev) => ({ ...prev, error: info }));
        showToast(`${info.summary} — ${info.detail}`, 'error');
        return { ok: false, error: info };
      } finally {
        setSyncStatus((prev) => ({ ...prev, syncing: false }));
      }
    },
    [
      isBootstrapAdmin,
      user,
      workspace,
      store.attendance,
      store.targets,
      clearSyncError,
      showToast,
    ]
  );

  const loadDefault112ToCloud = useCallback(async () => {
    if (!isBootstrapAdmin || !user || !workspace) {
      showToast('Chỉ tài khoản Quản trị viên mới có quyền nạp dữ liệu mặc định.', 'error');
      return;
    }
    setSyncStatus((prev) => ({ ...prev, syncing: true }));
    try {
      const res = await seedDefaultTanPhuToCloud({
        workspaceId: workspace.id,
        uid: user.uid,
        members: SEED_MEMBERS,
        attendance: buildSeedAttendance(),
        targets: {
          2026: SEED_TARGETS_2026,
          2027: SEED_TARGETS_2027,
        },
      });
      clearSyncError();
      showToast(
        `Đã đồng bộ ${res.membersCount} thành viên và ${res.weeksCount} tuần điểm danh Tháng 12/2026 lên Firestore.`
      );
    } catch (err) {
      reportWriteError(err, 'Nạp dữ liệu mặc định (112 người)');
    } finally {
      setSyncStatus((prev) => ({ ...prev, syncing: false }));
    }
  }, [isBootstrapAdmin, user, workspace, clearSyncError, showToast, reportWriteError]);

  return {
    user,
    authReady,
    workspace,
    syncStatus,
    isBootstrapAdmin,
    store,
    allGroups,
    toast,
    setToast,
    showToast,
    clearSyncError,
    handleSignIn,
    handleSignOut,
    saveMember,
    deleteMembers,
    toggleAttendance,
    bulkSetAttendance,
    copyPreviousWeek,
    saveTargets,
    saveFollowUp,
    deleteFollowUp,
    saveLeaders,
    pushLocalSeedToCloud,
    resetLocalDemoData,
    importExcelData,
    loadDefault112ToCloud,
  };
}
