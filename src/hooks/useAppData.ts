import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  auth,
  BOOTSTRAP_ADMIN_EMAIL,
  consumeGoogleRedirectResult,
  formatFirestoreErrorForUser,
  SHARED_WORKSPACE_ID,
  signInAnonymouslyUser,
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
  reassignMembersGroupCloud,
  deleteUserPermissionCloud,
  type ExcelImportMode,
  resolveUserAccess,
  restoreBackupToCloud,
  type RestoreBackupSummary,
  saveAttendanceGroupCloud,
  saveFollowUpCloud,
  saveMemberCloud,
  saveSelfCheckinSessionCloud,
  saveTargetsCloud,
  saveUserPermissionCloud,
  saveWorkspaceNameCloud,
  saveWorkspacePasswordCloud,
  subscribeAppConfig,
  subscribeSelfCheckinSession,
  subscribeUserPermissions,
  fetchWorkspaceCached,
  subscribeWorkspace,
  updateSelfCheckinStatusCloud,
  updateWorkspaceLeaders,
} from '../services/dataService';
import type { ParsedImportResult } from '../utils/excelImport';
import {
  AppUserRole,
  AttendanceGroupDoc,
  AttendanceWeekDoc,
  createEmptyTargets,
  DEFAULT_GROUPS,
  DEFAULT_WORKSPACE_NAMES,
  DEFAULT_WORKSPACE_PASSWORDS,
  FollowUpItem,
  getWorkspaceConfig,
  getWorkspaceShortName,
  isValidWorkspaceId,
  LocalStoreState,
  makeWorkspaceFileSlug,
  MEETINGS,
  Member,
  SelfCheckinDoc,
  SelfCheckinSession,
  TargetYearDoc,
  toggleMeetingBit,
  UserPermissionDoc,
  VALID_WORKSPACE_IDS,
  WorkspaceId,
  WorkspaceMeta,
} from '../types';
import { getWeekInfoFromKey, shiftWeekKey } from '../utils/dates';
import { compareGroupsNatural } from '../utils/sort';

const LEGACY_LOCAL_STORAGE_KEY = 'diem_danh_tan_phu_v2';
const ACTIVE_WORKSPACE_STORAGE_KEY = 'diem_danh_active_workspace_v1';

function readStoredWorkspaceId(): WorkspaceId {
  try {
    const raw = localStorage.getItem(ACTIVE_WORKSPACE_STORAGE_KEY);
    if (isValidWorkspaceId(raw)) return raw;
  } catch {
    // Ignore storage read errors
  }
  return SHARED_WORKSPACE_ID as WorkspaceId;
}

function saveStoredWorkspaceId(id: WorkspaceId) {
  try {
    localStorage.setItem(ACTIVE_WORKSPACE_STORAGE_KEY, id);
  } catch {
    // Ignore storage write errors
  }
}

function clearLegacyLocalStore() {
  try {
    localStorage.removeItem(LEGACY_LOCAL_STORAGE_KEY);
  } catch {
    // Private browsing or blocked storage ignore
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
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<WorkspaceId>(() => readStoredWorkspaceId());
  const [allowedWorkspaces, setAllowedWorkspaces] = useState<WorkspaceId[]>([]);
  const [userRole, setUserRole] = useState<AppUserRole>('guest');
  const [assignedGroups, setAssignedGroups] = useState<string[]>([]);
  const [roleDisplayName, setRoleDisplayName] = useState<string>('');
  const [linkedMemberId, setLinkedMemberId] = useState<string>('');
  const [linkedMemberName, setLinkedMemberName] = useState<string>('');
  const [selfCheckinSession, setSelfCheckinSession] = useState<SelfCheckinSession>({
    isOpen: false,
    weekKey: '',
  });
  const [userPermissions, setUserPermissions] = useState<UserPermissionDoc[]>([]);
  const [passcodeViewerActive, setPasscodeViewerActive] = useState(false);
  const passcodeViewerRef = useRef(false);
  useEffect(() => {
    passcodeViewerRef.current = passcodeViewerActive;
  }, [passcodeViewerActive]);
  const [viewerPasswords, setViewerPasswords] = useState<Record<WorkspaceId, string>>(() => ({
    ...DEFAULT_WORKSPACE_PASSWORDS,
  }));
  const [workspaceNames, setWorkspaceNames] = useState<Record<WorkspaceId, string>>(() => ({
    ...DEFAULT_WORKSPACE_NAMES,
  }));
  const viewerPassword = viewerPasswords[activeWorkspaceId] || DEFAULT_VIEWER_PASSWORD;
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    mode: 'guest',
    loading: true,
    syncing: false,
    isSharedWorkspace: false,
    isWorkspaceOwner: false,
    error: null,
  });

  const [store, setStore] = useState<LocalStoreState>(() => emptyStoreState());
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

  // Auth listener & handle redirect result (iOS standalone PWA / popup-blocked fallback)
  useEffect(() => {
    void consumeGoogleRedirectResult()
      .then((res) => {
        if (res?.user) {
          showToast('Đăng nhập Google thành công — đang kiểm tra quyền truy cập.', 'success');
        }
      })
      .catch((err) => {
        const code = (err as { code?: string } | null)?.code ?? '';
        if (code && code !== 'auth/popup-closed-by-user') {
          showToast('Không thể đăng nhập Google trên thiết bị này. Vui lòng mở bằng Safari.', 'error');
        }
      });
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return unsub;
  }, [showToast]);

  // Bridge verified Google Cloud RBAC listeners vs unauthenticated / anonymous state
  useEffect(() => {
    if (!authReady) return;

    clearAttendanceHistory();

    // No user OR anonymous user (passcode viewer handles its own read-only subscription below)
    if (!user || user.isAnonymous || !user.email) {
      if (!passcodeViewerRef.current) {
        clearLegacyLocalStore();
        setWorkspace(null);
        setAllowedWorkspaces([]);
        setUserRole('guest');
        setAssignedGroups([]);
        setRoleDisplayName('');
        setUserPermissions([]);
        setViewerPasswords({ ...DEFAULT_WORKSPACE_PASSWORDS });
        setWorkspaceNames({ ...DEFAULT_WORKSPACE_NAMES });
        setStore(emptyStoreState());
        setSyncStatus({
          mode: 'guest',
          loading: false,
          syncing: false,
          isSharedWorkspace: false,
          isWorkspaceOwner: false,
          error: null,
        });
      }
      return;
    }

    // Verified Google sign-in takes precedence over passcode viewer mode
    setPasscodeViewerActive(false);

    let active = true;
    let unsubscribeData: (() => void) | null = null;
    let unsubscribePerms: (() => void) | null = null;
    let unsubscribeAppConfig: (() => void) | null = null;
    let unsubscribeSelfSession: (() => void) | null = null;

    setSyncStatus((prev) => ({ ...prev, loading: true, error: null }));

    (async () => {
      try {
        const resolved = await resolveUserAccess(user.uid, user.email!, activeWorkspaceId);
        if (!active) return;

        setUserRole(resolved.role);
        setAssignedGroups(resolved.assignedGroups);
        setAllowedWorkspaces(resolved.allowedWorkspaces);
        setRoleDisplayName(resolved.displayName);
        setLinkedMemberId(resolved.linkedMemberId || '');
        setLinkedMemberName(resolved.linkedMemberName || '');

        if (resolved.role === 'unauthorized' || !resolved.workspace) {
          setWorkspace(null);
          setUserPermissions([]);
          setSelfCheckinSession({ isOpen: false, weekKey: '' });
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

        // If the user wasn't allowed into the previously stored workspace, sync state to the resolved one
        if (
          isValidWorkspaceId(resolved.workspace.id) &&
          resolved.workspace.id !== activeWorkspaceId
        ) {
          setActiveWorkspaceId(resolved.workspace.id);
          saveStoredWorkspaceId(resolved.workspace.id);
        }

        setStore(emptyStoreState());
        setWorkspace(resolved.workspace);
        setSyncStatus({
          mode: 'cloud',
          loading: false,
          syncing: false,
          isSharedWorkspace: resolved.isShared,
          isWorkspaceOwner: resolved.isOwner,
          error: null,
        });

        // Member self check-in mode: zero realtime listeners, MemberSelfCheckinView loads 1 member + session
        if (resolved.role === 'member') {
          setUserPermissions([]);
          setViewerPasswords({ ...DEFAULT_WORKSPACE_PASSWORDS });
          setSelfCheckinSession({ isOpen: false, weekKey: '' });
          return;
        }

        if (resolved.role === 'viewer') {
          void fetchWorkspaceCached(resolved.workspace.id)
            .then(({ data }) => {
              if (!active) return;
              if (data.meta) setWorkspace(data.meta);
              setStore((prev) => ({
                ...prev,
                members: data.members,
                attendance: data.attendance,
                targets: data.targets,
                followups: {},
              }));
              setSyncStatus((prev) => ({ ...prev, loading: false, mode: 'cloud' }));
            })
            .catch((err) => {
              if (!active) return;
              setSyncStatus((prev) => ({
                ...prev,
                loading: false,
                error: formatFirestoreErrorForUser(err, 'Tải dữ liệu chế độ Chỉ xem'),
              }));
            });
        } else {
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
          unsubscribeSelfSession = subscribeSelfCheckinSession(
            resolved.workspace.id as WorkspaceId,
            (session) => {
              if (!active) return;
              setSelfCheckinSession(session);
            }
          );
        }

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
          unsubscribeAppConfig = subscribeAppConfig(
            (cfg) => {
              if (!active) return;
              setViewerPasswords(cfg.viewerPasswords);
              setWorkspaceNames(cfg.workspaceNames);
            },
            (err) => {
              if (!active) return;
              setSyncStatus((prev) => ({
                ...prev,
                error: formatFirestoreErrorForUser(err, 'Đọc cấu hình phòng nhóm & mật khẩu'),
              }));
            }
          );
        } else {
          setUserPermissions([]);
          setViewerPasswords({ ...DEFAULT_WORKSPACE_PASSWORDS });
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
      if (unsubscribeSelfSession) unsubscribeSelfSession();
    };
  }, [authReady, user, activeWorkspaceId, showToast, clearAttendanceHistory]);

  // Dedicated read-only Firestore listener when passcode viewer mode is active
  useEffect(() => {
    if (!authReady || !passcodeViewerActive) return;

    // Wait for anonymous or Google auth session to be present before opening listeners
    if (!user) return;

    let active = true;
    setStore(emptyStoreState());
    setSyncStatus({
      mode: 'cloud',
      loading: true,
      syncing: false,
      isSharedWorkspace: true,
      isWorkspaceOwner: false,
      error: null,
    });
    const fallbackName = workspaceNames[activeWorkspaceId] || DEFAULT_WORKSPACE_NAMES[activeWorkspaceId];
    setWorkspace({
      id: activeWorkspaceId,
      name: fallbackName,
      ownerUid: '',
      ownerEmail: BOOTSTRAP_ADMIN_EMAIL,
      leaderEmails: [],
    });

    void fetchWorkspaceCached(activeWorkspaceId)
      .then(({ data }) => {
        if (!active) return;
        if (data.meta) setWorkspace(data.meta);
        setStore((prev) => ({
          ...prev,
          members: data.members,
          attendance: data.attendance,
          targets: data.targets,
          followups: {},
        }));
        setSyncStatus((prev) => ({ ...prev, loading: false, mode: 'cloud' }));
      })
      .catch((err) => {
        if (!active) return;
        const info = formatFirestoreErrorForUser(
          err,
          'Tải dữ liệu chế độ Chỉ xem'
        );
        setSyncStatus((prev) => ({
          ...prev,
          loading: false,
          mode: 'cloud',
          error: info,
        }));
      });

    const loadingTimer = window.setTimeout(() => {
      if (!active) return;
      setSyncStatus((prev) => (prev.loading ? { ...prev, loading: false } : prev));
    }, 4500);

    return () => {
      active = false;
      window.clearTimeout(loadingTimer);
    };
  }, [authReady, passcodeViewerActive, user, activeWorkspaceId, workspaceNames]);

  // Always clear any legacy cached local demo data once on mount
  useEffect(() => {
    clearLegacyLocalStore();
  }, []);

  const [deletedGroups, setDeletedGroups] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(`deleted_groups_${activeWorkspaceId}`);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(`deleted_groups_${activeWorkspaceId}`);
      setDeletedGroups(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      setDeletedGroups([]);
    }
  }, [activeWorkspaceId]);

  const deletedGroupSet = new Set(deletedGroups);
  const memberGroups = store.members
    .map((m) => {
      const g = (m.group || '').trim();
      return !g || g === 'Chưa có tổ' ? 'Chưa phân tổ' : g;
    })
    .filter(Boolean);
  const defaultCandidates = [...DEFAULT_GROUPS.slice(0, 4), 'Người mới'].filter(
    (g) => !deletedGroupSet.has(g)
  );
  const allGroups = Array.from(
    new Set([
      ...defaultCandidates,
      ...memberGroups,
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
  const isMember =
    !passcodeViewerActive && userRole === 'member' && syncStatus.mode === 'cloud' && !!workspace;
  const isUnauthorized = !passcodeViewerActive && userRole === 'unauthorized';
  const canEditStructure = !passcodeViewerActive && isAdmin;
  const isSuperAdmin =
    !passcodeViewerActive &&
    !!user &&
    !user.isAnonymous &&
    user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL;
  const canEditGroup = useCallback(
    (group: string): boolean => {
      if (passcodeViewerActive) return false;
      if (isAdmin) return true;
      if (isLeader) return assignedGroups.includes(group);
      return false;
    },
    [passcodeViewerActive, isAdmin, isLeader, assignedGroups]
  );

  // ---------- Actions ----------
  const handleSignIn = useCallback(async () => {
    try {
      const result = await signInWithGoogle();
      if (result?.user) {
        showToast('Đăng nhập Google thành công — đang kiểm tra quyền truy cập.', 'success');
      }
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
      setStore(emptyStoreState());
      showToast('Đã đăng xuất.', 'info');
    } catch {
      showToast('Đăng xuất không thành công.', 'error');
    }
  }, [showToast]);

  const enterPasscodeViewer = useCallback(
    async (
      inputRaw: string,
      targetWorkspaceId?: WorkspaceId
    ): Promise<{ ok: boolean; error?: string }> => {
      const wsId: WorkspaceId =
        targetWorkspaceId && isValidWorkspaceId(targetWorkspaceId)
          ? targetWorkspaceId
          : activeWorkspaceId;
      const candidate = inputRaw.trim();
      if (!candidate) {
        return { ok: false, error: 'Vui lòng nhập mật khẩu chỉ xem.' };
      }
      const expected =
        (viewerPasswords[wsId] || '').trim() ||
        DEFAULT_WORKSPACE_PASSWORDS[wsId] ||
        DEFAULT_VIEWER_PASSWORD;
      if (candidate !== expected) {
        const wsLabel = workspaceNames[wsId] || DEFAULT_WORKSPACE_NAMES[wsId];
        return {
          ok: false,
          error: `Mật khẩu cho ${wsLabel} không đúng. Vui lòng kiểm tra lại.`,
        };
      }

      if (!auth.currentUser) {
        try {
          await signInAnonymouslyUser();
        } catch (err) {
          const code = (err as { code?: string })?.code ?? '';
          const msg = err instanceof Error ? err.message : String(err);
          let friendlyError =
            'Không thể tạo phiên xem ẩn danh với Firebase. Vui lòng thử lại hoặc đăng nhập Google.';
          if (
            code === 'auth/operation-not-allowed' ||
            code === 'auth/admin-restricted-operation'
          ) {
            friendlyError =
              'Firebase chưa bật đăng nhập ẩn danh (Anonymous). Quản trị viên cần vào Firebase Console > Authentication > Sign-in method để bật Anonymous, hoặc cấp quyền Chỉ xem cho tài khoản Google của bạn.';
          } else if (code === 'auth/network-request-failed') {
            friendlyError = 'Lỗi kết nối mạng khi xác thực với Firebase. Vui lòng kiểm tra internet.';
          }
          setSyncStatus((prev) => ({
            ...prev,
            loading: false,
            error: {
              action: 'Xác thực chế độ Chỉ xem',
              summary: 'Không thể đăng nhập chế độ Chỉ xem',
              detail: `${friendlyError}${code ? ` (${code})` : ''} ${msg}`,
              isPermissionDenied:
                code === 'auth/operation-not-allowed' ||
                code === 'auth/admin-restricted-operation',
            },
          }));
          showToast(friendlyError, 'error');
          return { ok: false, error: friendlyError };
        }
      }

      if (wsId !== activeWorkspaceId) {
        setActiveWorkspaceId(wsId);
        saveStoredWorkspaceId(wsId);
      }

      clearSyncError();
      passcodeViewerRef.current = true;
      setPasscodeViewerActive(true);
      setSyncStatus((prev) => ({
        ...prev,
        mode: 'cloud',
        loading: true,
        error: null,
      }));
      const wsLabel = workspaceNames[wsId] || DEFAULT_WORKSPACE_NAMES[wsId];
      showToast(`Đã vào chế độ Chỉ xem (${wsLabel}) — đang tải dữ liệu...`, 'info');
      return { ok: true };
    },
    [activeWorkspaceId, viewerPasswords, workspaceNames, clearSyncError, showToast]
  );

  const selectWorkspace = useCallback(
    (nextId: WorkspaceId) => {
      if (!isValidWorkspaceId(nextId) || nextId === activeWorkspaceId) return;
      if (
        !passcodeViewerActive &&
        user &&
        !user.isAnonymous &&
        allowedWorkspaces.length > 0 &&
        !allowedWorkspaces.includes(nextId)
      ) {
        showToast('Tài khoản của bạn chưa được cấp quyền truy cập phòng nhóm này.', 'error');
        return;
      }
      clearAttendanceHistory();
      setActiveWorkspaceId(nextId);
      saveStoredWorkspaceId(nextId);
      if (user && !user.isAnonymous) {
        const wsLabel = workspaceNames[nextId] || DEFAULT_WORKSPACE_NAMES[nextId];
        showToast(`Đã chuyển sang ${wsLabel}.`, 'info');
      }
    },
    [
      activeWorkspaceId,
      passcodeViewerActive,
      user,
      allowedWorkspaces,
      workspaceNames,
      clearAttendanceHistory,
      showToast,
    ]
  );

  const exitPasscodeViewer = useCallback(async () => {
    passcodeViewerRef.current = false;
    setPasscodeViewerActive(false);
    clearSyncError();
    if (auth.currentUser?.isAnonymous) {
      try {
        await signOutUser();
      } catch {
        // Ignore anonymous sign-out failures
      }
    }
    if (!auth.currentUser || auth.currentUser.isAnonymous || userRole === 'unauthorized') {
      setStore(emptyStoreState());
      setWorkspace(null);
    }
    showToast('Đã thoát chế độ Chỉ xem.', 'info');
  }, [userRole, clearSyncError, showToast]);

  const saveWorkspacePassword = useCallback(
    async (wsId: WorkspaceId, nextPasswordRaw: string): Promise<boolean> => {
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
        const saved = await saveWorkspacePasswordCloud(user.uid, wsId, nextPassword);
        setViewerPasswords((prev) => ({ ...prev, [wsId]: saved }));
        clearSyncError();
        const wsLabel = workspaceNames[wsId] || DEFAULT_WORKSPACE_NAMES[wsId];
        showToast(`Đã cập nhật mật khẩu Chỉ xem cho ${wsLabel}.`);
        return true;
      } catch (err) {
        reportWriteError(err, 'Cập nhật mật khẩu chỉ xem');
        return false;
      }
    },
    [isAdmin, user, workspaceNames, clearSyncError, showToast, reportWriteError]
  );

  const saveWorkspaceName = useCallback(
    async (wsId: WorkspaceId, nextNameRaw: string): Promise<boolean> => {
      if (!isAdmin || !user) {
        showToast('Chỉ Quản trị viên mới được đổi tên phòng nhóm.', 'error');
        return false;
      }
      const nextName = nextNameRaw.trim();
      if (!nextName) {
        showToast('Tên phòng nhóm không được để trống.', 'error');
        return false;
      }
      try {
        const saved = await saveWorkspaceNameCloud(user.uid, wsId, nextName);
        setWorkspaceNames((prev) => ({ ...prev, [wsId]: saved }));
        if (workspace?.id === wsId) {
          setWorkspace((prev) => (prev ? { ...prev, name: saved } : prev));
        }
        clearSyncError();
        showToast(`Đã cập nhật tên phòng nhóm thành "${saved}".`);
        return true;
      } catch (err) {
        reportWriteError(err, 'Đổi tên phòng nhóm');
        return false;
      }
    },
    [isAdmin, user, workspace?.id, clearSyncError, showToast, reportWriteError]
  );

  const saveViewerPassword = useCallback(
    async (nextPasswordRaw: string): Promise<boolean> => {
      return saveWorkspacePassword(activeWorkspaceId, nextPasswordRaw);
    },
    [activeWorkspaceId, saveWorkspacePassword]
  );

  const saveMember = useCallback(
    async (member: Member, isNew: boolean) => {
      if (passcodeViewerActive) {
        showToast('Đang ở chế độ Chỉ xem, không thể chỉnh sửa thành viên.', 'error');
        return;
      }
      if (!user || syncStatus.mode !== 'cloud' || !isAdmin || !workspace) {
        showToast('Chỉ Quản trị viên đã đăng nhập mới được thêm hoặc sửa thành viên.', 'error');
        return;
      }
      try {
        await saveMemberCloud(workspace.id, user.uid, member, isNew);
        clearSyncError();
        showToast(isNew ? 'Đã thêm thành viên.' : 'Đã cập nhật thành viên.');
      } catch (err) {
        reportWriteError(err, isNew ? 'Thêm thành viên' : 'Cập nhật thành viên');
      }
    },
    [passcodeViewerActive, user, workspace, syncStatus.mode, isAdmin, showToast, clearSyncError, reportWriteError]
  );

  const deleteMembers = useCallback(
    async (ids: string[]) => {
      if (passcodeViewerActive) {
        showToast('Đang ở chế độ Chỉ xem, không thể xóa thành viên.', 'error');
        return;
      }
      if (ids.length === 0) return;
      if (!isSuperAdmin) {
        showToast('Chỉ Super Admin mới có quyền xóa danh sách', 'error');
        return;
      }
      if (!user || syncStatus.mode !== 'cloud' || !isAdmin || !workspace) {
        showToast('Chỉ Quản trị viên đã đăng nhập mới được xóa thành viên.', 'error');
        return;
      }
      try {
        await deleteMembersCloud(workspace.id, ids);
        clearSyncError();
        showToast(`Đã xóa ${ids.length} thành viên.`);
      } catch (err) {
        reportWriteError(err, 'Xóa thành viên');
      }
    },
    [passcodeViewerActive, user, workspace, syncStatus.mode, isAdmin, isSuperAdmin, showToast, clearSyncError, reportWriteError]
  );

  const deleteGroup = useCallback(
    async (groupName: string) => {
      const target = groupName.trim();
      if (!target || target === 'Chưa có tổ' || target === 'Chưa phân tổ') return;
      if (passcodeViewerActive) {
        showToast('Đang ở chế độ Chỉ xem, không thể xóa tổ.', 'error');
        return;
      }
      if (!user || syncStatus.mode !== 'cloud' || !isAdmin || !workspace) {
        showToast('Chỉ Quản trị viên đã đăng nhập mới được xóa tổ.', 'error');
        return;
      }
      const affectedIds = store.members.filter((m) => m.group === target).map((m) => m.id);
      try {
        if (affectedIds.length > 0) {
          await reassignMembersGroupCloud(workspace.id, user.uid, affectedIds, 'Chưa phân tổ');
        }
        setDeletedGroups((prev) => {
          const next = Array.from(new Set([...prev, target]));
          try {
            localStorage.setItem(`deleted_groups_${workspace.id}`, JSON.stringify(next));
          } catch {
            // ignore storage quota errors
          }
          return next;
        });
        clearSyncError();
        showToast(
          affectedIds.length > 0
            ? `Đã xóa "${target}" và chuyển ${affectedIds.length} thành viên sang "Chưa phân tổ".`
            : `Đã xóa "${target}".`,
          'success'
        );
      } catch (err) {
        reportWriteError(err, `Xóa ${target}`);
      }
    },
    [
      passcodeViewerActive,
      user,
      workspace,
      syncStatus.mode,
      isAdmin,
      store.members,
      showToast,
      clearSyncError,
      reportWriteError,
    ]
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
      setStore((prev) => ({
        ...prev,
        attendance: { ...prev.attendance, [weekKey]: nextDoc },
      }));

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

      setStore((prev) => ({
        ...prev,
        attendance: { ...prev.attendance, [weekKey]: nextDoc },
      }));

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

  const commitPendingAttendance = useCallback(
    async (weekKey: string, pendingRecords: Record<string, number>) => {
      const pendingEntries = Object.entries(pendingRecords);
      if (pendingEntries.length === 0) return;

      const memberById = new Map(store.members.map((m) => [m.id, m]));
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

      for (const [mid, nextMaskRaw] of pendingEntries) {
        const m = memberById.get(mid);
        if (!m || !canEditGroup(m.group)) continue;
        const prevMask = currentDoc.records[mid] ?? 0;
        const nextMask = Math.max(0, Math.min(127, Math.floor(Number(nextMaskRaw) || 0)));
        if (nextMask !== prevMask) {
          previousRecords[mid] = prevMask;
          changedIds.push(mid);
          changedGroups.add(m.group);
          if (nextMask === 0) delete nextRecords[mid];
          else nextRecords[mid] = nextMask;
        }
      }

      if (changedIds.length === 0) return;

      const nextDoc: AttendanceWeekDoc = {
        weekKey,
        year: info.year,
        month: info.month,
        records: nextRecords,
      };

      const entry: AttendanceHistoryEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        weekKey,
        label: `Đã xác nhận điểm danh (${changedIds.length} người)`,
        previousRecords,
        affectedGroups: Array.from(changedGroups),
        affectedMemberIds: changedIds,
        timestamp: Date.now(),
      };
      pushAttendanceHistory(entry);

      setStore((prev) => ({
        ...prev,
        attendance: { ...prev.attendance, [weekKey]: nextDoc },
      }));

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
          reportWriteError(err, 'Xác nhận & lưu điểm danh');
          throw err;
        }
      }

      showToast(`Đã xác nhận & lưu điểm danh (${changedIds.length} thành viên).`, 'success');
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

      setStore((prev) => ({
        ...prev,
        attendance: { ...prev.attendance, [weekKey]: nextDoc },
      }));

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

    setStore((prev) => ({
      ...prev,
      attendance: { ...prev.attendance, [entry.weekKey]: restoredDoc },
    }));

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
      if (!user || syncStatus.mode !== 'cloud' || !isAdmin || !workspace) {
        showToast('Chỉ Quản trị viên đã đăng nhập mới được chỉnh sửa mục tiêu.', 'error');
        return;
      }
      try {
        await saveTargetsCloud(workspace.id, user.uid, targetDoc);
        clearSyncError();
        showToast(`Đã lưu mục tiêu năm ${targetDoc.year}.`);
      } catch (err) {
        reportWriteError(err, `Lưu mục tiêu năm ${targetDoc.year}`);
      }
    },
    [passcodeViewerActive, user, workspace, syncStatus.mode, isAdmin, showToast, clearSyncError, reportWriteError]
  );

  const saveFollowUp = useCallback(
    async (item: FollowUpItem) => {
      if (passcodeViewerActive) {
        showToast('Đang ở chế độ Chỉ xem, không thể chỉnh sửa mục chăm sóc.', 'error');
        return;
      }
      if (!user || syncStatus.mode !== 'cloud' || !isAdmin || !workspace) {
        showToast('Chỉ Quản trị viên đã đăng nhập mới được chỉnh sửa mục chăm sóc.', 'error');
        return;
      }
      const previousItem = store.followups[item.id];
      const exists = !!previousItem;
      setStore((prev) => ({
        ...prev,
        followups: { ...prev.followups, [item.id]: item },
      }));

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
      if (!user || syncStatus.mode !== 'cloud' || !isAdmin || !workspace) {
        showToast('Chỉ Quản trị viên đã đăng nhập mới được xóa mục chăm sóc.', 'error');
        return;
      }
      const previousItem = store.followups[id];
      setStore((prev) => {
        const nextFollowups = { ...prev.followups };
        delete nextFollowups[id];
        return { ...prev, followups: nextFollowups };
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

  const saveSelfCheckinSession = useCallback(
    async (session: SelfCheckinSession) => {
      if (!isAdmin || !user || !workspace) {
        showToast('Chỉ Quản trị viên mới có quyền mở/đóng phòng tự điểm danh.', 'error');
        return false;
      }
      try {
        await saveSelfCheckinSessionCloud(workspace.id as WorkspaceId, user.uid, session);
        clearSyncError();
        showToast(
          session.isOpen
            ? `Đã mở tự điểm danh cho tuần ${getWeekInfoFromKey(session.weekKey).label}.`
            : 'Đã đóng phòng tự điểm danh.',
          'success'
        );
        return true;
      } catch (err) {
        reportWriteError(err, 'Cập nhật phòng tự điểm danh');
        return false;
      }
    },
    [isAdmin, user, workspace, showToast, clearSyncError, reportWriteError]
  );

  const applySelfCheckinToGroup = useCallback(
    async (weekKey: string, items: SelfCheckinDoc[]) => {
      if (!user || !workspace || items.length === 0) return;
      const weekInfo = getWeekInfoFromKey(weekKey);
      const byGroup = new Map<string, SelfCheckinDoc[]>();
      items.forEach((it) => {
        const grp = it.group || 'Chưa phân tổ';
        if (!canEditGroup(grp)) return;
        const arr = byGroup.get(grp) ?? [];
        arr.push(it);
        byGroup.set(grp, arr);
      });

      const currentDoc: AttendanceWeekDoc = store.attendance[weekKey] ?? {
        weekKey,
        year: weekInfo.year,
        month: weekInfo.month,
        records: {},
      };

      const memberGroupById = new Map(store.members.map((m) => [m.id, m.group || 'Chưa phân tổ']));

      for (const [grp, groupItems] of byGroup.entries()) {
        const groupRecords: Record<string, number> = {};
        Object.entries(currentDoc.records).forEach(([mid, msk]) => {
          if ((memberGroupById.get(mid) || 'Chưa phân tổ') === grp && msk > 0) {
            groupRecords[mid] = msk;
          }
        });
        groupItems.forEach((it) => {
          if (it.mask > 0) {
            groupRecords[it.memberId] = it.mask;
          } else {
            delete groupRecords[it.memberId];
          }
        });
        const groupDoc: AttendanceGroupDoc = {
          weekKey,
          year: weekInfo.year,
          month: weekInfo.month,
          group: grp,
          records: groupRecords,
        };
        await saveAttendanceGroupCloud(workspace.id, user.uid, groupDoc);
      }

      for (const it of items) {
        if (!canEditGroup(it.group || 'Chưa phân tổ')) continue;
        await updateSelfCheckinStatusCloud(workspace.id as WorkspaceId, user.uid, it.id, 'approved');
      }
    },
    [user, workspace, store.attendance, store.members, canEditGroup]
  );

  const approveSelfCheckin = useCallback(
    async (item: SelfCheckinDoc) => {
      if (!canEditGroup(item.group || 'Chưa phân tổ')) {
        showToast('Bạn không có quyền duyệt thành viên của tổ này.', 'error');
        return false;
      }
      try {
        await applySelfCheckinToGroup(item.weekKey, [item]);
        clearSyncError();
        showToast(`Đã duyệt điểm danh của ${item.memberName}.`, 'success');
        return true;
      } catch (err) {
        reportWriteError(err, 'Duyệt tự điểm danh');
        return false;
      }
    },
    [canEditGroup, applySelfCheckinToGroup, showToast, clearSyncError, reportWriteError]
  );

  const approveAllSelfCheckins = useCallback(
    async (items: SelfCheckinDoc[]) => {
      const allowed = items.filter(
        (it) => it.status === 'pending' && canEditGroup(it.group || 'Chưa phân tổ')
      );
      if (allowed.length === 0) return false;
      try {
        await applySelfCheckinToGroup(allowed[0].weekKey, allowed);
        clearSyncError();
        showToast(`Đã duyệt ${allowed.length} lượt tự điểm danh.`, 'success');
        return true;
      } catch (err) {
        reportWriteError(err, 'Duyệt tất cả tự điểm danh');
        return false;
      }
    },
    [canEditGroup, applySelfCheckinToGroup, showToast, clearSyncError, reportWriteError]
  );

  const rejectSelfCheckin = useCallback(
    async (item: SelfCheckinDoc) => {
      if (!user || !workspace || !canEditGroup(item.group || 'Chưa phân tổ')) {
        showToast('Bạn không có quyền từ chối mục này.', 'error');
        return false;
      }
      try {
        await updateSelfCheckinStatusCloud(workspace.id as WorkspaceId, user.uid, item.id, 'rejected');
        clearSyncError();
        showToast(`Đã từ chối lượt gửi của ${item.memberName}.`, 'info');
        return true;
      } catch (err) {
        reportWriteError(err, 'Từ chối tự điểm danh');
        return false;
      }
    },
    [user, workspace, canEditGroup, showToast, clearSyncError, reportWriteError]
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

      const hasBaptismInFile = (parsed.baptismRows?.length ?? 0) > 0;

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
          clearUnmatchedBaptism: mode === 'overwrite' && hasBaptismInFile,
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
    [isAdmin, user, workspace, store.attendance, store.targets, clearSyncError, showToast]
  );

  const restoreFromBackup = useCallback(
    async (
      data: LocalStoreState,
      onProgress?: (stage: string) => void
    ): Promise<RestoreBackupSummary> => {
      if (passcodeViewerActive || !isAdmin || !user || !workspace) {
        const msg = 'Chỉ tài khoản Quản trị viên mới có quyền khôi phục dữ liệu từ Google Drive.';
        showToast(msg, 'error');
        throw new Error(msg);
      }
      setSyncStatus((prev) => ({ ...prev, syncing: true }));
      try {
        const summary = await restoreBackupToCloud({
          workspaceId: workspace.id,
          uid: user.uid,
          members: data.members,
          attendance: data.attendance,
          targets: data.targets,
          followups: data.followups,
          onProgress,
        });
        clearSyncError();
        clearAttendanceHistory();
        showToast(
          `Đã khôi phục ${summary.membersRestored} thành viên và ${summary.attendanceWeeksRestored} tuần điểm danh.`
        );
        return summary;
      } catch (err) {
        reportWriteError(err, 'Khôi phục dữ liệu từ Google Drive');
        throw err;
      } finally {
        setSyncStatus((prev) => ({ ...prev, syncing: false }));
      }
    },
    [
      passcodeViewerActive,
      isAdmin,
      user,
      workspace,
      clearSyncError,
      clearAttendanceHistory,
      showToast,
      reportWriteError,
    ]
  );

  const activeWsConfig = getWorkspaceConfig(activeWorkspaceId);
  const activeWorkspaceName =
    workspaceNames[activeWorkspaceId] || workspace?.name || activeWsConfig.defaultName;
  const activeWorkspaceShortName = getWorkspaceShortName(activeWorkspaceName);
  const activeWorkspaceSlug = makeWorkspaceFileSlug(activeWorkspaceName);
  const activeWorkspaceBadge = activeWsConfig.badgeText;

  return {
    user,
    authReady,
    workspace,
    activeWorkspaceId,
    activeWorkspaceName,
    activeWorkspaceShortName,
    activeWorkspaceSlug,
    activeWorkspaceBadge,
    allowedWorkspaces: isSuperAdmin ? VALID_WORKSPACE_IDS : allowedWorkspaces,
    workspaceNames,
    viewerPasswords,
    selectWorkspace,
    syncStatus,
    userRole,
    assignedGroups,
    roleDisplayName,
    linkedMemberId,
    linkedMemberName,
    selfCheckinSession,
    userPermissions,
    isAdmin,
    isSuperAdmin,
    isLeader,
    isViewer,
    isMember,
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
    saveWorkspacePassword,
    saveWorkspaceName,
    saveMember,
    deleteMembers,
    deleteGroup,
    toggleAttendance,
    bulkSetAttendance,
    commitPendingAttendance,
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
    saveSelfCheckinSession,
    approveSelfCheckin,
    approveAllSelfCheckins,
    rejectSelfCheckin,
    saveLeaders,
    importExcelData,
    restoreFromBackup,
  };
}
