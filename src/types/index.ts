export type TabId = 'attendance' | 'members' | 'stats' | 'targets' | 'reports';

export type MemberCategory =
  | 'Thiếu niên'
  | 'SV1'
  | 'SV2'
  | 'SV3'
  | 'SV4'
  | 'SV5'
  | 'SV6'
  | 'TN đi làm'
  | 'Gia đình trẻ'
  | 'Trung lão'
  | 'Mới'
  | 'Thành viên phụ';

export const MEMBER_CATEGORIES: MemberCategory[] = [
  'Thiếu niên',
  'SV1',
  'SV2',
  'SV3',
  'SV4',
  'SV5',
  'SV6',
  'TN đi làm',
  'Gia đình trẻ',
  'Trung lão',
  'Mới',
  'Thành viên phụ',
];

export const DEFAULT_GROUPS = ['Tổ 1', 'Tổ 2', 'Tổ 3', 'Tổ 4', 'Chưa phân tổ'];

/**
 * Groups 99 and 100 hold inactive members and are excluded from exported member lists.
 */
export function isExcludedInactiveGroup(group: string | undefined | null): boolean {
  const s = (group || '').trim();
  if (!s) return false;
  return /(?:^|[·\-/\s])(?:tổ|to)?\s*(?:99|100)(?:\s*$)/i.test(s);
}

export type MeetingKey =
  | 'prayer'
  | 'gospel'
  | 'homeMeeting'
  | 'smallGroup'
  | 'lordsTable'
  | 'prophesying'
  | 'lifeStudy';

export interface MeetingDefinition {
  key: MeetingKey;
  label: string;
  shortLabel: string;
  bit: number;
}

export const MEETINGS: MeetingDefinition[] = [
  { key: 'prayer', label: 'Cầu nguyện', shortLabel: 'C.Nguyện', bit: 1 },
  { key: 'gospel', label: 'Đi ra Phúc Âm', shortLabel: 'Phúc Âm', bit: 2 },
  { key: 'homeMeeting', label: 'Nhóm tư gia', shortLabel: 'Tư gia', bit: 4 },
  { key: 'smallGroup', label: 'Nhóm tổ nhỏ', shortLabel: 'Tổ nhỏ', bit: 8 },
  { key: 'lordsTable', label: 'Nhóm Bàn-Chúa', shortLabel: 'Bàn-Chúa', bit: 16 },
  { key: 'prophesying', label: 'Nói tiên tri', shortLabel: 'Tiên tri', bit: 32 },
  { key: 'lifeStudy', label: 'Đọc NCSS', shortLabel: 'NCSS', bit: 64 },
];

export type MetricKey =
  | 'totalMembers'
  | 'baptism'
  | 'newBelievers'
  | MeetingKey;

export interface MetricDefinition {
  key: MetricKey;
  label: string;
  unit: string;
  kind: 'count' | 'growth' | 'attendance';
}

export const METRICS: MetricDefinition[] = [
  { key: 'lordsTable', label: 'Nhóm Bàn-Chúa', unit: 'người', kind: 'attendance' },
  { key: 'prayer', label: 'Cầu nguyện', unit: 'người', kind: 'attendance' },
  { key: 'homeMeeting', label: 'Nhóm tư gia', unit: 'người', kind: 'attendance' },
  { key: 'smallGroup', label: 'Nhóm tổ nhỏ', unit: 'người', kind: 'attendance' },
  { key: 'prophesying', label: 'Nói tiên tri', unit: 'người', kind: 'attendance' },
  { key: 'gospel', label: 'Đi ra Phúc Âm', unit: 'người', kind: 'attendance' },
  { key: 'baptism', label: 'Báp-têm mới', unit: 'người', kind: 'growth' },
  { key: 'lifeStudy', label: 'Đọc NCSS', unit: 'người', kind: 'attendance' },
  { key: 'totalMembers', label: 'Nhóm thường xuyên', unit: 'người', kind: 'count' },
  { key: 'newBelievers', label: 'Thánh đồ mới', unit: 'người', kind: 'count' },
];

export type MembershipStatus = 'active' | 'new_transfer' | 'left';

export type MemberKind = 'official' | 'secondary';

export interface Member {
  id: string;
  fullName: string;
  group: string;
  category: MemberCategory;
  baptismDate: string; // YYYY-MM-DD or ''
  phone: string;
  note: string;
  /** Monthly roster snapshot keys (e.g. ["2026-06", "2026-07"]) used for turnover tracking. */
  activeMonths?: string[];
  membershipStatus?: MembershipStatus;
  /** Per-month status map keyed by "YYYY-MM" so changing one month does not affect others. */
  monthlyStatuses?: Record<string, MembershipStatus>;
  isActive: boolean;
  /** Independent flag indicating whether the member currently lives in Nhà Sinh Viên (NSV). */
  inStudentDorm?: boolean;
  /** True when the member belongs to the auxiliary "*" list (Ấu nhi / Thiếu nhi / Thiếu niên chưa BT). */
  isStarUnlisted?: boolean;
  /** Unified member classification ('official' | 'secondary'). Derived via isStarAuxiliaryMember when omitted. */
  memberKind?: MemberKind;
  /** Explicit guard to exclude a member from all church reports (stats, monthly summary, Excel/PDF exports). */
  excludeFromChurchReport?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

/**
 * Returns true if the member belongs to the auxiliary "*" / secondary list (excluded from official 1/0 totals and church reports).
 */
export function isStarAuxiliaryMember(
  m: Pick<
    Member,
    'isStarUnlisted' | 'memberKind' | 'excludeFromChurchReport' | 'group' | 'category' | 'baptismDate' | 'note'
  >
): boolean {
  if (m.memberKind === 'secondary' || m.excludeFromChurchReport === true) return true;
  if (m.isStarUnlisted === true) return true;
  if (m.category === 'Thành viên phụ') return true;
  const normGroup = String(m.group ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim();
  if (
    normGroup === 'nhi' ||
    normGroup === 'au' ||
    normGroup.includes('au nhi') ||
    normGroup.includes('thieu nhi')
  ) {
    return true;
  }
  const note = String(m.note ?? '').trim();
  if (note && (/(?:^|[\s·\-/,])\*+(?:$|[\s·\-/,])/.test(note) || /\*\s*(?:phụ|phu|chưa bt|chua bt)/i.test(note))) {
    return true;
  }
  return false;
}

export function getMemberKind(
  m: Pick<
    Member,
    'isStarUnlisted' | 'memberKind' | 'excludeFromChurchReport' | 'group' | 'category' | 'baptismDate' | 'note'
  >
): MemberKind {
  return isStarAuxiliaryMember(m) ? 'secondary' : 'official';
}

/** Internal attendance list selector (allows checking in both official and secondary members). */
export function getAttendanceList<
  T extends Pick<
    Member,
    'isStarUnlisted' | 'memberKind' | 'excludeFromChurchReport' | 'group' | 'category' | 'baptismDate' | 'note'
  >,
>(members: T[], filter: 'all' | MemberKind): T[] {
  if (filter === 'secondary') return members.filter((m) => getMemberKind(m) === 'secondary');
  if (filter === 'official') return members.filter((m) => getMemberKind(m) === 'official');
  return members;
}

/** Church report guard: strictly excludes secondary / auxiliary members and any excludeFromChurchReport records. */
export function getChurchReportMembers<
  T extends Pick<
    Member,
    'isStarUnlisted' | 'memberKind' | 'excludeFromChurchReport' | 'group' | 'category' | 'baptismDate' | 'note'
  >,
>(members: T[]): T[] {
  return members.filter(
    (m) => getMemberKind(m) === 'official' && m.excludeFromChurchReport !== true
  );
}

/**
 * Returns true if the member lives in Nhà Sinh Viên (NSV), including both students and working adults.
 * Respects explicit boolean values (`true` = NSV, `false` = outside); falls back to SV1–SV6 only for
 * legacy records where `inStudentDorm` has not been saved yet (`undefined`).
 */
export function isInStudentDorm(m: Pick<Member, 'inStudentDorm' | 'category'>): boolean {
  if (typeof m.inStudentDorm === 'boolean') return m.inStudentDorm;
  return /^SV[1-6]$/i.test((m.category || '').trim());
}

export interface AttendanceWeekDoc {
  weekKey: string; // e.g., '2026-W52'
  year: number;
  month: number; // 1..12 (representative month of the week)
  records: Record<string, number>; // memberId -> 7-bit bitmask (0..127)
  updatedAt?: string;
}

export interface TargetPair {
  annual: number;
  monthly: number;
  weekly?: number;
}

export type TargetItemsMap = Record<MetricKey, TargetPair>;

export interface TargetYearDoc {
  year: number;
  items: TargetItemsMap;
  groupTargets?: Record<string, Partial<TargetItemsMap>>;
  updatedAt?: string;
}

export type FollowUpStatus = 'pending' | 'done';
export type FollowUpSource = 'auto' | 'manual';

export interface FollowUpItem {
  id: string;
  memberId: string;
  memberName: string;
  group: string;
  category: string;
  periodKey: string;
  absentCount: number;
  absentMeetings: string[];
  method: string;
  assignee: string;
  note: string;
  status: FollowUpStatus;
  source: FollowUpSource;
  createdAt?: string;
  updatedAt?: string;
}

export type WorkspaceId = 'tan-phu' | 'pn-2' | 'pn-3';

export interface WorkspaceConfig {
  id: WorkspaceId;
  defaultName: string;
  defaultShortName: string;
  badgeText: string;
  defaultPassword: string;
}

export const WORKSPACE_LIST: WorkspaceConfig[] = [
  {
    id: 'tan-phu',
    defaultName: 'PN Tân Phú',
    defaultShortName: 'Tân Phú',
    badgeText: 'TP',
    defaultPassword: '115',
  },
  {
    id: 'pn-2',
    defaultName: 'PN Phú Thạnh',
    defaultShortName: 'Phú Thạnh',
    badgeText: 'PT',
    defaultPassword: '94',
  },
  {
    id: 'pn-3',
    defaultName: 'PN Tân Vĩnh Lộc',
    defaultShortName: 'Tân Vĩnh Lộc',
    badgeText: 'TVL',
    defaultPassword: '123',
  },
];

export const VALID_WORKSPACE_IDS: WorkspaceId[] = WORKSPACE_LIST.map((w) => w.id);

export const DEFAULT_WORKSPACE_PASSWORDS: Record<WorkspaceId, string> = {
  'tan-phu': '115',
  'pn-2': '94',
  'pn-3': '123',
};

export const DEFAULT_WORKSPACE_NAMES: Record<WorkspaceId, string> = {
  'tan-phu': 'PN Tân Phú',
  'pn-2': 'PN Phú Thạnh',
  'pn-3': 'PN Tân Vĩnh Lộc',
};

export function isValidWorkspaceId(id: string | null | undefined): id is WorkspaceId {
  return id === 'tan-phu' || id === 'pn-2' || id === 'pn-3';
}

export function getWorkspaceConfig(id: string | null | undefined): WorkspaceConfig {
  return WORKSPACE_LIST.find((w) => w.id === id) || WORKSPACE_LIST[0];
}

export function getWorkspaceShortName(displayName: string): string {
  return displayName.replace(/^(PN|Phòng Nhóm|Hội Thánh)\s+/i, '').trim() || displayName;
}

export function makeWorkspaceFileSlug(displayName: string): string {
  const slug = displayName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9]+/g, '');
  return slug || 'PNTanPhu';
}

export interface WorkspaceMeta {
  id: string;
  name: string;
  ownerUid: string;
  ownerEmail: string;
  leaderEmails: string[];
}

export type UserRoleType = 'admin' | 'leader' | 'viewer' | 'member';
export type AppUserRole = 'guest' | 'unauthorized' | 'viewer' | 'leader' | 'admin' | 'member';

export interface UserPermissionDoc {
  email: string; // lowercase email (doc ID in /users/{email})
  role: UserRoleType;
  assignedGroups: string[]; // e.g. ['Tổ 1', 'Tổ 4']
  allowedWorkspaces?: string[]; // e.g. ['tan-phu', 'pn-2']
  displayName: string;
  linkedMemberId?: string; // only used when role === 'member'
  linkedMemberName?: string; // cached label for admin UI
}

export interface SelfCheckinSession {
  isOpen: boolean;
  weekKey: string; // e.g. '2026-W52'
  note?: string;
}

export interface SelfCheckinDoc {
  id: string; // `${weekKey}__${memberId}`
  weekKey: string;
  memberId: string;
  memberName: string;
  group: string;
  mask: number; // 7-bit bitmask (0..127)
  action?: 'create' | 'update';
  submittedByEmail: string;
  updatedAtMs?: number;
}

export function makeSelfCheckinDocId(weekKey: string, memberId: string): string {
  return `${weekKey}__${memberId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

export interface ActivityEvent {
  id: string;
  title: string;
  eventDateTime?: string;
  location?: string;
  description?: string; // multiline text (whitespace-pre-line)
  notes?: string; // multiline participant notes (whitespace-pre-line)
  maxParticipants?: number; // 0 or undefined = unlimited
  isOpen: boolean;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export type ActivityRegistrationStatus = 'going' | 'not_going';

export interface ActivityRegistration {
  id: string; // `${activityId}__${memberId}`
  activityId: string;
  activityTitle: string;
  memberId: string;
  memberName: string;
  group: string;
  status: ActivityRegistrationStatus;
  action?: 'create' | 'update';
  note?: string;
  submittedByEmail: string;
  updatedAtMs?: number;
}

export function makeActivityRegistrationDocId(activityId: string, memberId: string): string {
  return `${activityId}__${memberId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

export interface AttendanceGroupDoc {
  weekKey: string;
  year: number;
  month: number;
  group: string;
  records: Record<string, number>;
}

export function makeGroupSlug(group: string): string {
  const slug = group
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || 'chua_phan_to';
}

export function makeAttendanceGroupDocId(weekKey: string, group: string): string {
  return `${weekKey}__${makeGroupSlug(group)}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

export type StatsPeriod = 'monthly' | 'q1' | 'q2' | 'q3' | 'q4' | 'year';

export interface LocalStoreState {
  members: Member[];
  attendance: Record<string, AttendanceWeekDoc>;
  targets: Record<number, TargetYearDoc>;
  followups: Record<string, FollowUpItem>;
}

export function isAttending(mask: number | undefined, bit: number): boolean {
  return ((mask ?? 0) & bit) === bit;
}

export function toggleMeetingBit(mask: number | undefined, bit: number): number {
  return (mask ?? 0) ^ bit;
}

export function countMeetings(mask: number | undefined): number {
  let m = mask ?? 0;
  let c = 0;
  while (m > 0) {
    c += m & 1;
    m >>= 1;
  }
  return c;
}

export function createSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function makeAutoFollowUpId(periodKey: string, memberId: string): string {
  const safePeriod = periodKey.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeMember = memberId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `auto_${safePeriod}_${safeMember}`.slice(0, 128);
}

export function createEmptyTargets(year: number): TargetYearDoc {
  const items = {} as TargetItemsMap;
  for (const m of METRICS) {
    items[m.key] = { annual: 0, monthly: 0 };
  }
  return { year, items };
}
