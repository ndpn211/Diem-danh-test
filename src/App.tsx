import React, { lazy, startTransition, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  ChevronDown,
  ClipboardCheck,
  Cloud,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Moon,
  Plus,
  Sun,
  Target,
  Type,
  User,
  Users,
  X,
} from 'lucide-react';
import { getChurchReportMembers, TabId, WORKSPACE_LIST, WorkspaceId } from './types';
import { BOOTSTRAP_ADMIN_EMAIL } from './services/firebase';
import { deleteMembersCloud, fetchOtherWorkspaceMembers } from './services/dataService';
import type { DupSource } from './utils/duplicates';
import { getTodayWeekKey, getWeekInfoFromKey } from './utils/dates';
import { clampYear, readClampedUrlYear } from './utils/year';
import { useAppData } from './hooks/useAppData';
import { useDisplayPrefs } from './hooks/useDisplayPrefs';
import { useTheme } from './hooks/useTheme';
import { useBackButton, useTabBackNavigation } from './hooks/useBackButton';
import { AttendanceTab } from './components/AttendanceTab';
import { MembersTab } from './components/MembersTab';
import { IosInstallBanner } from './components/IosInstallBanner';
import { logAccessOncePerSession } from './services/accessLogService';
import { OfflineIndicator } from './components/PWAInstallButton';
import { ErrorBoundary } from './components/ErrorBoundary';

const loadStatsTab = () =>
  import('./components/StatsTab').then((m) => ({ default: m.StatsTab }));
const loadTargetsTab = () =>
  import('./components/TargetsTab').then((m) => ({ default: m.TargetsTab }));
const loadReportsTab = () =>
  import('./components/ReportsTab').then((m) => ({ default: m.ReportsTab }));

const StatsTab = lazy(loadStatsTab);
const TargetsTab = lazy(loadTargetsTab);
const ReportsTab = lazy(loadReportsTab);
const AccountModal = lazy(() =>
  import('./components/AccountModal').then((m) => ({ default: m.AccountModal }))
);
const AccessSummaryModal = lazy(() =>
  import('./components/AccessSummaryModal').then((m) => ({ default: m.AccessSummaryModal }))
);
const DisplaySettingsModal = lazy(() =>
  import('./components/DisplaySettingsModal').then((m) => ({ default: m.DisplaySettingsModal }))
);
const ExcelImportModal = lazy(() =>
  import('./components/ExcelImportModal').then((m) => ({ default: m.ExcelImportModal }))
);
const GoogleDriveBackupModal = lazy(() =>
  import('./components/GoogleDriveBackupModal').then((m) => ({ default: m.GoogleDriveBackupModal }))
);
const WestRegionReportModal = lazy(() =>
  import('./components/WestRegionReportModal').then((m) => ({ default: m.WestRegionReportModal }))
);

const TabLoadingFallback: React.FC = () => (
  <div className="py-16 flex items-center justify-center">
    <div className="w-7 h-7 rounded-full border-2 border-m3-primary/25 border-t-m3-primary animate-spin" />
  </div>
);

const NAV_TABS: { id: TabId; label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'attendance', label: 'Điểm danh', shortLabel: 'Điểm danh', icon: ClipboardCheck },
  { id: 'members', label: 'Thành viên', shortLabel: 'Thành viên', icon: Users },
  { id: 'stats', label: 'Thống kê', shortLabel: 'Thống kê', icon: BarChart3 },
  { id: 'targets', label: 'Mục tiêu', shortLabel: 'Mục tiêu', icon: Target },
  { id: 'reports', label: 'Báo cáo', shortLabel: 'Báo cáo', icon: FileSpreadsheet },
];

function AppContent() {
  const [otherWorkspaces, setOtherWorkspaces] = useState<DupSource[]>([]);

  // Silently prefetch secondary tab chunks once initial screen settles so first tab switch feels instant
  useEffect(() => {
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (conn?.saveData) return;

    const prefetch = () => {
      void loadStatsTab();
      void loadTargetsTab();
      void loadReportsTab();
    };

    const timer = window.setTimeout(() => {
      const win = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      };
      if (typeof win.requestIdleCallback === 'function') {
        const idleId = win.requestIdleCallback(prefetch, { timeout: 3000 });
        cleanupIdle = () => win.cancelIdleCallback?.(idleId);
      } else {
        prefetch();
      }
    }, 1800);

    let cleanupIdle: (() => void) | null = null;
    return () => {
      window.clearTimeout(timer);
      cleanupIdle?.();
    };
  }, []);
  const {
    user,
    workspace,
    activeWorkspaceId,
    activeWorkspaceName,
    activeWorkspaceShortName,
    activeWorkspaceSlug,
    activeWorkspaceBadge,
    allowedWorkspaces,
    workspaceNames,
    viewerPasswords,
    selectWorkspace,
    syncStatus,
    assignedGroups,
    userPermissions,
    isAdmin,
    isSuperAdmin,
    isLeader,
    isViewer,
    isPasscodeViewer,
    viewerPassword,
    isUnauthorized,
    canEditStructure,
    canEditGroup,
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
    attendanceUndoCount,
    lastAttendanceAction,
    saveTargets,
    saveFollowUp,
    deleteFollowUp,
    saveUserPermission,
    deleteUserPermission,
    importExcelData,
    restoreFromBackup,
  } = useAppData();

  const {
    prefs: displayPrefs,
    setFontScale,
    increaseFont,
    decreaseFont,
    updatePrefs,
    resetPrefs,
  } = useDisplayPrefs();

  const { isDark, toggleTheme } = useTheme();

  const initialWeekKey = (() => {
    if (typeof window !== 'undefined') {
      const p = new URLSearchParams(window.location.search);
      const urlWeek = p.get('week') ?? p.get('wk');
      if (urlWeek && /^\d{4}-W\d{2}$/.test(urlWeek)) return urlWeek;
    }
    return getTodayWeekKey();
  })();
  const initialInfo = getWeekInfoFromKey(initialWeekKey);

  const [activeTab, setActiveTab] = useState<TabId>('attendance');
  const [visitedTabs, setVisitedTabs] = useState<Partial<Record<TabId, true>>>({
    attendance: true,
  });

  const scrollPositionsRef = useRef<Partial<Record<TabId, number>>>({});
  const prevTabRef = useRef<TabId>(activeTab);

  const handleSelectTab = (nextTab: TabId) => {
    if (nextTab === activeTab) {
      scrollPositionsRef.current[activeTab] = 0;
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    scrollPositionsRef.current[activeTab] = window.scrollY;
    startTransition(() => {
      setVisitedTabs((prev) => (prev[nextTab] ? prev : { ...prev, [nextTab]: true }));
      setActiveTab(nextTab);
    });
  };

  useTabBackNavigation(activeTab, 'attendance', (tab) => {
    scrollPositionsRef.current[activeTab] = window.scrollY;
    startTransition(() => {
      setVisitedTabs((prev) => (prev[tab] ? prev : { ...prev, [tab]: true }));
      setActiveTab(tab);
    });
  });

  useEffect(() => {
    setVisitedTabs((prev) => (prev[activeTab] ? prev : { ...prev, [activeTab]: true }));
    if (prevTabRef.current === activeTab) return;
    prevTabRef.current = activeTab;
    const savedY = scrollPositionsRef.current[activeTab] ?? 0;
    const rafId = window.requestAnimationFrame(() => {
      window.scrollTo({ top: savedY, behavior: 'instant' as ScrollBehavior });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [activeTab]);
  const [selectedWeekKey, setSelectedWeekKey] = useState<string>(initialWeekKey);
  const [selectedYear, setSelectedYearRaw] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const { year, wasClamped } = readClampedUrlYear(params, 'my');
      if (wasClamped) {
        params.set('my', String(year));
        const nextUrl = `${window.location.pathname}?${params.toString()}${window.location.hash}`;
        window.history.replaceState(window.history.state, '', nextUrl);
      }
      return year;
    }
    return clampYear(initialInfo.year);
  });
  const setSelectedYear = (nextYear: number) => setSelectedYearRaw(clampYear(nextYear));
  const [selectedMonth, setSelectedMonth] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      const raw = Number(new URLSearchParams(window.location.search).get('mm'));
      if (Number.isInteger(raw) && raw >= 1 && raw <= 12) return raw;
    }
    return initialInfo.month;
  });
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [displayModalOpen, setDisplayModalOpen] = useState(false);
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [workspacePickerOpen, setWorkspacePickerOpen] = useState(false);
  useBackButton(workspacePickerOpen, () => setWorkspacePickerOpen(false));
  const churchReportMembers = useMemo(
    () => getChurchReportMembers(store.members),
    [store.members]
  );

  // Load members of the other phòng nhóm (read-only) for cross-room duplicate warnings.
  useEffect(() => {
    if ((activeTab !== 'members' && !excelModalOpen) || !user || syncStatus.mode !== 'cloud') return;
    let cancelled = false;
    void fetchOtherWorkspaceMembers({
      activeWorkspaceId: activeWorkspaceId as WorkspaceId,
      workspaceNames,
    })
      .then((list) => {
        if (cancelled) return;
        setOtherWorkspaces(
          list
            .filter((x) => x.members.length > 0)
            .map((x) => ({ workspaceId: x.workspaceId, workspaceLabel: x.workspaceLabel, members: x.members }))
        );
      })
      .catch(() => {
        if (!cancelled) setOtherWorkspaces([]);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, excelModalOpen, activeWorkspaceId, user?.uid, syncStatus.mode]);
  const [driveBackupModalOpen, setDriveBackupModalOpen] = useState(false);
  const [westRegionModalOpen, setWestRegionModalOpen] = useState(false);
  const [accessModalOpen, setAccessModalOpen] = useState(false);
  const canViewAccessSummary = isAdmin && !isViewer && !isPasscodeViewer;
  const canExportWestRegion =
    isAdmin && !isViewer && !isPasscodeViewer && (isSuperAdmin || allowedWorkspaces.length >= 3);
  const [lockPwdInput, setLockPwdInput] = useState('');
  const [showLockPwd, setShowLockPwd] = useState(false);
  const [lockPwdErr, setLockPwdErr] = useState('');
  const [lockPwdBusy, setLockPwdBusy] = useState(false);
  const [memberFabTrigger, setMemberFabTrigger] = useState(0);
  const [followUpFabTrigger, setFollowUpFabTrigger] = useState(0);
  const [pendingReportExport, setPendingReportExport] = useState<{
    action:
      | 'members_pdf'
      | 'stats_pdf'
      | 'targets_year_pdf'
      | 'targets_year_share'
      | 'targets_group_pdf'
      | 'targets_group_share';
    nonce: number;
  } | null>(null);

  const handleTriggerReportExport = (
    action:
      | 'members_pdf'
      | 'stats_pdf'
      | 'targets_year_pdf'
      | 'targets_year_share'
      | 'targets_group_pdf'
      | 'targets_group_share'
  ) => {
    setPendingReportExport({ action, nonce: Date.now() });
    if (action === 'members_pdf') {
      handleSelectTab('members');
    } else if (action === 'stats_pdf') {
      handleSelectTab('stats');
    } else {
      handleSelectTab('targets');
    }
  };

  const hasGoogleSession = !!user && !user.isAnonymous;
  const showSignInGate = !hasGoogleSession && !isPasscodeViewer;
  const showUnauthorizedGate = hasGoogleSession && isUnauthorized && !isPasscodeViewer;
  const canAccessTabs = !showSignInGate && !showUnauthorizedGate;

  const handleLockPasscodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lockPwdBusy) return;
    setLockPwdBusy(true);
    setLockPwdErr('');
    try {
      const res = await enterPasscodeViewer(lockPwdInput);
      if (res.ok) {
        setLockPwdInput('');
        setLockPwdErr('');
      } else {
        setLockPwdErr(res.error || 'Mật khẩu không đúng.');
      }
    } finally {
      setLockPwdBusy(false);
    }
  };

  const leaderRoleLabel =
    assignedGroups.length === 1
      ? `Tổ trưởng — ${assignedGroups[0]}`
      : assignedGroups.length > 1
      ? `Tổ trưởng — ${assignedGroups.length} tổ`
      : 'Tổ trưởng';

  const accountRoleLabel = isAdmin
    ? 'Quản trị viên'
    : isLeader
    ? leaderRoleLabel
    : isViewer
    ? 'Chỉ xem'
    : isUnauthorized
    ? 'Chưa cấp quyền'
    : '';

  useEffect(() => {
    if (!canAccessTabs) return;
    const ten = hasGoogleSession
      ? user?.displayName?.trim() || user?.email?.split('@')[0] || 'Thành viên'
      : `Khách (${activeWorkspaceShortName})`;
    const vaiTro = hasGoogleSession
      ? accountRoleLabel || 'Chỉ xem'
      : 'Chỉ xem';
    void logAccessOncePerSession({ ten, vaiTro });
  }, [canAccessTabs, hasGoogleSession, user?.displayName, user?.email, accountRoleLabel, activeWorkspaceShortName]);

  // Contextual M3 FAB — strictly hidden in Read-Only Viewer mode or when user cannot edit structure
  const showFab =
    canAccessTabs &&
    !isViewer &&
    canEditStructure &&
    activeTab === 'members';

  const handleFabClick = () => {
    if (activeTab === 'members') {
      setMemberFabTrigger((n) => n + 1);
    }
  };

  const fabLabel = 'Thêm thành viên';

  return (
    <div className="min-h-dvh w-full max-w-full overflow-x-clip bg-m3-bg text-m3-on-surface flex m3-transition">
      {/* M3 Desktop & Landscape Navigation Rail (Fixed left sidebar on md+) */}
      {canAccessTabs && (
        <aside
          aria-label="Điều hướng chính"
          className="print-hidden hidden md:flex flex-col items-center justify-between w-[calc(88px+env(safe-area-inset-left))] lg:w-[calc(96px+env(safe-area-inset-left))] pl-[env(safe-area-inset-left)] fixed top-0 left-0 bottom-0 h-dvh z-30 bg-m3-surface-low py-3 md:py-4 [@media(max-height:540px)]:py-2 overflow-y-auto no-scrollbar m3-transition"
        >
          <div className="flex flex-col items-center gap-4 [@media(max-height:540px)]:gap-2 w-full">
            <button
              type="button"
              onClick={() => handleSelectTab('attendance')}
              className="w-11 h-11 md:w-12 md:h-12 [@media(max-height:540px)]:hidden rounded-2xl bg-m3-primary-container text-m3-on-primary-container font-bold text-sm tracking-tight flex items-center justify-center hover:brightness-95 active:scale-[0.96] shrink-0 m3-transition"
              title={`Điểm Danh ${activeWorkspaceShortName}`}
              aria-label="Về trang Điểm danh"
            >
              {activeWorkspaceBadge}
            </button>

            <nav className="flex flex-col items-center gap-2.5 [@media(max-height:540px)]:gap-1 w-full px-1.5" aria-label="Các mục chính">
              {NAV_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleSelectTab(tab.id)}
                    aria-current={active ? 'page' : undefined}
                    className="group w-full flex flex-col items-center justify-center gap-0.5 md:gap-1 py-1 [@media(max-height:540px)]:py-0.5 focus-visible:outline-none"
                  >
                    <span
                      className={`w-14 h-8 [@media(max-height:540px)]:h-7 rounded-full flex items-center justify-center m3-transition ${
                        active
                          ? 'bg-m3-primary-container text-m3-on-primary-container'
                          : 'text-m3-on-variant group-hover:bg-m3-surface-high group-hover:text-m3-on-surface'
                      }`}
                    >
                      <Icon className={`w-[20px] h-[20px] [@media(max-height:540px)]:w-[18px] [@media(max-height:540px)]:h-[18px] ${active ? 'stroke-[2.3]' : 'stroke-[1.8]'}`} />
                    </span>
                    <span
                      className={`text-[0.65rem] leading-tight whitespace-nowrap m3-transition ${
                        active
                          ? 'font-semibold text-m3-on-surface'
                          : 'font-medium text-m3-on-variant group-hover:text-m3-on-surface'
                      }`}
                    >
                      {tab.shortLabel}
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="flex flex-col items-center gap-1.5 [@media(max-height:540px)]:gap-1 pt-2 [@media(max-height:540px)]:pt-1 pb-[env(safe-area-inset-bottom)]">
            <button
              type="button"
              onClick={toggleTheme}
              className="w-10 h-10 md:w-11 md:h-11 [@media(max-height:540px)]:w-9 [@media(max-height:540px)]:h-9 rounded-full flex items-center justify-center text-m3-on-variant hover:bg-m3-surface-high hover:text-m3-on-surface m3-transition"
              aria-label={isDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
              title={isDark ? 'Chế độ sáng' : 'Chế độ tối'}
            >
              {isDark ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>
            <button
              type="button"
              onClick={() => setDisplayModalOpen(true)}
              className={`w-10 h-10 md:w-11 md:h-11 [@media(max-height:540px)]:w-9 [@media(max-height:540px)]:h-9 rounded-full flex items-center justify-center text-xs font-semibold m3-transition ${
                displayPrefs.fontScale !== 100 || displayPrefs.compactMobile
                  ? 'bg-m3-secondary-container text-m3-on-secondary-container'
                  : 'text-m3-on-variant hover:bg-m3-surface-high hover:text-m3-on-surface'
              }`}
              aria-label="Tùy chỉnh hiển thị và cỡ chữ"
              title="Hiển thị & Cỡ chữ"
            >
              <span className="tabular-nums">
                {displayPrefs.fontScale !== 100 ? `${displayPrefs.fontScale}%` : 'Aa'}
              </span>
            </button>
          </div>
        </aside>
      )}

      {/* Content Area */}
      <div
        className={`flex-1 min-w-0 flex flex-col min-h-dvh overflow-x-clip ${
          canAccessTabs
            ? 'md:pl-[calc(88px+env(safe-area-inset-left))] lg:pl-[calc(96px+env(safe-area-inset-left))]'
            : ''
        }`}
      >
        {/* M3 Top App Bar (compact tonal translucent header, rounded-full action pills) */}
        <header className="print-hidden sticky top-0 z-20 bg-m3-bg/92 backdrop-blur-md border-b border-m3-outline-variant/40 pt-safe m3-transition">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 min-h-[52px] md:min-h-[62px] flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {canAccessTabs && !isPasscodeViewer && allowedWorkspaces.length > 1 ? (
                <>
                  <button
                    type="button"
                    onClick={() => handleSelectTab('attendance')}
                    className="hidden xl:flex items-center gap-2 min-w-0 text-left shrink-0"
                  >
                    <span className="text-[1.1875rem] font-bold tracking-tight text-m3-on-surface truncate">
                      {activeWorkspaceName}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setWorkspacePickerOpen(true)}
                    aria-label="Chọn phòng nhóm"
                    aria-haspopup="dialog"
                    aria-expanded={workspacePickerOpen}
                    className="inline-flex items-center gap-1.5 min-w-0 max-w-full sm:max-w-[240px] min-h-[36px] rounded-full bg-m3-primary-container/75 hover:bg-m3-primary-container pl-2.5 pr-2.5 text-[0.725rem] sm:text-xs font-semibold text-m3-on-primary-container focus:outline-none focus:ring-2 focus:ring-m3-primary/40 m3-transition"
                  >
                    <Building2 className="w-3.5 h-3.5 text-m3-primary shrink-0" />
                    <span className="truncate min-w-0">{activeWorkspaceName}</span>
                    <ChevronDown className="w-3.5 h-3.5 text-m3-on-primary-container/80 shrink-0" />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => canAccessTabs && setActiveTab('attendance')}
                  className="flex items-center gap-2 min-w-0 text-left"
                >
                  <span className="md:hidden w-8 h-8 rounded-xl bg-m3-primary-container text-m3-on-primary-container text-[0.65rem] font-bold flex items-center justify-center shrink-0">
                    {activeWorkspaceBadge}
                  </span>
                  <span className="text-[0.9375rem] sm:text-[1.0625rem] md:text-[1.1875rem] font-bold tracking-tight text-m3-on-surface truncate">
                    {canAccessTabs ? activeWorkspaceName : 'Điểm Danh Hội Thánh'}
                  </span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Theme Toggle (Light/Dark) */}
              <button
                type="button"
                onClick={toggleTheme}
                className="h-9 w-9 sm:min-h-[40px] sm:min-w-[40px] inline-flex items-center justify-center rounded-full bg-m3-surface-low hover:bg-m3-surface-high text-m3-on-variant hover:text-m3-on-surface m3-transition shrink-0 md:hidden"
                aria-label={isDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
                title={isDark ? 'Chế độ sáng' : 'Chế độ tối'}
              >
                {isDark ? <Sun className="w-[17px] h-[17px]" /> : <Moon className="w-[17px] h-[17px]" />}
              </button>

              {/* Display / Font scale trigger */}
              <button
                type="button"
                onClick={() => setDisplayModalOpen(true)}
                className={`h-9 w-9 sm:h-auto sm:w-auto sm:min-h-[40px] sm:min-w-[40px] inline-flex items-center justify-center gap-1 rounded-full sm:px-3 text-[0.6875rem] font-semibold m3-transition whitespace-nowrap shrink-0 md:hidden ${
                  displayPrefs.fontScale !== 100 || displayPrefs.compactMobile
                    ? 'bg-m3-secondary-container text-m3-on-secondary-container'
                    : 'bg-m3-surface-low hover:bg-m3-surface-high text-m3-on-variant'
                }`}
                aria-label="Tùy chỉnh hiển thị và cỡ chữ"
                title="Hiển thị & Cỡ chữ"
              >
                <Type className="w-4 h-4 shrink-0" />
                <span className="tabular-nums hidden sm:inline">
                  {displayPrefs.fontScale !== 100 ? `${displayPrefs.fontScale}%` : 'Aa'}
                </span>
              </button>

              {/* Desktop Theme Toggle when Rail is hidden (Sign-In Gate) */}
              {!canAccessTabs && (
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="hidden md:inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full bg-m3-surface-low hover:bg-m3-surface-high text-m3-on-variant m3-transition shrink-0"
                  aria-label={isDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
                  title={isDark ? 'Chế độ sáng' : 'Chế độ tối'}
                >
                  {isDark ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
                </button>
              )}

              {/* Admin-only Access Summary Button (reads system/accessSummary once on click) */}
              {canViewAccessSummary && (
                <button
                  type="button"
                  onClick={() => setAccessModalOpen(true)}
                  className="h-9 sm:min-h-[40px] inline-flex items-center gap-1.5 rounded-full bg-m3-surface-low hover:bg-m3-surface-high px-2.5 sm:px-3 text-[0.6875rem] font-medium text-m3-on-surface m3-transition whitespace-nowrap shrink-0"
                  title="Xem 100 lượt truy cập gần nhất (chỉ đọc 1 lần khi bấm)"
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                  <span className="hidden sm:inline">Truy cập</span>
                </button>
              )}

              {/* Account Pill Button */}
              <button
                type="button"
                onClick={() => setAccountModalOpen(true)}
                className="h-9 sm:min-h-[40px] inline-flex items-center gap-1.5 sm:gap-2 rounded-full bg-m3-surface-low hover:bg-m3-surface-high px-2.5 sm:px-4 text-[0.6875rem] sm:text-[0.725rem] font-medium text-m3-on-surface m3-transition whitespace-nowrap shrink-0"
                title={accountRoleLabel ? `${user?.email ?? ''} · ${accountRoleLabel}` : undefined}
              >
                {isUnauthorized ? (
                  <Lock className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-m3-tertiary shrink-0" />
                ) : syncStatus.mode === 'cloud' ? (
                  <Cloud className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-m3-primary shrink-0" />
                ) : (
                  <User className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-m3-on-variant shrink-0" />
                )}
                <span className="max-w-[78px] sm:max-w-[200px] truncate">
                  {hasGoogleSession
                    ? user?.displayName?.split(' ').pop() || 'Tài khoản'
                    : isPasscodeViewer
                    ? 'Chỉ xem'
                    : 'Đăng nhập'}
                  {accountRoleLabel && (hasGoogleSession || !isPasscodeViewer) && (
                    <span className="hidden sm:inline font-normal text-m3-on-variant">
                      {' · '}
                      {accountRoleLabel}
                    </span>
                  )}
                </span>
              </button>
            </div>
          </div>

          {/* Mobile subtle role sub-line when signed in */}
          {accountRoleLabel && (
            <div className="sm:hidden px-3.5 pb-1.5 flex items-center justify-between gap-2 text-[0.65rem] text-m3-on-variant">
              <span className="font-medium truncate text-m3-primary">{accountRoleLabel}</span>
              {user?.email && (
                <span className="truncate max-w-[55%] opacity-80">{user.email}</span>
              )}
            </div>
          )}
        </header>

        {/* Main Content */}
        <main className="flex-1 min-w-0 max-w-[1440px] w-full mx-auto px-2.5 sm:px-6 pt-2 sm:pt-3 pb-28 md:pb-12 overflow-x-hidden">
          {syncStatus.error && (
            <div
              role="alert"
              className="print-hidden mb-4 rounded-2xl bg-m3-error-container text-m3-on-error-container p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <AlertTriangle className="w-5 h-5 text-m3-error shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">{syncStatus.error.summary}</div>
                    <p className="mt-1 text-xs leading-relaxed break-words opacity-90">
                      {syncStatus.error.detail}
                    </p>
                    <div className="mt-2.5 flex items-center gap-3 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setAccountModalOpen(true)}
                        className="text-xs font-semibold underline hover:opacity-80"
                      >
                        Kiểm tra tài khoản &amp; quyền phụ trách
                      </button>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={clearSyncError}
                  className="min-h-[36px] min-w-[36px] -mr-1.5 -mt-1 flex items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
                  aria-label="Đóng thông báo lỗi"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {syncStatus.loading ? (
            <div className="bg-m3-surface-low rounded-3xl p-8 text-center text-sm text-m3-on-variant">
              Đang tải dữ liệu...
            </div>
          ) : showSignInGate ? (
            <div className="max-w-md mx-auto mt-8 sm:mt-14 bg-m3-surface-low rounded-3xl p-6 sm:p-8 text-center space-y-5 m3-transition">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-m3-primary-container text-m3-on-primary-container flex items-center justify-center">
                <Lock className="w-6 h-6" />
              </div>
              <div className="space-y-2">
                <h1 className="text-lg sm:text-xl font-bold tracking-tight text-m3-on-surface">
                  Đăng nhập để xem dữ liệu
                </h1>
                <p className="text-sm text-m3-on-variant leading-relaxed">
                  Chọn phòng nhóm bên dưới, sau đó đăng nhập Google đã được cấp quyền hoặc nhập mật khẩu Chỉ xem.
                </p>
              </div>

              <div className="space-y-1.5 text-left">
                <div className="flex items-center gap-1.5 text-[0.65rem] font-semibold text-m3-on-variant">
                  <Building2 className="w-3.5 h-3.5 text-m3-primary" />
                  <span>Chọn Phòng nhóm</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {WORKSPACE_LIST.map((ws) => {
                    const selected = activeWorkspaceId === ws.id;
                    const wsLabel = workspaceNames[ws.id] || ws.defaultName;
                    return (
                      <button
                        key={ws.id}
                        type="button"
                        onClick={() => {
                          selectWorkspace(ws.id);
                          if (lockPwdErr) setLockPwdErr('');
                        }}
                        className={`min-h-[40px] rounded-2xl px-2 py-1.5 text-[0.65rem] sm:text-xs font-semibold transition-colors text-center leading-tight ${
                          selected
                            ? 'bg-m3-primary-container text-m3-on-primary-container ring-1 ring-m3-primary/40'
                            : 'bg-m3-surface-high text-m3-on-variant hover:bg-m3-surface-highest hover:text-m3-on-surface'
                        }`}
                      >
                        {wsLabel.replace(/^PN\s+/i, '')}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleSignIn()}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-full bg-m3-primary hover:bg-m3-primary-hover px-5 text-sm font-semibold text-m3-on-primary m3-transition active:scale-[0.99]"
              >
                <LogIn className="w-4 h-4" />
                <span>Đăng nhập Google</span>
              </button>

              <form
                onSubmit={(e) => void handleLockPasscodeSubmit(e)}
                className="pt-4 border-t border-m3-outline-variant/60 text-left space-y-2.5"
              >
                <label className="flex items-center gap-1.5 text-xs font-semibold text-m3-on-surface">
                  <KeyRound className="w-3.5 h-3.5 text-m3-primary" />
                  <span>Vào xem {activeWorkspaceName} (Chỉ xem)</span>
                </label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-0">
                    <input
                      type={showLockPwd ? 'text' : 'password'}
                      value={lockPwdInput}
                      onChange={(e) => {
                        setLockPwdInput(e.target.value);
                        if (lockPwdErr) setLockPwdErr('');
                      }}
                      maxLength={64}
                      placeholder="Nhập mật khẩu..."
                      autoComplete="off"
                      className="w-full min-h-[44px] rounded-full bg-m3-surface-high pl-4 pr-10 text-sm text-m3-on-surface placeholder:text-m3-on-variant/70 focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLockPwd((v) => !v)}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 rounded-full text-m3-on-variant hover:text-m3-on-surface"
                      aria-label={showLockPwd ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    >
                      {showLockPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={lockPwdBusy}
                    className="min-h-[44px] shrink-0 rounded-full bg-m3-secondary-container text-m3-on-secondary-container hover:brightness-95 px-5 text-sm font-semibold disabled:opacity-60 m3-transition whitespace-nowrap"
                  >
                    {lockPwdBusy ? 'Đang vào...' : 'Vào xem'}
                  </button>
                </div>
                {lockPwdErr && (
                  <p className="text-xs font-medium text-m3-error leading-relaxed">{lockPwdErr}</p>
                )}
              </form>

              <p className="text-xs text-m3-on-variant leading-relaxed">
                Nếu chưa có quyền truy cập, vui lòng liên hệ Quản trị viên (
                <strong className="font-semibold text-m3-on-surface">{BOOTSTRAP_ADMIN_EMAIL}</strong>).
              </p>
            </div>
          ) : showUnauthorizedGate ? (
            <div className="max-w-md mx-auto mt-8 sm:mt-12 bg-m3-tertiary-container/45 rounded-3xl p-6 sm:p-8 text-center space-y-4">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-m3-tertiary-container text-m3-on-tertiary-container flex items-center justify-center">
                <Lock className="w-6 h-6" />
              </div>
              <div className="space-y-2">
                <h1 className="text-lg font-bold text-m3-on-surface">
                  Chưa được cấp quyền truy cập
                </h1>
                <p className="text-sm text-m3-on-variant leading-relaxed">
                  Tài khoản chưa được cấp quyền. Vui lòng liên hệ Quản trị viên (
                  <strong className="font-semibold text-m3-on-surface">{BOOTSTRAP_ADMIN_EMAIL}</strong>) để được phân tổ.
                </p>
                {user?.email && (
                  <p className="text-xs text-m3-on-variant pt-1 break-all">
                    Đang đăng nhập: {user.email}
                  </p>
                )}
              </div>
              <form
                onSubmit={(e) => void handleLockPasscodeSubmit(e)}
                className="pt-3 border-t border-m3-outline-variant/60 text-left space-y-2.5"
              >
                <label className="flex items-center gap-1.5 text-xs font-semibold text-m3-on-surface">
                  <KeyRound className="w-3.5 h-3.5 text-m3-primary" />
                  <span>Vào xem bằng mật khẩu (Chỉ xem)</span>
                </label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-0">
                    <input
                      type={showLockPwd ? 'text' : 'password'}
                      value={lockPwdInput}
                      onChange={(e) => {
                        setLockPwdInput(e.target.value);
                        if (lockPwdErr) setLockPwdErr('');
                      }}
                      maxLength={64}
                      placeholder="Nhập mật khẩu..."
                      autoComplete="off"
                      className="w-full min-h-[44px] rounded-full bg-m3-surface-lowest pl-4 pr-10 text-sm text-m3-on-surface placeholder:text-m3-on-variant/70 focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLockPwd((v) => !v)}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 rounded-full text-m3-on-variant hover:text-m3-on-surface"
                      aria-label={showLockPwd ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    >
                      {showLockPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={lockPwdBusy}
                    className="min-h-[44px] shrink-0 rounded-full bg-m3-secondary-container text-m3-on-secondary-container hover:brightness-95 px-5 text-sm font-semibold disabled:opacity-60 m3-transition whitespace-nowrap"
                  >
                    {lockPwdBusy ? 'Đang vào...' : 'Vào xem'}
                  </button>
                </div>
                {lockPwdErr && (
                  <p className="text-xs font-medium text-m3-error leading-relaxed">{lockPwdErr}</p>
                )}
              </form>

              <div className="pt-1 flex justify-center">
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full bg-m3-primary hover:bg-m3-primary-hover px-6 text-sm font-semibold text-m3-on-primary m3-transition"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Đăng xuất</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {visitedTabs.attendance && (
                <div className={activeTab === 'attendance' ? '' : 'hidden'}>
                  <AttendanceTab
                    members={store.members}
                    groups={allGroups}
                    attendance={store.attendance}
                    targets={store.targets}
                    selectedWeekKey={selectedWeekKey}
                    onSelectWeekKey={setSelectedWeekKey}
                    selectedYear={selectedYear}
                    onSelectYear={setSelectedYear}
                    selectedMonth={selectedMonth}
                    onSelectMonth={setSelectedMonth}
                    onToggleAttendance={(wk, mid, bit) => void toggleAttendance(wk, mid, bit)}
                    onBulkSetAttendance={(wk, mids, bit, p) =>
                      void bulkSetAttendance(wk, mids, bit, p)
                    }
                    onCommitAttendance={commitPendingAttendance}
                    onCopyPreviousWeek={(wk) => void copyPreviousWeek(wk)}
                    onUndoAttendance={undoLastAttendance}
                    undoCount={attendanceUndoCount}
                    lastAction={lastAttendanceAction}
                    displayPrefs={displayPrefs}
                    isLeader={isLeader}
                    isViewer={isViewer}
                    assignedGroups={assignedGroups}
                    roleReady={!syncStatus.loading}
                    userKey={user?.email?.toLowerCase() ?? 'guest'}
                    canEditGroup={canEditGroup}
                    onSaveMember={canEditStructure ? saveMember : undefined}
                  />
                </div>
              )}

              {visitedTabs.members && (
                <div className={activeTab === 'members' ? '' : 'hidden'}>
                  <MembersTab
                    members={store.members}
                    groups={allGroups}
                    attendance={store.attendance}
                    onSaveMember={saveMember}
                    onDeleteMembers={deleteMembers}
                    canDelete={isSuperAdmin}
                    canReviewDuplicates={isAdmin || isSuperAdmin}
                    activeWorkspaceId={activeWorkspaceId}
                    onDeleteDuplicates={async (targets) => {
                      if (!isSuperAdmin) {
                        showToast('Chỉ Super Admin mới có quyền xóa bản ghi trùng', 'error');
                        return false;
                      }
                      try {
                        for (const t of targets) {
                          await deleteMembersCloud(t.workspaceId, t.ids);
                        }
                        const removed = new Map(targets.map((t) => [t.workspaceId, new Set(t.ids)]));
                        setOtherWorkspaces((prev) =>
                          prev.map((src) => {
                            const ids = src.workspaceId ? removed.get(src.workspaceId) : undefined;
                            return ids ? { ...src, members: src.members.filter((m) => !ids.has(m.id)) } : src;
                          })
                        );
                        showToast('Đã xóa bản ghi trùng và giữ lại phòng nhóm đã chọn.');
                        return true;
                      } catch (err) {
                        console.error('Delete duplicates failed', err);
                        showToast(
                          'Không xóa được bản ghi trùng (có thể thiếu quyền Firestore ở phòng nhóm kia). Vui lòng thử lại.',
                          'error'
                        );
                        return false;
                      }
                    }}
                    otherWorkspaces={otherWorkspaces}
                    onDeleteGroup={canEditStructure ? deleteGroup : undefined}
                    displayPrefs={displayPrefs}
                    canEdit={canEditStructure}
                    isLeader={isLeader}
                    assignedGroups={assignedGroups}
                    roleReady={!syncStatus.loading}
                    userKey={user?.email?.toLowerCase() ?? 'guest'}
                    onToast={showToast}
                    fabAddTrigger={memberFabTrigger}
                    workspaceLabel={activeWorkspaceName}
                    workspaceSlug={activeWorkspaceSlug}
                    exportPdfTrigger={
                      pendingReportExport?.action === 'members_pdf'
                        ? pendingReportExport.nonce
                        : 0
                    }
                    onExportPdfTriggerHandled={() => setPendingReportExport(null)}
                  />
                </div>
              )}

              <Suspense fallback={<TabLoadingFallback />}>
                {visitedTabs.stats && (
                  <div className={activeTab === 'stats' ? '' : 'hidden'}>
                    <StatsTab
                      members={churchReportMembers}
                      groups={allGroups}
                      attendance={store.attendance}
                      targets={store.targets}
                      followups={Object.values(store.followups)}
                      selectedWeekKey={selectedWeekKey}
                      onSelectWeekKey={setSelectedWeekKey}
                      selectedYear={selectedYear}
                      onSelectYear={setSelectedYear}
                      selectedMonth={selectedMonth}
                      onSelectMonth={setSelectedMonth}
                      onToast={showToast}
                      displayPrefs={displayPrefs}
                      workspaceLabel={activeWorkspaceName}
                      workspaceShortName={activeWorkspaceShortName}
                      workspaceSlug={activeWorkspaceSlug}
                      exportPdfTrigger={
                        pendingReportExport?.action === 'stats_pdf'
                          ? pendingReportExport.nonce
                          : 0
                      }
                      onExportPdfTriggerHandled={() => setPendingReportExport(null)}
                    />
                  </div>
                )}

                {visitedTabs.targets && (
                  <div className={activeTab === 'targets' ? '' : 'hidden'}>
                    <TargetsTab
                      targets={store.targets}
                      members={churchReportMembers}
                      attendance={store.attendance}
                      selectedYear={selectedYear}
                      onSelectYear={setSelectedYear}
                      onSaveTargets={saveTargets}
                      canEdit={isSuperAdmin}
                      onToast={showToast}
                      workspaceLabel={activeWorkspaceName}
                      workspaceSlug={activeWorkspaceSlug}
                      exportPdfTrigger={
                        pendingReportExport &&
                        pendingReportExport.action.startsWith('targets_')
                          ? {
                              scope: pendingReportExport.action.startsWith('targets_group')
                                ? 'group'
                                : 'year',
                              mode: pendingReportExport.action.endsWith('_share')
                                ? 'share'
                                : 'download',
                              nonce: pendingReportExport.nonce,
                            }
                          : null
                      }
                      onExportPdfDone={() => {
                        setPendingReportExport(null);
                        handleSelectTab('reports');
                      }}
                    />
                  </div>
                )}

                {visitedTabs.reports && (
                  <div className={activeTab === 'reports' ? '' : 'hidden'}>
                    <ReportsTab
                      defaultYear={selectedYear}
                      defaultMonth={selectedMonth}
                      selectedWeekKey={selectedWeekKey}
                      groups={allGroups}
                      members={churchReportMembers}
                      allMembers={store.members}
                      attendance={store.attendance}
                      targets={store.targets}
                      workspaceNames={workspaceNames}
                      activeWorkspaceId={activeWorkspaceId}
                      workspaceLabel={activeWorkspaceName}
                      workspaceShortName={activeWorkspaceShortName}
                      workspaceSlug={activeWorkspaceSlug}
                      canExportWestRegion={canExportWestRegion}
                      onTriggerExport={handleTriggerReportExport}
                      onToast={showToast}
                    />
                  </div>
                )}
              </Suspense>
            </>
          )}
        </main>
      </div>

      {/* Floating action buttons (Search + Add Member) are grouped in FloatingQuickSearch inside MembersTab to prevent overlap */}

      {/* M3 Mobile Bottom Navigation Bar (pill active indicator, tonal surface) */}
      {canAccessTabs && (
        <nav
          aria-label="Thanh điều hướng di động"
          className="print-hidden md:hidden fixed bottom-0 left-0 right-0 z-40 bg-m3-surface-low/95 backdrop-blur-md pb-safe m3-transition"
        >
          <div className="grid grid-cols-5 items-center min-h-[64px] py-1.5 gap-0.5">
            {NAV_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSelectTab(tab.id)}
                  aria-current={active ? 'page' : undefined}
                  className="min-w-0 min-h-[48px] flex flex-col items-center justify-center gap-1 px-0.5 focus-visible:outline-none"
                >
                  <span
                    className={`w-12 h-7 rounded-full flex items-center justify-center shrink-0 m3-transition ${
                      active
                        ? 'bg-m3-primary-container text-m3-on-primary-container'
                        : 'text-m3-on-variant'
                    }`}
                  >
                    <Icon className={`w-[19px] h-[19px] ${active ? 'stroke-[2.3]' : 'stroke-[1.8]'}`} />
                  </span>
                  <span
                    className={`text-[0.6rem] leading-tight max-w-full truncate px-0.5 ${
                      active ? 'font-semibold text-m3-on-surface' : 'font-medium text-m3-on-variant'
                    }`}
                  >
                    {tab.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      <Suspense fallback={null}>
        {/* Account & Sync & RBAC Manager Modal */}
        {accountModalOpen && (
          <AccountModal
            open={accountModalOpen}
            onClose={() => setAccountModalOpen(false)}
            user={user}
            workspace={workspace}
            activeWorkspaceId={activeWorkspaceId}
            activeWorkspaceName={activeWorkspaceName}
            workspaceNames={workspaceNames}
            viewerPasswords={viewerPasswords}
            syncStatus={syncStatus}
            isAdmin={isAdmin}
            isSuperAdmin={isSuperAdmin}
            isLeader={isLeader}
            isViewer={isViewer}
            isPasscodeViewer={isPasscodeViewer}
            viewerPassword={viewerPassword}
            isUnauthorized={isUnauthorized}
            assignedGroups={assignedGroups}
            allGroups={allGroups}
            userPermissions={userPermissions}
            onSignIn={handleSignIn}
            onSignOut={handleSignOut}
            onExitPasscodeViewer={exitPasscodeViewer}
            onSaveViewerPassword={saveViewerPassword}
            onSaveWorkspacePassword={saveWorkspacePassword}
            onSaveWorkspaceName={saveWorkspaceName}
            onSaveUserPermission={saveUserPermission}
            onDeleteUserPermission={deleteUserPermission}
            onOpenDisplaySettings={() => {
              setAccountModalOpen(false);
              setDisplayModalOpen(true);
            }}
            onOpenExcelImport={() => {
              setAccountModalOpen(false);
              setExcelModalOpen(true);
            }}
            onOpenDriveBackup={
              isAdmin && !isViewer && !isPasscodeViewer
                ? () => {
                    setAccountModalOpen(false);
                    setDriveBackupModalOpen(true);
                  }
                : undefined
            }
            onOpenWestRegionReport={
              canExportWestRegion
                ? () => {
                    setAccountModalOpen(false);
                    setWestRegionModalOpen(true);
                  }
                : undefined
            }
          />
        )}

        {/* Admin-only Excel (.xlsx / .csv) Batch Import Modal */}
        {isAdmin && excelModalOpen && (
          <ExcelImportModal
            open={excelModalOpen}
            onClose={() => setExcelModalOpen(false)}
            existingMembers={store.members}
            workspaceLabel={activeWorkspaceName}
            otherWorkspaces={otherWorkspaces}
            existingAttendanceCount={Object.keys(store.attendance).length}
            existingTargetsCount={Object.keys(store.targets).length}
            onRunImport={importExcelData}
            onToast={showToast}
          />
        )}

        {/* Admin-only Google Drive Backup, Restore & Client-Side Diff Modal */}
        {isAdmin && !isViewer && !isPasscodeViewer && driveBackupModalOpen && (
          <GoogleDriveBackupModal
            open={driveBackupModalOpen}
            onClose={() => setDriveBackupModalOpen(false)}
            workspace={workspace}
            userEmail={user?.email || ''}
            store={store}
            onRestore={restoreFromBackup}
            onToast={showToast}
          />
        )}

        {/* Admin-only Access Summary Modal (1 getDoc on open, no real-time listener) */}
        {canViewAccessSummary && accessModalOpen && (
          <AccessSummaryModal
            isOpen={accessModalOpen}
            onClose={() => setAccessModalOpen(false)}
          />
        )}

        {/* Super Admin & Designated Full-Region Admin: West Region Combined Report (Excel) */}
        {canExportWestRegion && westRegionModalOpen && (
          <WestRegionReportModal
            open={westRegionModalOpen}
            onClose={() => setWestRegionModalOpen(false)}
            defaultYear={selectedYear}
            defaultMonth={selectedMonth}
            workspaceNames={workspaceNames}
            activeWorkspaceId={activeWorkspaceId}
            activeStore={{
              members: churchReportMembers,
              attendance: store.attendance,
              targets: store.targets,
            }}
            onToast={showToast}
          />
        )}

        {/* Display & Font Size Settings Modal */}
        {displayModalOpen && (
          <DisplaySettingsModal
            open={displayModalOpen}
            onClose={() => setDisplayModalOpen(false)}
            prefs={displayPrefs}
            onIncreaseFont={increaseFont}
            onDecreaseFont={decreaseFont}
            onSetFontScale={setFontScale}
            onUpdatePrefs={updatePrefs}
            onResetPrefs={resetPrefs}
          />
        )}
      </Suspense>

      {/* Custom M3 Workspace Picker Modal (avoids Android dark native select popup) */}
      {workspacePickerOpen && canAccessTabs && !isPasscodeViewer && allowedWorkspaces.length > 1 && (
        <div
          className="print-hidden fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px] p-3 sm:p-4"
          onClick={() => setWorkspacePickerOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Chọn phòng nhóm"
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-m3-surface-low text-m3-on-surface shadow-xl border border-m3-outline-variant/50 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-b border-m3-outline-variant/40">
              <div className="flex items-center gap-2 min-w-0">
                <Building2 className="w-4 h-4 text-m3-primary shrink-0" />
                <h2 className="text-sm font-bold text-m3-on-surface truncate">
                  Chọn phòng nhóm
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setWorkspacePickerOpen(false)}
                aria-label="Đóng"
                className="h-8 w-8 inline-flex items-center justify-center rounded-full text-m3-on-variant hover:bg-m3-surface-high hover:text-m3-on-surface m3-transition shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-2.5 space-y-1">
              {WORKSPACE_LIST.filter((ws) => allowedWorkspaces.includes(ws.id)).map((ws) => {
                const selected = activeWorkspaceId === ws.id;
                const label = workspaceNames[ws.id] || ws.defaultName;
                return (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => {
                      selectWorkspace(ws.id as WorkspaceId);
                      setWorkspacePickerOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-3 px-4 py-3 rounded-2xl text-left text-sm font-medium m3-transition ${
                      selected
                        ? 'bg-m3-primary-container text-m3-on-primary-container font-semibold'
                        : 'text-m3-on-surface hover:bg-m3-surface-high'
                    }`}
                  >
                    <span className="truncate">{label}</span>
                    <span
                      className={`w-4.5 h-4.5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                        selected
                          ? 'border-m3-primary bg-m3-primary'
                          : 'border-m3-outline-variant'
                      }`}
                    >
                      {selected && <span className="w-1.5 h-1.5 rounded-full bg-m3-on-primary" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* M3 Snackbar / Toast Feedback */}
      {toast && (
        <div className="print-hidden fixed top-[68px] left-1/2 -translate-x-1/2 z-[80] w-[calc(100%-2rem)] max-w-sm">
          <button
            type="button"
            onClick={() => setToast(null)}
            className={`w-full text-left rounded-2xl px-4 py-3 text-xs sm:text-sm font-medium shadow-md m3-transition ${
              toast.type === 'error'
                ? 'bg-m3-error-container text-m3-on-error-container'
                : toast.type === 'info'
                ? 'bg-m3-on-surface text-m3-surface-lowest'
                : 'bg-m3-primary text-m3-on-primary'
            }`}
          >
            {toast.message}
          </button>
        </div>
      )}

      <IosInstallBanner onToast={showToast} />
      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
