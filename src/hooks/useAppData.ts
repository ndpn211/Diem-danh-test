import { useCallback, useEffect, useRef, useState } from 'react';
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
  DEFAULT_VIEWER_PASSWORD,
  deleteFollowUpCloud,
  deleteMembersCloud,
  deleteUserPermissionCloud,
  type ExcelImportMode,
  resolveUserAccess,
  saveAttendanceGroupCloud,
  saveFollowUpCloud,
  saveMemberCloud,
  saveTargetsCloud,
  saveUserPermissionCloud,
  saveViewerPasswordCloud,
  seedDefaultTanPhuToCloud,
  subscribeUserPermissions,
  subscribeViewerPassword,
  subscribeWorkspace,
  updateWorkspaceLeaders,
  uploadLocalBundleToCloud,
} from '../services/dataService';
import type { ParsedImportResult } from '../utils/excelImport';
import {
  AppUserRole,
  AttendanceGroupDoc,
  AttendanceWeekDoc,
  createEmptyTargets,
  DEFAULT_GROUPS,
  FollowUpItem,
  LocalStoreState,
  MEETINGS,
  Member,
  TargetYearDoc,
  toggleMeetingBit,
  UserPermissionDoc,
  WorkspaceMeta,
} from '../types';
import { getWeekInfoFromKey, shiftWeekKey } from '../utils/dates';
import { compareGroupsNatural } from '../utils/sort';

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

export interface AttendanceHistoryEntry {
  id: string;
  weekKey: string;
  label: string;
  previousRecords: Record<string, number>;
  affectedGroups: string[];
  affectedMemberIds: string[];
  timestamp: number;
}

const MAX_ATTENDANCE_UNDO = 25;

function emptyStoreState(): LocalStoreState {
  return {
    members: [],
    attendance: {},
    targets: { 2026: createEmptyTargets(2026) },
    followups: {},
  };
}

export function useAppData() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [workspace, setWorkspace] = useState<WorkspaceMeta | null>(null);
  const [userRole, setUserRole] = useState<AppUserRole>('guest');
  const [assignedGroups, setAssignedGroups] = useState<string[]>([]);
  const [roleDisplayName, setRoleDisplayName] = useState<string>('');
  const [userPermissions, setUserPermissions] = useState<UserPermissionDoc[]>([]);
  const [passcodeViewerActive, setPasscodeViewerActive] = useState(false);
  const [viewerPassword, setViewerPassword] = useState<string>(DEFAULT_VIEWER_PASSWORD);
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
  const [attendanceHistory, setAttendanceHistory] = useState<AttendanceHistoryEntry[]>([]);
  const historyRef = useRef<AttendanceHistoryEntry[]>([]);

  const updateHistory = useCallback((updater: (prev: AttendanceHistoryEntry[]) => AttendanceHistoryEntry[]) => {
    const next = updater(historyRef.current);
    historyRef.current = next;
    setAttendanceHistory(next);
  }, []);

  const pushAttendanceHistory = useCallback(
    (entry: AttendanceHistoryEntry) => {
      updateHistory((prev) => [...prev.slice(-(MAX_ATTENDANCE_UNDO - 1)), entry]);
    },
    [updateHistory]
  );

  const removeAttendanceHistoryById = useCallback(
    (id: string) => {
      updateHistory((prev) => prev.filter((item) => item.id !== id));
    },
    [updateHistory]
  );

  const clearAttendanceHistory = useCallback(() => {
    updateHistory(() => []);
  }, [updateHistory]);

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

  // Bridge guest localStorage vs Cloud Firestore realtime listeners with RBAC
  useEffect(() => {
    if (!authReady) return;

    clearAttendanceHistory();
    setPasscodeViewerActive(false);

    if (!user || !user.email) {
      setWorkspace(null);
      setUserRole('guest');
      setAssignedGroups([]);
      setRoleDisplayName('');
      setUserPermissions([]);
      setViewerPassword(DEFAULT_VIEWER_PASSWORD);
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
    let unsubscribePerms: (() => void) | null = null;
    let unsubscribeAppConfig: (() => void) | null = null;

    setSyncStatus((prev) => ({ ...prev, loading: true, error: null }));

    (async () => {
      try {
        const resolved = await resolveUserAccess(user.uid, user.email!);
        if (!active) return;

        setUserRole(resolved.role);
        setAssignedGroups(resolved.assignedGroups);
        setRoleDisplayName(resolved.displayName);

        if (resolved.role === 'unauthorized' || !resolved.workspace) {
          setWorkspace(null);
          setUserPermissions([]);
          setStore(emptyStoreState());
          setSyncStatus({
            mode: 'cloud',
            loading: false,
            syncing: false,
            isSharedWorkspace: false,
            isWorkspaceOwner: false,
            error: null,
          });
          return;
        }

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

        if (resolved.role === 'admin') {
          unsubscribePerms = subscribeUserPermissions(
            (list) => {
              if (!active) return;
              setUserPermissions(list);
            },
            (err) => {
              if (!active) return;
              setSyncStatus((prev) => ({
                ...prev,
                error: formatFirestoreErrorForUser(err, 'Đọc danh sách phân quyền'),
              }));
            }
          );
          unsubscribeAppConfig = subscribeViewerPassword(
            (pwd) => {
              if (!active) return;
              setViewerPassword(pwd || DEFAULT_VIEWER_PASSWORD);
            },
            (err) => {
              if (!active) return;
              setSyncStatus((prev) => ({
                ...prev,
                error: formatFirestoreErrorForUser(err, 'Đọc cài đặt mật khẩu chỉ xem'),
              }));
            }
          );
        } else {
          setUserPermissions([]);
          setViewerPassword(DEFAULT_VIEWER_PASSWORD);
        }
      } catch (err) {
        if (!active) return;
        const info = formatFirestoreErrorForUser(err, 'Kết nối kho dữ liệu Cloud');
        setUserRole('unauthorized');
        setWorkspace(null);
        setUserPermissions([]);
        setStore(emptyStoreState());
        setSyncStatus({
          mode: 'cloud',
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
      if (unsubscribePerms) unsubscribePerms();
      if (unsubscribeAppConfig) unsubscribeAppConfig();
    };
  }, [authReady, user, showToast, clearAttendanceHistory]);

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
  ).sort(compareGroupsNatural);

  const isAdmin =
    !passcodeViewerActive && userRole === 'admin' && syncStatus.mode === 'cloud' && !!workspace;
  const isLeader =
    !passcodeViewerActive && userRole === 'leader' && syncStatus.mode === 'cloud' && !!workspace;
  const isCloudViewer =
    userRole === 'viewer' && syncStatus.mode === 'cloud' && !!workspace;
  const isPasscodeViewer = passcodeViewerActive;
  const isViewer = isCloudViewer || isPasscodeViewer;
  const isUnauthorized = !passcodeViewerActive && userRole === 'unauthorized';
  const canEditStructure = !passcodeViewerActive && (userRole === 'guest' || isAdmin);

  const canEditGroup = useCallback(
    (group: string): boolean => {
      if (passcodeViewerActive) return false;
      if (userRole === 'guest') return true;
      if (isAdmin) return true;
      if (isLeader) return assignedGroups.includes(group);
      return false;
    },
    [passcodeViewerActive, userRole, isAdmin, isLeader, assignedGroups]
  );

  // ---------- Actions ----------
  const handleSignIn = useCallback(async () => {
    try {
      await signInWithGoogle();
      showToast('Đăng nhập Google thành công — đang kiểm tra quyền truy cập.', 'success');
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
      setPasscodeViewerActive(false);
      showToast('Đã chuyển về chế độ Khách cục bộ.', 'info');
    } catch {
      showToast('Đăng xuất không thành công.', 'error');
    }
  }, [showToast]);

  const enterPasscodeViewer = useCallback(
    (inputRaw: string): { ok: boolean; error?: string } => {
      const candidate = inputRaw.trim();
      if (!candidate) {
        return { ok: false, error: 'Vui lòng nhập mật khẩu chỉ xem.' };
      }
      const expected = (viewerPassword || '').trim() || DEFAULT_VIEWER_PASSWORD;
      if (candidate !== expected) {
        return { ok: false, error: 'Mật khẩu không đúng. Vui lòng kiểm tra lại.' };
      }
      if (userRole === 'unauthorized') {
        setStore(readLocalStore());
      }
      setPasscodeViewerActive(true);
      showToast('Đã vào chế độ Chỉ xem (không được chỉnh sửa).', 'info');
      return { ok: true };
    },
    [viewerPassword, userRole, showToast]
  );

  const exitPasscodeViewer = useCallback(() => {
    setPasscodeViewerActive(false);
    if (userRole === 'unauthorized') {
      setStore(emptyStoreState());
    }
    showToast('Đã thoát chế độ Chỉ xem.', 'info');
  }, [userRole, showToast]);

  const saveViewerPassword = useCallback(
    async (nextPasswordRaw: string): Promise<boolean> => {
      if (!isAdmin || !user) {
        showToast('Chỉ Quản trị viên mới được đổi mật khẩu chỉ xem.', 'error');
        return false;
      }
      const nextPassword = nextPasswordRaw.trim();
      if (!nextPassword) {
        showToast('Mật khẩu không được để trống.', 'error');
        return false;
      }
      try {
        const saved = await saveViewerPasswordCloud(user.uid, nextPassword);
        setViewerPassword(saved);
        clearSyncError();
        showToast('Đã cập nhật mật khẩu chế độ Chỉ xem trên Cloud.');
        return true;
      } catch (err) {
        reportWriteError(err, 'Cập nhật mật khẩu chỉ xem');
        return false;
      }
    },
    [isAdmin, user, clearSyncError, showToast, reportWriteError]
  );

  const saveMember = useCallback(
    async (member: Member, isNew: boolean) => {
      if (passcodeViewerActive) {
        showToast('Đang ở chế độ Chỉ xem, không thể chỉnh sửa thành viên.', 'error');
        return;
      }
      if (user && syncStatus.mode === 'cloud') {
        if (!isAdmin || !workspace) {
          showToast('Chỉ Quản trị viên mới được thêm hoặc sửa thành viên.', 'error');
          return;
        }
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
    [user, workspace, syncStatus.mode, isAdmin, mutateLocal, showToast, clearSyncError, reportWriteError]
  );

  const deleteMembers = useCallback(
    async (ids: string[]) => {
      if (passcodeViewerActive) {
        showToast('Đang ở chế độ Chỉ xem, không thể xóa thành viên.', 'error');
        return;
      }
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      if (user && syncStatus.mode === 'cloud') {
        if (!isAdmin || !workspace) {
          showToast('Chỉ Quản trị viên mới được xóa thành viên.', 'error');
          return;
        }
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
    [user, workspace, syncStatus.mode, isAdmin, mutateLocal, showToast, clearSyncError, reportWriteError]
  );

  const buildGroupAttendanceDoc = useCallback(
    (weekKey: string, group: string, records: Record<string, number>): AttendanceGroupDoc => {
      const info = getWeekInfoFromKey(weekKey);
      const groupRecords: Record<string, number> = {};
      store.members.forEach((m) => {
        if (m.group === group) {
          const mask = records[m.id] ?? 0;
          if (mask > 0 && mask <= 127) {
            groupRecords[m.id] = mask;
          }
        }
      });
      return {
        weekKey,
        year: info.year,
        month: info.month,
        group,
        records: groupRecords,
      };
    },
    [store.members]
  );

  const toggleAttendance = useCallback(
    async (weekKey: string, memberId: string, bit: number) => {
      const member = store.members.find((m) => m.id === memberId);
      if (!member) return;
      if (!canEditGroup(member.group)) {
        showToast(`Bạn chỉ có quyền xem ${member.group}, không thể chỉnh sửa điểm danh.`, 'error');
        return;
      }

      const info = getWeekInfoFromKey(weekKey);
      const previousDoc = store.attendance[weekKey];
      const currentDoc = previousDoc ?? {
        weekKey,
        year: info.year,
        month: info.month,
        records: {},
      };
      const prevMask = currentDoc.records[memberId] ?? 0;
      const nextMask = toggleMeetingBit(prevMask, bit);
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

      const meeting = MEETINGS.find((mt) => mt.bit === bit);
      const actionVerb = nextMask > prevMask ? 'Điểm danh' : 'Bỏ chọn';
      const entry: AttendanceHistoryEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        weekKey,
        label: `${actionVerb} ${member.fullName} · ${meeting?.shortLabel ?? 'Buổi nhóm'}`,
        previousRecords: { [memberId]: prevMask },
        affectedGroups: [member.group],
        affectedMemberIds: [memberId],
        timestamp: Date.now(),
      };
      pushAttendanceHistory(entry);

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
          const groupDoc = buildGroupAttendanceDoc(weekKey, member.group, nextRecords);
          await saveAttendanceGroupCloud(workspace.id, user.uid, groupDoc);
          clearSyncError();
        } catch (err) {
          removeAttendanceHistoryById(entry.id);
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
    [
      store.members,
      store.attendance,
      canEditGroup,
      buildGroupAttendanceDoc,
      pushAttendanceHistory,
      removeAttendanceHistoryById,
      user,
      workspace,
      syncStatus.mode,
      showToast,
      clearSyncError,
      reportWriteError,
    ]
  );

  const bulkSetAttendance = useCallback(
    async (weekKey: string, memberIds: string[], bit: number, present: boolean) => {
      if (memberIds.length === 0) return;
      const memberById = new Map(store.members.map((m) => [m.id, m]));
      const allowedIds: string[] = [];
      const affectedGroups = new Set<string>();

      memberIds.forEach((mid) => {
        const m = memberById.get(mid);
        if (m && canEditGroup(m.group)) {
          allowedIds.push(mid);
          affectedGroups.add(m.group);
        }
      });

      if (allowedIds.length === 0) {
        showToast('Không có thành viên nào thuộc tổ bạn phụ trách để điểm danh.', 'error');
        return;
      }

      const info = getWeekInfoFromKey(weekKey);
      const previousDoc = store.attendance[weekKey];
      const currentDoc = previousDoc ?? {
        weekKey,
        year: info.year,
        month: info.month,
        records: {},
      };
      const nextRecords = { ...currentDoc.records };
      const previousRecords: Record<string, number> = {};
      const changedIds: string[] = [];
      const changedGroups = new Set<string>();
      allowedIds.forEach((mid) => {
        const cur = nextRecords[mid] ?? 0;
        const updated = present ? cur | bit : cur & ~bit;
        if (updated !== cur) {
          previousRecords[mid] = cur;
          changedIds.push(mid);
          const m = memberById.get(mid);
          if (m) changedGroups.add(m.group);
          if (updated === 0) delete nextRecords[mid];
          else nextRecords[mid] = updated;
        }
      });

      if (changedIds.length === 0) {
        showToast(
          present
            ? 'Tất cả thành viên đã được đánh dấu có mặt.'
            : 'Không có ai đang được chọn để bỏ chọn.',
          'info'
        );
        return;
      }

      const nextDoc: AttendanceWeekDoc = {
        weekKey,
        year: info.year,
        month: info.month,
        records: nextRecords,
      };

      const meeting = MEETINGS.find((mt) => mt.bit === bit);
      const entry: AttendanceHistoryEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        weekKey,
        label: present
          ? `Chọn hết ${meeting?.shortLabel ?? 'buổi'} (${changedIds.length} người)`
          : `Bỏ chọn ${meeting?.shortLabel ?? 'buổi'} (${changedIds.length} người)`,
        previousRecords,
        affectedGroups: Array.from(changedGroups),
        affectedMemberIds: changedIds,
        timestamp: Date.now(),
      };
      pushAttendanceHistory(entry);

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
          await Promise.all(
            Array.from(changedGroups).map((group) => {
              const gDoc = buildGroupAttendanceDoc(weekKey, group, nextRecords);
              return saveAttendanceGroupCloud(workspace.id, user.uid, gDoc);
            })
          );
          clearSyncError();
        } catch (err) {
          removeAttendanceHistoryById(entry.id);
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
          ? `Đã đánh dấu có mặt cho ${changedIds.length} thành viên.`
          : `Đã bỏ chọn cho ${changedIds.length} thành viên.`
      );
    },
    [
      store.members,
      store.attendance,
      canEditGroup,
      buildGroupAttendanceDoc,
      pushAttendanceHistory,
      removeAttendanceHistoryById,
      user,
      workspace,
      syncStatus.mode,
      showToast,
      clearSyncError,
      reportWriteError,
    ]
  );

  const copyPreviousWeek = useCallback(
    async (weekKey: string) => {
      if (passcodeViewerActive) {
        showToast('Đang ở chế độ Chỉ xem, không thể sao chép điểm danh.', 'error');
        return;
      }
      const prevKey = shiftWeekKey(weekKey, -1);
      const prevDoc = store.attendance[prevKey];
      if (!prevDoc || Object.keys(prevDoc.records).length === 0) {
        showToast('Tuần trước chưa có dữ liệu điểm danh để sao chép.', 'info');
        return;
      }

      const previousDoc = store.attendance[weekKey];
      const info = getWeekInfoFromKey(weekKey);
      const currentRecords = previousDoc ? { ...previousDoc.records } : {};
      const affectedGroups = new Set<string>();
      const previousRecords: Record<string, number> = {};
      const changedIds: string[] = [];
      const changedGroups = new Set<string>();

      store.members.forEach((m) => {
        if (!canEditGroup(m.group)) return;
        affectedGroups.add(m.group);
        const curMask = currentRecords[m.id] ?? 0;
        const prevMask = prevDoc.records[m.id] ?? 0;
        const normalizedPrev = prevMask > 0 && prevMask <= 127 ? prevMask : 0;
        if (normalizedPrev !== curMask) {
          previousRecords[m.id] = curMask;
          changedIds.push(m.id);
          changedGroups.add(m.group);
          if (normalizedPrev > 0) {
            currentRecords[m.id] = normalizedPrev;
          } else {
            delete currentRecords[m.id];
          }
        }
      });

      if (affectedGroups.size === 0) {
        showToast('Bạn không có tổ nào được phép chỉnh sửa điểm danh.', 'error');
        return;
      }

      if (changedIds.length === 0) {
        showToast('Dữ liệu tuần này đã giống với tuần trước.', 'info');
        return;
      }

      const nextDoc: AttendanceWeekDoc = {
        weekKey,
        year: info.year,
        month: info.month,
        records: currentRecords,
      };

      const entry: AttendanceHistoryEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        weekKey,
        label: `Chép từ ${getWeekInfoFromKey(prevKey).shortLabel} (${changedIds.length} người)`,
        previousRecords,
        affectedGroups: Array.from(changedGroups),
        affectedMemberIds: changedIds,
        timestamp: Date.now(),
      };
      pushAttendanceHistory(entry);

      setStore((prev) => {
        const next = { ...prev, attendance: { ...prev.attendance, [weekKey]: nextDoc } };
        if (syncStatus.mode === 'guest') writeLocalStore(next);
        return next;
      });

      if (user && workspace && syncStatus.mode === 'cloud') {
        try {
          await Promise.all(
            Array.from(changedGroups).map((group) => {
              const gDoc = buildGroupAttendanceDoc(weekKey, group, currentRecords);
              return saveAttendanceGroupCloud(workspace.id, user.uid, gDoc);
            })
          );
          clearSyncError();
        } catch (err) {
          removeAttendanceHistoryById(entry.id);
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
      showToast(
        isLeader
          ? `Đã chép điểm danh ${Array.from(changedGroups).join(', ')} từ ${getWeekInfoFromKey(prevKey).shortLabel}.`
          : `Đã sao chép dữ liệu từ ${getWeekInfoFromKey(prevKey).shortLabel}.`
      );
    },
    [
      store.members,
      store.attendance,
      canEditGroup,
      buildGroupAttendanceDoc,
      pushAttendanceHistory,
      removeAttendanceHistoryById,
      isLeader,
      user,
      workspace,
      syncStatus.mode,
      showToast,
      clearSyncError,
      reportWriteError,
    ]
  );

  const undoLastAttendance = useCallback(async (): Promise<AttendanceHistoryEntry | null> => {
    if (passcodeViewerActive) {
      showToast('Đang ở chế độ Chỉ xem, không thể hoàn tác điểm danh.', 'error');
      return null;
    }
    const currentHistory = historyRef.current;
    if (currentHistory.length === 0) return null;

    const entry = currentHistory[currentHistory.length - 1];
    updateHistory((prev) => prev.slice(0, -1));

    const info = getWeekInfoFromKey(entry.weekKey);
    const previousDoc = store.attendance[entry.weekKey];
    const restoredRecords: Record<string, number> = previousDoc ? { ...previousDoc.records } : {};

    entry.affectedMemberIds.forEach((mid) => {
      const prevMask = entry.previousRecords[mid] ?? 0;
      if (prevMask > 0 && prevMask <= 127) {
        restoredRecords[mid] = prevMask;
      } else {
        delete restoredRecords[mid];
      }
    });

    const restoredDoc: AttendanceWeekDoc = {
      weekKey: entry.weekKey,
      year: info.year,
      month: info.month,
      records: restoredRecords,
    };

    setStore((prev) => {
      const next = {
        ...prev,
        attendance: { ...prev.attendance, [entry.weekKey]: restoredDoc },
      };
      if (syncStatus.mode === 'guest') writeLocalStore(next);
      return next;
    });

    if (user && workspace && syncStatus.mode === 'cloud') {
      try {
        await Promise.all(
          entry.affectedGroups.map((group) => {
            const gDoc = buildGroupAttendanceDoc(entry.weekKey, group, restoredRecords);
            return saveAttendanceGroupCloud(workspace.id, user.uid, gDoc);
          })
        );
        clearSyncError();
      } catch (err) {
        // Put entry back and revert local state if cloud undo fails
        updateHistory((prev) => [...prev, entry]);
        setStore((prev) => {
          const nextAtt = { ...prev.attendance };
          if (previousDoc) nextAtt[entry.weekKey] = previousDoc;
          else delete nextAtt[entry.weekKey];
          return { ...prev, attendance: nextAtt };
        });
        reportWriteError(err, 'Hoàn tác điểm danh');
        return null;
      }
    }

    showToast(`Đã hoàn tác: ${entry.label}`, 'info');
    return entry;
  }, [
    store.attendance,
    updateHistory,
    buildGroupAttendanceDoc,
    user,
    workspace,
    syncStatus.mode,
    clearSyncError,
    reportWriteError,
    showToast,
  ]);

  const saveTargets = useCallback(
    async (targetDoc: TargetYearDoc) => {
      if (passcodeViewerActive) {
        showToast('Đang ở chế độ Chỉ xem, không thể chỉnh sửa mục tiêu.', 'error');
        return;
      }
      if (user && syncStatus.mode === 'cloud') {
        if (!isAdmin || !workspace) {
          showToast('Chỉ Quản trị viên mới được chỉnh sửa mục tiêu.', 'error');
          return;
        }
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
    [user, workspace, syncStatus.mode, isAdmin, mutateLocal, showToast, clearSyncError, reportWriteError]
  );

  const saveFollowUp = useCallback(
    async (item: FollowUpItem) => {
      if (passcodeViewerActive) {
        showToast('Đang ở chế độ Chỉ xem, không thể chỉnh sửa mục chăm sóc.', 'error');
        return;
      }
      if (user && syncStatus.mode === 'cloud' && !isAdmin) {
        showToast('Chỉ Quản trị viên mới được chỉnh sửa mục chăm sóc.', 'error');
        return;
      }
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
    [store.followups, user, workspace, syncStatus.mode, isAdmin, showToast, clearSyncError, reportWriteError]
  );

  const deleteFollowUp = useCallback(
    async (id: string) => {
      if (passcodeViewerActive) {
        showToast('Đang ở chế độ Chỉ xem, không thể xóa mục chăm sóc.', 'error');
        return;
      }
      if (user && syncStatus.mode === 'cloud' && !isAdmin) {
        showToast('Chỉ Quản trị viên mới được xóa mục chăm sóc.', 'error');
        return;
      }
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
    [store.followups, user, workspace, syncStatus.mode, isAdmin, showToast, clearSyncError, reportWriteError]
  );

  const saveUserPermission = useCallback(
    async (perm: UserPermissionDoc) => {
      if (!isAdmin || !user) {
        showToast('Chỉ Quản trị viên mới có quyền phân quyền tài khoản.', 'error');
        return false;
      }
      try {
        await saveUserPermissionCloud(user.uid, perm);
        clearSyncError();
        showToast(`Đã lưu phân quyền cho ${perm.email.trim().toLowerCase()}.`);
        return true;
      } catch (err) {
        reportWriteError(err, 'Lưu phân quyền tài khoản');
        return false;
      }
    },
    [isAdmin, user, showToast, clearSyncError, reportWriteError]
  );

  const deleteUserPermission = useCallback(
    async (email: string) => {
      if (!isAdmin) {
        showToast('Chỉ Quản trị viên mới có quyền thu hồi tài khoản.', 'error');
        return false;
      }
      try {
        await deleteUserPermissionCloud(email);
        clearSyncError();
        showToast(`Đã thu hồi quyền của ${email}.`);
        return true;
      } catch (err) {
        reportWriteError(err, 'Thu hồi quyền tài khoản');
        return false;
      }
    },
    [isAdmin, showToast, clearSyncError, reportWriteError]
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
    clearAttendanceHistory();
    showToast('Đã khôi phục dữ liệu mẫu cục bộ.', 'info');
  }, [syncStatus.mode, clearAttendanceHistory, showToast]);

  const isBootstrapAdmin = isAdmin;

  const importExcelData = useCallback(
    async (
      parsed: ParsedImportResult,
      mode: ExcelImportMode,
      onProgress: (p: BatchImportProgress) => void
    ): Promise<
      { ok: true; summary: BatchImportSummary } | { ok: false; error: SyncErrorInfo }
    > => {
      if (!isAdmin || !user || !workspace) {
        const denied: SyncErrorInfo = {
          action: 'Nhập dữ liệu từ Excel',
          summary: 'Chỉ Quản trị viên mới có quyền nhập dữ liệu Excel',
          detail: `Vui lòng đăng nhập tài khoản Quản trị viên (${BOOTSTRAP_ADMIN_EMAIL}) để thực hiện thao tác này.`,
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
      isAdmin,
      user,
      workspace,
      store.attendance,
      store.targets,
      clearSyncError,
      showToast,
    ]
  );

  const loadDefault112ToCloud = useCallback(async () => {
    if (!isAdmin || !user || !workspace) {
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
      clearAttendanceHistory();
      showToast(
        `Đã đồng bộ ${res.membersCount} thành viên và ${res.weeksCount} tuần điểm danh Tháng 12/2026 lên Firestore.`
      );
    } catch (err) {
      reportWriteError(err, 'Nạp dữ liệu mặc định (112 người)');
    } finally {
      setSyncStatus((prev) => ({ ...prev, syncing: false }));
    }
  }, [isAdmin, user, workspace, clearSyncError, clearAttendanceHistory, showToast, reportWriteError]);

  return {
    user,
    authReady,
    workspace,
    syncStatus,
    userRole,
    assignedGroups,
    roleDisplayName,
    userPermissions,
    isAdmin,
    isLeader,
    isViewer,
    isPasscodeViewer,
    viewerPassword,
    isUnauthorized,
    canEditStructure,
    canEditGroup,
    isBootstrapAdmin,
    store,
    allGroups,
    toast,
    setToast,
    showToast,
    clearSyncError,
    handleSignIn,
    handleSignOut,
    enterPasscodeViewer,
    exitPasscodeViewer,
    saveViewerPassword,
    saveMember,
    deleteMembers,
    toggleAttendance,
    bulkSetAttendance,
    copyPreviousWeek,
    undoLastAttendance,
    attendanceUndoCount: attendanceHistory.length,
    lastAttendanceAction:
      attendanceHistory.length > 0 ? attendanceHistory[attendanceHistory.length - 1] : null,
    saveTargets,
    saveFollowUp,
    deleteFollowUp,
    saveUserPermission,
    deleteUserPermission,
    saveLeaders,
    pushLocalSeedToCloud,
    resetLocalDemoData,
    importExcelData,
    loadDefault112ToCloud,
  };
}
