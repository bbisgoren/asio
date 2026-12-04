import { expect, test } from '@playwright/test';

/** Hedef seçimli liste oluşturma, kişiselleştirme ve sıralama (demo köprüsü). */
test('liste oluşturulur, kişiselleştirilir, sabitlenir ve sıralanır', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');

  await page.getByLabel('Yeni liste oluştur').click();
  const dialog = page.getByRole('dialog', { name: 'Yeni çalma listesi' });
  const where = dialog.getByRole('radiogroup', { name: 'Nerede oluşturulsun' });
  await expect(where.getByRole('radio', { name: 'ASIO listesi' })).toHaveAttribute('aria-checked', 'true');
  await expect(where.getByRole('radio', { name: 'YouTube Music' })).toBeDisabled();
  await dialog.getByPlaceholder('Liste adı').fill('Yaz Karışımı');
  await dialog.getByPlaceholder('Açıklama (isteğe bağlı)').fill('Sahil için');
  await dialog.getByRole('radio', { name: 'Zümrüt' }).click();
  await dialog.getByRole('button', { name: 'En üste sabitle' }).click();
  await dialog.getByRole('button', { name: 'Oluştur' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('complementary').getByText('Yaz Karışımı')).toBeVisible();

  await page.getByRole('complementary').getByText('Yaz Karışımı').click();
  await expect(page.getByRole('main').getByText('Sahil için')).toBeVisible();
  await page.getByRole('button', { name: 'Kişiselleştir' }).click();
  const edit = page.getByRole('dialog', { name: 'Listeyi kişiselleştir' });
  await edit.getByPlaceholder('Liste adı').fill('Yaz 2026');
  await edit.getByRole('button', { name: 'Kaydet' }).click();
  await expect(page.getByRole('main').getByRole('heading', { name: 'Yaz 2026' })).toBeVisible();

  // İki şarkı ekle ve menüden sırasını değiştir
  await page.evaluate(async () => {
    const modulePath = '/src/store/useAppStore.ts';
    const { useAppStore } = await import(modulePath);
    const s = useAppStore.getState();
    const id = s.library.playlists.find((p: { title: string }) => p.title === 'Yaz 2026').id;
    const [a, b] = s.library.favorites;
    await s.addToPlaylist(id, a);
    await useAppStore.getState().addToPlaylist(id, b);
  });
  const rows = page.getByRole('main').locator('.asio-track-row');
  await expect(rows).toHaveCount(2);
  const first = await rows.nth(0).innerText();
  await rows.nth(1).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Yukarı taşı' }).click();
  await expect(rows.nth(1)).toContainText(first.split('\n')[1] ?? '');
  expect(errors).toEqual([]);
});
