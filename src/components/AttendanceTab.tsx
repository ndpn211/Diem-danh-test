import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eraser,
  Search,
  Users,
} from 'lucide-react';
import {
  AttendanceWeekDoc,
  countMeetings,
  isAttending,
  MeetingKey,
  MEETINGS,
  Member,
} from '../types';
import {
  formatMonthYearLabel,
  getWeekInfoFromKey,
  getWeeksInMonth,
  shiftWeekKey,
} from '../utils/dates';
import { DisplayPreferences } from '../hooks/useDisplayPrefs';
import { compareMembersByNameAZ, getDefaultGroupFilter } from '../utils/sort';

interface AttendanceTabProps {
  members: Member[];
  groups: string[];
  attendance: Record<string, AttendanceWeekDoc>;
  selectedWeekKey: string;
  onSelectWeekKey: (wk: string) => void;
  selectedYear: number;
  selectedMonth: number;
  onSelectMonth: (month: number) => void;
  onToggleAttendance: (weekKey: string, memberId: string, bit: number) => void;
  onBulkSetAttendance: (weekKey: string, memberIds: string[], bit: number, present: boolean) => void;
  onCopyPreviousWeek: (weekKey: string) => void;
  displayPrefs: DisplayPreferences;
}

export const AttendanceTab: React.FC<AttendanceTabProps> = ({
  members,
  groups,
  attendance,
  selectedWeekKey,
  onSelectWeekKey,
  selectedYear,
  selectedMonth,
  onSelectMonth,
  onToggleAttendance,
  onBulkSetAttendance,
  onCopyPreviousWeek,
  displayPrefs,
}) => {
  const [viewMode, setViewMode] = useState<'week' | 'month'>('week');
  const [groupFilter, setGroupFilter] = useState<string>(() => getDefaultGroupFilter(groups));
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [bulkMeetingKey, setBulkMeetingKey] = useState<MeetingKey>('lordsTable');

  const weekInfo = getWeekInfoFromKey(selectedWeekKey);
  const weekDoc = attendance[selectedWeekKey];
  const monthWeeks = useMemo(
    () => getWeeksInMonth(selectedYear, selectedMonth),
    [selectedYear, selectedMonth]
  );

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members
      .filter((m) => {
        if (!m.isActive) return false;
        if (groupFilter !== 'ALL' && m.group !== groupFilter) return false;
        if (q && !m.fullName.toLowerCase().includes(q) && !m.category.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort(compareMembersByNameAZ);
  }, [members, groupFilter, searchQuery]);

  const filteredIds = useMemo(() => filteredMembers.map((m) => m.id), [filteredMembers]);

  const bulkMeeting = MEETINGS.find((mt) => mt.key === bulkMeetingKey) ?? MEETINGS[4];

  const meetingTotals = useMemo(() => {
    const totals: Record<MeetingKey, number> = {
      prayer: 0,
      gospel: 0,
      homeMeeting: 0,
      smallGroup: 0,
      lordsTable: 0,
      prophesying: 0,
      lifeStudy: 0,
    };
    const recs = weekDoc?.records ?? {};
    filteredMembers.forEach((m) => {
      const mask = recs[m.id] ?? 0;
      MEETINGS.forEach((mt) => {
        if (isAttending(mask, mt.bit)) totals[mt.key] += 1;
      });
    });
    return totals;
  }, [filteredMembers, weekDoc]);

  return (
    <div className="space-y-4">
      {/* Toolbar: Mode Tuần/Tháng + Date picker + Group filter */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Segmented mode toggle */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('week')}
                className={`min-h-[36px] px-3.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'week'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Theo tuần
              </button>
              <button
                type="button"
                onClick={() => setViewMode('month')}
                className={`min-h-[36px] px-3.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'month'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Theo tháng
              </button>
            </div>

            {viewMode === 'week' ? (
              <div className="flex items-center gap-1.5 min-w-0 flex-1 sm:flex-none">
                <button
                  type="button"
                  onClick={() => onSelectWeekKey(shiftWeekKey(selectedWeekKey, -1))}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors shrink-0"
                  aria-label="Tuần trước"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <div className="min-h-[40px] flex items-center justify-center px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-medium text-slate-900 tabular-nums whitespace-nowrap">
                  {weekInfo.label}
                </div>
                <button
                  type="button"
                  onClick={() => onSelectWeekKey(shiftWeekKey(selectedWeekKey, 1))}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors shrink-0"
                  aria-label="Tuần sau"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onSelectMonth(selectedMonth === 1 ? 12 : selectedMonth - 1)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors"
                  aria-label="Tháng trước"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <div className="min-h-[40px] flex items-center px-4 rounded-lg border border-slate-200 bg-slate-50 text-sm font-medium text-slate-900 tabular-nums whitespace-nowrap">
                  {formatMonthYearLabel(selectedYear, selectedMonth)}
                </div>
                <button
                  type="button"
                  onClick={() => onSelectMonth(selectedMonth === 12 ? 1 : selectedMonth + 1)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors"
                  aria-label="Tháng sau"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* Search & Group filter */}
          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
            <div className="relative flex-1 min-w-[160px] sm:w-56">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm họ tên..."
                className="w-full min-h-[40px] rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
              />
            </div>
            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
            >
              <option value="ALL">Tất cả các tổ</option>
              {groups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Bulk quick attendance row (only in week mode) */}
        {viewMode === 'week' && (
          <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
                Điểm danh nhanh:
              </span>
              <select
                value={bulkMeetingKey}
                onChange={(e) => setBulkMeetingKey(e.target.value as MeetingKey)}
                className="min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-800 focus:border-[#1E3A5F] focus:outline-none"
              >
                {MEETINGS.map((mt) => (
                  <option key={mt.key} value={mt.key}>
                    {mt.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => onBulkSetAttendance(selectedWeekKey, filteredIds, bulkMeeting.bit, true)}
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3 text-xs font-medium text-white hover:bg-[#162C49] transition-colors whitespace-nowrap"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Có mặt tất cả</span>
              </button>
              <button
                type="button"
                onClick={() => onBulkSetAttendance(selectedWeekKey, filteredIds, bulkMeeting.bit, false)}
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <Eraser className="w-3.5 h-3.5" />
                <span>Bỏ chọn hết</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => onCopyPreviousWeek(selectedWeekKey)}
              className="min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap self-start sm:self-auto"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Chép tuần trước</span>
            </button>
          </div>
        )}

        {/* Group filter quick summary (unboxed metadata) */}
        <div className="flex items-center gap-2 text-xs text-slate-500 flex-wrap">
          <Users className="w-3.5 h-3.5 text-slate-400" />
          <span className="tabular-nums font-medium text-slate-700">
            {filteredMembers.length} thành viên
          </span>
          {viewMode === 'week' && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                Bàn-Chúa:{' '}
                <strong className="text-[#1E3A8A] tabular-nums">
                  {meetingTotals.lordsTable}/{filteredMembers.length}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Đọc NCSS:{' '}
                <strong className="text-slate-800 tabular-nums">
                  {meetingTotals.lifeStudy}/{filteredMembers.length}
                </strong>
              </span>
            </>
          )}
        </div>
      </div>

      {/* Empty state */}
      {filteredMembers.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <p className="text-sm font-medium text-slate-700">
            Chưa có thành viên nào phù hợp bộ lọc.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Hãy thử đổi Tổ lọc, xóa từ khóa tìm kiếm hoặc thêm thành viên mới ở tab Thành viên.
          </p>
        </div>
      ) : viewMode === 'week' ? (
        <>
          {/* Desktop Crisp High-Density Matrix Table */}
          <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="scroll-smooth-x">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-700">
                    <th
                      className={`${
                        displayPrefs.stickyFirstCol ? 'sticky left-0 z-10' : ''
                      } bg-slate-50 text-left font-semibold px-3 py-3 w-12 border-r border-slate-200`}
                    >
                      STT
                    </th>
                    <th
                      className={`${
                        displayPrefs.stickyFirstCol ? 'sticky left-12 z-10' : ''
                      } bg-slate-50 text-left font-semibold px-4 py-3 min-w-[210px] border-r border-slate-200`}
                    >
                      Họ và tên
                    </th>
                    {MEETINGS.map((mt) => (
                      <th
                        key={mt.key}
                        className="text-center font-semibold px-2 py-2.5 min-w-[96px] border-r border-slate-200 last:border-r-0"
                      >
                        <div className="text-xs leading-tight">
                          {displayPrefs.shortMeetingLabels ? mt.shortLabel : mt.label}
                        </div>
                        <div className="mt-0.5 text-[11px] font-mono font-normal tabular-nums text-[#1E3A8A]">
                          {meetingTotals[mt.key]}/{filteredMembers.length}
                        </div>
                      </th>
                    ))}
                    <th className="text-center font-semibold px-3 py-3 w-20 text-xs">
                      Số buổi
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredMembers.map((member, idx) => {
                    const mask = weekDoc?.records[member.id] ?? 0;
                    const totalAtt = countMeetings(mask);
                    const cellPy = displayPrefs.compactMobile ? 'py-1.5' : 'py-2.5';
                    return (
                      <tr key={member.id} className="hover:bg-slate-50/80 transition-colors">
                        <td
                          className={`${
                            displayPrefs.stickyFirstCol ? 'sticky left-0 z-10' : ''
                          } bg-white px-3 ${cellPy} text-xs font-mono tabular-nums text-slate-500 border-r border-slate-200`}
                        >
                          {idx + 1}
                        </td>
                        <td
                          className={`${
                            displayPrefs.stickyFirstCol ? 'sticky left-12 z-10' : ''
                          } bg-white px-4 ${cellPy} border-r border-slate-200`}
                        >
                          <div className="font-medium text-slate-900 whitespace-nowrap">
                            {member.fullName}
                          </div>
                          <div className="text-xs text-slate-500">
                            {member.group} · {member.category}
                          </div>
                        </td>
                        {MEETINGS.map((mt) => {
                          const checked = isAttending(mask, mt.bit);
                          return (
                            <td
                              key={mt.key}
                              className="p-0 text-center border-r border-slate-200 last:border-r-0"
                            >
                              <button
                                type="button"
                                onClick={() => onToggleAttendance(selectedWeekKey, member.id, mt.bit)}
                                aria-label={`${member.fullName} - ${mt.label}: ${checked ? 'Có mặt' : 'Vắng'}`}
                                aria-pressed={checked}
                                className="w-full min-h-[48px] flex items-center justify-center transition-colors hover:bg-slate-100/70"
                              >
                                <span
                                  className={`h-7 w-7 rounded-md flex items-center justify-center border transition-all ${
                                    checked
                                      ? 'bg-[#1E3A5F] border-[#1E3A5F] text-white'
                                      : 'bg-white border-slate-300 text-transparent hover:border-[#1E3A5F]/60'
                                  }`}
                                >
                                  <Check className="w-4 h-4 stroke-[2.5]" />
                                </span>
                              </button>
                            </td>
                          );
                        })}
                        <td className="px-3 py-2.5 text-center font-mono text-xs font-semibold tabular-nums">
                          <span className={totalAtt === 7 ? 'text-emerald-700' : totalAtt === 0 ? 'text-red-700' : 'text-slate-700'}>
                            {totalAtt}/7
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Touch-First Cards (Full Name Always Visible!) */}
          <div className={`md:hidden ${displayPrefs.compactMobile ? 'space-y-2' : 'space-y-2.5'}`}>
            {filteredMembers.map((member, idx) => {
              const mask = weekDoc?.records[member.id] ?? 0;
              const totalAtt = countMeetings(mask);
              return (
                <div
                  key={member.id}
                  className={`bg-white border border-slate-200 rounded-xl ${
                    displayPrefs.compactMobile ? 'p-2.5 space-y-2' : 'p-3.5 space-y-3'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-base font-semibold text-slate-900 leading-snug">
                        <span className="text-slate-400 font-mono text-xs mr-1.5 tabular-nums">
                          {idx + 1}.
                        </span>
                        {member.fullName}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {member.group} · {member.category}
                      </div>
                    </div>
                    <span
                      className={`text-xs font-mono font-semibold tabular-nums shrink-0 ${
                        totalAtt === 7
                          ? 'text-emerald-700'
                          : totalAtt === 0
                          ? 'text-red-700'
                          : 'text-[#1E3A5F]'
                      }`}
                    >
                      {totalAtt}/7
                    </span>
                  </div>

                  <div
                    className={`grid grid-cols-2 ${
                      displayPrefs.compactMobile ? 'gap-1' : 'gap-1.5'
                    }`}
                  >
                    {MEETINGS.map((mt) => {
                      const checked = isAttending(mask, mt.bit);
                      return (
                        <button
                          key={mt.key}
                          type="button"
                          onClick={() => onToggleAttendance(selectedWeekKey, member.id, mt.bit)}
                          aria-pressed={checked}
                          className={`${
                            displayPrefs.compactMobile
                              ? 'min-h-[40px] px-2.5 py-1.5'
                              : 'min-h-[44px] px-3 py-2'
                          } flex items-center justify-between gap-1.5 rounded-lg border text-left text-xs font-medium transition-colors ${
                            checked
                              ? 'bg-[#1E3A5F] border-[#1E3A5F] text-white'
                              : 'bg-slate-50 border-slate-200 text-slate-700 active:bg-slate-100'
                          }`}
                        >
                          <span className="leading-tight">
                            {displayPrefs.shortMeetingLabels ? mt.shortLabel : mt.label}
                          </span>
                          {checked && <Check className="w-4 h-4 shrink-0 stroke-[2.5]" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        /* Month Overview Matrix (select any week to jump directly into editing) */
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-sm font-semibold text-slate-900">
              Tổng hợp điểm danh {formatMonthYearLabel(selectedYear, selectedMonth)}
            </h3>
            <span className="text-xs text-slate-500">
              Nhấn vào tên tuần để điểm danh chi tiết
            </span>
          </div>
          <div className="scroll-smooth-x">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th
                    className={`${
                      displayPrefs.stickyFirstCol ? 'sticky left-0 z-10' : ''
                    } bg-slate-50 text-left font-semibold ${
                      displayPrefs.compactMobile ? 'px-3 py-2 min-w-[155px]' : 'px-4 py-3 min-w-[200px]'
                    } border-r border-slate-200 text-slate-700`}
                  >
                    Họ và tên
                  </th>
                  {monthWeeks.map((w, idx) => (
                    <th
                      key={w.weekKey}
                      className="text-center px-2 py-2.5 min-w-[96px] border-r border-slate-200"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectWeekKey(w.weekKey);
                          setViewMode('week');
                        }}
                        className="inline-flex flex-col items-center rounded-md px-2 py-1 hover:bg-slate-200/70 transition-colors"
                      >
                        <span className="text-xs font-semibold text-[#1E3A5F]">
                          Tuần {idx + 1}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-slate-500">
                          {w.shortLabel}
                        </span>
                      </button>
                    </th>
                  ))}
                  <th className="text-center font-semibold px-3 py-3 text-xs text-slate-700 min-w-[80px]">
                    Tổng buổi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredMembers.map((member) => {
                  let monthTotal = 0;
                  return (
                    <tr key={member.id} className="hover:bg-slate-50/70">
                      <td
                        className={`${
                          displayPrefs.stickyFirstCol ? 'sticky left-0 z-10' : ''
                        } bg-white ${
                          displayPrefs.compactMobile ? 'px-3 py-1.5' : 'px-4 py-2.5'
                        } border-r border-slate-200`}
                      >
                        <div className="font-medium text-slate-900 whitespace-nowrap">
                          {member.fullName}
                        </div>
                        <div className="text-xs text-slate-500">
                          {member.group} · {member.category}
                        </div>
                      </td>
                      {monthWeeks.map((w) => {
                        const cnt = countMeetings(attendance[w.weekKey]?.records[member.id]);
                        monthTotal += cnt;
                        return (
                          <td
                            key={w.weekKey}
                            className="text-center px-2 py-2.5 border-r border-slate-200 font-mono text-xs tabular-nums"
                          >
                            <span
                              className={
                                cnt >= 5
                                  ? 'font-semibold text-emerald-700'
                                  : cnt === 0
                                  ? 'text-slate-300'
                                  : 'text-slate-700'
                              }
                            >
                              {cnt}/7
                            </span>
                          </td>
                        );
                      })}
                      <td className="text-center px-3 py-2.5 font-mono text-xs font-semibold tabular-nums text-[#1E3A8A]">
                        {monthTotal}/{monthWeeks.length * 7}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
