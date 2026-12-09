import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildClientErrorRecord,
  shouldAllowErrorReport,
  resetClientErrorMonitorState,
  reportClientError,
  initGlobalErrorMonitoring,
} from './clientErrorService';
import { createLogger, setLoggerErrorHook } from '../../utils/logger';

const mockSet = vi.fn().mockResolvedValue(undefined);
const mockRef = vi.fn((_db: unknown, path: string) => ({ path }));

vi.mock('firebase/database', () => ({
  ref: (dbArg: unknown, path: string) => mockRef(dbArg, path),
  set: (refArg: unknown, value: unknown) => mockSet(refArg, value),
}));

const mockAuthState: { currentUser: { uid: string } | null } = {
  currentUser: { uid: 'user-test-001' },
};

vi.mock('../../firebase', () => ({
  auth: {
    get currentUser() {
      return mockAuthState.currentUser;
    },
  },
  db: { __mock: true },
}));

describe('ClientErrorService & Centralized Logger (GĐ 1)', () => {
  beforeEach(() => {
    resetClientErrorMonitorState();
    mockSet.mockClear();
    mockRef.mockClear();
    mockAuthState.currentUser = { uid: 'user-test-001' };
    setLoggerErrorHook(null);
  });

  it('chuẩn hóa và cắt gọn bản ghi lỗi quá dài an toàn', () => {
    const longMsg = 'E'.repeat(900);
    const err = new Error(longMsg);
    const record = buildClientErrorRecord(
      {
        source: 'ERROR_BOUNDARY',
        error: err,
        componentStack: 'C'.repeat(2000),
      },
      'uid-123'
    );

    expect(record.id.startsWith('cerr_')).toBe(true);
    expect(record.source).toBe('ERROR_BOUNDARY');
    expect(record.userId).toBe('uid-123');
    expect(record.message.length).toBeLessThanOrEqual(501);
    expect(record.componentStack.length).toBeLessThanOrEqual(1501);
    expect(record.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('chống trùng lặp cùng chữ ký lỗi trong 30 giây và giới hạn tối đa 5 lỗi / 60 giây', () => {
    const t0 = 1_000_000;
    // Cùng signature trong 30s -> chặn lần 2
    expect(shouldAllowErrorReport('SIG_A', t0)).toBe(true);
    expect(shouldAllowErrorReport('SIG_A', t0 + 5_000)).toBe(false);
    // Sau 30s -> cho phép lại
    expect(shouldAllowErrorReport('SIG_A', t0 + 31_000)).toBe(true);

    // Rate limit 5 lỗi trong cửa sổ 60s
    resetClientErrorMonitorState();
    for (let i = 0; i < 5; i++) {
      expect(shouldAllowErrorReport(`SIG_${i}`, t0 + i * 100)).toBe(true);
    }
    expect(shouldAllowErrorReport('SIG_OVERFLOW', t0 + 600)).toBe(false);
    // Sau 60s -> cửa sổ trượt mở lại
    expect(shouldAllowErrorReport('SIG_AFTER_WINDOW', t0 + 61_000)).toBe(true);
  });

  it('tự động bỏ qua khi chạy trong môi trường test nếu không bật bypassTestGuard', async () => {
    const sent = await reportClientError({
      source: 'MANUAL',
      error: new Error('Should skip in vitest'),
    });
    expect(sent).toBe(false);
    expect(mockSet).not.toHaveBeenCalled();
  });

  it('bỏ qua khi người dùng chưa đăng nhập', async () => {
    mockAuthState.currentUser = null;
    const sent = await reportClientError(
      { source: 'ERROR_BOUNDARY', error: new Error('Unauthenticated error') },
      { bypassTestGuard: true }
    );
    expect(sent).toBe(false);
    expect(mockSet).not.toHaveBeenCalled();
  });

  it('ghi bản ghi lỗi vào RTDB client_errors/{id} khi đã đăng nhập', async () => {
    const sent = await reportClientError(
      { source: 'ERROR_BOUNDARY', error: new Error('Crash on reload') },
      { bypassTestGuard: true }
    );
    expect(sent).toBe(true);
    expect(mockRef).toHaveBeenCalledTimes(1);
    expect(mockRef.mock.calls[0][1]).toMatch(/^client_errors\/cerr_/);
    expect(mockSet).toHaveBeenCalledTimes(1);
    const payload = mockSet.mock.calls[0][1];
    expect(payload.message).toBe('Crash on reload');
    expect(payload.userId).toBe('user-test-001');
  });

  it('initGlobalErrorMonitoring là idempotent và dọn listener khi cleanup', () => {
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');

    const cleanup1 = initGlobalErrorMonitoring();
    const cleanup2 = initGlobalErrorMonitoring(); // gọi lần 2 không gắn trùng

    expect(addSpy).toHaveBeenCalledWith('error', expect.any(Function));
    expect(addSpy).toHaveBeenCalledWith('unhandledrejection', expect.any(Function));
    expect(addSpy).toHaveBeenCalledTimes(2);

    cleanup2();
    cleanup1();
    expect(removeSpy).toHaveBeenCalledTimes(2);

    addSpy.mockRestore();
    removeSpy.mockRestore();
  });

  it('createLogger chuyển tiếp lỗi sang errorHook và định dạng prefix đúng', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const hook = vi.fn();
    setLoggerErrorHook(hook);

    const log = createLogger('TestScope');
    log.error('Something failed', { code: 500 });

    expect(hook).toHaveBeenCalledWith('TestScope', 'Something failed', [{ code: 500 }]);
    expect(errorSpy).toHaveBeenCalledWith('[TestScope] Something failed', { code: 500 });

    errorSpy.mockRestore();
  });
});
