import {
  arrayUnion,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db } from './firebase';

export type AccessDeviceType = 'Mobile' | 'Desktop';

export interface AccessLogEntry {
  ten: string;
  vaiTro: string;
  thoiGianVao: number; // Unix timestamp in ms
  thietBi: AccessDeviceType;
  sessionId?: string;
  daChinhSua?: boolean;
}

const SYSTEM_COLLECTION = 'system';
const ACCESS_SUMMARY_DOC = 'accessSummary';
export const ACCESS_SESSION_KEY = 'access_logged_session';
const ACCESS_EDITED_KEY = 'access_edited_session';
const ACCESS_SESSION_INFO_KEY = 'access_session_info';
export const MAX_RECENT_ACCESS = 100;
export const ACTIVE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

function detectDeviceType(): AccessDeviceType {
  if (typeof navigator === 'undefined') return 'Desktop';
  const ua = navigator.userAgent || '';
  if (/Mobi|Android|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)) {
    return 'Mobile';
  }
  if (typeof window !== 'undefined' && window.innerWidth < 768) {
    return 'Mobile';
  }
  return 'Desktop';
}

function generateSessionId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeEntry(raw: unknown): AccessLogEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const ten = typeof obj.ten === 'string' && obj.ten.trim() ? obj.ten.trim() : 'Khách';
  const vaiTro = typeof obj.vaiTro === 'string' && obj.vaiTro.trim() ? obj.vaiTro.trim() : 'Chỉ xem';
  const thoiGianVao = typeof obj.thoiGianVao === 'number' && Number.isFinite(obj.thoiGianVao)
    ? obj.thoiGianVao
    : 0;
  if (thoiGianVao <= 0) return null;
  const thietBi: AccessDeviceType = obj.thietBi === 'Mobile' ? 'Mobile' : 'Desktop';
  const sessionId = typeof obj.sessionId === 'string' && obj.sessionId.trim() ? obj.sessionId.trim() : undefined;
  const daChinhSua = obj.daChinhSua === true ? true : undefined;
  return {
    ten,
    vaiTro,
    thoiGianVao,
    thietBi,
    ...(sessionId ? { sessionId } : {}),
    ...(daChinhSua ? { daChinhSua: true } : {}),
  };
}

/**
 * Records a single visit per browser session into `system/accessSummary`.
 * - Uses `sessionStorage` so F5 / tab switches do NOT write again.
 * - Uses `arrayUnion` with 0 reads and 1 write per new session.
 * - Fails silently if offline or Firestore rules haven't been redeployed yet.
 */
export async function logAccessOncePerSession(params: {
  ten: string;
  vaiTro: string;
}): Promise<void> {
  if (!db) return;
  if (typeof sessionStorage === 'undefined') return;

  const ten = (params.ten || 'Khách').trim().slice(0, 60);
  const vaiTro = (params.vaiTro || 'Chỉ xem').trim().slice(0, 40);
  const thietBi = detectDeviceType();

  let sessionId = '';
  try {
    const existingFlag = sessionStorage.getItem(ACCESS_SESSION_KEY);
    if (existingFlag) return;
    sessionId = generateSessionId();
    // Set flag immediately before async write to avoid duplicate logs under React StrictMode
    sessionStorage.setItem(ACCESS_SESSION_KEY, '1');
    sessionStorage.setItem(
      ACCESS_SESSION_INFO_KEY,
      JSON.stringify({ sessionId, ten, vaiTro, thietBi })
    );
  } catch {
    return;
  }

  const entry: AccessLogEntry = {
    ten,
    vaiTro,
    thoiGianVao: Date.now(),
    thietBi,
    sessionId,
  };

  try {
    const ref = doc(db, SYSTEM_COLLECTION, ACCESS_SUMMARY_DOC);
    await setDoc(
      ref,
      {
        recent: arrayUnion(entry),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Keep flag set to avoid repeated failing writes on quota/rules errors.
  }
}

/**
 * Marks the current browser session as having made an edit (at most 1 write per session, 0 reads).
 * When fetched by Admin, entries sharing the same `sessionId` are merged so the user appears
 * once with the `Đã chỉnh sửa` badge.
 */
export async function markAccessEditedOncePerSession(): Promise<void> {
  if (!db) return;
  if (typeof sessionStorage === 'undefined') return;

  let info: { sessionId: string; ten: string; vaiTro: string; thietBi: AccessDeviceType } | null = null;
  try {
    if (sessionStorage.getItem(ACCESS_EDITED_KEY)) return;
    const rawInfo = sessionStorage.getItem(ACCESS_SESSION_INFO_KEY);
    if (!rawInfo) return;
    const parsed = JSON.parse(rawInfo) as Partial<{
      sessionId: string;
      ten: string;
      vaiTro: string;
      thietBi: AccessDeviceType;
    }>;
    if (!parsed.sessionId || !parsed.ten) return;
    info = {
      sessionId: parsed.sessionId,
      ten: parsed.ten,
      vaiTro: parsed.vaiTro || 'Thành viên',
      thietBi: parsed.thietBi === 'Mobile' ? 'Mobile' : 'Desktop',
    };
    sessionStorage.setItem(ACCESS_EDITED_KEY, '1');
  } catch {
    return;
  }

  const entry: AccessLogEntry = {
    ten: info.ten,
    vaiTro: info.vaiTro,
    thoiGianVao: Date.now(),
    thietBi: info.thietBi,
    sessionId: info.sessionId,
    daChinhSua: true,
  };

  try {
    const ref = doc(db, SYSTEM_COLLECTION, ACCESS_SUMMARY_DOC);
    await setDoc(
      ref,
      {
        recent: arrayUnion(entry),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Silent failure to never disrupt editing flow
  }
}

/**
 * Fetches the single `system/accessSummary` document once (Admin-only).
 * Merges duplicate entries from the same session (preferring `daChinhSua: true`)
 * and trims stored array back to MAX_RECENT_ACCESS (100) if older entries accumulated.
 */
export async function fetchAccessSummary(): Promise<AccessLogEntry[]> {
  if (!db) {
    throw new Error('Chưa kết nối Firebase.');
  }
  const ref = doc(db, SYSTEM_COLLECTION, ACCESS_SUMMARY_DOC);
  const snap = await getDoc(ref);
  if (!snap.exists()) return [];

  const data = snap.data() as { recent?: unknown[] };
  const rawList = Array.isArray(data.recent) ? data.recent : [];
  const normalized = rawList
    .map(normalizeEntry)
    .filter((item): item is AccessLogEntry => item !== null);

  // Deduplicate by sessionId: prefer `daChinhSua: true` and latest timestamp
  const bySession = new Map<string, AccessLogEntry>();
  const legacyEntries: AccessLogEntry[] = [];

  for (const item of normalized) {
    if (!item.sessionId) {
      legacyEntries.push(item);
      continue;
    }
    const prev = bySession.get(item.sessionId);
    if (!prev) {
      bySession.set(item.sessionId, item);
      continue;
    }
    const mergedEdited = Boolean(prev.daChinhSua || item.daChinhSua);
    const latestTs = Math.max(prev.thoiGianVao, item.thoiGianVao);
    const winner = item.thoiGianVao >= prev.thoiGianVao ? item : prev;
    bySession.set(item.sessionId, {
      ...winner,
      thoiGianVao: latestTs,
      ...(mergedEdited ? { daChinhSua: true } : {}),
    });
  }

  const merged = [...bySession.values(), ...legacyEntries]
    .sort((a, b) => b.thoiGianVao - a.thoiGianVao);

  const trimmed = merged.slice(0, MAX_RECENT_ACCESS);

  // Best-effort trim/dedupe so the single document stays tiny forever
  if (rawList.length > MAX_RECENT_ACCESS || merged.length < rawList.length) {
    void setDoc(
      ref,
      {
        recent: trimmed,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ).catch(() => {
      // Ignore silent trim errors
    });
  }

  return trimmed;
}

export function formatRelativeTimeVN(timestampMs: number, nowMs: number = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 60) return 'Vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} giờ trước`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return `${diffDay} ngày trước`;
  const d = new Date(timestampMs);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

export function formatExactTimeVN(timestampMs: number): string {
  const d = new Date(timestampMs);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${hh}:${mm} · ${dd}/${mo}/${yyyy}`;
}
