import { expect, test } from '@playwright/test';

/** Target-selectable playlist creation, customization, and reordering (demo bridge). */
test('playlist is created, customized, pinned, and reordered', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');

  await page.getByLabel('Create new playlist').click();
  const dialog = page.getByRole('dialog', { name: 'New playlist' });
  const where = dialog.getByRole('radiogroup', { name: 'Where to create' });
  await expect(where.getByRole('radio', { name: 'ASIO playlist' })).toHaveAttribute('aria-checked', 'true');
  await expect(where.getByRole('radio', { name: 'YouTube Music' })).toBeDisabled();
  await dialog.getByPlaceholder('Playlist name').fill('Summer Mix');
  await dialog.getByPlaceholder('Description (optional)').fill('For the beach');
  await dialog.getByRole('radio', { name: 'Emerald' }).click();
  await dialog.getByRole('button', { name: 'Pin to top' }).click();
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('complementary').getByText('Summer Mix')).toBeVisible();

  await page.getByRole('complementary').getByText('Summer Mix').click();
  await expect(page.getByRole('main').getByText('For the beach')).toBeVisible();
  await page.getByRole('button', { name: 'Customize' }).click();
  const edit = page.getByRole('dialog', { name: 'Customize playlist' });
  await edit.getByPlaceholder('Playlist name').fill('Summer 2026');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('main').getByRole('heading', { name: 'Summer 2026' })).toBeVisible();

  // Add two songs and change their order from the menu
  await page.evaluate(async () => {
    const modulePath = '/src/store/useAppStore.ts';
    const { useAppStore } = await import(modulePath);
    const s = useAppStore.getState();
    const id = s.library.playlists.find((p: { title: string }) => p.title === 'Summer 2026').id;
    const [a, b] = s.library.favorites;
    await s.addToPlaylist(id, a);
    await useAppStore.getState().addToPlaylist(id, b);
  });
  const rows = page.getByRole('main').locator('.asio-track-row');
  await expect(rows).toHaveCount(2);
  const first = await rows.nth(0).innerText();
  await rows.nth(1).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Move up' }).click();
  await expect(rows.nth(1)).toContainText(first.split('\n')[1] ?? '');
  expect(errors).toEqual([]);
});
