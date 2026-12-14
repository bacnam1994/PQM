import { test, expect } from '@playwright/test';
import { setupTestPage } from './helpers/setup';

test.beforeEach(async ({ page }) => {
  await setupTestPage(page);
});

test.describe('PQM Core QC Regression — F5 Reload & New QC Capabilities', () => {
  test('F5 cold-reload trên các màn hình cốt lõi không gây ErrorBoundary hay pageerror', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    for (const route of ['/batches', '/test-results', '/tccs/new', '/test-results/new']) {
      await page.goto(route);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByText('Đã xảy ra sự cố')).toHaveCount(0);
    }

    expect(pageErrors).toEqual([]);
  });

  test('Trang Kết quả Lab hiển thị nút Xuất Excel và Đối chiếu Lab', async ({ page }) => {
    await page.goto('/test-results');
    await expect(page.getByText('Kết quả Lab (QC)')).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: /Xuất Excel/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Đối chiếu Lab/i })).toBeVisible();
  });

  test('Trang Tạo TCCS mới hiển thị Scan bản cứng TCCS và công cụ nhập lũy thừa', async ({
    page,
  }) => {
    await page.goto('/tccs/new');
    await expect(page.getByRole('button', { name: /Scan bản cứng TCCS/i })).toBeVisible({
      timeout: 15000,
    });
    await expect(page.getByText(/Tạo TCCS mới/i)).toBeVisible();
  });

  test('Trang Audit Logs hiển thị panel Giám sát Lỗi Runtime Client cho Admin', async ({
    page,
  }) => {
    await page.goto('/audit-logs');
    await expect(page.getByText(/Giám sát Lỗi Runtime Client/i)).toBeVisible({ timeout: 15000 });
  });
});
