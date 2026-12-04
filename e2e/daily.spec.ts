import { expect, test } from '@playwright/test';

/** Daily usage: back/forward, clearing queue, autoplay, app settings, library (demo). */
test('back/forward, queue, autoplay, and app settings', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  const side = page.getByRole('complementary').first();
  const back = page.getByRole('button', { name: 'Back', exact: true });
  await expect(back).toBeDisabled();

  await side.getByTitle('Settings', { exact: true }).click();
  await page.getByRole('button', { name: 'App', exact: true }).click();
  const tray = page.getByRole('switch', { name: 'Keep playing in tray when closed' });
  await tray.click();
  await expect(tray).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: 'Playback' }).click();
  await expect(page.getByRole('switch', { name: 'Autoplay' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('radiogroup', { name: 'Sleep timer duration' })).toBeVisible();

  await back.click();
  await expect(page.getByText('For you')).toBeVisible();
  await page.getByRole('button', { name: 'Forward', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();

  await side.getByTitle('Night Drive').first().click();
  await page.getByRole('button', { name: 'Play Night Frequency' }).first().click();
  await page.keyboard.press('q');
  const panel = page.getByRole('complementary', { name: 'Side panel' });
  await panel.getByRole('button', { name: 'Clear' }).click();
  await expect(panel.getByText('No more songs in queue.')).toBeVisible();
  await page.getByRole('contentinfo').getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('Continuing with similar songs')).toBeVisible();

  await side.getByTitle('Albums and artists').click();
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  expect(errors).toEqual([]);
});
