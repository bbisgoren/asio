import { expect, test } from '@playwright/test';

/** Appearance settings: theme, accent color, compact list, and reduced motion. */
test('appearance settings apply and persist across reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('complementary').getByTitle('Settings', { exact: true }).click();
  await page.getByRole('button', { name: 'Appearance' }).click();

  const root = page.locator('html');
  await page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: 'Light' }).click();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await page.getByRole('radio', { name: 'Blue' }).click();
  await expect(root).toHaveCSS('--color-asio-accent', '#1d4ed8');
  await page.getByRole('switch', { name: 'Reduce motion' }).click();
  await expect(root).toHaveAttribute('data-motion', 'reduced');
  await page.getByRole('switch', { name: 'Compact list' }).click();
  await expect(root).toHaveAttribute('data-density', 'compact');

  await page.reload();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect(root).toHaveAttribute('data-density', 'compact');
  expect(errors).toEqual([]);
});
