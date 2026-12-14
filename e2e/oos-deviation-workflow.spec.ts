import { test, expect } from '@playwright/test';
import { setupTestPage } from './helpers/setup';

test.beforeEach(async ({ page }) => {
  await setupTestPage(page);
});

test.describe('PQM — Điều hướng an toàn từ các route ngoài phạm vi về Cảnh báo Chất lượng', () => {
  test('/deviations tự động điều hướng an toàn về /alerts không lỗi giao diện', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/deviations');
    await expect(page).toHaveURL(/.*\/alerts/, { timeout: 15000 });
    await expect(page.getByText('Đã xảy ra sự cố')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test('/change-control tự động điều hướng an toàn về /alerts không lỗi giao diện', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/change-control');
    await expect(page).toHaveURL(/.*\/alerts/, { timeout: 15000 });
    await expect(page.getByText('Đã xảy ra sự cố')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });
});
