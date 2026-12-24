import type { Member } from '../types';

/** Normalize a person name: trim, collapse spaces, lowercase (keeps diacritics). */
export function normalizeNameAccented(name: string): string {
  return String(name ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Same as above but also strips Vietnamese diacritics (catches accent typos). */
export function normalizeNamePlain(name: string): string {
  return normalizeNameAccented(name)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

export function parseBirthYearFromNote(note: string | undefined): string {
  const m = String(note ?? '').match(/(?:NS[:\s]*)?((?:19|20)\d{2})/i);
  return m ? m[1] : '';
}

export function parseGenderFromNote(note: string | undefined): '' | 'Nam' | 'Nữ' {
  const m = String(note ?? '').match(/(?:^|[\s·\-/,])(Nam|Nữ|Nu)(?:$|[\s·\-/,])/i);
  if (!m) return '';
  return m[1].toLowerCase() === 'nam' ? 'Nam' : 'Nữ';
}

export interface DupSource {
  workspaceId?: string;
  workspaceLabel: string;
  members: Member[];
}

export interface DupMatch {
  workspaceId?: string;
  workspaceLabel: string;
  isLocal: boolean;
  member: Member;
}

export interface DuplicateInfo {
  /** Every other record sharing this name (same list + other phòng nhóm). */
  matches: DupMatch[];
  /** Duplicate with another person inside the same list. */
  inSameList: boolean;
  /** Names of other workspaces (phòng nhóm) holding the same name. */
  otherWorkspaces: string[];
  /** Same name + birth year + gender (strong warning). */
  strong: boolean;
}

interface Entry {
  member: Member;
  wsId?: string;
  id: string;
  workspace: string;
  isLocal: boolean;
  plain: string;
  accented: string;
  birth: string;
  gender: string;
}

function toEntry(m: Member, workspace: string, isLocal: boolean, wsId?: string): Entry {
  return {
    member: m,
    wsId,
    id: m.id,
    workspace,
    isLocal,
    plain: normalizeNamePlain(m.fullName),
    accented: normalizeNameAccented(m.fullName),
    birth: parseBirthYearFromNote(m.note),
    gender: parseGenderFromNote(m.note),
  };
}

function isStrong(a: Entry, b: Entry): boolean {
  return Boolean(a.birth && a.birth === b.birth && a.gender && a.gender === b.gender);
}

export function buildDuplicateIndex(
  localMembers: Member[],
  localLabel: string,
  others: DupSource[]
): Map<string, DuplicateInfo> {
  const byPlain = new Map<string, Entry[]>();
  const push = (e: Entry) => {
    if (!e.plain) return;
    const arr = byPlain.get(e.plain);
    if (arr) arr.push(e);
    else byPlain.set(e.plain, [e]);
  };
  localMembers.forEach((m) => push(toEntry(m, localLabel, true)));
  others.forEach((src) =>
    src.members.forEach((m) => push(toEntry(m, src.workspaceLabel, false, src.workspaceId)))
  );

  const result = new Map<string, DuplicateInfo>();
  for (const group of byPlain.values()) {
    if (group.length < 2) continue;
    for (const e of group) {
      if (!e.isLocal) continue;
      const info: DuplicateInfo = { matches: [], inSameList: false, otherWorkspaces: [], strong: false };
      for (const o of group) {
        if (o === e) continue;
        info.matches.push({ workspaceId: o.wsId, workspaceLabel: o.workspace, isLocal: o.isLocal, member: o.member });
        if (o.isLocal) info.inSameList = true;
        else if (!info.otherWorkspaces.includes(o.workspace)) info.otherWorkspaces.push(o.workspace);
        if (isStrong(e, o)) info.strong = true;
      }
      if (info.inSameList || info.otherWorkspaces.length > 0) result.set(e.id, info);
    }
  }
  return result;
}

/** Human readable label, e.g. "Trùng tên tại: PN Tân Phú" / "Trùng tên trong danh sách". */
export function describeDuplicate(info: DuplicateInfo): string {
  const parts: string[] = [];
  if (info.inSameList) parts.push('Trùng tên trong danh sách');
  if (info.otherWorkspaces.length > 0) parts.push(`Trùng tên tại: ${info.otherWorkspaces.join(', ')}`);
  return parts.join(' · ') + (info.strong ? ' (trùng cả năm sinh + giới tính)' : '');
}

/** Find matches for a candidate (add/edit/import) against all known members. */
export function findNameMatches(
  fullName: string,
  excludeId: string | undefined,
  localMembers: Member[],
  localLabel: string,
  others: DupSource[],
  birth = '',
  gender = ''
): { workspace: string; member: Member; strong: boolean }[] {
  const plain = normalizeNamePlain(fullName);
  if (!plain) return [];
  const out: { workspace: string; member: Member; strong: boolean }[] = [];
  const check = (m: Member, ws: string) => {
    if (normalizeNamePlain(m.fullName) !== plain) return;
    const mb = parseBirthYearFromNote(m.note);
    const mg = parseGenderFromNote(m.note);
    out.push({ workspace: ws, member: m, strong: Boolean(birth && birth === mb && gender && gender === mg) });
  };
  localMembers.forEach((m) => {
    if (m.id !== excludeId) check(m, localLabel);
  });
  others.forEach((s) => s.members.forEach((m) => check(m, s.workspaceLabel)));
  return out;
}

export interface ImportDupResult {
  /** memberId -> labels of where the duplicate exists */
  byMember: Map<string, string[]>;
  crossRoomCount: number;
  inFileCount: number;
}

/** Duplicate analysis for the Excel import preview. */
export function analyzeImportDuplicates(
  parsed: Array<{ id: string; fullName: string }>,
  others: DupSource[]
): ImportDupResult {
  const byMember = new Map<string, string[]>();
  const add = (id: string, label: string) => {
    const arr = byMember.get(id) ?? [];
    if (!arr.includes(label)) arr.push(label);
    byMember.set(id, arr);
  };
  const otherIdx = new Map<string, Set<string>>();
  for (const src of others) {
    for (const m of src.members) {
      const k = normalizeNamePlain(m.fullName);
      if (!k) continue;
      const set = otherIdx.get(k) ?? new Set<string>();
      set.add(src.workspaceLabel);
      otherIdx.set(k, set);
    }
  }
  const seen = new Map<string, string[]>();
  let crossRoomCount = 0;
  let inFileCount = 0;
  for (const m of parsed) {
    const k = normalizeNamePlain(m.fullName);
    if (!k) continue;
    const ws = otherIdx.get(k);
    if (ws) {
      crossRoomCount += 1;
      ws.forEach((w) => add(m.id, `Trùng tên tại: ${w}`));
    }
    const prev = seen.get(k);
    if (prev) {
      inFileCount += 1;
      add(m.id, 'Trùng tên trong file');
      prev.forEach((pid) => add(pid, 'Trùng tên trong file'));
      prev.push(m.id);
    } else {
      seen.set(k, [m.id]);
    }
  }
  return { byMember, crossRoomCount, inFileCount };
}
