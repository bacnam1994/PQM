import { db } from '../firebase';
import {
  ref,
  push,
  serverTimestamp,
  query,
  orderByChild,
  limitToLast,
  onValue,
  get,
  endBefore,
} from 'firebase/database';

export interface AuditLogEntry {
  action:
    | 'CREATE'
    | 'UPDATE'
    | 'DELETE'
    | 'IMPORT'
    | 'RESTORE'
    | 'LOGIN'
    | 'SYNC_CONFLICT'
    | 'SYNC_MERGE';
  collection:
    | 'PRODUCTS'
    | 'BATCHES'
    | 'TCCS'
    | 'FORMULAS'
    | 'TEST_RESULTS'
    | 'SYSTEM'
    | 'CRITERIA_ALIASES'
    | 'MATERIALS'
    | 'DEVIATIONS'
    | 'AI_GATEWAY'
    | 'ELECTRONIC_SIGNATURES';
  documentId?: string;
  details: string;
  performedBy: string; // Email người thực hiện
  timestamp?: number | object;
}

export interface AuditLogRecord extends Omit<AuditLogEntry, 'timestamp'> {
  id: string;
  timestamp: number;
}

export interface LogAuditOptions {
  throwOnError?: boolean;
}

/**
 * Ghi lại nhật ký hoạt động của người dùng
 */
export const logAuditAction = async (
  entry: Omit<AuditLogEntry, 'timestamp'>,
  options?: LogAuditOptions
): Promise<void> => {
  try {
    // Trong môi trường Vitest không dùng Emulator, bỏ qua ghi RTDB thật nếu `push` không bị mock
    if (
      typeof process !== 'undefined' &&
      Boolean(process.env?.VITEST) &&
      !process.env?.FIREBASE_DATABASE_EMULATOR_HOST &&
      typeof push === 'function' &&
      typeof (push as unknown as { mock?: unknown }).mock === 'undefined'
    ) {
      return;
    }

    const logsRef = ref(db, 'audit_logs');
    await push(logsRef, {
      ...entry,
      timestamp: serverTimestamp(),
    });
  } catch (error) {
    console.error('Failed to log audit action:', error);
    if (options?.throwOnError) {
      throw error;
    }
  }
};

/**
 * Lấy danh sách nhật ký hoạt động gần nhất
 */
export const fetchAuditLogs = async (limitCount: number = 100): Promise<AuditLogRecord[]> => {
  try {
    const logsQuery = query(
      ref(db, 'audit_logs'),
      orderByChild('timestamp'),
      limitToLast(limitCount)
    );
    const snapshot = await get(logsQuery);
    if (!snapshot.exists()) return [];

    const data = snapshot.val();
    const records: AuditLogRecord[] = Object.keys(data).map((key) => ({
      id: key,
      ...data[key],
      timestamp: typeof data[key].timestamp === 'number' ? data[key].timestamp : Date.now(),
    }));

    // Sắp xếp mới nhất lên đầu
    return records.sort((a, b) => b.timestamp - a.timestamp);
  } catch (error) {
    console.error('Failed to fetch audit logs:', error);
    return [];
  }
};

/**
 * Lấy danh sách nhật ký phân trang theo đợt (Server-side Pagination)
 */
export const fetchAuditLogsPaged = async (
  pageSize: number = 50,
  lastTimestamp?: number
): Promise<{ records: AuditLogRecord[]; hasMore: boolean; nextTimestamp?: number }> => {
  try {
    const logsRef = ref(db, 'audit_logs');
    const fetchLimit = pageSize + 1;
    let logsQuery;

    if (lastTimestamp) {
      logsQuery = query(
        logsRef,
        orderByChild('timestamp'),
        endBefore(lastTimestamp),
        limitToLast(fetchLimit)
      );
    } else {
      logsQuery = query(logsRef, orderByChild('timestamp'), limitToLast(fetchLimit));
    }

    const snapshot = await get(logsQuery);
    if (!snapshot.exists()) {
      return { records: [], hasMore: false };
    }

    const data = snapshot.val();
    let records: AuditLogRecord[] = Object.keys(data).map((key) => ({
      id: key,
      ...data[key],
      timestamp: typeof data[key].timestamp === 'number' ? data[key].timestamp : Date.now(),
    }));

    records.sort((a, b) => b.timestamp - a.timestamp);

    const hasMore = records.length > pageSize;
    if (hasMore) {
      records = records.slice(0, pageSize);
    }

    const nextTimestamp = records.length > 0 ? records[records.length - 1].timestamp : undefined;

    return { records, hasMore, nextTimestamp };
  } catch (error) {
    console.error('Failed to fetch paged audit logs:', error);
    return { records: [], hasMore: false };
  }
};

/**
 * Lắng nghe realtime các nhật ký hoạt động gần nhất
 */
export const subscribeAuditLogs = (
  callback: (logs: AuditLogRecord[]) => void,
  limitCount: number = 100
) => {
  const logsQuery = query(
    ref(db, 'audit_logs'),
    orderByChild('timestamp'),
    limitToLast(limitCount)
  );
  return onValue(
    logsQuery,
    (snapshot) => {
      if (!snapshot.exists()) {
        callback([]);
        return;
      }
      const data = snapshot.val();
      const records: AuditLogRecord[] = Object.keys(data).map((key) => ({
        id: key,
        ...data[key],
        timestamp: typeof data[key].timestamp === 'number' ? data[key].timestamp : Date.now(),
      }));
      callback(records.sort((a, b) => b.timestamp - a.timestamp));
    },
    (error) => {
      console.error('Error subscribing to audit logs:', error);
      callback([]);
    }
  );
};
