/**
 * Global Vitest Setup — Hermetic Firebase RTDB Isolation
 * ======================================================
 * Khi chạy unit/integration test mà không có Firebase Emulator (`FIREBASE_DATABASE_EMULATOR_HOST`),
 * tự động chặn các lệnh đọc/ghi mạng của `firebase/database` ngay ở tầng test harness
 * để mã nguồn production không phải chứa nhánh `process.env.VITEST`.
 *
 * Các file test có `vi.mock('firebase/database', ...)` riêng vẫn tự động ghi đè bình thường.
 */

import { vi } from 'vitest';

if (!process.env.FIREBASE_DATABASE_EMULATOR_HOST) {
  vi.mock('firebase/database', async (importOriginal) => {
    const actual = await importOriginal<typeof import('firebase/database')>();
    const emptySnapshot = {
      exists: () => false,
      val: () => null,
      key: null,
      forEach: () => false,
    };

    return {
      ...actual,
      get: vi.fn(async () => emptySnapshot),
      set: vi.fn(async () => undefined),
      update: vi.fn(async () => undefined),
      remove: vi.fn(async () => undefined),
      push: vi.fn(async () => ({ key: `mock_push_${Date.now()}` })),
      onValue: vi.fn(() => () => {}),
      onChildAdded: vi.fn(() => () => {}),
      onChildChanged: vi.fn(() => () => {}),
      onChildRemoved: vi.fn(() => () => {}),
      off: vi.fn(),
    };
  });
}
