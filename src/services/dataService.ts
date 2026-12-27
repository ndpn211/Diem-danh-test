import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { markAccessEditedOncePerSession } from './accessLogService';
import {
  ActivityEvent,
  ActivityRegistration,
  ActivityRegistrationStatus,
  AttendanceGroupDoc,
  AttendanceWeekDoc,
  createEmptyTargets,
  DEFAULT_WORKSPACE_NAMES,
  DEFAULT_WORKSPACE_PASSWORDS,
  FollowUpItem,
  isValidWorkspaceId,
  makeActivityRegistrationDocId,
  makeAttendanceGroupDocId,
  makeSelfCheckinDocId,
  Member,
  MemberCategory,
  MEMBER_CATEGORIES,
  METRICS,
  SelfCheckinDoc,
  SelfCheckinSession,
  TargetYearDoc,
  UserPermissionDoc,
  UserRoleType,
  VALID_WORKSPACE_IDS,
  WorkspaceId,
  WorkspaceMeta,
} from '../types';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  MAX_LEADERS,
  OperationType,
  SHARED_WORKSPACE_ID,
} from './firebase';

const VALID_CATEGORY_SET = new Set<string>(MEMBER_CATEGORIES);

function clip(val: string | undefined | null, max: number): string {
  return (val ?? '').trim().slice(0, max);
}

function sanitizeCategory(cat: string): MemberCategory {
  return VALID_CATEGORY_SET.has(cat) ? (cat as MemberCategory) : 'Mới';
}

function sanitizeBaptismDate(dateStr: string | undefined | null): string {
  const s = (dateStr ?? '').trim().slice(0, 20);
  if (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s)) return s;
  return '';
}

function sanitizeMembershipStatus(val: unknown): Member['membershipStatus'] | undefined {
  if (val === 'active' || val === 'new_transfer' || val === 'left') {
    return val;
  }
  if (val === 'paused') {
    return 'left';
  }
  return undefined;
}

function sanitizeMonthlyStatuses(val: unknown): Member['monthlyStatuses'] | undefined {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return undefined;
  const out: Record<string, NonNullable<Member['membershipStatus']>> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}$/.test(k)) continue;
    const status = sanitizeMembershipStatus(v);
    if (status) out[k] = status;
  }
  return out;
}

function sanitizeActiveMonths(val: unknown): string[] | undefined {
  if (!Array.isArray(val)) return undefined;
  const cleaned = Array.from(
    new Set(val.filter((item): item is string => typeof item === 'string' && /^\d{4}-\d{2}$/.test(item)))
  ).sort();
  return cleaned;
}

function sanitizeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

function sanitizeEmail(email: string): string {
  return email.trim().toLowerCase().slice(0, 150);
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export interface ResolvedUserAccess {
  role: 'admin' | 'leader' | 'viewer' | 'member' | 'unauthorized';
  assignedGroups: string[];
  allowedWorkspaces: WorkspaceId[];
  displayName: string;
  linkedMemberId?: string;
  linkedMemberName?: string;
  workspace: WorkspaceMeta | null;
  isShared: boolean;
  isOwner: boolean;
}

function sanitizeAllowedWorkspaces(raw: unknown): WorkspaceId[] {
  if (!Array.isArray(raw)) return [SHARED_WORKSPACE_ID as WorkspaceId];
  const valid = Array.from(
    new Set(raw.map((w) => String(w).trim()).filter(isValidWorkspaceId))
  );
  return valid.length > 0 ? valid : [SHARED_WORKSPACE_ID as WorkspaceId];
}

export async function ensureWorkspaceDoc(
  workspaceId: WorkspaceId,
  uid: string,
  email: string,
  fallbackName?: string
): Promise<WorkspaceMeta> {
  const normalizedEmail = sanitizeEmail(email);
  const wsRef = doc(db, 'workspaces', workspaceId);
  const defaultName =
    clip(fallbackName, 80) || DEFAULT_WORKSPACE_NAMES[workspaceId] || 'PN Tân Phú';

  const snap = await getDoc(wsRef);
  if (!snap.exists()) {
    const initial: WorkspaceMeta = {
      id: workspaceId,
      name: defaultName,
      ownerUid: uid,
      ownerEmail: normalizedEmail,
      leaderEmails: [normalizedEmail],
    };
    await setDoc(wsRef, {
      name: initial.name,
      ownerUid: initial.ownerUid,
      ownerEmail: initial.ownerEmail,
      leaderEmails: initial.leaderEmails,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return initial;
  }

  const d = snap.data();
  return {
    id: workspaceId,
    name: String(d.name || defaultName),
    ownerUid: String(d.ownerUid || uid),
    ownerEmail: sanitizeEmail(String(d.ownerEmail || normalizedEmail)),
    leaderEmails: Array.isArray(d.leaderEmails) ? d.leaderEmails.map(String) : [normalizedEmail],
  };
}

export async function resolveUserAccess(
  uid: string,
  email: string,
  preferredWorkspaceId: WorkspaceId = SHARED_WORKSPACE_ID as WorkspaceId
): Promise<ResolvedUserAccess> {
  const normalizedEmail = sanitizeEmail(email);

  const readOrInitWorkspace = async (
    targetWs: WorkspaceId,
    allowInit: boolean
  ): Promise<WorkspaceMeta | null> => {
    if (allowInit) {
      return ensureWorkspaceDoc(targetWs, uid, normalizedEmail);
    }
    const snap = await getDoc(doc(db, 'workspaces', targetWs));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      id: targetWs,
      name: String(d.name || DEFAULT_WORKSPACE_NAMES[targetWs] || 'PN Tân Phú'),
      ownerUid: String(d.ownerUid || uid),
      ownerEmail: sanitizeEmail(String(d.ownerEmail || normalizedEmail)),
      leaderEmails: Array.isArray(d.leaderEmails) ? d.leaderEmails.map(String) : [normalizedEmail],
    };
  };

  // 1. Bootstrap Super Admin always has full access to all 3 workspaces
  if (normalizedEmail === BOOTSTRAP_ADMIN_EMAIL) {
    const targetWs: WorkspaceId = isValidWorkspaceId(preferredWorkspaceId)
      ? preferredWorkspaceId
      : (SHARED_WORKSPACE_ID as WorkspaceId);
    const sharedPath = `workspaces/${targetWs}`;
    try {
      const workspace = await readOrInitWorkspace(targetWs, true);
      return {
        role: 'admin',
        assignedGroups: [],
        allowedWorkspaces: [...VALID_WORKSPACE_IDS],
        displayName: 'Quản trị viên',
        workspace,
        isShared: true,
        isOwner: true,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, sharedPath);
    }
  }

  // 2. Check RBAC record at /users/{normalizedEmail}
  const userDocPath = `users/${normalizedEmail}`;
  let roleData: {
    role: UserRoleType;
    assignedGroups: string[];
    allowedWorkspaces: WorkspaceId[];
    displayName: string;
    linkedMemberId?: string;
    linkedMemberName?: string;
  } | null = null;
  try {
    const roleSnap = await getDoc(doc(db, 'users', normalizedEmail));
    if (roleSnap.exists()) {
      const d = roleSnap.data();
      const rawRole = d.role;
      if (rawRole === 'admin' || rawRole === 'leader' || rawRole === 'viewer' || rawRole === 'member') {
        const groups = Array.isArray(d.assignedGroups)
          ? d.assignedGroups
              .map((g) => clip(String(g), 40))
              .filter(Boolean)
              .slice(0, 30)
          : [];
        roleData = {
          role: rawRole,
          assignedGroups: groups,
          allowedWorkspaces: sanitizeAllowedWorkspaces(d.allowedWorkspaces),
          displayName: clip(String(d.displayName || ''), 80),
          linkedMemberId: d.linkedMemberId ? clip(String(d.linkedMemberId), 128) : undefined,
          linkedMemberName: d.linkedMemberName ? clip(String(d.linkedMemberName), 100) : undefined,
        };
      }
    }
  } catch (error) {
    const code = (error as { code?: string })?.code ?? '';
    if (code !== 'permission-denied') {
      handleFirestoreError(error, OperationType.GET, userDocPath);
    }
  }

  if (!roleData) {
    return {
      role: 'unauthorized',
      assignedGroups: [],
      allowedWorkspaces: [],
      displayName: '',
      workspace: null,
      isShared: false,
      isOwner: false,
    };
  }

  const targetWs: WorkspaceId = roleData.allowedWorkspaces.includes(preferredWorkspaceId)
    ? preferredWorkspaceId
    : roleData.allowedWorkspaces[0];
  const sharedPath = `workspaces/${targetWs}`;

  try {
    const workspace = await readOrInitWorkspace(targetWs, roleData.role === 'admin');
    return {
      role: roleData.role,
      assignedGroups: roleData.role === 'leader' ? roleData.assignedGroups : [],
      allowedWorkspaces: roleData.allowedWorkspaces,
      displayName: roleData.displayName,
      linkedMemberId: roleData.role === 'member' ? roleData.linkedMemberId : undefined,
      linkedMemberName: roleData.role === 'member' ? roleData.linkedMemberName : undefined,
      workspace,
      isShared: !!workspace,
      isOwner: workspace?.ownerUid === uid,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, sharedPath);
  }
}

export function subscribeUserPermissions(
  onList: (perms: UserPermissionDoc[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'users';
  return onSnapshot(
    query(collection(db, path), limit(200)),
    (snap) => {
      const list: UserPermissionDoc[] = snap.docs
        .map((d) => {
          const v = d.data();
          const role: UserRoleType =
            v.role === 'admin'
              ? 'admin'
              : v.role === 'viewer'
              ? 'viewer'
              : v.role === 'member'
              ? 'member'
              : 'leader';
          const assignedGroups = Array.isArray(v.assignedGroups)
            ? v.assignedGroups.map((g) => clip(String(g), 40)).filter(Boolean)
            : [];
          const allowedWorkspaces = sanitizeAllowedWorkspaces(v.allowedWorkspaces);
          return {
            email: sanitizeEmail(String(v.email || d.id)),
            role,
            assignedGroups,
            allowedWorkspaces,
            displayName: clip(String(v.displayName || ''), 80),
            ...(v.linkedMemberId ? { linkedMemberId: clip(String(v.linkedMemberId), 128) } : {}),
            ...(v.linkedMemberName ? { linkedMemberName: clip(String(v.linkedMemberName), 100) } : {}),
          };
        })
        .sort((a, b) => {
          const rank: Record<UserRoleType, number> = { admin: 0, leader: 1, viewer: 2, member: 3 };
          if (a.role !== b.role) return rank[a.role] - rank[b.role];
          return a.email.localeCompare(b.email);
        });
      onList(list);
    },
    (err) => {
      if (onError) onError(err);
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch {
        // Already logged
      }
    }
  );
}

export async function saveUserPermissionCloud(
  adminUid: string,
  perm: UserPermissionDoc
): Promise<void> {
  const email = sanitizeEmail(perm.email);
  if (!isValidEmail(email)) {
    throw new Error('Email không hợp lệ.');
  }
  const role: UserRoleType = email === BOOTSTRAP_ADMIN_EMAIL ? 'admin' : perm.role;
  const assignedGroups =
    role === 'leader'
      ? Array.from(new Set(perm.assignedGroups.map((g) => clip(g, 40)).filter(Boolean))).slice(0, 30)
      : [];
  const allowedWorkspaces =
    email === BOOTSTRAP_ADMIN_EMAIL
      ? [...VALID_WORKSPACE_IDS]
      : sanitizeAllowedWorkspaces(perm.allowedWorkspaces);
  const displayName = clip(perm.displayName, 80);
  const linkedMemberId =
    role === 'member' && perm.linkedMemberId ? clip(perm.linkedMemberId, 128) : '';
  const linkedMemberName =
    role === 'member' && perm.linkedMemberName ? clip(perm.linkedMemberName, 100) : '';
  const ref = doc(db, 'users', email);
  const path = `users/${email}`;

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        email,
        role,
        assignedGroups,
        allowedWorkspaces,
        displayName,
        ...(role === 'member' && linkedMemberId
          ? { linkedMemberId, linkedMemberName }
          : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: adminUid,
      });
    } else {
      await updateDoc(ref, {
        role,
        assignedGroups,
        allowedWorkspaces,
        displayName,
        linkedMemberId: role === 'member' && linkedMemberId ? linkedMemberId : deleteField(),
        linkedMemberName: role === 'member' && linkedMemberName ? linkedMemberName : deleteField(),
        updatedAt: serverTimestamp(),
        updatedBy: adminUid,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteUserPermissionCloud(emailRaw: string): Promise<void> {
  const email = sanitizeEmail(emailRaw);
  if (email === BOOTSTRAP_ADMIN_EMAIL) {
    throw new Error('Không thể thu hồi quyền của Quản trị viên gốc.');
  }
  const path = `users/${email}`;
  try {
    await deleteDoc(doc(db, 'users', email));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateWorkspaceLeaders(
  workspaceId: string,
  ownerEmail: string,
  emails: string[]
): Promise<string[]> {
  const unique = Array.from(
    new Set([sanitizeEmail(ownerEmail), ...emails.map(sanitizeEmail).filter(isValidEmail)])
  ).slice(0, MAX_LEADERS);
  const path = `workspaces/${workspaceId}`;
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId), {
      leaderEmails: unique,
      updatedAt: serverTimestamp(),
    });
    return unique;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeWorkspace(
  workspaceId: string,
  onWorkspace: (meta: WorkspaceMeta) => void,
  onMembers: (members: Member[]) => void,
  onAttendance: (att: Record<string, AttendanceWeekDoc>) => void,
  onTargets: (targets: Record<number, TargetYearDoc>) => void,
  onFollowUps: (followups: Record<string, FollowUpItem>) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const unsubs: Unsubscribe[] = [];
  const handleErr = (op: OperationType, path: string) => (err: unknown) => {
    if (onError) onError(err);
    try {
      handleFirestoreError(err, op, path);
    } catch {
      // Already logged
    }
  };

  unsubs.push(
    onSnapshot(
      doc(db, 'workspaces', workspaceId),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data();
        onWorkspace({
          id: workspaceId,
          name: String(d.name || 'Hội Thánh Tân Phú'),
          ownerUid: String(d.ownerUid || ''),
          ownerEmail: String(d.ownerEmail || ''),
          leaderEmails: Array.isArray(d.leaderEmails) ? d.leaderEmails.map(String) : [],
        });
      },
      handleErr(OperationType.GET, `workspaces/${workspaceId}`)
    )
  );

  let latestMembers: Member[] = [];
  let latestLegacyAtt: Record<string, AttendanceWeekDoc> = {};
  let latestGroupDocs: AttendanceGroupDoc[] = [];

  const emitMergedAttendance = () => {
    const memberGroupMap = new Map<string, string>();
    latestMembers.forEach((m) => memberGroupMap.set(m.id, m.group));

    const merged: Record<string, AttendanceWeekDoc> = {};
    Object.entries(latestLegacyAtt).forEach(([wk, docData]) => {
      merged[wk] = {
        weekKey: docData.weekKey,
        year: docData.year,
        month: docData.month,
        records: { ...docData.records },
      };
    });

    // Apply per-group authoritative slices. Guard each key by member's true group.
    latestGroupDocs.forEach((gd) => {
      if (!merged[gd.weekKey]) {
        merged[gd.weekKey] = {
          weekKey: gd.weekKey,
          year: gd.year,
          month: gd.month,
          records: {},
        };
      }
      const targetRecs = merged[gd.weekKey].records;
      // Remove stale legacy entries for members belonging to this group so unchecked-all persists
      Object.keys(targetRecs).forEach((mid) => {
        if (memberGroupMap.get(mid) === gd.group) {
          delete targetRecs[mid];
        }
      });
      Object.entries(gd.records).forEach(([mid, mask]) => {
        if (memberGroupMap.size === 0 || memberGroupMap.get(mid) === gd.group) {
          if (mask > 0 && mask <= 127) {
            targetRecs[mid] = mask;
          }
        }
      });
    });

    onAttendance(merged);
  };

  const membersPath = `workspaces/${workspaceId}/members`;
  unsubs.push(
    onSnapshot(
      query(collection(db, membersPath), limit(450)),
      (snap) => {
        try {
          const list: Member[] = snap.docs.map((d) => {
            const v = d.data();
            const membershipStatus = sanitizeMembershipStatus(v.membershipStatus);
            const monthlyStatuses = sanitizeMonthlyStatuses(v.monthlyStatuses);
            const activeMonths = sanitizeActiveMonths(v.activeMonths);
            return {
              id: d.id,
              fullName: String(v.fullName || ''),
              group: String(v.group || 'Chưa phân tổ'),
              category: sanitizeCategory(String(v.category || 'Mới')),
              baptismDate: String(v.baptismDate || ''),
              phone: String(v.phone || ''),
              note: String(v.note || ''),
              isActive: v.isActive !== false,
              ...(typeof v.inStudentDorm === 'boolean' ? { inStudentDorm: v.inStudentDorm } : {}),
              ...(typeof v.isStarUnlisted === 'boolean' ? { isStarUnlisted: v.isStarUnlisted } : {}),
              ...(membershipStatus ? { membershipStatus } : {}),
              ...(monthlyStatuses !== undefined ? { monthlyStatuses } : {}),
              ...(activeMonths !== undefined ? { activeMonths } : {}),
              ...(typeof v.isBaptized === 'boolean' ? { isBaptized: v.isBaptized } : {}),
              ...(v.baptismYear !== undefined && v.baptismYear !== null && String(v.baptismYear).trim() !== ''
                ? { baptismYear: String(v.baptismYear).trim() }
                : {}),
            } as Member;
          });
          list.sort((a, b) => {
            const ma = a.id.match(/^tp_(\d+)$/);
            const mb = b.id.match(/^tp_(\d+)$/);
            if (ma && mb) return Number(ma[1]) - Number(mb[1]);
            if (ma) return -1;
            if (mb) return 1;
            return a.fullName.localeCompare(b.fullName, 'vi');
          });
          latestMembers = list;
          onMembers(list);
          if (latestGroupDocs.length > 0) emitMergedAttendance();
        } catch (err) {
          console.error('Failed to process members snapshot', err);
        }
      },
      handleErr(OperationType.LIST, membersPath)
    )
  );

  const attPath = `workspaces/${workspaceId}/attendance`;
  unsubs.push(
    onSnapshot(
      query(collection(db, attPath), limit(160)),
      (snap) => {
        const map: Record<string, AttendanceWeekDoc> = {};
        snap.docs.forEach((d) => {
          const v = d.data();
          const recs: Record<string, number> = {};
          if (v.records && typeof v.records === 'object') {
            Object.entries(v.records as Record<string, unknown>).forEach(([k, val]) => {
              if (typeof val === 'number' && val >= 0 && val <= 127) {
                recs[k] = Math.floor(val);
              }
            });
          }
          map[d.id] = {
            weekKey: String(v.weekKey || d.id),
            year: Number(v.year || 2026),
            month: Number(v.month || 1),
            records: recs,
          };
        });
        latestLegacyAtt = map;
        emitMergedAttendance();
      },
      handleErr(OperationType.LIST, attPath)
    )
  );

  const attGroupsPath = `workspaces/${workspaceId}/attendanceGroups`;
  unsubs.push(
    onSnapshot(
      query(collection(db, attGroupsPath), limit(500)),
      (snap) => {
        const list: AttendanceGroupDoc[] = snap.docs.map((d) => {
          const v = d.data();
          const recs: Record<string, number> = {};
          if (v.records && typeof v.records === 'object') {
            Object.entries(v.records as Record<string, unknown>).forEach(([k, val]) => {
              if (typeof val === 'number' && val > 0 && val <= 127) {
                recs[k] = Math.floor(val);
              }
            });
          }
          return {
            weekKey: String(v.weekKey || ''),
            year: Number(v.year || 2026),
            month: Number(v.month || 1),
            group: String(v.group || 'Chưa phân tổ'),
            records: recs,
          };
        }).filter((g) => !!g.weekKey);
        latestGroupDocs = list;
        emitMergedAttendance();
      },
      handleErr(OperationType.LIST, attGroupsPath)
    )
  );

  const targetsPath = `workspaces/${workspaceId}/targets`;
  unsubs.push(
    onSnapshot(
      query(collection(db, targetsPath), limit(20)),
      (snap) => {
        const map: Record<number, TargetYearDoc> = {};
        snap.docs.forEach((d) => {
          const v = d.data();
          const yr = Number(v.year || d.id);
          const base = createEmptyTargets(yr);
          if (v.items && typeof v.items === 'object') {
            const raw = v.items as Record<string, { annual?: number; monthly?: number; weekly?: number }>;
            for (const m of METRICS) {
              if (raw[m.key]) {
                base.items[m.key] = {
                  annual: Number(raw[m.key].annual) || 0,
                  monthly: Number(raw[m.key].monthly) || 0,
                  ...(raw[m.key].weekly !== undefined && raw[m.key].weekly !== null
                    ? { weekly: Number(raw[m.key].weekly) || 0 }
                    : {}),
                };
              }
            }
          }
          if (v.groupTargets && typeof v.groupTargets === 'object') {
            base.groupTargets = v.groupTargets as TargetYearDoc['groupTargets'];
          }
          map[yr] = base;
        });
        onTargets(map);
      },
      handleErr(OperationType.LIST, targetsPath)
    )
  );

  const followupsPath = `workspaces/${workspaceId}/followups`;
  unsubs.push(
    onSnapshot(
      query(collection(db, followupsPath), limit(400)),
      (snap) => {
        const map: Record<string, FollowUpItem> = {};
        snap.docs.forEach((d) => {
          const v = d.data();
          map[d.id] = {
            id: d.id,
            memberId: String(v.memberId || ''),
            memberName: String(v.memberName || ''),
            group: String(v.group || 'Chưa phân tổ'),
            category: String(v.category || 'Mới'),
            periodKey: String(v.periodKey || ''),
            absentCount: Math.max(0, Math.min(7, Number(v.absentCount) || 0)),
            absentMeetings: Array.isArray(v.absentMeetings)
              ? v.absentMeetings.slice(0, 7).map((x) => clip(String(x), 40))
              : [],
            method: String(v.method || ''),
            assignee: String(v.assignee || ''),
            note: String(v.note || ''),
            status: v.status === 'done' ? 'done' : 'pending',
            source: v.source === 'manual' ? 'manual' : 'auto',
          };
        });
        onFollowUps(map);
      },
      handleErr(OperationType.LIST, followupsPath)
    )
  );

  return () => {
    unsubs.forEach((u) => u());
  };
}

export const VIEWER_CACHE_TTL_MS = 10 * 60 * 1000;

export interface CachedWorkspacePayload {
  cachedAt: number;
  meta: WorkspaceMeta | null;
  members: Member[];
  attendance: Record<string, AttendanceWeekDoc>;
  targets: Record<number, TargetYearDoc>;
}

/**
 * One-shot read-only loader for Viewer mode (cloud viewer & passcode viewer).
 * - Uses a 10-minute localStorage cache to avoid re-reading Firestore on refreshes / workspace switches.
 * - Uses getDoc/getDocs instead of onSnapshot so edits by Admins/Leaders do NOT fan out reads to 300 viewers.
 * - Skips `followups` and `userPermissions` collections completely.
 */
export async function fetchWorkspaceCached(
  workspaceId: string,
  options?: { forceRefresh?: boolean; ttlMs?: number }
): Promise<{ data: CachedWorkspacePayload; fromCache: boolean }> {
  const ttlMs = options?.ttlMs ?? VIEWER_CACHE_TTL_MS;
  const cacheKey = `viewer_ws_cache_v1_${workspaceId}`;

  if (!options?.forceRefresh && typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(cacheKey);
      if (raw) {
        const parsed = JSON.parse(raw) as CachedWorkspacePayload;
        if (
          parsed &&
          typeof parsed.cachedAt === 'number' &&
          Date.now() - parsed.cachedAt < ttlMs &&
          Array.isArray(parsed.members) &&
          parsed.attendance &&
          typeof parsed.attendance === 'object' &&
          parsed.targets &&
          typeof parsed.targets === 'object'
        ) {
          return { data: parsed, fromCache: true };
        }
      }
    } catch {
      // Ignore corrupt cache or storage errors
    }
  }

  const [wsSnap, mSnap, attSnap, attGrpSnap, tgtSnap] = await Promise.all([
    getDoc(doc(db, 'workspaces', workspaceId)),
    getDocs(query(collection(db, 'workspaces', workspaceId, 'members'), limit(450))),
    getDocs(query(collection(db, 'workspaces', workspaceId, 'attendance'), limit(160))),
    getDocs(query(collection(db, 'workspaces', workspaceId, 'attendanceGroups'), limit(500))),
    getDocs(query(collection(db, 'workspaces', workspaceId, 'targets'), limit(20))),
  ]);

  let meta: WorkspaceMeta | null = null;
  if (wsSnap.exists()) {
    const d = wsSnap.data();
    meta = {
      id: workspaceId,
      name: String(d.name || 'Hội Thánh Tân Phú'),
      ownerUid: String(d.ownerUid || ''),
      ownerEmail: String(d.ownerEmail || ''),
      leaderEmails: Array.isArray(d.leaderEmails) ? d.leaderEmails.map(String) : [],
    };
  }

  const members: Member[] = mSnap.docs.map((d) => {
    const v = d.data();
    const membershipStatus = sanitizeMembershipStatus(v.membershipStatus);
    const monthlyStatuses = sanitizeMonthlyStatuses(v.monthlyStatuses);
    const activeMonths = sanitizeActiveMonths(v.activeMonths);
    return {
      id: d.id,
      fullName: String(v.fullName || ''),
      group: String(v.group || 'Chưa phân tổ'),
      category: sanitizeCategory(String(v.category || 'Mới')),
      baptismDate: String(v.baptismDate || ''),
      phone: String(v.phone || ''),
      note: String(v.note || ''),
      isActive: v.isActive !== false,
      ...(typeof v.inStudentDorm === 'boolean' ? { inStudentDorm: v.inStudentDorm } : {}),
      ...(typeof v.isStarUnlisted === 'boolean' ? { isStarUnlisted: v.isStarUnlisted } : {}),
      ...(membershipStatus ? { membershipStatus } : {}),
      ...(monthlyStatuses !== undefined ? { monthlyStatuses } : {}),
      ...(activeMonths !== undefined ? { activeMonths } : {}),
      ...(typeof v.isBaptized === 'boolean' ? { isBaptized: v.isBaptized } : {}),
      ...(v.baptismYear !== undefined && v.baptismYear !== null && String(v.baptismYear).trim() !== ''
        ? { baptismYear: String(v.baptismYear).trim() }
        : {}),
    } as Member;
  });
  members.sort((a, b) => {
    const ma = a.id.match(/^tp_(\d+)$/);
    const mb = b.id.match(/^tp_(\d+)$/);
    if (ma && mb) return Number(ma[1]) - Number(mb[1]);
    if (ma) return -1;
    if (mb) return 1;
    return a.fullName.localeCompare(b.fullName, 'vi');
  });

  const memberGroupMap = new Map<string, string>();
  members.forEach((m) => memberGroupMap.set(m.id, m.group));

  const attendance: Record<string, AttendanceWeekDoc> = {};
  attSnap.docs.forEach((d) => {
    const v = d.data();
    const recs: Record<string, number> = {};
    if (v.records && typeof v.records === 'object') {
      Object.entries(v.records as Record<string, unknown>).forEach(([k, val]) => {
        if (typeof val === 'number' && val >= 0 && val <= 127) {
          recs[k] = Math.floor(val);
        }
      });
    }
    attendance[d.id] = {
      weekKey: String(v.weekKey || d.id),
      year: Number(v.year || 2026),
      month: Number(v.month || 1),
      records: recs,
    };
  });

  attGrpSnap.docs.forEach((d) => {
    const v = d.data();
    const weekKey = String(v.weekKey || '');
    if (!weekKey) return;
    const group = String(v.group || 'Chưa phân tổ');
    const recs: Record<string, number> = {};
    if (v.records && typeof v.records === 'object') {
      Object.entries(v.records as Record<string, unknown>).forEach(([k, val]) => {
        if (typeof val === 'number' && val > 0 && val <= 127) {
          recs[k] = Math.floor(val);
        }
      });
    }
    if (!attendance[weekKey]) {
      attendance[weekKey] = {
        weekKey,
        year: Number(v.year || 2026),
        month: Number(v.month || 1),
        records: {},
      };
    }
    const targetRecs = attendance[weekKey].records;
    Object.keys(targetRecs).forEach((mid) => {
      if (memberGroupMap.get(mid) === group) delete targetRecs[mid];
    });
    Object.entries(recs).forEach(([mid, mask]) => {
      if (memberGroupMap.size === 0 || memberGroupMap.get(mid) === group) {
        if (mask > 0 && mask <= 127) targetRecs[mid] = mask;
      }
    });
  });

  const targets: Record<number, TargetYearDoc> = {};
  tgtSnap.docs.forEach((d) => {
    const v = d.data();
    const yr = Number(v.year || d.id);
    const base = createEmptyTargets(yr);
    if (v.items && typeof v.items === 'object') {
      const raw = v.items as Record<string, { annual?: number; monthly?: number; weekly?: number }>;
      for (const m of METRICS) {
        if (raw[m.key]) {
          base.items[m.key] = {
            annual: Number(raw[m.key].annual) || 0,
            monthly: Number(raw[m.key].monthly) || 0,
            ...(raw[m.key].weekly !== undefined && raw[m.key].weekly !== null
              ? { weekly: Number(raw[m.key].weekly) || 0 }
              : {}),
          };
        }
      }
    }
    if (v.groupTargets && typeof v.groupTargets === 'object') {
      base.groupTargets = v.groupTargets as TargetYearDoc['groupTargets'];
    }
    targets[yr] = base;
  });

  const payload: CachedWorkspacePayload = {
    cachedAt: Date.now(),
    meta,
    members,
    attendance,
    targets,
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(cacheKey, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }

  return { data: payload, fromCache: false };
}

export async function saveMemberCloud(
  workspaceId: string,
  uid: string,
  member: Member,
  isNew: boolean
): Promise<void> {
  const safeId = sanitizeId(member.id);
  const ref = doc(db, 'workspaces', workspaceId, 'members', safeId);
  const path = `workspaces/${workspaceId}/members/${safeId}`;
  const cleanPayload = {
    fullName: clip(member.fullName, 100) || 'Chưa đặt tên',
    group: clip(member.group, 40) || 'Chưa phân tổ',
    category: sanitizeCategory(member.category),
    baptismDate: sanitizeBaptismDate(member.baptismDate),
    phone: clip(member.phone, 24),
    note: clip(member.note, 300),
    isActive: member.isActive !== false,
    ...(typeof member.inStudentDorm === 'boolean' ? { inStudentDorm: member.inStudentDorm } : {}),
    ...(member.membershipStatus ? { membershipStatus: member.membershipStatus } : {}),
    ...(member.monthlyStatuses && typeof member.monthlyStatuses === 'object'
      ? { monthlyStatuses: sanitizeMonthlyStatuses(member.monthlyStatuses) }
      : {}),
    ...(Array.isArray(member.activeMonths)
      ? {
          activeMonths: Array.from(
            new Set(member.activeMonths.filter((mk) => /^\d{4}-\d{2}$/.test(mk)))
          ).sort(),
        }
      : {}),
    updatedAt: serverTimestamp(),
    updatedBy: uid,
  };

  try {
    if (isNew) {
      await setDoc(ref, {
        ...cleanPayload,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, cleanPayload);
    }
    void markAccessEditedOncePerSession();
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteMembersCloud(workspaceId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const path = `workspaces/${workspaceId}/members`;
  try {
    const chunkSize = 400;
    for (let i = 0; i < ids.length; i += chunkSize) {
      const batch = writeBatch(db);
      ids.slice(i, i + chunkSize).forEach((id) => {
        batch.delete(doc(db, 'workspaces', workspaceId, 'members', sanitizeId(id)));
      });
      await batch.commit();
    }
    void markAccessEditedOncePerSession();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function reassignMembersGroupCloud(
  workspaceId: string,
  uid: string,
  ids: string[],
  nextGroup: string
): Promise<void> {
  if (ids.length === 0) return;
  const safeGroup = clip(nextGroup, 40) || 'Chưa phân tổ';
  const path = `workspaces/${workspaceId}/members`;
  try {
    const chunkSize = 400;
    for (let i = 0; i < ids.length; i += chunkSize) {
      const batch = writeBatch(db);
      ids.slice(i, i + chunkSize).forEach((id) => {
        batch.update(doc(db, 'workspaces', workspaceId, 'members', sanitizeId(id)), {
          group: safeGroup,
          updatedAt: serverTimestamp(),
          updatedBy: uid,
        });
      });
      await batch.commit();
    }
    void markAccessEditedOncePerSession();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveAttendanceWeekCloud(
  workspaceId: string,
  uid: string,
  weekDoc: AttendanceWeekDoc
): Promise<void> {
  const safeWeek = sanitizeId(weekDoc.weekKey);
  const path = `workspaces/${workspaceId}/attendance/${safeWeek}`;
  const cleanRecords: Record<string, number> = {};
  Object.entries(weekDoc.records)
    .slice(0, 500)
    .forEach(([k, v]) => {
      const m = Math.floor(Number(v) || 0);
      if (m > 0 && m <= 127) {
        cleanRecords[sanitizeId(k)] = m;
      }
    });

  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'attendance', safeWeek), {
      weekKey: safeWeek,
      year: Math.floor(weekDoc.year),
      month: Math.min(12, Math.max(1, Math.floor(weekDoc.month))),
      records: cleanRecords,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    void markAccessEditedOncePerSession();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveAttendanceGroupCloud(
  workspaceId: string,
  uid: string,
  groupDoc: AttendanceGroupDoc
): Promise<void> {
  const safeWeek = sanitizeId(groupDoc.weekKey);
  const safeGroup = clip(groupDoc.group, 40) || 'Chưa phân tổ';
  const docId = makeAttendanceGroupDocId(safeWeek, safeGroup);
  const path = `workspaces/${workspaceId}/attendanceGroups/${docId}`;
  const cleanRecords: Record<string, number> = {};
  Object.entries(groupDoc.records)
    .slice(0, 200)
    .forEach(([k, v]) => {
      const m = Math.floor(Number(v) || 0);
      if (m > 0 && m <= 127) {
        cleanRecords[sanitizeId(k)] = m;
      }
    });

  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'attendanceGroups', docId), {
      weekKey: safeWeek,
      year: Math.floor(groupDoc.year),
      month: Math.min(12, Math.max(1, Math.floor(groupDoc.month))),
      group: safeGroup,
      records: cleanRecords,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    void markAccessEditedOncePerSession();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveTargetsCloud(
  workspaceId: string,
  uid: string,
  targetDoc: TargetYearDoc
): Promise<void> {
  const yearKey = String(Math.floor(targetDoc.year));
  const path = `workspaces/${workspaceId}/targets/${yearKey}`;
  const cleanItems: Record<string, { annual: number; monthly: number; weekly?: number }> = {};
  for (const m of METRICS) {
    const pair = targetDoc.items[m.key] ?? { annual: 0, monthly: 0 };
    const cleanWeekly =
      pair.weekly !== undefined && pair.weekly !== null
        ? Math.max(0, Math.round((Number(pair.weekly) || 0) * 10) / 10)
        : undefined;
    cleanItems[m.key] = {
      annual: Math.max(0, Math.round((Number(pair.annual) || 0) * 10) / 10),
      monthly: Math.max(0, Math.round((Number(pair.monthly) || 0) * 10) / 10),
      ...(cleanWeekly !== undefined ? { weekly: cleanWeekly } : {}),
    };
  }

  let cleanGroupTargets: Record<string, Record<string, { annual: number; monthly: number; weekly?: number }>> | undefined;
  if (targetDoc.groupTargets && typeof targetDoc.groupTargets === 'object') {
    const out: Record<string, Record<string, { annual: number; monthly: number; weekly?: number }>> = {};
    for (const [grpName, grpMap] of Object.entries(targetDoc.groupTargets).slice(0, 50)) {
      const safeGrp = clip(grpName, 40);
      if (!safeGrp || !grpMap || typeof grpMap !== 'object') continue;
      const gItems: Record<string, { annual: number; monthly: number; weekly?: number }> = {};
      for (const m of METRICS) {
        const pair = grpMap[m.key];
        if (!pair) continue;
        const a = Math.max(0, Math.round(Number(pair.annual) || 0));
        const mo = Math.max(0, Math.round(Number(pair.monthly) || 0));
        const w =
          pair.weekly !== undefined && pair.weekly !== null
            ? Math.max(0, Math.round(Number(pair.weekly) || 0))
            : undefined;
        if (a > 0 || mo > 0 || (w !== undefined && w > 0)) {
          gItems[m.key] = {
            annual: a,
            monthly: mo,
            ...(w !== undefined ? { weekly: w } : {}),
          };
        }
      }
      if (Object.keys(gItems).length > 0) {
        out[safeGrp] = gItems;
      }
    }
    if (Object.keys(out).length > 0) {
      cleanGroupTargets = out;
    }
  }

  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'targets', yearKey), {
      year: Math.floor(targetDoc.year),
      items: cleanItems,
      ...(cleanGroupTargets ? { groupTargets: cleanGroupTargets } : {}),
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    void markAccessEditedOncePerSession();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveFollowUpCloud(
  workspaceId: string,
  uid: string,
  item: FollowUpItem,
  isNew: boolean
): Promise<void> {
  const safeId = sanitizeId(item.id);
  const path = `workspaces/${workspaceId}/followups/${safeId}`;
  const ref = doc(db, 'workspaces', workspaceId, 'followups', safeId);

  const payload = {
    memberId: clip(item.memberId, 128),
    memberName: clip(item.memberName, 100) || 'Chưa đặt tên',
    group: clip(item.group, 40) || 'Chưa phân tổ',
    category: clip(item.category, 40) || 'Mới',
    periodKey: clip(item.periodKey, 20) || '2026',
    absentCount: Math.max(0, Math.min(7, Math.floor(Number(item.absentCount) || 0))),
    absentMeetings: item.absentMeetings.slice(0, 7).map((m) => clip(m, 40)),
    method: clip(item.method, 300),
    assignee: clip(item.assignee, 100),
    note: clip(item.note, 300),
    status: item.status === 'done' ? 'done' : 'pending',
    source: item.source === 'manual' ? 'manual' : 'auto',
    updatedAt: serverTimestamp(),
    updatedBy: uid,
  };

  try {
    let existsOnServer = !isNew;
    try {
      const snap = await getDoc(ref);
      existsOnServer = snap.exists();
    } catch {
      // Fallback to caller hint if offline cache miss
    }

    if (!existsOnServer) {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    } else {
      const { source: _ignoredSource, ...updateFields } = payload;
      await updateDoc(ref, updateFields);
    }
    void markAccessEditedOncePerSession();
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteFollowUpCloud(workspaceId: string, id: string): Promise<void> {
  const safeId = sanitizeId(id);
  const path = `workspaces/${workspaceId}/followups/${safeId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', workspaceId, 'followups', safeId));
    void markAccessEditedOncePerSession();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function uploadLocalBundleToCloud(
  workspaceId: string,
  uid: string,
  members: Member[],
  attendance: Record<string, AttendanceWeekDoc>,
  targets: Record<number, TargetYearDoc>,
  followups: Record<string, FollowUpItem>,
  existingMemberIds: Set<string> = new Set(),
  existingFollowUpIds: Set<string> = new Set()
): Promise<void> {
  const ops: Array<{
    type: 'set' | 'update';
    ref: ReturnType<typeof doc>;
    data: Record<string, unknown>;
  }> = [];

  members.forEach((m) => {
    const safeId = sanitizeId(m.id);
    const ref = doc(db, 'workspaces', workspaceId, 'members', safeId);
    const baseData = {
      fullName: clip(m.fullName, 100) || 'Chưa đặt tên',
      group: clip(m.group, 40) || 'Chưa phân tổ',
      category: sanitizeCategory(m.category),
      baptismDate: sanitizeBaptismDate(m.baptismDate),
      phone: clip(m.phone, 24),
      note: clip(m.note, 300),
      isActive: m.isActive !== false,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    };
    if (existingMemberIds.has(safeId)) {
      ops.push({ type: 'update', ref, data: baseData });
    } else {
      ops.push({ type: 'set', ref, data: { ...baseData, createdAt: serverTimestamp() } });
    }
  });

  Object.values(attendance).forEach((w) => {
    const cleanRecords: Record<string, number> = {};
    Object.entries(w.records)
      .slice(0, 500)
      .forEach(([k, v]) => {
        const mask = Math.floor(Number(v) || 0);
        if (mask > 0 && mask <= 127) cleanRecords[sanitizeId(k)] = mask;
      });
    ops.push({
      type: 'set',
      ref: doc(db, 'workspaces', workspaceId, 'attendance', sanitizeId(w.weekKey)),
      data: {
        weekKey: sanitizeId(w.weekKey),
        year: Math.floor(w.year),
        month: Math.min(12, Math.max(1, Math.floor(w.month))),
        records: cleanRecords,
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      },
    });
  });

  Object.values(targets).forEach((t) => {
    const cleanItems: Record<string, { annual: number; monthly: number }> = {};
    for (const m of METRICS) {
      const pair = t.items[m.key] ?? { annual: 0, monthly: 0 };
      cleanItems[m.key] = {
        annual: Math.max(0, Number(pair.annual) || 0),
        monthly: Math.max(0, Number(pair.monthly) || 0),
      };
    }
    ops.push({
      type: 'set',
      ref: doc(db, 'workspaces', workspaceId, 'targets', String(Math.floor(t.year))),
      data: {
        year: Math.floor(t.year),
        items: cleanItems,
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      },
    });
  });

  Object.values(followups).forEach((f) => {
    const safeId = sanitizeId(f.id);
    const ref = doc(db, 'workspaces', workspaceId, 'followups', safeId);
    const updateData = {
      memberId: clip(f.memberId, 128),
      memberName: clip(f.memberName, 100) || 'Chưa đặt tên',
      group: clip(f.group, 40) || 'Chưa phân tổ',
      category: clip(f.category, 40) || 'Mới',
      periodKey: clip(f.periodKey, 20) || '2026',
      absentCount: Math.max(0, Math.min(7, Math.floor(Number(f.absentCount) || 0))),
      absentMeetings: f.absentMeetings.slice(0, 7).map((x) => clip(x, 40)),
      method: clip(f.method, 300),
      assignee: clip(f.assignee, 100),
      note: clip(f.note, 300),
      status: f.status === 'done' ? 'done' : 'pending',
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    };
    if (existingFollowUpIds.has(safeId)) {
      ops.push({ type: 'update', ref, data: updateData });
    } else {
      ops.push({
        type: 'set',
        ref,
        data: {
          ...updateData,
          source: f.source === 'manual' ? 'manual' : 'auto',
          createdAt: serverTimestamp(),
        },
      });
    }
  });

  const path = `workspaces/${workspaceId}`;
  try {
    const chunkSize = 400;
    for (let i = 0; i < ops.length; i += chunkSize) {
      const batch = writeBatch(db);
      ops.slice(i, i + chunkSize).forEach((op) => {
        if (op.type === 'update') {
          batch.update(op.ref, op.data);
        } else {
          batch.set(op.ref, op.data);
        }
      });
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export type ExcelImportMode = 'merge' | 'overwrite';

export interface BatchImportProgress {
  completedRows: number;
  totalRows: number;
  stage: string;
}

export interface BatchImportSummary {
  membersCreated: number;
  membersUpdated: number;
  attendanceWeeksSaved: number;
  attendanceRowsSaved: number;
  targetYearsSaved: number;
  targetRowsSaved: number;
  deletedDocs: number;
}

/**
 * Clears baptism fields (baptismDate -> '', removes legacy baptismYear / isBaptized)
 * for every member NOT in `keepMemberIds`, preserving all member profiles and attendance history.
 */
export async function clearOldBaptismFieldsCloud(params: {
  workspaceId: string;
  uid: string;
  keepMemberIds: string[];
  onProgress?: (stage: string) => void;
}): Promise<number> {
  const { workspaceId, uid, keepMemberIds, onProgress } = params;
  const keepSet = new Set(keepMemberIds.map((id) => sanitizeId(id)));
  const pathBase = `workspaces/${workspaceId}/members`;
  const CHUNK_SIZE = 400;

  try {
    onProgress?.('Đang kiểm tra các bản ghi Báp-têm cũ...');
    const snap = await getDocs(query(collection(db, 'workspaces', workspaceId, 'members'), limit(1000)));
    const toClear = snap.docs.filter((d) => {
      if (keepSet.has(d.id)) return false;
      const v = d.data();
      const hasDate = typeof v.baptismDate === 'string' && v.baptismDate.trim() !== '';
      const hasYear = v.baptismYear !== undefined && v.baptismYear !== null && String(v.baptismYear).trim() !== '';
      const hasFlag = v.isBaptized === true;
      return hasDate || hasYear || hasFlag;
    });

    if (toClear.length === 0) return 0;

    for (let i = 0; i < toClear.length; i += CHUNK_SIZE) {
      const chunk = toClear.slice(i, i + CHUNK_SIZE);
      onProgress?.(`Đang dọn BT cũ (${Math.min(i + chunk.length, toClear.length)}/${toClear.length})...`);
      const batch = writeBatch(db);
      chunk.forEach((d) => {
        batch.update(doc(db, 'workspaces', workspaceId, 'members', d.id), {
          baptismDate: '',
          baptismYear: deleteField(),
          isBaptized: deleteField(),
          updatedAt: serverTimestamp(),
          updatedBy: uid,
        });
      });
      await batch.commit();
    }

    void markAccessEditedOncePerSession();
    return toClear.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, pathBase);
  }
}

export async function batchImportToCloud(params: {
  workspaceId: string;
  uid: string;
  mode: ExcelImportMode;
  members: Array<{
    id: string;
    fullName: string;
    group: string;
    category: MemberCategory;
    baptismDate: string;
    phone: string;
    note: string;
    isActive: boolean;
    inStudentDorm?: boolean;
    isStarUnlisted?: boolean;
    membershipStatus?: Member['membershipStatus'];
  }>;
  attendanceWeeks: AttendanceWeekDoc[];
  attendanceRowCount: number;
  targetYears: TargetYearDoc[];
  targetRowCount: number;
  existingAttendance: Record<string, AttendanceWeekDoc>;
  existingTargets: Record<number, TargetYearDoc>;
  clearUnmatchedBaptism?: boolean;
  onProgress?: (p: BatchImportProgress) => void;
}): Promise<BatchImportSummary> {
  const {
    workspaceId,
    uid,
    mode,
    members,
    attendanceWeeks,
    attendanceRowCount,
    targetYears,
    targetRowCount,
    existingAttendance,
    existingTargets,
    onProgress,
  } = params;

  const CHUNK_SIZE = 400;
  const totalRows = members.length + attendanceRowCount + targetRowCount;
  let completedRows = 0;
  let deletedDocs = 0;
  let membersCreated = 0;
  let membersUpdated = 0;

  const report = (stage: string) => {
    onProgress?.({ completedRows: Math.min(completedRows, totalRows), totalRows, stage });
  };

  const pathBase = `workspaces/${workspaceId}`;

  // Step 1: Fetch current server member IDs so we never confuse create vs update (createdAt immutability)
  let serverMemberIds = new Set<string>();
  let serverAttendanceIds: string[] = [];
  let serverAttendanceGroupIds: string[] = [];
  let serverTargetIds: string[] = [];

  try {
    report('Đang kiểm tra dữ liệu hiện có trên Firebase...');
    if (members.length > 0) {
      const mSnap = await getDocs(
        query(collection(db, 'workspaces', workspaceId, 'members'), limit(1000))
      );
      serverMemberIds = new Set(mSnap.docs.map((d) => d.id));
    }
    if (attendanceWeeks.length > 0) {
      const agSnap = await getDocs(
        query(collection(db, 'workspaces', workspaceId, 'attendanceGroups'), limit(1000))
      );
      if (mode === 'overwrite') {
        serverAttendanceGroupIds = agSnap.docs.map((d) => d.id);
      } else {
        const importedWeekSet = new Set(attendanceWeeks.map((w) => sanitizeId(w.weekKey)));
        serverAttendanceGroupIds = agSnap.docs
          .filter((d) => importedWeekSet.has(String(d.data().weekKey || '')))
          .map((d) => d.id);
      }
    }
    if (mode === 'overwrite' && attendanceWeeks.length > 0) {
      const aSnap = await getDocs(
        query(collection(db, 'workspaces', workspaceId, 'attendance'), limit(500))
      );
      serverAttendanceIds = aSnap.docs.map((d) => d.id);
    }
    if (mode === 'overwrite' && targetYears.length > 0) {
      const tSnap = await getDocs(
        query(collection(db, 'workspaces', workspaceId, 'targets'), limit(100))
      );
      serverTargetIds = tSnap.docs.map((d) => d.id);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, pathBase);
  }

  // Step 2: Delete old docs in overwrite mode (and stale attendanceGroups for imported weeks in merge mode)
  {
    const deleteRefs: ReturnType<typeof doc>[] = [];
    if (mode === 'overwrite' && members.length > 0) {
      serverMemberIds.forEach((id) => {
        deleteRefs.push(doc(db, 'workspaces', workspaceId, 'members', id));
      });
    }
    if (mode === 'overwrite' && attendanceWeeks.length > 0) {
      serverAttendanceIds.forEach((id) => {
        deleteRefs.push(doc(db, 'workspaces', workspaceId, 'attendance', id));
      });
    }
    if (attendanceWeeks.length > 0 && serverAttendanceGroupIds.length > 0) {
      serverAttendanceGroupIds.forEach((id) => {
        deleteRefs.push(doc(db, 'workspaces', workspaceId, 'attendanceGroups', id));
      });
    }
    if (mode === 'overwrite' && targetYears.length > 0) {
      serverTargetIds.forEach((id) => {
        deleteRefs.push(doc(db, 'workspaces', workspaceId, 'targets', id));
      });
    }

    if (deleteRefs.length > 0) {
      try {
        for (let i = 0; i < deleteRefs.length; i += CHUNK_SIZE) {
          const chunk = deleteRefs.slice(i, i + CHUNK_SIZE);
          report(`Đang dọn dữ liệu cũ (${Math.min(i + chunk.length, deleteRefs.length)}/${deleteRefs.length})...`);
          const batch = writeBatch(db);
          chunk.forEach((ref) => batch.delete(ref));
          await batch.commit();
          deletedDocs += chunk.length;
        }
        if (mode === 'overwrite' && members.length > 0) {
          serverMemberIds.clear();
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, pathBase);
      }
    }
  }

  // Step 3: Build write operations with row weights so progress bar reflects rows accurately
  interface QueuedOp {
    type: 'set' | 'update';
    ref: ReturnType<typeof doc>;
    data: Record<string, unknown>;
    rowWeight: number;
  }

  const ops: QueuedOp[] = [];

  // 3a. Members
  for (const m of members) {
    const safeId = sanitizeId(m.id);
    const ref = doc(db, 'workspaces', workspaceId, 'members', safeId);
    const baseData = {
      fullName: clip(m.fullName, 100) || 'Chưa đặt tên',
      group: clip(m.group, 40) || 'Chưa phân tổ',
      category: sanitizeCategory(m.category),
      baptismDate: sanitizeBaptismDate(m.baptismDate),
      phone: clip(m.phone, 24),
      note: clip(m.note, 300),
      isActive: m.isActive !== false,
      ...(typeof m.inStudentDorm === 'boolean' ? { inStudentDorm: m.inStudentDorm } : {}),
      ...(typeof m.isStarUnlisted === 'boolean' ? { isStarUnlisted: m.isStarUnlisted } : {}),
      ...(m.membershipStatus ? { membershipStatus: m.membershipStatus } : {}),
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    };

    if (mode === 'merge' && serverMemberIds.has(safeId)) {
      ops.push({ type: 'update', ref, data: baseData, rowWeight: 1 });
      membersUpdated += 1;
    } else {
      ops.push({
        type: 'set',
        ref,
        data: { ...baseData, createdAt: serverTimestamp() },
        rowWeight: 1,
      });
      membersCreated += 1;
    }
  }

  // 3b. Attendance weeks
  for (const w of attendanceWeeks) {
    const safeWeek = sanitizeId(w.weekKey);
    const ref = doc(db, 'workspaces', workspaceId, 'attendance', safeWeek);
    const baseRecords: Record<string, number> =
      mode === 'merge' && existingAttendance[safeWeek]
        ? { ...existingAttendance[safeWeek].records }
        : {};

    let importedEntriesInWeek = 0;
    Object.entries(w.records).forEach(([memberId, mask]) => {
      importedEntriesInWeek += 1;
      const safeMemberId = sanitizeId(memberId);
      const cleanMask = Math.floor(Number(mask) || 0);
      if (cleanMask > 0 && cleanMask <= 127) {
        baseRecords[safeMemberId] = cleanMask;
      } else {
        delete baseRecords[safeMemberId];
      }
    });

    // Enforce rules map size limit <= 500
    const cleanRecords: Record<string, number> = {};
    Object.entries(baseRecords)
      .slice(0, 500)
      .forEach(([k, v]) => {
        const cleanMask = Math.floor(Number(v) || 0);
        if (cleanMask > 0 && cleanMask <= 127) {
          cleanRecords[sanitizeId(k)] = cleanMask;
        }
      });

    ops.push({
      type: 'set',
      ref,
      data: {
        weekKey: safeWeek,
        year: Math.floor(w.year),
        month: Math.min(12, Math.max(1, Math.floor(w.month))),
        records: cleanRecords,
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      },
      rowWeight: Math.max(1, importedEntriesInWeek),
    });
  }

  // 3c. Targets
  for (const t of targetYears) {
    const yearInt = Math.floor(t.year);
    const yearKey = String(yearInt);
    const ref = doc(db, 'workspaces', workspaceId, 'targets', yearKey);
    const existingDoc = mode === 'merge' ? existingTargets[yearInt] : undefined;
    const cleanItems: Record<string, { annual: number; monthly: number }> = {};

    let rowsInYear = 0;
    for (const metric of METRICS) {
      const importedPair = t.items[metric.key];
      const existingPair = existingDoc?.items[metric.key];
      const hasImportedVal =
        importedPair && (importedPair.annual > 0 || importedPair.monthly > 0);
      if (hasImportedVal) rowsInYear += 1;
      const chosen =
        mode === 'merge' && !hasImportedVal && existingPair
          ? existingPair
          : importedPair ?? { annual: 0, monthly: 0 };
      cleanItems[metric.key] = {
        annual: Math.max(0, Math.round((Number(chosen.annual) || 0) * 10) / 10),
        monthly: Math.max(0, Math.round((Number(chosen.monthly) || 0) * 10) / 10),
      };
    }

    ops.push({
      type: 'set',
      ref,
      data: {
        year: yearInt,
        items: cleanItems,
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      },
      rowWeight: Math.max(1, rowsInYear),
    });
  }

  // Step 4: Commit WriteBatches in chunks of <= 400 docs
  try {
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const chunk = ops.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      let chunkRows = 0;
      chunk.forEach((op) => {
        chunkRows += op.rowWeight;
        if (op.type === 'update') {
          batch.update(op.ref, op.data);
        } else {
          batch.set(op.ref, op.data);
        }
      });

      report(`Đang nhập ${Math.min(completedRows + chunkRows, totalRows)}/${totalRows} dòng...`);
      await batch.commit();
      completedRows = Math.min(totalRows, completedRows + chunkRows);
      report(`Đang nhập ${completedRows}/${totalRows} dòng...`);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, pathBase);
  }

  if (params.clearUnmatchedBaptism) {
    const keepIds = members
      .filter((m) => sanitizeBaptismDate(m.baptismDate) !== '')
      .map((m) => m.id);
    await clearOldBaptismFieldsCloud({
      workspaceId,
      uid,
      keepMemberIds: keepIds,
      onProgress: (stage) => report(stage),
    });
  }

  completedRows = totalRows;
  report(`Đã hoàn tất ${totalRows}/${totalRows} dòng.`);

  return {
    membersCreated,
    membersUpdated,
    attendanceWeeksSaved: attendanceWeeks.length,
    attendanceRowsSaved: attendanceRowCount,
    targetYearsSaved: targetYears.length,
    targetRowsSaved: targetRowCount,
    deletedDocs,
  };
}

export async function seedDefaultTanPhuToCloud(params: {
  workspaceId: string;
  uid: string;
  members: Member[];
  attendance: Record<string, AttendanceWeekDoc>;
  targets: Record<number, TargetYearDoc>;
}): Promise<{ membersCount: number; weeksCount: number; removedOldMembers: number }> {
  const { workspaceId, uid, members, attendance, targets } = params;
  const CHUNK_SIZE = 400;
  const pathBase = `workspaces/${workspaceId}`;

  const canonicalIds = new Set(members.map((m) => sanitizeId(m.id)));
  let serverMemberIds = new Set<string>();
  let serverTargetIds = new Set<string>();
  let serverAttendanceGroupIds: string[] = [];

  try {
    const [mSnap, tSnap, agSnap] = await Promise.all([
      getDocs(query(collection(db, 'workspaces', workspaceId, 'members'), limit(1000))),
      getDocs(query(collection(db, 'workspaces', workspaceId, 'targets'), limit(50))),
      getDocs(query(collection(db, 'workspaces', workspaceId, 'attendanceGroups'), limit(1000))),
    ]);
    serverMemberIds = new Set(mSnap.docs.map((d) => d.id));
    serverTargetIds = new Set(tSnap.docs.map((d) => d.id));
    serverAttendanceGroupIds = agSnap.docs.map((d) => d.id);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, pathBase);
  }

  // 1. Remove non-canonical old demo members and stale per-group attendance overrides
  const toDelete = Array.from(serverMemberIds).filter((id) => !canonicalIds.has(id));
  const deleteRefs: ReturnType<typeof doc>[] = [
    ...toDelete.map((id) => doc(db, 'workspaces', workspaceId, 'members', id)),
    ...serverAttendanceGroupIds.map((id) => doc(db, 'workspaces', workspaceId, 'attendanceGroups', id)),
  ];
  if (deleteRefs.length > 0) {
    try {
      for (let i = 0; i < deleteRefs.length; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        deleteRefs.slice(i, i + CHUNK_SIZE).forEach((ref) => batch.delete(ref));
        await batch.commit();
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, pathBase);
    }
  }

  // 2. Write 112 canonical members + 3 Dec 2026 attendance weeks + missing targets in chunks <= 400
  const ops: Array<{
    type: 'set' | 'update';
    ref: ReturnType<typeof doc>;
    data: Record<string, unknown>;
  }> = [];

  for (const m of members) {
    const safeId = sanitizeId(m.id);
    const ref = doc(db, 'workspaces', workspaceId, 'members', safeId);
    const baseData = {
      fullName: clip(m.fullName, 100) || 'Chưa đặt tên',
      group: clip(m.group, 40) || 'Chưa phân tổ',
      category: sanitizeCategory(m.category),
      baptismDate: sanitizeBaptismDate(m.baptismDate),
      phone: clip(m.phone, 24),
      note: clip(m.note, 300),
      isActive: m.isActive !== false,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    };
    if (serverMemberIds.has(safeId)) {
      ops.push({ type: 'update', ref, data: baseData });
    } else {
      ops.push({ type: 'set', ref, data: { ...baseData, createdAt: serverTimestamp() } });
    }
  }

  const weekDocs = Object.values(attendance);
  for (const w of weekDocs) {
    const safeWeek = sanitizeId(w.weekKey);
    const cleanRecords: Record<string, number> = {};
    Object.entries(w.records)
      .slice(0, 500)
      .forEach(([k, v]) => {
        const mask = Math.floor(Number(v) || 0);
        if (mask > 0 && mask <= 127) cleanRecords[sanitizeId(k)] = mask;
      });
    ops.push({
      type: 'set',
      ref: doc(db, 'workspaces', workspaceId, 'attendance', safeWeek),
      data: {
        weekKey: safeWeek,
        year: Math.floor(w.year),
        month: Math.min(12, Math.max(1, Math.floor(w.month))),
        records: cleanRecords,
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      },
    });
  }

  for (const t of Object.values(targets)) {
    const yearKey = String(Math.floor(t.year));
    if (serverTargetIds.has(yearKey)) continue;
    const cleanItems: Record<string, { annual: number; monthly: number }> = {};
    for (const metric of METRICS) {
      const pair = t.items[metric.key] ?? { annual: 0, monthly: 0 };
      cleanItems[metric.key] = {
        annual: Math.max(0, Math.round((Number(pair.annual) || 0) * 10) / 10),
        monthly: Math.max(0, Math.round((Number(pair.monthly) || 0) * 10) / 10),
      };
    }
    ops.push({
      type: 'set',
      ref: doc(db, 'workspaces', workspaceId, 'targets', yearKey),
      data: {
        year: Math.floor(t.year),
        items: cleanItems,
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      },
    });
  }

  try {
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      ops.slice(i, i + CHUNK_SIZE).forEach((op) => {
        if (op.type === 'update') {
          batch.update(op.ref, op.data);
        } else {
          batch.set(op.ref, op.data);
        }
      });
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, pathBase);
  }

  return {
    membersCount: members.length,
    weeksCount: weekDocs.length,
    removedOldMembers: toDelete.length,
  };
}

export const DEFAULT_VIEWER_PASSWORD = '115';

const APP_CONFIG_COLLECTION = 'settings';
const APP_CONFIG_DOC_ID = 'appConfig';

export interface AppConfigState {
  viewerPasswords: Record<WorkspaceId, string>;
  workspaceNames: Record<WorkspaceId, string>;
}

export function getDefaultAppConfig(): AppConfigState {
  return {
    viewerPasswords: { ...DEFAULT_WORKSPACE_PASSWORDS },
    workspaceNames: { ...DEFAULT_WORKSPACE_NAMES },
  };
}

export function subscribeAppConfig(
  onConfig: (config: AppConfigState) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `${APP_CONFIG_COLLECTION}/${APP_CONFIG_DOC_ID}`;
  return onSnapshot(
    doc(db, APP_CONFIG_COLLECTION, APP_CONFIG_DOC_ID),
    (snap) => {
      const defaults = getDefaultAppConfig();
      if (!snap.exists()) {
        onConfig(defaults);
        return;
      }
      const d = snap.data();
      const legacyPwd = typeof d.viewerPassword === 'string' ? d.viewerPassword.trim() : '';
      const rawPwds = d.viewerPasswords && typeof d.viewerPasswords === 'object'
        ? (d.viewerPasswords as Record<string, unknown>)
        : {};
      const rawNames = d.workspaceNames && typeof d.workspaceNames === 'object'
        ? (d.workspaceNames as Record<string, unknown>)
        : {};

      const viewerPasswords: Record<WorkspaceId, string> = { ...defaults.viewerPasswords };
      const workspaceNames: Record<WorkspaceId, string> = { ...defaults.workspaceNames };

      if (legacyPwd) {
        viewerPasswords['tan-phu'] = legacyPwd;
      }

      VALID_WORKSPACE_IDS.forEach((wsId) => {
        const p = typeof rawPwds[wsId] === 'string' ? (rawPwds[wsId] as string).trim() : '';
        if (p) viewerPasswords[wsId] = p;
        const n = typeof rawNames[wsId] === 'string' ? (rawNames[wsId] as string).trim() : '';
        if (n) workspaceNames[wsId] = clip(n, 80);
      });

      onConfig({ viewerPasswords, workspaceNames });
    },
    (err) => {
      if (onError) onError(err);
      try {
        handleFirestoreError(err, OperationType.GET, path);
      } catch {
        // Already logged
      }
    }
  );
}

export async function saveWorkspacePasswordCloud(
  adminUid: string,
  workspaceId: WorkspaceId,
  nextPasswordRaw: string
): Promise<string> {
  const nextPassword = nextPasswordRaw.trim().slice(0, 64);
  if (!nextPassword) {
    throw new Error('Mật khẩu không được để trống.');
  }
  const ref = doc(db, APP_CONFIG_COLLECTION, APP_CONFIG_DOC_ID);
  const path = `${APP_CONFIG_COLLECTION}/${APP_CONFIG_DOC_ID}`;
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const defaults = getDefaultAppConfig();
      const nextMap = { ...defaults.viewerPasswords, [workspaceId]: nextPassword };
      await setDoc(ref, {
        viewerPassword: nextMap['tan-phu'],
        viewerPasswords: nextMap,
        workspaceNames: defaults.workspaceNames,
        updatedAt: serverTimestamp(),
        updatedBy: adminUid,
      });
    } else {
      const existingData = snap.data();
      const currentMap =
        existingData.viewerPasswords && typeof existingData.viewerPasswords === 'object'
          ? { ...DEFAULT_WORKSPACE_PASSWORDS, ...(existingData.viewerPasswords as Record<string, string>) }
          : { ...DEFAULT_WORKSPACE_PASSWORDS };
      currentMap[workspaceId] = nextPassword;
      const patch: Record<string, unknown> = {
        viewerPasswords: currentMap,
        updatedAt: serverTimestamp(),
        updatedBy: adminUid,
      };
      if (workspaceId === 'tan-phu') {
        patch.viewerPassword = nextPassword;
      }
      await updateDoc(ref, patch);
    }
    return nextPassword;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveWorkspaceNameCloud(
  adminUid: string,
  workspaceId: WorkspaceId,
  nextNameRaw: string
): Promise<string> {
  const nextName = clip(nextNameRaw, 80);
  if (!nextName) {
    throw new Error('Tên phòng nhóm không được để trống.');
  }
  const ref = doc(db, APP_CONFIG_COLLECTION, APP_CONFIG_DOC_ID);
  const path = `${APP_CONFIG_COLLECTION}/${APP_CONFIG_DOC_ID}`;
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const defaults = getDefaultAppConfig();
      const nextNames = { ...defaults.workspaceNames, [workspaceId]: nextName };
      await setDoc(ref, {
        viewerPassword: defaults.viewerPasswords['tan-phu'],
        viewerPasswords: defaults.viewerPasswords,
        workspaceNames: nextNames,
        updatedAt: serverTimestamp(),
        updatedBy: adminUid,
      });
    } else {
      const existingData = snap.data();
      const currentNames =
        existingData.workspaceNames && typeof existingData.workspaceNames === 'object'
          ? { ...DEFAULT_WORKSPACE_NAMES, ...(existingData.workspaceNames as Record<string, string>) }
          : { ...DEFAULT_WORKSPACE_NAMES };
      currentNames[workspaceId] = nextName;
      await updateDoc(ref, {
        workspaceNames: currentNames,
        updatedAt: serverTimestamp(),
        updatedBy: adminUid,
      });
    }

    // Also keep workspaces/{workspaceId}.name in sync if the doc exists
    const wsRef = doc(db, 'workspaces', workspaceId);
    const wsSnap = await getDoc(wsRef);
    if (wsSnap.exists()) {
      await updateDoc(wsRef, {
        name: nextName,
        updatedAt: serverTimestamp(),
      });
    }

    return nextName;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeViewerPassword(
  onPassword: (password: string) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return subscribeAppConfig(
    (cfg) => onPassword(cfg.viewerPasswords['tan-phu'] || DEFAULT_VIEWER_PASSWORD),
    onError
  );
}

export async function saveViewerPasswordCloud(
  adminUid: string,
  nextPasswordRaw: string
): Promise<string> {
  return saveWorkspacePasswordCloud(adminUid, 'tan-phu', nextPasswordRaw);
}

export interface RestoreBackupSummary {
  membersRestored: number;
  attendanceWeeksRestored: number;
  targetsYearsRestored: number;
  followupsRestored: number;
  deletedDocs: number;
}

/**
 * Overwrites workspace data on Firestore with the contents of a backup snapshot.
 * Also clears stale `attendanceGroups` overrides so restored `attendance` docs take effect.
 */
export async function restoreBackupToCloud(params: {
  workspaceId: string;
  uid: string;
  members: Member[];
  attendance: Record<string, AttendanceWeekDoc>;
  targets: Record<number, TargetYearDoc>;
  followups: Record<string, FollowUpItem>;
  onProgress?: (stage: string) => void;
}): Promise<RestoreBackupSummary> {
  const { workspaceId, uid, members, attendance, targets, followups, onProgress } = params;
  const CHUNK_SIZE = 400;
  const pathBase = `workspaces/${workspaceId}`;

  onProgress?.('Đang kiểm tra dữ liệu hiện tại trên Firestore...');
  let deleteRefs: ReturnType<typeof doc>[] = [];
  try {
    const [mSnap, aSnap, agSnap, tSnap, fSnap] = await Promise.all([
      getDocs(query(collection(db, 'workspaces', workspaceId, 'members'), limit(1000))),
      getDocs(query(collection(db, 'workspaces', workspaceId, 'attendance'), limit(500))),
      getDocs(query(collection(db, 'workspaces', workspaceId, 'attendanceGroups'), limit(1000))),
      getDocs(query(collection(db, 'workspaces', workspaceId, 'targets'), limit(100))),
      getDocs(query(collection(db, 'workspaces', workspaceId, 'followups'), limit(1000))),
    ]);
    deleteRefs = [
      ...mSnap.docs.map((d) => doc(db, 'workspaces', workspaceId, 'members', d.id)),
      ...aSnap.docs.map((d) => doc(db, 'workspaces', workspaceId, 'attendance', d.id)),
      ...agSnap.docs.map((d) => doc(db, 'workspaces', workspaceId, 'attendanceGroups', d.id)),
      ...tSnap.docs.map((d) => doc(db, 'workspaces', workspaceId, 'targets', d.id)),
      ...fSnap.docs.map((d) => doc(db, 'workspaces', workspaceId, 'followups', d.id)),
    ];
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, pathBase);
  }

  let deletedDocs = 0;
  if (deleteRefs.length > 0) {
    try {
      for (let i = 0; i < deleteRefs.length; i += CHUNK_SIZE) {
        const chunk = deleteRefs.slice(i, i + CHUNK_SIZE);
        onProgress?.(
          `Đang dọn dữ liệu cũ (${Math.min(i + chunk.length, deleteRefs.length)}/${deleteRefs.length})...`
        );
        const batch = writeBatch(db);
        chunk.forEach((ref) => batch.delete(ref));
        await batch.commit();
        deletedDocs += chunk.length;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, pathBase);
    }
  }

  const ops: Array<{
    ref: ReturnType<typeof doc>;
    data: Record<string, unknown>;
  }> = [];

  for (const m of members) {
    const safeId = sanitizeId(m.id);
    ops.push({
      ref: doc(db, 'workspaces', workspaceId, 'members', safeId),
      data: {
        fullName: clip(m.fullName, 100) || 'Chưa đặt tên',
        group: clip(m.group, 40) || 'Chưa phân tổ',
        category: sanitizeCategory(m.category),
        baptismDate: sanitizeBaptismDate(m.baptismDate),
        phone: clip(m.phone, 24),
        note: clip(m.note, 300),
        isActive: m.isActive !== false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      },
    });
  }

  const weekDocs = Object.values(attendance || {});
  for (const w of weekDocs) {
    const safeWeek = sanitizeId(w.weekKey);
    const cleanRecords: Record<string, number> = {};
    Object.entries(w.records || {})
      .slice(0, 500)
      .forEach(([k, v]) => {
        const mask = Math.floor(Number(v) || 0);
        if (mask > 0 && mask <= 127) cleanRecords[sanitizeId(k)] = mask;
      });
    ops.push({
      ref: doc(db, 'workspaces', workspaceId, 'attendance', safeWeek),
      data: {
        weekKey: safeWeek,
        year: Math.floor(Number(w.year) || 2026),
        month: Math.min(12, Math.max(1, Math.floor(Number(w.month) || 1))),
        records: cleanRecords,
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      },
    });
  }

  const targetDocs = Object.values(targets || {});
  for (const t of targetDocs) {
    const yearInt = Math.floor(Number(t.year) || 2026);
    const cleanItems: Record<string, { annual: number; monthly: number }> = {};
    for (const metric of METRICS) {
      const pair = t.items?.[metric.key] ?? { annual: 0, monthly: 0 };
      cleanItems[metric.key] = {
        annual: Math.max(0, Math.round((Number(pair.annual) || 0) * 10) / 10),
        monthly: Math.max(0, Math.round((Number(pair.monthly) || 0) * 10) / 10),
      };
    }
    ops.push({
      ref: doc(db, 'workspaces', workspaceId, 'targets', String(yearInt)),
      data: {
        year: yearInt,
        items: cleanItems,
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      },
    });
  }

  const followUpDocs = Object.values(followups || {});
  for (const f of followUpDocs) {
    const safeId = sanitizeId(f.id);
    ops.push({
      ref: doc(db, 'workspaces', workspaceId, 'followups', safeId),
      data: {
        memberId: clip(f.memberId, 128),
        memberName: clip(f.memberName, 100) || 'Chưa đặt tên',
        group: clip(f.group, 40) || 'Chưa phân tổ',
        category: clip(f.category, 40) || 'Mới',
        periodKey: clip(f.periodKey, 20) || '2026',
        absentCount: Math.max(0, Math.min(7, Math.floor(Number(f.absentCount) || 0))),
        absentMeetings: (Array.isArray(f.absentMeetings) ? f.absentMeetings : [])
          .slice(0, 7)
          .map((x) => clip(String(x), 40)),
        method: clip(f.method, 300),
        assignee: clip(f.assignee, 100),
        note: clip(f.note, 300),
        status: f.status === 'done' ? 'done' : 'pending',
        source: f.source === 'manual' ? 'manual' : 'auto',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      },
    });
  }

  try {
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const chunk = ops.slice(i, i + CHUNK_SIZE);
      onProgress?.(
        `Đang ghi dữ liệu khôi phục (${Math.min(i + chunk.length, ops.length)}/${ops.length})...`
      );
      const batch = writeBatch(db);
      chunk.forEach((op) => batch.set(op.ref, op.data));
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, pathBase);
  }

  onProgress?.('Đã khôi phục hoàn tất!');

  return {
    membersRestored: members.length,
    attendanceWeeksRestored: weekDocs.length,
    targetsYearsRestored: targetDocs.length,
    followupsRestored: followUpDocs.length,
    deletedDocs,
  };
}

export interface WorkspaceReportSnapshot {
  workspaceId: WorkspaceId;
  workspaceName: string;
  members: Member[];
  attendance: Record<string, AttendanceWeekDoc>;
  targets: Record<number, TargetYearDoc>;
}

/**
 * On-demand read-only fetch of a single workspace for the West Region combined report.
 * Merges legacy `attendance` and authoritative per-group `attendanceGroups` docs.
 */
export async function fetchWorkspaceReportSnapshot(
  workspaceId: WorkspaceId,
  workspaceName: string
): Promise<WorkspaceReportSnapshot> {
  const pathBase = `workspaces/${workspaceId}`;
  try {
    const [mSnap, aSnap, agSnap, tSnap] = await Promise.all([
      getDocs(query(collection(db, 'workspaces', workspaceId, 'members'), limit(450))),
      getDocs(query(collection(db, 'workspaces', workspaceId, 'attendance'), limit(160))),
      getDocs(query(collection(db, 'workspaces', workspaceId, 'attendanceGroups'), limit(500))),
      getDocs(query(collection(db, 'workspaces', workspaceId, 'targets'), limit(20))),
    ]);

    const members: Member[] = mSnap.docs.map((d) => {
      const v = d.data();
      const membershipStatus = sanitizeMembershipStatus(v.membershipStatus);
      const monthlyStatuses = sanitizeMonthlyStatuses(v.monthlyStatuses);
      const activeMonths = sanitizeActiveMonths(v.activeMonths);
      return {
        id: d.id,
        fullName: String(v.fullName || ''),
        group: String(v.group || 'Chưa phân tổ'),
        category: sanitizeCategory(String(v.category || 'Mới')),
        baptismDate: String(v.baptismDate || ''),
        phone: String(v.phone || ''),
        note: String(v.note || ''),
        isActive: v.isActive !== false,
        ...(typeof v.inStudentDorm === 'boolean' ? { inStudentDorm: v.inStudentDorm } : {}),
        ...(membershipStatus ? { membershipStatus } : {}),
        ...(monthlyStatuses !== undefined ? { monthlyStatuses } : {}),
        ...(activeMonths !== undefined ? { activeMonths } : {}),
      };
    });

    const memberGroupMap = new Map<string, string>();
    members.forEach((m) => memberGroupMap.set(m.id, m.group));

    const merged: Record<string, AttendanceWeekDoc> = {};
    aSnap.docs.forEach((d) => {
      const v = d.data();
      const recs: Record<string, number> = {};
      if (v.records && typeof v.records === 'object') {
        Object.entries(v.records as Record<string, unknown>).forEach(([k, val]) => {
          if (typeof val === 'number' && val > 0 && val <= 127) {
            recs[k] = Math.floor(val);
          }
        });
      }
      merged[d.id] = {
        weekKey: String(v.weekKey || d.id),
        year: Number(v.year || 2026),
        month: Number(v.month || 1),
        records: recs,
      };
    });

    agSnap.docs.forEach((d) => {
      const v = d.data();
      const wk = String(v.weekKey || '');
      if (!wk) return;
      const grp = String(v.group || 'Chưa phân tổ');
      if (!merged[wk]) {
        merged[wk] = {
          weekKey: wk,
          year: Number(v.year || 2026),
          month: Number(v.month || 1),
          records: {},
        };
      }
      const targetRecs = merged[wk].records;
      Object.keys(targetRecs).forEach((mid) => {
        if (memberGroupMap.get(mid) === grp) {
          delete targetRecs[mid];
        }
      });
      if (v.records && typeof v.records === 'object') {
        Object.entries(v.records as Record<string, unknown>).forEach(([mid, val]) => {
          if (
            typeof val === 'number' &&
            val > 0 &&
            val <= 127 &&
            (memberGroupMap.size === 0 || memberGroupMap.get(mid) === grp)
          ) {
            targetRecs[mid] = Math.floor(val);
          }
        });
      }
    });

    const targets: Record<number, TargetYearDoc> = {};
    tSnap.docs.forEach((d) => {
      const v = d.data();
      const yr = Number(v.year || d.id);
      const base = createEmptyTargets(yr);
      if (v.items && typeof v.items === 'object') {
        const raw = v.items as Record<string, { annual?: number; monthly?: number; weekly?: number }>;
        for (const m of METRICS) {
          if (raw[m.key]) {
            base.items[m.key] = {
              annual: Number(raw[m.key].annual) || 0,
              monthly: Number(raw[m.key].monthly) || 0,
              ...(raw[m.key].weekly !== undefined && raw[m.key].weekly !== null
                ? { weekly: Number(raw[m.key].weekly) || 0 }
                : {}),
            };
          }
        }
      }
      if (v.groupTargets && typeof v.groupTargets === 'object') {
        base.groupTargets = v.groupTargets as TargetYearDoc['groupTargets'];
      }
      targets[yr] = base;
    });

    return {
      workspaceId,
      workspaceName,
      members,
      attendance: merged,
      targets,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, pathBase);
  }
}

/**
 * Fetches all 3 West Region workspaces on-demand, reusing the active workspace's
 * in-memory state to minimize Firestore read quota.
 */
export async function fetchWestRegionData(params: {
  workspaceNames: Record<WorkspaceId, string>;
  activeWorkspaceId?: WorkspaceId;
  activeStore?: {
    members: Member[];
    attendance: Record<string, AttendanceWeekDoc>;
    targets: Record<number, TargetYearDoc>;
  };
}): Promise<WorkspaceReportSnapshot[]> {
  const { workspaceNames, activeWorkspaceId, activeStore } = params;
  const tasks = VALID_WORKSPACE_IDS.map((wsId) => {
    const wsName = workspaceNames[wsId] || DEFAULT_WORKSPACE_NAMES[wsId];
    if (activeWorkspaceId === wsId && activeStore) {
      return Promise.resolve<WorkspaceReportSnapshot>({
        workspaceId: wsId,
        workspaceName: wsName,
        members: activeStore.members,
        attendance: activeStore.attendance,
        targets: activeStore.targets,
      });
    }
    return fetchWorkspaceReportSnapshot(wsId, wsName);
  });
  return Promise.all(tasks);
}



/**
 * Lightweight on-demand fetch of members from the OTHER workspaces (phòng nhóm)
 * for cross-room duplicate detection. Failures (no permission) yield an empty list.
 */
export async function fetchOtherWorkspaceMembers(params: {
  activeWorkspaceId: WorkspaceId;
  workspaceNames: Record<WorkspaceId, string>;
}): Promise<Array<{ workspaceId: WorkspaceId; workspaceLabel: string; members: Member[] }>> {
  const { activeWorkspaceId, workspaceNames } = params;
  const targets = VALID_WORKSPACE_IDS.filter((id) => id !== activeWorkspaceId);
  return Promise.all(
    targets.map(async (wsId) => {
      const label = workspaceNames[wsId] || DEFAULT_WORKSPACE_NAMES[wsId];
      try {
        const snap = await getDocs(query(collection(db, 'workspaces', wsId, 'members'), limit(450)));
        const members: Member[] = snap.docs.map((d) => {
          const v = d.data();
          return {
            id: d.id,
            fullName: String(v.fullName || ''),
            group: String(v.group || 'Chưa phân tổ'),
            category: sanitizeCategory(String(v.category || 'Mới')),
            baptismDate: String(v.baptismDate || ''),
            phone: String(v.phone || ''),
            note: String(v.note || ''),
            isActive: v.isActive !== false,
          };
        });
        return { workspaceId: wsId, workspaceLabel: label, members };
      } catch {
        return { workspaceId: wsId, workspaceLabel: label, members: [] as Member[] };
      }
    })
  );
}

// ---------- Self Check-in (Member Google-account linked, weekly open/close) ----------

function parseSelfCheckinSession(raw: Record<string, unknown> | undefined): SelfCheckinSession {
  if (!raw) return { isOpen: false, weekKey: '' };
  return {
    isOpen: raw.isOpen === true,
    weekKey: String(raw.weekKey || ''),
    note: raw.note ? clip(String(raw.note), 200) : undefined,
  };
}

function parseSelfCheckinDoc(id: string, v: Record<string, unknown>): SelfCheckinDoc {
  const rawMask = Number(v.mask);
  const mask = Number.isInteger(rawMask) && rawMask >= 0 && rawMask <= 127 ? rawMask : 0;
  const action: 'create' | 'update' = v.action === 'update' ? 'update' : 'create';
  const updatedAtObj = v.updatedAt as { toMillis?: () => number } | undefined;
  return {
    id,
    weekKey: String(v.weekKey || ''),
    memberId: String(v.memberId || ''),
    memberName: String(v.memberName || ''),
    group: String(v.group || 'Chưa phân tổ'),
    mask,
    action,
    submittedByEmail: sanitizeEmail(String(v.submittedByEmail || '')),
    updatedAtMs: typeof updatedAtObj?.toMillis === 'function' ? updatedAtObj.toMillis() : undefined,
  };
}

export async function fetchSelfCheckinSession(
  workspaceId: WorkspaceId
): Promise<SelfCheckinSession> {
  const ref = doc(db, 'workspaces', workspaceId, 'selfCheckinSession', 'current');
  const snap = await getDoc(ref);
  return snap.exists() ? parseSelfCheckinSession(snap.data()) : { isOpen: false, weekKey: '' };
}

export function subscribeSelfCheckinSession(
  workspaceId: WorkspaceId,
  onChange: (session: SelfCheckinSession) => void
): Unsubscribe {
  const ref = doc(db, 'workspaces', workspaceId, 'selfCheckinSession', 'current');
  return onSnapshot(
    ref,
    (snap) => {
      onChange(snap.exists() ? parseSelfCheckinSession(snap.data()) : { isOpen: false, weekKey: '' });
    },
    () => {
      onChange({ isOpen: false, weekKey: '' });
    }
  );
}

export async function saveSelfCheckinSessionCloud(
  workspaceId: WorkspaceId,
  adminUid: string,
  session: SelfCheckinSession
): Promise<void> {
  const path = `workspaces/${workspaceId}/selfCheckinSession/current`;
  const ref = doc(db, 'workspaces', workspaceId, 'selfCheckinSession', 'current');
  try {
    await setDoc(ref, {
      isOpen: session.isOpen === true,
      weekKey: clip(session.weekKey, 16),
      note: clip(session.note || '', 200),
      updatedAt: serverTimestamp(),
      updatedBy: adminUid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchMemberSelfCheckinBundle(
  workspaceId: WorkspaceId,
  memberId: string
): Promise<{
  session: SelfCheckinSession;
  member: Member | null;
  checkin: SelfCheckinDoc | null;
}> {
  const session = await fetchSelfCheckinSession(workspaceId);
  const memberRef = doc(db, 'workspaces', workspaceId, 'members', memberId);
  const memberSnap = await getDoc(memberRef);
  const member: Member | null = memberSnap.exists()
    ? (() => {
        const v = memberSnap.data();
        return {
          id: memberSnap.id,
          fullName: String(v.fullName || ''),
          group: String(v.group || 'Chưa phân tổ'),
          category: sanitizeCategory(String(v.category || 'Mới')),
          baptismDate: String(v.baptismDate || ''),
          phone: String(v.phone || ''),
          note: String(v.note || ''),
          isActive: v.isActive !== false,
        };
      })()
    : null;

  let checkin: SelfCheckinDoc | null = null;
  if (session.weekKey) {
    const docId = makeSelfCheckinDocId(session.weekKey, memberId);
    const checkinRef = doc(db, 'workspaces', workspaceId, 'selfCheckins', docId);
    const checkinSnap = await getDoc(checkinRef);
    if (checkinSnap.exists()) {
      checkin = parseSelfCheckinDoc(checkinSnap.id, checkinSnap.data());
    }
  }

  return { session, member, checkin };
}

export async function submitSelfCheckinCloud(
  workspaceId: WorkspaceId,
  uid: string,
  email: string,
  payload: {
    weekKey: string;
    year: number;
    month: number;
    memberId: string;
    memberName: string;
    group: string;
    mask: number;
    action?: 'create' | 'update';
  }
): Promise<SelfCheckinDoc> {
  const cleanGroup = clip(payload.group || 'Chưa phân tổ', 40);
  const cleanMask = Math.max(0, Math.min(127, Math.trunc(payload.mask)));
  const cleanEmail = sanitizeEmail(email);
  const cleanWeekKey = clip(payload.weekKey, 16);
  const cleanMemberId = clip(payload.memberId, 128);
  const cleanMemberName = clip(payload.memberName, 100);
  const cleanAction: 'create' | 'update' = payload.action === 'update' ? 'update' : 'create';

  const attendanceDocId = makeAttendanceGroupDocId(cleanWeekKey, cleanGroup);
  const attendancePath = `workspaces/${workspaceId}/attendanceGroups/${attendanceDocId}`;
  const attendanceRef = doc(db, 'workspaces', workspaceId, 'attendanceGroups', attendanceDocId);

  const notifDocId = makeSelfCheckinDocId(cleanWeekKey, cleanMemberId);
  const notifPath = `workspaces/${workspaceId}/selfCheckins/${notifDocId}`;
  const notifRef = doc(db, 'workspaces', workspaceId, 'selfCheckins', notifDocId);

  try {
    // 1. Write directly into the main attendanceGroups doc for this member's key ONLY
    await setDoc(
      attendanceRef,
      {
        weekKey: cleanWeekKey,
        year: Math.trunc(payload.year),
        month: Math.trunc(payload.month),
        group: cleanGroup,
        records: {
          [cleanMemberId]: cleanMask > 0 ? cleanMask : deleteField(),
        },
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, attendancePath);
  }

  try {
    // 2. Write short notification/log record for Admin & Leader recent activity
    await setDoc(notifRef, {
      weekKey: cleanWeekKey,
      memberId: cleanMemberId,
      memberName: cleanMemberName,
      group: cleanGroup,
      mask: cleanMask,
      action: cleanAction,
      submittedByEmail: cleanEmail,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    return {
      id: notifDocId,
      weekKey: cleanWeekKey,
      memberId: cleanMemberId,
      memberName: cleanMemberName,
      group: cleanGroup,
      mask: cleanMask,
      action: cleanAction,
      submittedByEmail: cleanEmail,
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, notifPath);
  }
}

export function subscribeSelfCheckinsForWeek(
  workspaceId: WorkspaceId,
  weekKey: string,
  onList: (items: SelfCheckinDoc[]) => void
): Unsubscribe {
  if (!weekKey) {
    onList([]);
    return () => {};
  }
  const q = query(
    collection(db, 'workspaces', workspaceId, 'selfCheckins'),
    where('weekKey', '==', weekKey),
    limit(400)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => parseSelfCheckinDoc(d.id, d.data()))
        .sort((a, b) => {
          const tDiff = (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0);
          if (tDiff !== 0) return tDiff;
          return a.memberName.localeCompare(b.memberName, 'vi');
        });
      onList(list);
    },
    () => {
      onList([]);
    }
  );
}

// ---------- Activity / Event Registration (Admin open/close, direct member registration) ----------

function clipMultiline(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/\r\n/g, '\n')
    .slice(0, maxLen)
    .trim();
}

function parseActivityDoc(id: string, v: Record<string, unknown>): ActivityEvent {
  const createdAtObj = v.createdAt as { toMillis?: () => number } | undefined;
  const updatedAtObj = v.updatedAt as { toMillis?: () => number } | undefined;
  const maxRaw = Number(v.maxParticipants);
  const maxParticipants = Number.isInteger(maxRaw) && maxRaw > 0 ? maxRaw : undefined;
  return {
    id,
    title: String(v.title || ''),
    eventDateTime: v.eventDateTime ? String(v.eventDateTime) : undefined,
    location: v.location ? String(v.location) : undefined,
    description: v.description ? String(v.description) : undefined,
    notes: v.notes ? String(v.notes) : undefined,
    maxParticipants,
    isOpen: v.isOpen === true,
    createdAtMs: typeof createdAtObj?.toMillis === 'function' ? createdAtObj.toMillis() : undefined,
    updatedAtMs: typeof updatedAtObj?.toMillis === 'function' ? updatedAtObj.toMillis() : undefined,
  };
}

function parseActivityRegistrationDoc(id: string, v: Record<string, unknown>): ActivityRegistration {
  const updatedAtObj = v.updatedAt as { toMillis?: () => number } | undefined;
  const status: ActivityRegistrationStatus = v.status === 'not_going' ? 'not_going' : 'going';
  const action: 'create' | 'update' = v.action === 'update' ? 'update' : 'create';
  return {
    id,
    activityId: String(v.activityId || ''),
    activityTitle: String(v.activityTitle || ''),
    memberId: String(v.memberId || ''),
    memberName: String(v.memberName || ''),
    group: String(v.group || 'Chưa phân tổ'),
    status,
    action,
    note: v.note ? String(v.note) : undefined,
    submittedByEmail: sanitizeEmail(String(v.submittedByEmail || '')),
    updatedAtMs: typeof updatedAtObj?.toMillis === 'function' ? updatedAtObj.toMillis() : undefined,
  };
}

export function subscribeActivities(
  workspaceId: WorkspaceId,
  onList: (items: ActivityEvent[]) => void
): Unsubscribe {
  const q = query(collection(db, 'workspaces', workspaceId, 'activities'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => parseActivityDoc(d.id, d.data()))
        .sort((a, b) => {
          if (a.isOpen !== b.isOpen) return a.isOpen ? -1 : 1;
          return (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0);
        });
      onList(list);
    },
    () => {
      onList([]);
    }
  );
}

export async function fetchOpenActivities(
  workspaceId: WorkspaceId
): Promise<ActivityEvent[]> {
  const q = query(
    collection(db, 'workspaces', workspaceId, 'activities'),
    where('isOpen', '==', true),
    limit(50)
  );
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => parseActivityDoc(d.id, d.data()))
    .sort((a, b) => (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0));
}

export async function saveActivityCloud(
  workspaceId: WorkspaceId,
  adminUid: string,
  activity: Omit<ActivityEvent, 'createdAtMs' | 'updatedAtMs'>,
  isNew: boolean
): Promise<void> {
  const cleanId = activity.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  const path = `workspaces/${workspaceId}/activities/${cleanId}`;
  const ref = doc(db, 'workspaces', workspaceId, 'activities', cleanId);
  const maxRaw = activity.maxParticipants ? Math.trunc(activity.maxParticipants) : 0;

  const payload = {
    title: clip(activity.title, 120),
    eventDateTime: clip(activity.eventDateTime || '', 100),
    location: clip(activity.location || '', 160),
    description: clipMultiline(activity.description, 2000),
    notes: clipMultiline(activity.notes, 1000),
    maxParticipants: maxRaw > 0 ? maxRaw : 0,
    isOpen: activity.isOpen === true,
    updatedAt: serverTimestamp(),
    updatedBy: adminUid,
  };

  try {
    if (isNew) {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteActivityCloud(
  workspaceId: WorkspaceId,
  activityId: string
): Promise<void> {
  const path = `workspaces/${workspaceId}/activities/${activityId}`;
  const ref = doc(db, 'workspaces', workspaceId, 'activities', activityId);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchMemberActivityRegistrations(
  workspaceId: WorkspaceId,
  memberId: string,
  activityIds: string[]
): Promise<Record<string, ActivityRegistration>> {
  const out: Record<string, ActivityRegistration> = {};
  if (!memberId || activityIds.length === 0) return out;
  await Promise.all(
    activityIds.map(async (actId) => {
      const docId = makeActivityRegistrationDocId(actId, memberId);
      try {
        const snap = await getDoc(doc(db, 'workspaces', workspaceId, 'activityRegistrations', docId));
        if (snap.exists()) {
          out[actId] = parseActivityRegistrationDoc(snap.id, snap.data());
        }
      } catch {
        // ignore single doc read errors
      }
    })
  );
  return out;
}

export async function submitActivityRegistrationCloud(
  workspaceId: WorkspaceId,
  uid: string,
  email: string,
  payload: {
    activityId: string;
    activityTitle: string;
    memberId: string;
    memberName: string;
    group: string;
    status: ActivityRegistrationStatus;
    action: 'create' | 'update';
    note?: string;
  }
): Promise<ActivityRegistration> {
  const cleanActivityId = clip(payload.activityId, 64);
  const cleanMemberId = clip(payload.memberId, 128);
  const cleanTitle = clip(payload.activityTitle, 120);
  const cleanName = clip(payload.memberName, 100);
  const cleanGroup = clip(payload.group || 'Chưa phân tổ', 40);
  const cleanNote = clip(payload.note || '', 200);
  const cleanEmail = sanitizeEmail(email);
  const cleanStatus: ActivityRegistrationStatus = payload.status === 'not_going' ? 'not_going' : 'going';
  const cleanAction: 'create' | 'update' = payload.action === 'update' ? 'update' : 'create';

  const docId = makeActivityRegistrationDocId(cleanActivityId, cleanMemberId);
  const path = `workspaces/${workspaceId}/activityRegistrations/${docId}`;
  const ref = doc(db, 'workspaces', workspaceId, 'activityRegistrations', docId);

  try {
    await setDoc(ref, {
      activityId: cleanActivityId,
      activityTitle: cleanTitle,
      memberId: cleanMemberId,
      memberName: cleanName,
      group: cleanGroup,
      status: cleanStatus,
      action: cleanAction,
      note: cleanNote,
      submittedByEmail: cleanEmail,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    return {
      id: docId,
      activityId: cleanActivityId,
      activityTitle: cleanTitle,
      memberId: cleanMemberId,
      memberName: cleanName,
      group: cleanGroup,
      status: cleanStatus,
      action: cleanAction,
      note: cleanNote || undefined,
      submittedByEmail: cleanEmail,
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteActivityRegistrationCloud(
  workspaceId: WorkspaceId,
  docId: string
): Promise<void> {
  const path = `workspaces/${workspaceId}/activityRegistrations/${docId}`;
  const ref = doc(db, 'workspaces', workspaceId, 'activityRegistrations', docId);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeActivityRegistrationsForWorkspace(
  workspaceId: WorkspaceId,
  onList: (items: ActivityRegistration[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'workspaces', workspaceId, 'activityRegistrations'),
    limit(500)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => parseActivityRegistrationDoc(d.id, d.data()))
        .sort((a, b) => {
          const tDiff = (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0);
          if (tDiff !== 0) return tDiff;
          return a.memberName.localeCompare(b.memberName, 'vi');
        });
      onList(list);
    },
    () => {
      onList([]);
    }
  );
}



