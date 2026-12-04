import { expect, test } from '@playwright/test';

/** Günlük kullanım: geri/ileri, sıra temizleme, otomatik devam, uygulama ayarları, kitaplık (demo). */
test('geri ileri, sıra, otomatik devam ve uygulama ayarları', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  const side = page.getByRole('complementary').first();
  const back = page.getByRole('button', { name: 'Geri', exact: true });
  await expect(back).toBeDisabled();

  await side.getByTitle('Ayarlar', { exact: true }).click();
  await page.getByRole('button', { name: 'Uygulama' }).click();
  const tray = page.getByRole('switch', { name: 'Kapatınca tepside çalmaya devam et' });
  await tray.click();
  await expect(tray).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: 'Dinleme' }).click();
  await expect(page.getByRole('switch', { name: 'Otomatik devam' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('radiogroup', { name: 'Uyku zamanlayıcısı süresi' })).toBeVisible();

  await back.click();
  await expect(page.getByText('Senin için')).toBeVisible();
  await page.getByRole('button', { name: 'İleri', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Ayarlar' })).toBeVisible();

  await side.getByTitle('Gece Sürüşü').first().click();
  await page.getByRole('button', { name: 'Gece Frekansı çal' }).first().click();
  await page.keyboard.press('q');
  const panel = page.getByRole('complementary', { name: 'Yan panel' });
  await panel.getByRole('button', { name: 'Temizle' }).click();
  await expect(panel.getByText('Sırada başka şarkı yok.')).toBeVisible();
  await page.getByRole('contentinfo').getByRole('button', { name: 'Sonraki' }).click();
  await expect(page.getByText('Benzer şarkılarla devam ediliyor')).toBeVisible();

  await side.getByTitle('Albümler ve sanatçılar').click();
  await expect(page.getByRole('heading', { name: 'Kitaplık' })).toBeVisible();
  expect(errors).toEqual([]);
});
