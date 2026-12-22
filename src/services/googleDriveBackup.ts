import { GoogleAuthProvider, reauthenticateWithPopup, signInWithPopup } from 'firebase/auth';
import { LocalStoreState } from '../types';
import { getWeekInfoFromDate } from '../utils/dates';
import { auth } from './firebase';

export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const DEFAULT_MAX_BACKUPS = 12;

export type BackupKind = 'weekly' | 'monthly' | 'manual';

export interface BackupSummary {
  membersCount: number;
  activeMembersCount: number;
  attendanceWeeksCount: number;
  targetsYearsCount: number;
  followupsCount: number;
}

export interface BackupSnapshot {
  version: 1;
  workspaceId: string;
  workspaceName: string;
  backupType: BackupKind;
  label: string;
  createdAt: string;
  createdBy: string;
  summary: BackupSummary;
  data: LocalStoreState;
}

export interface BackupFileMeta {
  id: string;
  name: string;
  backupType: BackupKind;
  periodKey: string;
  createdTime: string;
  modifiedTime: string;
  sizeBytes: number;
  summary?: Partial<BackupSummary>;
  description?: string;
}

interface DriveApiFile {
  id: string;
  name: string;
  createdTime?: string;
  modifiedTime?: string;
  size?: string;
  description?: string;
  appProperties?: Record<string, string>;
}

interface CachedToken {
  accessToken: string;
  expiresAt: number;
  email: string;
}

let tokenCache: CachedToken | null = null;

function sanitizeWorkspaceSegment(workspaceId: string): string {
  const cleaned = workspaceId.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return cleaned || 'default';
}

export function getBackupFolderName(workspaceId: string): string {
  const normalized = workspaceId.trim().toLowerCase();
  if (normalized === 'tan-phu' || normalized === 'tan_phu' || normalized === 'pn-tanphu') {
    return 'Backup_PN_TanPhu';
  }
  if (normalized === 'pn-2') {
    return 'Backup_PN_PhuThanh';
  }
  if (normalized === 'pn-3') {
    return 'Backup_PN_TanVinhLoc';
  }
  return `Backup_${sanitizeWorkspaceSegment(workspaceId)}`;
}

export function buildBackupFilename(
  workspaceId: string,
  backupType: BackupKind,
  date: Date = new Date()
): { filename: string; periodKey: string; label: string } {
  const ws = sanitizeWorkspaceSegment(workspaceId);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');

  if (backupType === 'weekly') {
    const weekInfo = getWeekInfoFromDate(date);
    return {
      filename: `backup_${ws}_tuan_${weekInfo.weekKey}.json`,
      periodKey: weekInfo.weekKey,
      label: `Tuần ${weekInfo.weekNumber}/${weekInfo.year}`,
    };
  }

  if (backupType === 'monthly') {
    const periodKey = `${year}-${month}`;
    return {
      filename: `backup_${ws}_thang_${periodKey}.json`,
      periodKey,
      label: `Tháng ${month}/${year}`,
    };
  }

  const periodKey = `${year}-${month}-${day}_${hours}${minutes}`;
  return {
    filename: `backup_${ws}_manual_${periodKey}.json`,
    periodKey,
    label: `Thủ công ${day}/${month}/${year} ${hours}:${minutes}`,
  };
}

export function parseBackupFileMeta(file: DriveApiFile): BackupFileMeta {
  const name = file.name || '';
  let backupType: BackupKind = 'manual';
  let periodKey = '';

  const weekMatch = name.match(/_tuan_(\d{4}-W\d{2})\.json$/i);
  const monthMatch = name.match(/_thang_(\d{4}-\d{2})\.json$/i);
  const manualMatch = name.match(/_manual_(\d{4}-\d{2}-\d{2}_\d{4})\.json$/i);

  if (weekMatch) {
    backupType = 'weekly';
    periodKey = weekMatch[1];
  } else if (monthMatch) {
    backupType = 'monthly';
    periodKey = monthMatch[1];
  } else if (manualMatch) {
    backupType = 'manual';
    periodKey = manualMatch[1];
  }

  if (file.appProperties?.backupType) {
    const t = file.appProperties.backupType;
    if (t === 'weekly' || t === 'monthly' || t === 'manual') {
      backupType = t;
    }
  }
  if (file.appProperties?.periodKey) {
    periodKey = file.appProperties.periodKey;
  }

  const membersCount = Number(file.appProperties?.membersCount);
  const attendanceWeeksCount = Number(file.appProperties?.attendanceWeeksCount);
  const targetsYearsCount = Number(file.appProperties?.targetsYearsCount);
  const followupsCount = Number(file.appProperties?.followupsCount);

  const summary: Partial<BackupSummary> | undefined =
    Number.isFinite(membersCount) && membersCount >= 0
      ? {
          membersCount,
          attendanceWeeksCount: Number.isFinite(attendanceWeeksCount)
            ? attendanceWeeksCount
            : undefined,
          targetsYearsCount: Number.isFinite(targetsYearsCount) ? targetsYearsCount : undefined,
          followupsCount: Number.isFinite(followupsCount) ? followupsCount : undefined,
        }
      : undefined;

  return {
    id: file.id,
    name,
    backupType,
    periodKey,
    createdTime: file.createdTime || file.modifiedTime || new Date().toISOString(),
    modifiedTime: file.modifiedTime || file.createdTime || new Date().toISOString(),
    sizeBytes: Number(file.size) || 0,
    summary,
    description: file.description,
  };
}

export function buildBackupSnapshot(params: {
  workspaceId: string;
  workspaceName: string;
  backupType: BackupKind;
  createdBy: string;
  store: LocalStoreState;
  now?: Date;
}): { snapshot: BackupSnapshot; filename: string; periodKey: string } {
  const { workspaceId, workspaceName, backupType, createdBy, store, now = new Date() } = params;
  const { filename, periodKey, label } = buildBackupFilename(workspaceId, backupType, now);

  // Clone from in-memory state/cache — zero Firestore reads!
  const summary: BackupSummary = {
    membersCount: store.members.length,
    activeMembersCount: store.members.filter((m) => m.isActive).length,
    attendanceWeeksCount: Object.keys(store.attendance).length,
    targetsYearsCount: Object.keys(store.targets).length,
    followupsCount: Object.keys(store.followups).length,
  };

  const snapshot: BackupSnapshot = {
    version: 1,
    workspaceId,
    workspaceName,
    backupType,
    label,
    createdAt: now.toISOString(),
    createdBy,
    summary,
    data: {
      members: store.members.map((m) => ({ ...m })),
      attendance: Object.fromEntries(
        Object.entries(store.attendance).map(([k, v]) => [
          k,
          { ...v, records: { ...v.records } },
        ])
      ),
      targets: Object.fromEntries(
        Object.entries(store.targets).map(([k, v]) => [
          k,
          {
            ...v,
            items: Object.fromEntries(
              Object.entries(v.items).map(([mk, pair]) => [mk, { ...pair }])
            ) as typeof v.items,
          },
        ])
      ),
      followups: Object.fromEntries(
        Object.entries(store.followups).map(([k, v]) => [
          k,
          { ...v, absentMeetings: [...(v.absentMeetings || [])] },
        ])
      ),
    },
  };

  return { snapshot, filename, periodKey };
}

export function clearDriveTokenCache(): void {
  tokenCache = null;
}

export function hasValidCachedDriveToken(email?: string | null): boolean {
  if (!tokenCache) return false;
  if (Date.now() >= tokenCache.expiresAt) return false;
  if (email && tokenCache.email && tokenCache.email !== email.toLowerCase()) return false;
  return true;
}

export async function requestGoogleDriveToken(forceConsent = false): Promise<string> {
  const currentUser = auth.currentUser;
  const userEmail = currentUser?.email?.toLowerCase() || '';

  if (!forceConsent && hasValidCachedDriveToken(userEmail)) {
    return tokenCache!.accessToken;
  }

  const provider = new GoogleAuthProvider();
  provider.addScope(DRIVE_FILE_SCOPE);
  provider.setCustomParameters({
    ...(userEmail ? { login_hint: userEmail } : {}),
    prompt: forceConsent ? 'consent select_account' : 'select_account',
  });

  const result = currentUser && !currentUser.isAnonymous
    ? await reauthenticateWithPopup(currentUser, provider)
    : await signInWithPopup(auth, provider);

  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;

  if (!accessToken) {
    throw new Error(
      'Không lấy được quyền truy cập Google Drive (access token trống). Vui lòng thử cấp quyền lại.'
    );
  }

  // Cache for ~50 minutes (Google OAuth tokens typically last 60m)
  tokenCache = {
    accessToken,
    expiresAt: Date.now() + 50 * 60 * 1000,
    email: result.user.email?.toLowerCase() || userEmail,
  };

  return accessToken;
}

async function driveFetch(
  token: string,
  url: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(url, { ...init, headers });

  if (response.status === 401) {
    clearDriveTokenCache();
    throw new Error('Phiên kết nối Google Drive đã hết hạn. Vui lòng kết nối lại.');
  }

  if (!response.ok) {
    let detail = '';
    try {
      const json = (await response.json()) as { error?: { message?: string } };
      detail = json.error?.message || '';
    } catch {
      detail = await response.text().catch(() => '');
    }

    if (response.status === 403) {
      throw new Error(
        `Google Drive từ chối quyền truy cập (403). Vui lòng kiểm tra đã bật Google Drive API trong Google Cloud Console và cấp quyền drive.file. ${detail}`
      );
    }

    throw new Error(`Lỗi Google Drive (${response.status}): ${detail || response.statusText}`);
  }

  return response;
}

export async function ensureBackupFolder(token: string, workspaceId: string): Promise<{ id: string; name: string }> {
  const folderName = getBackupFolderName(workspaceId);
  const q = encodeURIComponent(
    `name = '${folderName.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const searchRes = await driveFetch(
    token,
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=5&spaces=drive`
  );
  const searchData = (await searchRes.json()) as { files?: Array<{ id: string; name: string }> };

  if (searchData.files && searchData.files.length > 0) {
    return { id: searchData.files[0].id, name: searchData.files[0].name };
  }

  const createRes = await driveFetch(
    token,
    'https://www.googleapis.com/drive/v3/files?fields=id,name',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
        description: `Thư mục sao lưu tự động ứng dụng Điểm Danh Tân Phú (${workspaceId}).`,
      }),
    }
  );
  const created = (await createRes.json()) as { id: string; name: string };
  return { id: created.id, name: created.name || folderName };
}

export async function listDriveBackups(
  token: string,
  folderId: string
): Promise<BackupFileMeta[]> {
  const q = encodeURIComponent(
    `'${folderId}' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed = false`
  );
  const fields = encodeURIComponent(
    'files(id,name,createdTime,modifiedTime,size,description,appProperties)'
  );
  const res = await driveFetch(
    token,
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime%20desc&pageSize=100&fields=${fields}&spaces=drive`
  );
  const data = (await res.json()) as { files?: DriveApiFile[] };
  const files = (data.files || [])
    .filter((f) => f.name.toLowerCase().endsWith('.json'))
    .map(parseBackupFileMeta);

  files.sort(
    (a, b) => new Date(b.modifiedTime).getTime() - new Date(a.modifiedTime).getTime()
  );
  return files;
}

async function findFileByNameInFolder(
  token: string,
  folderId: string,
  filename: string
): Promise<string | null> {
  const q = encodeURIComponent(
    `'${folderId}' in parents and name = '${filename.replace(/'/g, "\\'")}' and trashed = false`
  );
  const res = await driveFetch(
    token,
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=5&spaces=drive`
  );
  const data = (await res.json()) as { files?: Array<{ id: string }> };
  return data.files?.[0]?.id ?? null;
}

export async function uploadBackupToDrive(params: {
  token: string;
  folderId: string;
  filename: string;
  periodKey: string;
  snapshot: BackupSnapshot;
  upsertByName?: boolean;
}): Promise<BackupFileMeta> {
  const { token, folderId, filename, periodKey, snapshot, upsertByName = true } = params;

  const existingId = upsertByName
    ? await findFileByNameInFolder(token, folderId, filename)
    : null;

  const metadata: Record<string, unknown> = {
    name: filename,
    mimeType: 'application/json',
    description: `${snapshot.label} · ${snapshot.summary.membersCount} thành viên · ${snapshot.summary.attendanceWeeksCount} tuần điểm danh`,
    appProperties: {
      backupType: snapshot.backupType,
      periodKey,
      workspaceId: snapshot.workspaceId,
      membersCount: String(snapshot.summary.membersCount),
      attendanceWeeksCount: String(snapshot.summary.attendanceWeeksCount),
      targetsYearsCount: String(snapshot.summary.targetsYearsCount),
      followupsCount: String(snapshot.summary.followupsCount),
    },
  };

  if (!existingId) {
    metadata.parents = [folderId];
  }

  const boundary = `-------diemdanh_backup_${Date.now().toString(36)}`;
  const bodyJson = JSON.stringify(snapshot);
  const multipartBody =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${bodyJson}\r\n` +
    `--${boundary}--`;

  const fields = encodeURIComponent(
    'id,name,createdTime,modifiedTime,size,description,appProperties'
  );
  const url = existingId
    ? `https://www.googleapis.com/upload/drive/v3/files/${existingId}?uploadType=multipart&fields=${fields}`
    : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=${fields}`;

  const res = await driveFetch(token, url, {
    method: existingId ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  });

  const saved = (await res.json()) as DriveApiFile;
  return parseBackupFileMeta(saved);
}

export async function downloadBackupFromDrive(
  token: string,
  fileId: string
): Promise<BackupSnapshot> {
  const res = await driveFetch(
    token,
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`
  );
  const raw = (await res.json()) as Partial<BackupSnapshot> & {
    members?: LocalStoreState['members'];
    attendance?: LocalStoreState['attendance'];
    targets?: LocalStoreState['targets'];
    followups?: LocalStoreState['followups'];
  };

  // Support both wrapped BackupSnapshot and raw LocalStoreState format
  const data: LocalStoreState = raw.data
    ? {
        members: Array.isArray(raw.data.members) ? raw.data.members : [],
        attendance: raw.data.attendance && typeof raw.data.attendance === 'object' ? raw.data.attendance : {},
        targets: raw.data.targets && typeof raw.data.targets === 'object' ? raw.data.targets : {},
        followups: raw.data.followups && typeof raw.data.followups === 'object' ? raw.data.followups : {},
      }
    : {
        members: Array.isArray(raw.members) ? raw.members : [],
        attendance: raw.attendance && typeof raw.attendance === 'object' ? raw.attendance : {},
        targets: raw.targets && typeof raw.targets === 'object' ? raw.targets : {},
        followups: raw.followups && typeof raw.followups === 'object' ? raw.followups : {},
      };

  return {
    version: 1,
    workspaceId: String(raw.workspaceId || 'tan-phu'),
    workspaceName: String(raw.workspaceName || 'Hội Thánh Tân Phú'),
    backupType:
      raw.backupType === 'weekly' || raw.backupType === 'monthly' ? raw.backupType : 'manual',
    label: String(raw.label || 'Bản sao lưu'),
    createdAt: String(raw.createdAt || new Date().toISOString()),
    createdBy: String(raw.createdBy || ''),
    summary: {
      membersCount: data.members.length,
      activeMembersCount: data.members.filter((m) => m.isActive !== false).length,
      attendanceWeeksCount: Object.keys(data.attendance).length,
      targetsYearsCount: Object.keys(data.targets).length,
      followupsCount: Object.keys(data.followups).length,
    },
    data,
  };
}

export async function deleteBackupFromDrive(token: string, fileId: string): Promise<void> {
  await driveFetch(
    token,
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    { method: 'DELETE' }
  );
}

export async function pruneOldDriveBackups(
  token: string,
  files: BackupFileMeta[],
  maxKeep: number = DEFAULT_MAX_BACKUPS
): Promise<number> {
  const sorted = [...files].sort(
    (a, b) => new Date(b.modifiedTime).getTime() - new Date(a.modifiedTime).getTime()
  );
  const toDelete = sorted.slice(Math.max(1, maxKeep));
  let deleted = 0;
  for (const file of toDelete) {
    try {
      await deleteBackupFromDrive(token, file.id);
      deleted += 1;
    } catch {
      // Continue deleting other stale files
    }
  }
  return deleted;
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function downloadSnapshotAsLocalFile(snapshot: BackupSnapshot, filename: string): void {
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Parses a local `.json` backup file selected by the user into a normalized BackupSnapshot.
 * Supports both wrapped BackupSnapshot and raw LocalStoreState JSON formats.
 */
export async function parseBackupJsonFile(
  file: File,
  fallbackWorkspaceId: string = 'tan-phu',
  fallbackWorkspaceName: string = 'PN Tân Phú'
): Promise<BackupSnapshot> {
  const text = await file.text();
  let raw: Partial<BackupSnapshot> & {
    members?: LocalStoreState['members'];
    attendance?: LocalStoreState['attendance'];
    targets?: LocalStoreState['targets'];
    followups?: LocalStoreState['followups'];
  };
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('File không đúng định dạng JSON hợp lệ.');
  }

  if (!raw || typeof raw !== 'object') {
    throw new Error('Nội dung file sao lưu không hợp lệ.');
  }

  const data: LocalStoreState = raw.data
    ? {
        members: Array.isArray(raw.data.members) ? raw.data.members : [],
        attendance:
          raw.data.attendance && typeof raw.data.attendance === 'object' ? raw.data.attendance : {},
        targets: raw.data.targets && typeof raw.data.targets === 'object' ? raw.data.targets : {},
        followups:
          raw.data.followups && typeof raw.data.followups === 'object' ? raw.data.followups : {},
      }
    : {
        members: Array.isArray(raw.members) ? raw.members : [],
        attendance: raw.attendance && typeof raw.attendance === 'object' ? raw.attendance : {},
        targets: raw.targets && typeof raw.targets === 'object' ? raw.targets : {},
        followups: raw.followups && typeof raw.followups === 'object' ? raw.followups : {},
      };

  const hasValidPayload =
    Array.isArray(raw.data?.members) ||
    Array.isArray(raw.members) ||
    Object.keys(data.attendance).length > 0 ||
    Object.keys(data.targets).length > 0;

  if (!hasValidPayload) {
    throw new Error('File JSON không chứa dữ liệu thành viên, điểm danh hoặc mục tiêu hợp lệ.');
  }

  return {
    version: 1,
    workspaceId: String(raw.workspaceId || fallbackWorkspaceId),
    workspaceName: String(raw.workspaceName || fallbackWorkspaceName),
    backupType:
      raw.backupType === 'weekly' || raw.backupType === 'monthly' ? raw.backupType : 'manual',
    label: String(raw.label || file.name),
    createdAt: String(
      raw.createdAt || new Date(file.lastModified || Date.now()).toISOString()
    ),
    createdBy: String(raw.createdBy || ''),
    summary: {
      membersCount: data.members.length,
      activeMembersCount: data.members.filter((m) => m.isActive !== false).length,
      attendanceWeeksCount: Object.keys(data.attendance).length,
      targetsYearsCount: Object.keys(data.targets).length,
      followupsCount: Object.keys(data.followups).length,
    },
    data,
  };
}

