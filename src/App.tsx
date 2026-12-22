import React, { useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  ClipboardCheck,
  Cloud,
  Eye,
  EyeOff,
  HeartHandshake,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Target,
  Type,
  User,
  Users,
  X,
} from 'lucide-react';
import { TabId } from './types';
import { BOOTSTRAP_ADMIN_EMAIL } from './services/firebase';
import { getWeekInfoFromKey } from './utils/dates';
import { DEFAULT_DEC_2026_WEEK_KEY } from './data/seedData';
import { useAppData } from './hooks/useAppData';
import { useDisplayPrefs } from './hooks/useDisplayPrefs';
import { AttendanceTab } from './components/AttendanceTab';
import { MembersTab } from './components/MembersTab';
import { StatsTab } from './components/StatsTab';
import { TargetsTab } from './components/TargetsTab';
import { FollowUpsTab } from './components/FollowUpsTab';
import { AccountModal } from './components/AccountModal';
import { DisplaySettingsModal } from './components/DisplaySettingsModal';
import { ExcelImportModal } from './components/ExcelImportModal';
import { OfflineIndicator } from './components/PWAInstallButton';
import { ErrorBoundary } from './components/ErrorBoundary';

const NAV_TABS: { id: TabId; label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'attendance', label: 'Điểm danh', shortLabel: 'Điểm danh', icon: ClipboardCheck },
  { id: 'members', label: 'Thành viên', shortLabel: 'Thành viên', icon: Users },
  { id: 'stats', label: 'Thống kê', shortLabel: 'Thống kê', icon: BarChart3 },
  { id: 'targets', label: 'Mục tiêu', shortLabel: 'Mục tiêu', icon: Target },
  { id: 'followups', label: 'Thực hiện', shortLabel: 'Thực hiện', icon: HeartHandshake },
];

function AppContent() {
  const {
    user,
    workspace,
    syncStatus,
    assignedGroups,
    userPermissions,
    isAdmin,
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
    saveMember,
    deleteMembers,
    toggleAttendance,
    bulkSetAttendance,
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
    loadDefault112ToCloud,
  } = useAppData();

  const {
    prefs: displayPrefs,
    setFontScale,
    increaseFont,
    decreaseFont,
    updatePrefs,
    resetPrefs,
  } = useDisplayPrefs();

  const initialInfo = getWeekInfoFromKey(DEFAULT_DEC_2026_WEEK_KEY);

  const [activeTab, setActiveTab] = useState<TabId>('attendance');
  const [selectedWeekKey, setSelectedWeekKey] = useState<string>(DEFAULT_DEC_2026_WEEK_KEY);
  const [selectedYear, setSelectedYear] = useState<number>(initialInfo.year);
  const [selectedMonth, setSelectedMonth] = useState<number>(initialInfo.month);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [displayModalOpen, setDisplayModalOpen] = useState(false);
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [lockPwdInput, setLockPwdInput] = useState('');
  const [showLockPwd, setShowLockPwd] = useState(false);
  const [lockPwdErr, setLockPwdErr] = useState('');
  const [lockPwdBusy, setLockPwdBusy] = useState(false);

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

  return (
    <div className="min-h-dvh w-full max-w-full overflow-x-hidden bg-[#F7F8FA] text-[#111827] flex flex-col">
      {/* Top Bar Contract: clean 2-row wrap on mobile portrait (360-430px), 3 single-line zones on md+ */}
      <header className="print-hidden sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 pt-safe">
        <div className="max-w-7xl mx-auto px-3 py-2 md:py-0 sm:px-6 min-h-[52px] md:h-[60px] flex flex-wrap md:flex-nowrap items-center justify-between gap-x-2 gap-y-1.5 md:gap-8">
          {/* Zone 1: Brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('attendance')}
            className="text-[15px] sm:text-[16px] md:text-[17px] font-bold tracking-tight text-[#1E3A5F] whitespace-nowrap shrink-0"
          >
            Điểm Danh Tân Phú
          </button>

          {/* Zone 2: Desktop 5 single-line nav links */}
          {canAccessTabs ? (
            <nav className="hidden md:flex items-center gap-1 lg:gap-2" aria-label="Điều hướng chính">
              {NAV_TABS.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-3.5 py-2 rounded-lg text-[14px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#1E3A5F]/10 text-[#1E3A5F]'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </nav>
          ) : (
            <div className="hidden md:block" />
          )}

          {/* Zone 3: Compact Display (Aa) & Account action controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setDisplayModalOpen(true)}
              className={`min-h-[36px] min-w-[36px] sm:min-h-[38px] sm:min-w-[38px] inline-flex items-center justify-center gap-1 rounded-lg border px-2 sm:px-2.5 text-[12px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                displayPrefs.fontScale !== 100 || displayPrefs.compactMobile
                  ? 'border-[#1E3A5F]/40 bg-[#1E3A5F]/5 text-[#1E3A5F]'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
              aria-label="Tùy chỉnh hiển thị và cỡ chữ"
              title="Hiển thị & Cỡ chữ"
            >
              <Type className="w-4 h-4 shrink-0" />
              <span className="tabular-nums">
                {displayPrefs.fontScale !== 100 ? `${displayPrefs.fontScale}%` : 'Aa'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setAccountModalOpen(true)}
              className="min-h-[36px] sm:min-h-[38px] inline-flex items-center gap-1.5 sm:gap-2 rounded-lg border border-slate-200 bg-white px-2.5 sm:px-3 text-[12px] sm:text-[13px] font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              title={accountRoleLabel ? `${user?.email ?? ''} · ${accountRoleLabel}` : undefined}
            >
              {isUnauthorized ? (
                <Lock className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-700 shrink-0" />
              ) : syncStatus.mode === 'cloud' ? (
                <Cloud className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#1E3A8A] shrink-0" />
              ) : (
                <User className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-500 shrink-0" />
              )}
              <span className="max-w-[96px] sm:max-w-[200px] truncate">
                {hasGoogleSession
                  ? user?.displayName?.split(' ').pop() || 'Tài khoản'
                  : isPasscodeViewer
                  ? 'Chỉ xem'
                  : 'Đăng nhập'}
                {accountRoleLabel && (hasGoogleSession || !isPasscodeViewer) && (
                  <span
                    className={`hidden sm:inline font-normal ${
                      isUnauthorized
                        ? 'text-amber-700'
                        : isLeader
                        ? 'text-emerald-700'
                        : isViewer
                        ? 'text-slate-600'
                        : 'text-[#1E3A5F]'
                    }`}
                  >
                    {' · '}
                    {accountRoleLabel}
                  </span>
                )}
              </span>
            </button>
          </div>

          {/* Mobile Row 2: Role label (Admin / Leader / Viewer / Unauthorized) when signed in */}
          {accountRoleLabel && (
            <div className="sm:hidden w-full flex items-center justify-between gap-2 pt-1 border-t border-slate-100 text-[11px]">
              <span
                className={`font-medium truncate ${
                  isUnauthorized
                    ? 'text-amber-700'
                    : isLeader
                    ? 'text-emerald-700'
                    : isViewer
                    ? 'text-slate-600'
                    : 'text-[#1E3A5F]'
                }`}
              >
                {accountRoleLabel}
              </span>
              {user?.email && (
                <span className="text-slate-400 truncate max-w-[55%]">
                  {user.email}
                </span>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-w-0 max-w-7xl w-full mx-auto px-3 sm:px-6 pt-3 sm:pt-4 pb-24 md:pb-10">
        {syncStatus.error && (
          <div
            role="alert"
            className="print-hidden mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-red-900"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-red-900">
                    {syncStatus.error.summary}
                  </div>
                  <p className="mt-1 text-xs text-red-800 leading-relaxed break-words">
                    {syncStatus.error.detail}
                  </p>
                  <div className="mt-2.5 flex items-center gap-3 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setAccountModalOpen(true)}
                      className="text-xs font-semibold text-red-900 underline hover:text-red-700"
                    >
                      Kiểm tra tài khoản &amp; quyền phụ trách
                    </button>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={clearSyncError}
                className="min-h-[36px] min-w-[36px] -mr-1.5 -mt-1 flex items-center justify-center rounded-lg text-red-700 hover:bg-red-100 shrink-0"
                aria-label="Đóng thông báo lỗi"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {syncStatus.loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            Đang tải dữ liệu...
          </div>
        ) : showSignInGate ? (
          <div className="max-w-md mx-auto mt-10 sm:mt-14 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 text-center shadow-sm space-y-5">
            <div className="mx-auto w-12 h-12 rounded-full bg-[#E8F0FE] text-[#1E3A5F] flex items-center justify-center">
              <Lock className="w-6 h-6" />
            </div>
            <div className="space-y-2">
              <h1 className="text-base sm:text-lg font-semibold text-slate-900">
                Đăng nhập để xem dữ liệu
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                Dữ liệu Điểm Danh Tân Phú được bảo mật trên Cloud. Vui lòng đăng nhập bằng tài khoản Google đã được cấp quyền hoặc nhập mật khẩu Chỉ xem.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleSignIn()}
              className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#1E3A5F] px-5 text-sm font-medium text-white hover:bg-[#162C49] transition-colors"
            >
              <LogIn className="w-4 h-4" />
              <span>Đăng nhập Google</span>
            </button>

            <form
              onSubmit={(e) => void handleLockPasscodeSubmit(e)}
              className="pt-4 border-t border-slate-100 text-left space-y-2"
            >
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <KeyRound className="w-3.5 h-3.5 text-[#1E3A5F]" />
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
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white pl-3 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLockPwd((v) => !v)}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700"
                    aria-label={showLockPwd ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  >
                    {showLockPwd ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={lockPwdBusy}
                  className="min-h-[42px] shrink-0 rounded-lg bg-slate-800 px-4 text-sm font-medium text-white hover:bg-slate-900 disabled:opacity-60 transition-colors whitespace-nowrap"
                >
                  {lockPwdBusy ? 'Đang vào...' : 'Vào xem'}
                </button>
              </div>
              {lockPwdErr && (
                <p className="text-xs font-medium text-red-700 leading-relaxed">{lockPwdErr}</p>
              )}
            </form>

            <p className="text-xs text-slate-500 leading-relaxed">
              Nếu chưa có quyền truy cập, vui lòng liên hệ Quản trị viên (
              <strong className="font-medium text-slate-700">{BOOTSTRAP_ADMIN_EMAIL}</strong>).
            </p>
          </div>
        ) : showUnauthorizedGate ? (
          <div className="max-w-md mx-auto mt-10 bg-white border border-amber-200 rounded-2xl p-6 sm:p-8 text-center shadow-sm space-y-4">
            <div className="mx-auto w-12 h-12 rounded-full bg-amber-100 text-amber-800 flex items-center justify-center">
              <Lock className="w-6 h-6" />
            </div>
            <div className="space-y-2">
              <h1 className="text-base sm:text-lg font-semibold text-slate-900">
                Chưa được cấp quyền truy cập
              </h1>
              <p className="text-sm text-slate-700 leading-relaxed">
                Tài khoản chưa được cấp quyền. Vui lòng liên hệ Quản trị viên (
                <strong className="font-semibold text-slate-900">{BOOTSTRAP_ADMIN_EMAIL}</strong>) để được phân tổ.
              </p>
              {user?.email && (
                <p className="text-xs text-slate-500 pt-1 break-all">
                  Đang đăng nhập: {user.email}
                </p>
              )}
            </div>
            <form
              onSubmit={(e) => void handleLockPasscodeSubmit(e)}
              className="pt-2 border-t border-slate-100 text-left space-y-2"
            >
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <KeyRound className="w-3.5 h-3.5 text-[#1E3A5F]" />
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
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white pl-3 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLockPwd((v) => !v)}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700"
                    aria-label={showLockPwd ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  >
                    {showLockPwd ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={lockPwdBusy}
                  className="min-h-[42px] shrink-0 rounded-lg bg-slate-800 px-4 text-sm font-medium text-white hover:bg-slate-900 disabled:opacity-60 transition-colors whitespace-nowrap"
                >
                  {lockPwdBusy ? 'Đang vào...' : 'Vào xem'}
                </button>
              </div>
              {lockPwdErr && (
                <p className="text-xs font-medium text-red-700 leading-relaxed">{lockPwdErr}</p>
              )}
            </form>

            <div className="pt-1 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#1E3A5F] px-5 text-sm font-medium text-white hover:bg-[#162C49] transition-colors"
              >
                <LogOut className="w-4 h-4" />
                <span>Đăng xuất</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {activeTab === 'attendance' && (
              <AttendanceTab
                members={store.members}
                groups={allGroups}
                attendance={store.attendance}
                selectedWeekKey={selectedWeekKey}
                onSelectWeekKey={setSelectedWeekKey}
                selectedYear={selectedYear}
                selectedMonth={selectedMonth}
                onSelectMonth={setSelectedMonth}
                onToggleAttendance={(wk, mid, bit) => void toggleAttendance(wk, mid, bit)}
                onBulkSetAttendance={(wk, mids, bit, p) =>
                  void bulkSetAttendance(wk, mids, bit, p)
                }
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
              />
            )}

            {activeTab === 'members' && (
              <MembersTab
                members={store.members}
                groups={allGroups}
                attendance={store.attendance}
                onSaveMember={saveMember}
                onDeleteMembers={deleteMembers}
                displayPrefs={displayPrefs}
                canEdit={canEditStructure}
                isLeader={isLeader}
                assignedGroups={assignedGroups}
                roleReady={!syncStatus.loading}
                userKey={user?.email?.toLowerCase() ?? 'guest'}
                onToast={showToast}
              />
            )}

            {activeTab === 'stats' && (
              <StatsTab
                members={store.members}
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
              />
            )}

            {activeTab === 'targets' && (
              <TargetsTab
                targets={store.targets}
                members={store.members}
                attendance={store.attendance}
                selectedYear={selectedYear}
                onSelectYear={setSelectedYear}
                onSaveTargets={saveTargets}
                canEdit={canEditStructure}
                onToast={showToast}
              />
            )}

            {activeTab === 'followups' && (
              <FollowUpsTab
                members={store.members}
                groups={allGroups}
                attendance={store.attendance}
                followups={store.followups}
                selectedWeekKey={selectedWeekKey}
                onSelectWeekKey={setSelectedWeekKey}
                onSaveFollowUp={saveFollowUp}
                onDeleteFollowUp={deleteFollowUp}
                onToast={showToast}
                displayPrefs={displayPrefs}
                canEdit={canEditStructure}
              />
            )}
          </>
        )}
      </main>

      {/* Mobile Fixed Bottom Tab Bar (Thumb Zone, 5 tabs, h-16 pb-safe) */}
      {canAccessTabs && (
        <nav
          aria-label="Thanh điều hướng di động"
          className="print-hidden md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
        >
          <div className="grid grid-cols-5 items-center h-[60px]">
            {NAV_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                    active ? 'text-[#1E3A5F]' : 'text-slate-500 active:text-slate-800'
                  }`}
                >
                  <Icon className={`w-5 h-5 ${active ? 'stroke-[2.4]' : 'stroke-[1.8]'}`} />
                  <span className={`text-[10.5px] leading-tight whitespace-nowrap ${active ? 'font-semibold' : 'font-medium'}`}>
                    {tab.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Account & Sync & RBAC Manager Modal */}
      <AccountModal
        open={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
        user={user}
        workspace={workspace}
        syncStatus={syncStatus}
        isAdmin={isAdmin}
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
        onLoadDefault112={loadDefault112ToCloud}
      />

      {/* Admin-only Excel (.xlsx / .csv) Batch Import Modal */}
      {isAdmin && (
        <ExcelImportModal
          open={excelModalOpen}
          onClose={() => setExcelModalOpen(false)}
          existingMembers={store.members}
          existingAttendanceCount={Object.keys(store.attendance).length}
          existingTargetsCount={Object.keys(store.targets).length}
          onRunImport={importExcelData}
          onToast={showToast}
        />
      )}

      {/* Display & Font Size Settings Modal */}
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

      {/* Toast Feedback */}
      {toast && (
        <div className="print-hidden fixed top-[64px] left-1/2 -translate-x-1/2 z-[80] w-[calc(100%-2rem)] max-w-sm">
          <button
            type="button"
            onClick={() => setToast(null)}
            className={`w-full text-left rounded-lg px-4 py-2.5 text-xs sm:text-sm font-medium shadow-lg border transition-all ${
              toast.type === 'error'
                ? 'bg-red-700 border-red-800 text-white'
                : toast.type === 'info'
                ? 'bg-slate-800 border-slate-900 text-white'
                : 'bg-[#1E3A5F] border-[#162C49] text-white'
            }`}
          >
            {toast.message}
          </button>
        </div>
      )}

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
