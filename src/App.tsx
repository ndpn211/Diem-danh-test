import React, { useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  ClipboardCheck,
  Cloud,
  HeartHandshake,
  Target,
  Type,
  User,
  Users,
  X,
} from 'lucide-react';
import { TabId } from './types';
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

  return (
    <div className="min-h-dvh bg-[#F7F8FA] text-[#111827] flex flex-col">
      {/* Top Bar Contract: 3 clean single-line zones */}
      <header className="print-hidden sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 pt-safe">
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 h-[54px] md:h-[60px] flex items-center justify-between gap-2 sm:gap-4 md:gap-8">
          {/* Zone 1: Brand wordmark (single text element) */}
          <button
            type="button"
            onClick={() => setActiveTab('attendance')}
            className="text-[15px] sm:text-[16px] md:text-[17px] font-bold tracking-tight text-[#1E3A5F] whitespace-nowrap shrink-0"
          >
            Điểm Danh Tân Phú
          </button>

          {/* Zone 2: Desktop 5 single-line nav links */}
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

          {/* Zone 3: Compact Display (Aa) & Account action controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setDisplayModalOpen(true)}
              className={`min-h-[38px] min-w-[38px] inline-flex items-center justify-center gap-1 rounded-lg border px-2 sm:px-2.5 text-[12px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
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
              className="min-h-[38px] inline-flex items-center gap-1.5 sm:gap-2 rounded-lg border border-slate-200 bg-white px-2.5 sm:px-3 text-[12px] sm:text-[13px] font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              {syncStatus.mode === 'cloud' ? (
                <Cloud className="w-4 h-4 text-[#1E3A8A] shrink-0" />
              ) : (
                <User className="w-4 h-4 text-slate-500 shrink-0" />
              )}
              <span className="max-w-[82px] sm:max-w-[110px] truncate">
                {user ? user.displayName?.split(' ').pop() || 'Tài khoản' : 'Đăng nhập'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3.5 sm:px-6 pt-4 pb-24 md:pb-10">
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
                displayPrefs={displayPrefs}
              />
            )}

            {activeTab === 'members' && (
              <MembersTab
                members={store.members}
                groups={allGroups}
                onSaveMember={saveMember}
                onDeleteMembers={deleteMembers}
                displayPrefs={displayPrefs}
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
                selectedYear={selectedYear}
                onSelectYear={setSelectedYear}
                onSaveTargets={saveTargets}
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
              />
            )}
          </>
        )}
      </main>

      {/* Mobile Fixed Bottom Tab Bar (Thumb Zone, 5 tabs, h-16 pb-safe) */}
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

      {/* Account & Sync & Leader Management Modal */}
      <AccountModal
        open={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
        user={user}
        workspace={workspace}
        syncStatus={syncStatus}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        onSaveLeaders={saveLeaders}
        onPushLocalToCloud={pushLocalSeedToCloud}
        onResetLocalDemo={resetLocalDemoData}
        onOpenDisplaySettings={() => {
          setAccountModalOpen(false);
          setDisplayModalOpen(true);
        }}
        isBootstrapAdmin={isBootstrapAdmin}
        onOpenExcelImport={() => {
          setAccountModalOpen(false);
          setExcelModalOpen(true);
        }}
        onLoadDefault112={loadDefault112ToCloud}
      />

      {/* Admin-only Excel (.xlsx / .csv) Batch Import Modal */}
      {isBootstrapAdmin && (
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
