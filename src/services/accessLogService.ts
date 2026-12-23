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
}

const SYSTEM_COLLECTION = 'system';
const ACCESS_SUMMARY_DOC = 'accessSummary';
export const ACCESS_SESSION_KEY = 'access_logged_session';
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
  return { ten, vaiTro, thoiGianVao, thietBi };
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

  try {
    if (sessionStorage.getItem(ACCESS_SESSION_KEY)) return;
    // Set flag immediately before async write to avoid duplicate logs under React StrictMode
    sessionStorage.setItem(ACCESS_SESSION_KEY, '1');
  } catch {
    return;
  }

  const entry: AccessLogEntry = {
    ten: (params.ten || 'Khách').trim().slice(0, 60),
    vaiTro: (params.vaiTro || 'Chỉ xem').trim().slice(0, 40),
    thoiGianVao: Date.now(),
    thietBi: detectDeviceType(),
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
    // Allow retry only if write failed? Keep flag set to avoid repeated failing writes on quota/rules errors.
  }
}

/**
 * Fetches the single `system/accessSummary` document once (Admin-only).
 * Automatically trims stored array back to MAX_RECENT_ACCESS (15) if older entries accumulated.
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
    .filter((item): item is AccessLogEntry => item !== null)
    .sort((a, b) => b.thoiGianVao - a.thoiGianVao);

  const trimmed = normalized.slice(0, MAX_RECENT_ACCESS);

  // Best-effort trim so the single document stays tiny forever
  if (rawList.length > MAX_RECENT_ACCESS) {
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
