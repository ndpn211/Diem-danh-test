import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  AttendanceWeekDoc,
  createEmptyTargets,
  FollowUpItem,
  Member,
  MemberCategory,
  MEMBER_CATEGORIES,
  METRICS,
  TargetYearDoc,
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

function sanitizeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

function sanitizeEmail(email: string): string {
  return email.trim().toLowerCase().slice(0, 150);
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export async function resolveUserWorkspace(
  uid: string,
  email: string
): Promise<{ workspace: WorkspaceMeta; isShared: boolean; isOwner: boolean }> {
  const normalizedEmail = sanitizeEmail(email);
  const sharedRef = doc(db, 'workspaces', SHARED_WORKSPACE_ID);
  const sharedPath = `workspaces/${SHARED_WORKSPACE_ID}`;

  // 1. Bootstrap admin owns & initializes 'tan-phu'
  if (normalizedEmail === BOOTSTRAP_ADMIN_EMAIL) {
    try {
      const snap = await getDoc(sharedRef);
      if (!snap.exists()) {
        const initial: WorkspaceMeta = {
          id: SHARED_WORKSPACE_ID,
          name: 'Hội Thánh Tân Phú',
          ownerUid: uid,
          ownerEmail: normalizedEmail,
          leaderEmails: [normalizedEmail],
        };
        await setDoc(sharedRef, {
          name: initial.name,
          ownerUid: initial.ownerUid,
          ownerEmail: initial.ownerEmail,
          leaderEmails: initial.leaderEmails,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return { workspace: initial, isShared: true, isOwner: true };
      }
      const d = snap.data();
      return {
        workspace: {
          id: SHARED_WORKSPACE_ID,
          name: String(d.name || 'Hội Thánh Tân Phú'),
          ownerUid: String(d.ownerUid || uid),
          ownerEmail: String(d.ownerEmail || normalizedEmail),
          leaderEmails: Array.isArray(d.leaderEmails) ? d.leaderEmails.map(String) : [normalizedEmail],
        },
        isShared: true,
        isOwner: true,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, sharedPath);
    }
  }

  // 2. Check if invited into 'tan-phu'
  try {
    const snap = await getDoc(sharedRef);
    if (snap.exists()) {
      const d = snap.data();
      const leaders: string[] = Array.isArray(d.leaderEmails)
        ? d.leaderEmails.map((e) => sanitizeEmail(String(e)))
        : [];
      if (d.ownerUid === uid || leaders.includes(normalizedEmail)) {
        return {
          workspace: {
            id: SHARED_WORKSPACE_ID,
            name: String(d.name || 'Hội Thánh Tân Phú'),
            ownerUid: String(d.ownerUid),
            ownerEmail: sanitizeEmail(String(d.ownerEmail)),
            leaderEmails: leaders,
          },
          isShared: true,
          isOwner: d.ownerUid === uid,
        };
      }
    }
  } catch {
    // Non-invited users get permission-denied on shared workspace; fall through to personal workspace.
  }

  // 3. Fallback personal cloud workspace ws_{uid}
  const personalId = sanitizeId(`ws_${uid}`);
  const personalRef = doc(db, 'workspaces', personalId);
  const personalPath = `workspaces/${personalId}`;
  try {
    const snap = await getDoc(personalRef);
    if (!snap.exists()) {
      const initial: WorkspaceMeta = {
        id: personalId,
        name: 'Kho riêng của tôi',
        ownerUid: uid,
        ownerEmail: normalizedEmail,
        leaderEmails: [normalizedEmail],
      };
      await setDoc(personalRef, {
        name: initial.name,
        ownerUid: initial.ownerUid,
        ownerEmail: initial.ownerEmail,
        leaderEmails: initial.leaderEmails,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return { workspace: initial, isShared: false, isOwner: true };
    }
    const d = snap.data();
    return {
      workspace: {
        id: personalId,
        name: String(d.name || 'Kho riêng của tôi'),
        ownerUid: String(d.ownerUid || uid),
        ownerEmail: String(d.ownerEmail || normalizedEmail),
        leaderEmails: Array.isArray(d.leaderEmails) ? d.leaderEmails.map(String) : [normalizedEmail],
      },
      isShared: false,
      isOwner: d.ownerUid === uid,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, personalPath);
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

  const membersPath = `workspaces/${workspaceId}/members`;
  unsubs.push(
    onSnapshot(
      query(collection(db, membersPath), limit(450)),
      (snap) => {
        const list: Member[] = snap.docs.map((d) => {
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
        list.sort((a, b) => {
          const ma = a.id.match(/^tp_(\d+)$/);
          const mb = b.id.match(/^tp_(\d+)$/);
          if (ma && mb) return Number(ma[1]) - Number(mb[1]);
          if (ma) return -1;
          if (mb) return 1;
          return a.fullName.localeCompare(b.fullName, 'vi');
        });
        onMembers(list);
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
        onAttendance(map);
      },
      handleErr(OperationType.LIST, attPath)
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
            const raw = v.items as Record<string, { annual?: number; monthly?: number }>;
            for (const m of METRICS) {
              if (raw[m.key]) {
                base.items[m.key] = {
                  annual: Number(raw[m.key].annual) || 0,
                  monthly: Number(raw[m.key].monthly) || 0,
                };
              }
            }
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
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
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
  const cleanItems: Record<string, { annual: number; monthly: number }> = {};
  for (const m of METRICS) {
    const pair = targetDoc.items[m.key] ?? { annual: 0, monthly: 0 };
    cleanItems[m.key] = {
      annual: Math.max(0, Math.round((Number(pair.annual) || 0) * 10) / 10),
      monthly: Math.max(0, Math.round((Number(pair.monthly) || 0) * 10) / 10),
    };
  }

  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'targets', yearKey), {
      year: Math.floor(targetDoc.year),
      items: cleanItems,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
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
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteFollowUpCloud(workspaceId: string, id: string): Promise<void> {
  const safeId = sanitizeId(id);
  const path = `workspaces/${workspaceId}/followups/${safeId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', workspaceId, 'followups', safeId));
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
  }>;
  attendanceWeeks: AttendanceWeekDoc[];
  attendanceRowCount: number;
  targetYears: TargetYearDoc[];
  targetRowCount: number;
  existingAttendance: Record<string, AttendanceWeekDoc>;
  existingTargets: Record<number, TargetYearDoc>;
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
  let serverTargetIds: string[] = [];

  try {
    report('Đang kiểm tra dữ liệu hiện có trên Firebase...');
    if (members.length > 0) {
      const mSnap = await getDocs(
        query(collection(db, 'workspaces', workspaceId, 'members'), limit(1000))
      );
      serverMemberIds = new Set(mSnap.docs.map((d) => d.id));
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

  // Step 2: If overwrite mode, delete old docs in collections that have imported data
  if (mode === 'overwrite') {
    const deleteRefs: ReturnType<typeof doc>[] = [];
    if (members.length > 0) {
      serverMemberIds.forEach((id) => {
        deleteRefs.push(doc(db, 'workspaces', workspaceId, 'members', id));
      });
    }
    if (attendanceWeeks.length > 0) {
      serverAttendanceIds.forEach((id) => {
        deleteRefs.push(doc(db, 'workspaces', workspaceId, 'attendance', id));
      });
    }
    if (targetYears.length > 0) {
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
        if (members.length > 0) {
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

  try {
    const [mSnap, tSnap] = await Promise.all([
      getDocs(query(collection(db, 'workspaces', workspaceId, 'members'), limit(1000))),
      getDocs(query(collection(db, 'workspaces', workspaceId, 'targets'), limit(50))),
    ]);
    serverMemberIds = new Set(mSnap.docs.map((d) => d.id));
    serverTargetIds = new Set(tSnap.docs.map((d) => d.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, pathBase);
  }

  // 1. Remove non-canonical old demo members so roster contains exact 112 people
  const toDelete = Array.from(serverMemberIds).filter((id) => !canonicalIds.has(id));
  if (toDelete.length > 0) {
    try {
      for (let i = 0; i < toDelete.length; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        toDelete.slice(i, i + CHUNK_SIZE).forEach((id) => {
          batch.delete(doc(db, 'workspaces', workspaceId, 'members', id));
        });
        await batch.commit();
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${pathBase}/members`);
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


