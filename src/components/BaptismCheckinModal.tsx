import React, { useEffect, useMemo, useState } from 'react';
import {
  Droplets,
  Loader2,
  Plus,
  X,
} from 'lucide-react';
import {
  createSafeId,
  Member,
  MemberCategory,
  MEMBER_CATEGORIES,
  MembershipStatus,
} from '../types';
import { makeMonthKey } from '../utils/memberTurnover';
import { useBackButton } from '../hooks/useBackButton';

function formatBaptismLabel(iso: string): string {
  const m = (iso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso || '—';
  return m[3] === '01' ? `${m[2]}/${m[1]}` : `${m[3]}/${m[2]}/${m[1]}`;
}

function autoFormatBaptismTyping(raw: string): string {
  const cleaned = raw.replace(/[^\d/]/g, '');
  if (cleaned.includes('/')) {
    return cleaned.slice(0, 10);
  }
  const digits = cleaned.slice(0, 8);
  if (digits.length > 6) {
    return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
  }
  if (digits.length > 2) {
    return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  }
  return digits;
}

function parseBaptismInput(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;

  const dmy = t.match(/^(\d{1,2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{4})$/);
  if (dmy) {
    const d = Number(dmy[1]);
    const mo = Number(dmy[2]);
    const yr = Number(dmy[3]);
    if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12 && yr >= 1900 && yr <= 2100) {
      return `${yr}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return null;
  }

  const my = t.match(/^(\d{1,2})\s*[/\-.]\s*(\d{4})$/);
  if (my) {
    const mo = Number(my[1]);
    const yr = Number(my[2]);
    if (mo >= 1 && mo <= 12 && yr >= 1900 && yr <= 2100) {
      return `${yr}-${String(mo).padStart(2, '0')}-01`;
    }
    return null;
  }

  const compact6 = t.match(/^(\d{2})(\d{4})$/);
  if (compact6) {
    const mo = Number(compact6[1]);
    const yr = Number(compact6[2]);
    if (mo >= 1 && mo <= 12 && yr >= 1900 && yr <= 2100) {
      return `${yr}-${String(mo).padStart(2, '0')}-01`;
    }
    return null;
  }

  const iso = t.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
  if (iso) {
    const yr = Number(iso[1]);
    const mo = Number(iso[2]);
    const d = iso[3] ? Number(iso[3]) : 1;
    if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12 && yr >= 1900 && yr <= 2100) {
      return `${yr}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return null;
  }

  const yearOnly = t.match(/^(\d{4})$/);
  if (yearOnly) {
    const yr = Number(yearOnly[1]);
    if (yr >= 1900 && yr <= 2100) {
      return `${yr}`;
    }
  }

  return null;
}

interface BaptismCheckinModalProps {
  open: boolean;
  onClose: () => void;
  year: number;
  month: number;
  weekLabel: string;
  members: Member[];
  groups: string[];
  initialGroupFilter: string;
  isViewer: boolean;
  onSaveMember?: (member: Member, isNew: boolean) => Promise<void>;
}

export const BaptismCheckinModal: React.FC<BaptismCheckinModalProps> = ({
  open,
  onClose,
  year,
  month,
  weekLabel,
  members,
  groups,
  initialGroupFilter,
  isViewer,
  onSaveMember,
}) => {
  const defaultMonthYear = `${String(month).padStart(2, '0')}/${year}`;
  const defaultGroup =
    initialGroupFilter && initialGroupFilter !== 'ALL'
      ? initialGroupFilter
      : groups[0] || 'Tổ 1';

  const [showForm, setShowForm] = useState(true);
  const [fullName, setFullName] = useState('');
  const [baptismText, setBaptismText] = useState(defaultMonthYear);
  const [group, setGroup] = useState(defaultGroup);
  const [category, setCategory] = useState<MemberCategory>('Mới');
  const [status, setStatus] = useState<MembershipStatus>('new_transfer');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useBackButton(open, () => {
    if (!saving) onClose();
  });

  useEffect(() => {
    if (!open) return;
    setShowForm(true);
    setFullName('');
    setBaptismText(`${String(month).padStart(2, '0')}/${year}`);
    setGroup(
      initialGroupFilter && initialGroupFilter !== 'ALL'
        ? initialGroupFilter
        : groups[0] || 'Tổ 1'
    );
    setCategory('Mới');
    setStatus('new_transfer');
    setPhone('');
    setNote('');
    setError('');
  }, [open, year, month, initialGroupFilter, groups]);

  const monthBaptized = useMemo(() => {
    const prefix = `${year}-${String(month).padStart(2, '0')}`;
    return members
      .filter((m) => (m.baptismDate || '').startsWith(prefix))
      .sort((a, b) => (a.baptismDate || '').localeCompare(b.baptismDate || ''));
  }, [members, year, month]);

  if (!open) return null;

  const canAdd = !isViewer && Boolean(onSaveMember);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveMember || saving) return;
    const cleanName = fullName.trim();
    if (!cleanName) {
      setError('Vui lòng nhập Họ và tên.');
      return;
    }
    const parsedDate = parseBaptismInput(baptismText);
    if (!parsedDate) {
      setError('Ngày/Tháng báp-têm không hợp lệ (vd: 06/2026 hoặc 15/06/2026).');
      return;
    }

    const [yStr, mStr] = parsedDate.split('-');
    const bapMonthKey = makeMonthKey(Number(yStr), Number(mStr));
    const member: Member = {
      id: createSafeId('m'),
      fullName: cleanName,
      group: group || 'Chưa phân tổ',
      category,
      baptismDate: parsedDate,
      phone: phone.trim(),
      note: note.trim(),
      membershipStatus: 'active',
      monthlyStatuses: { [bapMonthKey]: status },
      isActive: true,
    };

    setSaving(true);
    setError('');
    try {
      await onSaveMember(member, true);
      setFullName('');
      setPhone('');
      setNote('');
      setShowForm(false);
    } catch {
      setError('Không thể lưu thành viên mới. Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex bg-m3-surface-lowest dark:bg-m3-surface"
      onClick={() => !saving && onClose()}
    >
      <div
        className="w-full h-[100dvh] flex flex-col bg-m3-surface-lowest dark:bg-m3-surface text-m3-on-surface overflow-hidden pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-m3-outline-variant/50 bg-m3-surface-low/80 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-sky-500/15 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
              <Droplets className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-m3-on-surface leading-tight">
                  Báp-têm Tháng {month}/{year}
                </h2>
                <span className="inline-flex items-center rounded-full bg-sky-500/15 text-sky-700 dark:text-sky-300 px-2 py-0.5 text-xs font-bold tabular-nums">
                  {monthBaptized.length}
                </span>
              </div>
              <p className="text-xs text-m3-on-variant mt-0.5 truncate">
                {weekLabel} · Tự động đồng bộ sang Thành viên, Thống kê &amp; Mục tiêu
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Đóng"
            className="w-9 h-9 flex items-center justify-center rounded-full text-m3-on-variant hover:bg-m3-surface-high shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {canAdd && !showForm && (
            <button
              type="button"
              onClick={() => setShowForm(true)}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full bg-m3-primary hover:bg-m3-primary-hover text-m3-on-primary text-sm font-semibold m3-transition"
            >
              <Plus className="w-4 h-4" />
              <span>Thêm người Báp-têm mới</span>
            </button>
          )}

          {canAdd && showForm && (
            <form
              onSubmit={(e) => void handleSubmit(e)}
              className="rounded-2xl bg-m3-surface-low p-4 space-y-3 border border-m3-outline-variant/50"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-xs sm:text-sm font-bold text-m3-on-surface">
                  Nhập người Báp-têm mới
                </h3>
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="text-xs text-m3-on-variant hover:text-m3-error"
                >
                  Đóng form
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block text-[0.6875rem] font-semibold text-m3-on-variant mb-1">
                    Họ và tên <span className="text-m3-error">*</span>
                  </label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      setError('');
                    }}
                    placeholder="vd: Nguyễn Văn An"
                    maxLength={100}
                    className="w-full min-h-[40px] rounded-full bg-m3-surface-high px-3.5 text-sm text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                    autoFocus
                  />
                </div>

                <div>
                  <label className="block text-[0.6875rem] font-semibold text-m3-on-variant mb-1">
                    Ngày / Tháng báp-têm <span className="text-m3-error">*</span>
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={baptismText}
                    onChange={(e) => {
                      setBaptismText(autoFormatBaptismTyping(e.target.value));
                      setError('');
                    }}
                    placeholder="mm/yyyy hoặc dd/mm/yyyy"
                    maxLength={10}
                    className="w-full min-h-[40px] rounded-full bg-m3-surface-high px-3.5 text-sm tabular-nums text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                  />
                </div>

                <div>
                  <label className="block text-[0.6875rem] font-semibold text-m3-on-variant mb-1">
                    Tổ
                  </label>
                  <select
                    value={group}
                    onChange={(e) => setGroup(e.target.value)}
                    className="w-full min-h-[40px] rounded-full bg-m3-surface-high px-3.5 text-sm text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                  >
                    {groups.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[0.6875rem] font-semibold text-m3-on-variant mb-1">
                    Phân loại
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as MemberCategory)}
                    className="w-full min-h-[40px] rounded-full bg-m3-surface-high px-3.5 text-sm text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                  >
                    {MEMBER_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[0.6875rem] font-semibold text-m3-on-variant mb-1">
                    Trạng thái
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as MembershipStatus)}
                    className="w-full min-h-[40px] rounded-full bg-m3-surface-high px-3.5 text-sm text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                  >
                    <option value="new_transfer">Mới vào</option>
                    <option value="active">Đang sinh hoạt</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[0.6875rem] font-semibold text-m3-on-variant mb-1">
                    Số điện thoại
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="090x xxx xxx"
                    maxLength={24}
                    className="w-full min-h-[40px] rounded-full bg-m3-surface-high px-3.5 text-sm text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                  />
                </div>

                <div>
                  <label className="block text-[0.6875rem] font-semibold text-m3-on-variant mb-1">
                    Ghi chú
                  </label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Ghi chú thêm (nếu có)"
                    maxLength={200}
                    className="w-full min-h-[40px] rounded-full bg-m3-surface-high px-3.5 text-sm text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                  />
                </div>
              </div>

              {error && (
                <div className="rounded-xl bg-m3-error-container text-m3-on-error-container px-3 py-2 text-xs">
                  {error}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setShowForm(false)}
                  className="min-h-[38px] px-4 rounded-full bg-m3-surface-high text-xs sm:text-sm font-medium text-m3-on-surface hover:bg-m3-surface-highest"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-5 rounded-full bg-m3-primary text-m3-on-primary text-xs sm:text-sm font-semibold hover:bg-m3-primary-hover disabled:opacity-60"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{saving ? 'Đang lưu...' : 'Lưu & Đồng bộ'}</span>
                </button>
              </div>
            </form>
          )}

          {/* List of members baptized in this month */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-m3-on-variant uppercase tracking-wide">
              Danh sách Báp-têm Tháng {month}/{year} ({monthBaptized.length} người)
            </div>
            {monthBaptized.length === 0 ? (
              <div className="rounded-2xl bg-m3-surface-low py-8 px-4 text-center text-xs sm:text-sm text-m3-on-variant">
                Chưa có người nào báp-têm trong Tháng {month}/{year}.
              </div>
            ) : (
              <div className="space-y-1.5">
                {monthBaptized.map((m, idx) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-3 rounded-2xl bg-m3-surface-low px-3.5 py-2.5 border border-m3-outline-variant/40"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-m3-on-surface truncate">
                        <span className="text-xs font-normal text-m3-on-variant/75 mr-1.5 tabular-nums">
                          {idx + 1}.
                        </span>
                        {m.fullName}
                      </div>
                      <div className="text-xs text-m3-on-variant mt-0.5 truncate">
                        {m.group} · {m.category}
                        {m.phone ? ` · ${m.phone}` : ''}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-sky-500/15 text-sky-700 dark:text-sky-300 px-2.5 py-0.5 text-xs font-semibold tabular-nums whitespace-nowrap">
                      {formatBaptismLabel(m.baptismDate || '')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
