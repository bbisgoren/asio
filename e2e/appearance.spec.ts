import { expect, test } from '@playwright/test';

/** Görünüm ayarları: tema, vurgu rengi, sıkı liste ve animasyon azaltma. */
test('görünüm ayarları uygulanır ve sayfa yenilenince korunur', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('complementary').getByTitle('Ayarlar', { exact: true }).click();
  await page.getByRole('button', { name: 'Görünüm' }).click();

  const root = page.locator('html');
  await page.getByRole('radiogroup', { name: 'Tema' }).getByRole('radio', { name: 'Açık' }).click();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await page.getByRole('radio', { name: 'Mavi' }).click();
  await expect(root).toHaveCSS('--color-asio-accent', '#1d4ed8');
  await page.getByRole('switch', { name: 'Animasyonları azalt' }).click();
  await expect(root).toHaveAttribute('data-motion', 'reduced');
  await page.getByRole('switch', { name: 'Sıkı liste' }).click();
  await expect(root).toHaveAttribute('data-density', 'compact');

  await page.reload();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect(root).toHaveAttribute('data-density', 'compact');
  expect(errors).toEqual([]);
});
