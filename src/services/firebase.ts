import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  signInAnonymously,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const SHARED_WORKSPACE_ID = 'tan-phu';
export const BOOTSTRAP_ADMIN_EMAIL = 'ndpn211@gmail.com';
export const MAX_LEADERS = 10;

const resolvedFirebaseConfig = {
  ...firebaseConfig,
  authDomain:
    typeof window !== 'undefined' && window.location.hostname === 'diem-danh-test.vercel.app'
      ? window.location.hostname
      : firebaseConfig.authDomain,
};

const app = getApps().length > 0 ? getApp() : initializeApp(resolvedFirebaseConfig);

let firestoreInstance: Firestore;
try {
  firestoreInstance = initializeFirestore(
    app,
    {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    },
    firebaseConfig.firestoreDatabaseId
  );
} catch {
  firestoreInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}

export const db = firestoreInstance;
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface SyncErrorInfo {
  action: string;
  summary: string;
  detail: string;
  path?: string | null;
  email?: string | null;
  isPermissionDenied: boolean;
}

export function formatFirestoreErrorForUser(error: unknown, action: string): SyncErrorInfo {
  let rawMessage = error instanceof Error ? error.message : String(error);
  let path: string | null = null;
  let operationType: string | null = null;
  let email: string | null = auth.currentUser?.email ?? null;
  let emailVerified: boolean | null = auth.currentUser?.emailVerified ?? null;

  try {
    const parsed = JSON.parse(rawMessage) as Partial<FirestoreErrorInfo>;
    if (parsed && typeof parsed === 'object' && typeof parsed.error === 'string') {
      rawMessage = parsed.error;
      path = parsed.path ?? null;
      operationType = parsed.operationType ?? null;
      if (parsed.authInfo?.email !== undefined) email = parsed.authInfo.email ?? null;
      if (parsed.authInfo?.emailVerified !== undefined) {
        emailVerified = parsed.authInfo.emailVerified ?? null;
      }
    }
  } catch {
    // Raw non-JSON FirebaseError message
  }

  const lower = rawMessage.toLowerCase();
  const isPermissionDenied =
    lower.includes('permission-denied') ||
    lower.includes('missing or insufficient permissions') ||
    lower.includes('permission_denied');

  if (isPermissionDenied) {
    const isAnon = auth.currentUser?.isAnonymous === true;
    const reasonHint = isAnon
      ? 'Đang ở chế độ Chỉ xem ẩn danh (mật khẩu 115), nhưng Firestore Rules hiện tại đang chặn quyền đọc dữ liệu cho tài khoản ẩn danh. Vui lòng cập nhật Firestore Rules hoặc đăng nhập bằng tài khoản Google đã được cấp quyền Chỉ xem.'
      : emailVerified === false
      ? 'Email Google chưa được xác minh (email_verified = false).'
      : `Tài khoản ${email || '(chưa đăng nhập)'} không có quyền ${operationType || 'ghi/đọc'} hoặc dữ liệu không hợp lệ theo quy tắc bảo mật.`;
    return {
      action,
      summary: `${action} bị chặn quyền (PERMISSION_DENIED)`,
      detail: `${reasonHint}${path ? ` Đường dẫn: ${path}.` : ''} Chi tiết: ${rawMessage}`,
      path,
      email,
      isPermissionDenied: true,
    };
  }

  if (lower.includes('quota') || lower.includes('resource-exhausted')) {
    return {
      action,
      summary: `${action} thất bại — Hết hạn mức Firestore`,
      detail: `Cơ sở dữ liệu đã đạt giới hạn miễn phí trong ngày (sẽ đặt lại vào ngày mai). Chi tiết: ${rawMessage}`,
      path,
      email,
      isPermissionDenied: false,
    };
  }

  if (lower.includes('offline') || lower.includes('unavailable') || lower.includes('network')) {
    return {
      action,
      summary: `${action} — Mất kết nối mạng`,
      detail: `Không thể kết nối máy chủ Firebase. Dữ liệu sẽ thử đồng bộ lại khi có mạng. Chi tiết: ${rawMessage}`,
      path,
      email,
      isPermissionDenied: false,
    };
  }

  return {
    action,
    summary: `${action} không thành công`,
    detail: `${path ? `Đường dẫn: ${path}. ` : ''}${rawMessage}`,
    path,
    email,
    isPermissionDenied: false,
  };
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore client is offline — using cached/local mode.');
      return false;
    }
    return true;
  }
}

function isIOSStandalone(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIOSDevice =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!isIOSDevice) return false;
  const navStandalone = (window.navigator as { standalone?: boolean }).standalone === true;
  const mediaStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  return navStandalone || mediaStandalone;
}

export async function consumeGoogleRedirectResult() {
  return getRedirectResult(auth);
}

export async function signInWithGoogle() {
  if (isIOSStandalone()) {
    await signInWithRedirect(auth, googleProvider);
    return null;
  }
  try {
    return await signInWithPopup(auth, googleProvider);
  } catch (err) {
    const code = (err as { code?: string } | null)?.code ?? '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
    throw err;
  }
}

export async function signInAnonymouslyUser() {
  return signInAnonymously(auth);
}

export async function signOutUser() {
  return firebaseSignOut(auth);
}
