/**
 * Client Runtime Error Monitoring Service (RTDB: client_errors/)
 * ==============================================================
 * Ghi nhận lỗi runtime từ ErrorBoundary, window.onerror và unhandledrejection
 * vào Firebase RTDB (`client_errors/`) kèm giới hạn tần suất (rate-limit) & khử trùng lặp (dedup).
 *
 * Quy tắc bảo mật:
 * - Chỉ ghi khi người dùng đã đăng nhập (`auth.currentUser` tồn tại) và không ở môi trường test.
 * - Append-only trên RTDB (không sửa/xóa, chỉ ADMIN được đọc).
 * - Fire-and-forget tuyệt đối an toàn: không bao giờ ném ngoại lệ ra ngoài.
 */

import { ref, set, get, query, orderByChild, limitToLast } from 'firebase/database';
import { auth, db } from '../../firebase';
import { generateId } from '../../utils/idGenerator';

export type ClientErrorSource =
  | 'ERROR_BOUNDARY'
  | 'WINDOW_ERROR'
  | 'UNHANDLED_REJECTION'
  | 'MANUAL';

export interface ClientErrorReportInput {
  source: ClientErrorSource;
  error?: unknown;
  message?: string;
  componentStack?: string;
  extra?: Record<string, unknown>;
}

export interface ClientErrorRecord {
  id: string;
  source: ClientErrorSource;
  message: string;
  stack: string;
  componentStack: string;
  route: string;
  appVersion: string;
  userId: string;
  userAgent: string;
  timestamp: string;
}

const MAX_REPORTS_PER_WINDOW = 5;
const RATE_WINDOW_MS = 60_000;
const DEDUP_WINDOW_MS = 30_000;

let recentReportTimestamps: number[] = [];
const recentSignatures = new Map<string, number>();
let isGlobalMonitoringInitialized = false;

const truncate = (value: string, maxLen: number): string => {
  if (!value) return '';
  return value.length > maxLen ? `${value.slice(0, maxLen)}…` : value;
};

const isTestRuntime = (): boolean => {
  try {
    if (import.meta.env?.MODE === 'test') return true;
  } catch {
    // ignore
  }
  if (typeof process !== 'undefined' && (process.env?.VITEST || process.env?.NODE_ENV === 'test')) {
    return true;
  }
  return false;
};

const extractErrorDetails = (
  error: unknown,
  fallbackMessage?: string
): { message: string; stack: string } => {
  if (error instanceof Error) {
    return {
      message: truncate(error.message || fallbackMessage || 'Unknown Error', 500),
      stack: truncate(error.stack || '', 2000),
    };
  }
  if (typeof error === 'string' && error.trim()) {
    return { message: truncate(error.trim(), 500), stack: '' };
  }
  if (error && typeof error === 'object' && 'message' in error) {
    const msg = String(
      (error as { message?: unknown }).message || fallbackMessage || 'Unknown Error'
    );
    const stk = 'stack' in error ? String((error as { stack?: unknown }).stack || '') : '';
    return { message: truncate(msg, 500), stack: truncate(stk, 2000) };
  }
  return {
    message: truncate(fallbackMessage || 'Unknown client runtime error', 500),
    stack: '',
  };
};

export const resetClientErrorMonitorState = (): void => {
  recentReportTimestamps = [];
  recentSignatures.clear();
  isGlobalMonitoringInitialized = false;
};

/**
 * Kiểm tra xem lỗi có được phép gửi (chưa vượt rate-limit và chưa bị trùng lặp trong 30s) hay không.
 */
export const shouldAllowErrorReport = (signature: string, nowMs: number = Date.now()): boolean => {
  // 1. Dọn các timestamp ngoài cửa sổ 60s
  recentReportTimestamps = recentReportTimestamps.filter((ts) => nowMs - ts < RATE_WINDOW_MS);
  if (recentReportTimestamps.length >= MAX_REPORTS_PER_WINDOW) {
    return false;
  }

  // 2. Dọn các signature cũ hơn 30s và kiểm tra trùng lặp
  for (const [key, ts] of recentSignatures.entries()) {
    if (nowMs - ts >= DEDUP_WINDOW_MS) {
      recentSignatures.delete(key);
    }
  }
  if (recentSignatures.has(signature)) {
    return false;
  }

  recentReportTimestamps.push(nowMs);
  recentSignatures.set(signature, nowMs);
  return true;
};

/**
 * Xây dựng bản ghi lỗi chuẩn hóa (pure helper để dễ unit test).
 */
export const buildClientErrorRecord = (
  input: ClientErrorReportInput,
  userId: string
): ClientErrorRecord => {
  const { message, stack } = extractErrorDetails(input.error, input.message);
  const route =
    typeof window !== 'undefined'
      ? truncate(`${window.location.pathname}${window.location.search}`, 300)
      : '';
  const userAgent =
    typeof navigator !== 'undefined' ? truncate(navigator.userAgent || '', 300) : '';
  let appVersion = 'unknown';
  try {
    appVersion = String(import.meta.env?.VITE_APP_VERSION || 'dev');
  } catch {
    appVersion = 'dev';
  }

  return {
    id: generateId('cerr'),
    source: input.source,
    message,
    stack,
    componentStack: truncate(input.componentStack || '', 1500),
    route,
    appVersion,
    userId,
    userAgent,
    timestamp: new Date().toISOString(),
  };
};

/**
 * Gửi báo cáo lỗi client về RTDB (`client_errors/{id}`).
 * Trả về `true` nếu đã gửi đi, `false` nếu bị bỏ qua (test env, chưa đăng nhập, rate-limit, dedup hoặc lỗi mạng).
 */
export const reportClientError = async (
  input: ClientErrorReportInput,
  options?: { bypassTestGuard?: boolean }
): Promise<boolean> => {
  try {
    if (!options?.bypassTestGuard && isTestRuntime()) {
      return false;
    }

    const uid = auth.currentUser?.uid;
    if (!uid) {
      return false;
    }

    const record = buildClientErrorRecord(input, uid);
    const signature = `${record.source}::${record.message}::${record.route}`;
    if (!shouldAllowErrorReport(signature)) {
      return false;
    }

    await set(ref(db, `client_errors/${record.id}`), record);
    return true;
  } catch {
    return false;
  }
};

/**
 * Đăng ký bộ lắng nghe lỗi toàn cục (`window.error` & `unhandledrejection`).
 * An toàn khi gọi nhiều lần (idempotent).
 */
export const initGlobalErrorMonitoring = (): (() => void) => {
  if (typeof window === 'undefined' || isGlobalMonitoringInitialized) {
    return () => {};
  }

  isGlobalMonitoringInitialized = true;

  const handleWindowError = (event: ErrorEvent) => {
    void reportClientError({
      source: 'WINDOW_ERROR',
      error: event.error || event.message,
      message: event.message || 'Uncaught window error',
    });
  };

  const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
    void reportClientError({
      source: 'UNHANDLED_REJECTION',
      error: event.reason,
      message: 'Unhandled Promise Rejection',
    });
  };

  window.addEventListener('error', handleWindowError);
  window.addEventListener('unhandledrejection', handleUnhandledRejection);

  return () => {
    window.removeEventListener('error', handleWindowError);
    window.removeEventListener('unhandledrejection', handleUnhandledRejection);
    isGlobalMonitoringInitialized = false;
  };
};

/**
 * Đọc danh sách lỗi client gần nhất từ RTDB `client_errors/` (chỉ ADMIN có quyền đọc theo RTDB rules).
 */
export const fetchRecentClientErrors = async (
  limitCount: number = 50
): Promise<ClientErrorRecord[]> => {
  try {
    const errorsQuery = query(
      ref(db, 'client_errors'),
      orderByChild('timestamp'),
      limitToLast(limitCount)
    );
    const snapshot = await get(errorsQuery);
    if (!snapshot.exists()) return [];

    const raw = snapshot.val() as Record<string, ClientErrorRecord> | null;
    if (!raw || typeof raw !== 'object') return [];

    return Object.entries(raw)
      .map(([key, item]) => ({
        ...item,
        id: item?.id || key,
      }))
      .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));
  } catch {
    return [];
  }
};
