/**
 * Centralized Logger Utility for PQM
 * ===================================
 * Chuẩn hóa ghi log toàn ứng dụng theo mức độ (debug / info / warn / error).
 * - Ở production: tắt debug/info; giữ cảnh báo/lỗi tập trung và hỗ trợ chuyển tiếp lỗi nghiêm trọng.
 * - Ở dev/test: in rõ ràng kèm tiền tố scope giúp truy vết nhanh.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type LoggerErrorHook = (scope: string, message: string, args: unknown[]) => void;

let errorHook: LoggerErrorHook | null = null;

const isProd = (): boolean => {
  try {
    return Boolean(import.meta.env?.PROD);
  } catch {
    return false;
  }
};

export const setLoggerErrorHook = (hook: LoggerErrorHook | null): void => {
  errorHook = hook;
};

const emit = (level: LogLevel, scope: string | null, message: string, args: unknown[]): void => {
  const prefix = scope ? `[${scope}] ${message}` : message;

  if (level === 'error' && errorHook) {
    try {
      errorHook(scope || 'App', message, args);
    } catch {
      // Không bao giờ để hook ghi log làm sập luồng chính
    }
  }

  if (isProd() && (level === 'debug' || level === 'info')) {
    return;
  }

  /* eslint-disable no-console */
  switch (level) {
    case 'debug':
      console.debug(prefix, ...args);
      break;
    case 'info':
      console.info(prefix, ...args);
      break;
    case 'warn':
      console.warn(prefix, ...args);
      break;
    case 'error':
      console.error(prefix, ...args);
      break;
  }
  /* eslint-enable no-console */
};

export interface ScopedLogger {
  debug: (message: string, ...args: unknown[]) => void;
  info: (message: string, ...args: unknown[]) => void;
  warn: (message: string, ...args: unknown[]) => void;
  error: (message: string, ...args: unknown[]) => void;
}

export const createLogger = (scope: string): ScopedLogger => ({
  debug: (message, ...args) => emit('debug', scope, message, args),
  info: (message, ...args) => emit('info', scope, message, args),
  warn: (message, ...args) => emit('warn', scope, message, args),
  error: (message, ...args) => emit('error', scope, message, args),
});

export const logger: ScopedLogger = {
  debug: (message, ...args) => emit('debug', null, message, args),
  info: (message, ...args) => emit('info', null, message, args),
  warn: (message, ...args) => emit('warn', null, message, args),
  error: (message, ...args) => emit('error', null, message, args),
};
