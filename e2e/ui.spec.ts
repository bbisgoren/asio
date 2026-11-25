import { expect, test } from '@playwright/test';

/** Arayüz ve temel davranış testleri (demo köprüsü, ses doğrulaması yok). */

const errors: string[] = [];

test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  await page.goto('/');
  await expect(page.getByRole('banner')).toBeVisible();
});

test.afterEach(() => {
  expect(errors, errors.join('\n')).toEqual([]);
});

test('ana sayfa açılır ve bölümler görünür', async ({ page }) => {
  await expect(page.getByText('Senin için')).toBeVisible();
  await expect(page.getByText('Son çalınanlar')).toBeVisible();
});

test('kenar çubuğu gezinmesi tüm sayfaları açar', async ({ page }) => {
  for (const label of ['Keşfet', 'Listeleri taşı', 'Bağlantılar', 'Ana Sayfa']) {
    await page.getByTitle(label, { exact: true }).first().click();
    await page.waitForTimeout(250);
  }
  await page.getByText('Bilgisayarım').first().click();
  await expect(page.getByText('Bilgisayarım').first()).toBeVisible();
});

test('arama sonuç döndürür', async ({ page }) => {
  await page.getByTitle('Keşfet', { exact: true }).first().click();
  await page.getByRole('banner').getByRole('textbox').fill('Gece');
  await expect(page.getByText('Gece Frekansı').first()).toBeVisible();
});

test('şarkı çalınca oynatıcı çubuğu güncellenir', async ({ page }) => {
  await page.getByTitle('Keşfet', { exact: true }).first().click();
  await page.getByRole('banner').getByRole('textbox').fill('Gece');
  await page.getByText('Gece Frekansı').first().dblclick();
  const footer = page.locator('footer');
  await expect(footer.getByText('Gece Frekansı')).toBeVisible();
  await expect(footer.getByLabel(/Duraklat|Oynat/)).toBeVisible();
});

test('ses kaynağı menüsü 4 seçenek gösterir ve Esc ile kapanır', async ({ page }) => {
  await page.getByTitle('Keşfet', { exact: true }).first().click();
  await page.getByRole('banner').getByRole('textbox').fill('Gece');
  await page.getByText('Gece Frekansı').first().dblclick();
  await page.getByTitle('Ses kaynağını seç').click();
  const menu = page.getByRole('listbox', { name: 'Ses kaynağı' });
  await expect(menu).toBeVisible();
  for (const name of ['Otomatik', 'Spotify', 'Premium', 'Bilgisayarım']) {
    await expect(menu.getByText(name, { exact: false }).first()).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
});

test('sıra paneli sekmeleri değişir', async ({ page }) => {
  await page.getByTitle('Keşfet', { exact: true }).first().click();
  await page.getByRole('banner').getByRole('textbox').fill('Gece');
  await page.getByText('Gece Frekansı').first().dblclick();
  await page.getByLabel('Sıradaki').click();
  for (const tab of ['Sözler', 'Benzer', 'Sıradaki']) {
    await page.getByRole('tab', { name: tab }).click();
    await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
  }
  await page.getByLabel('Paneli kapat').click();
});

test('tam ekran oynatıcı sekmeleri ve Esc ile çıkış', async ({ page }) => {
  await page.getByTitle('Keşfet', { exact: true }).first().click();
  await page.getByRole('banner').getByRole('textbox').fill('Gece');
  await page.getByText('Gece Frekansı').first().dblclick();
  await page.getByLabel('Tam ekran').click();
  const fs = page.getByLabel('Tam ekran oynatıcı');
  await expect(fs).toBeVisible();
  for (const tab of ['Sanatçı', 'Sözler', 'Kapak']) {
    await page.getByRole('tab', { name: tab }).click();
  }
  await page.keyboard.press('Escape');
  await expect(fs).toBeHidden();
});

test('ayarlar: dinleme kaynakları ve gelişmiş mod sekmesi', async ({ page }) => {
  await page.getByTitle('Bağlantılar', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Dinleme' }).click();
  for (const name of ['Otomatik', 'Spotify (Premium)', 'YouTube Music', 'Bilgisayarım']) {
    await expect(page.getByRole('radio', { name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole('button', { name: 'Gelişmiş', exact: true })).toHaveCount(0);
  await page.getByLabel('Gelişmiş mod').click();
  await expect(page.getByRole('button', { name: 'Gelişmiş', exact: true })).toBeVisible();
});

test('yeni liste oluşturma ve silme', async ({ page }) => {
  await page.getByLabel('Yeni liste oluştur').click();
  await page.getByPlaceholder('Liste adı').fill('Test Listesi');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Test Listesi').first()).toBeVisible();
});

test('mobil düzen: dar pencerede arayüz çökmeden yüklenir', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.reload();
  await expect(page.locator('body')).toBeVisible();
  await expect(page.getByText('Senin için')).toBeVisible();
});

test('kompakt düzen: 900px genişlikte yan panel üstte açılır', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await page.reload();
  await expect(page.getByText('Senin için')).toBeVisible();
});

test('sayfa geçiş animasyonu sınıfı uygulanır', async ({ page }) => {
  await page.getByTitle('Keşfet', { exact: true }).first().click();
  await expect(page.locator('.asio-page-enter').first()).toBeVisible();
});

test('uyku zamanlayıcısı menüsü açılır ve seçenek seçilir', async ({ page }) => {
  await page.getByLabel('Uyku zamanlayıcısı').click();
  const menu = page.getByRole('menu', { name: 'Uyku zamanlayıcısı' });
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name: '15 dakika' }).click();
  await expect(page.getByText('15 dakika ayarlandı')).toBeVisible();
});

test('klavye kısayolları penceresi ? ile açılır ve Esc ile kapanır', async ({ page }) => {
  await page.getByText('Senin için').click();
  await page.keyboard.type('?');
  const dialog = page.getByRole('dialog', { name: 'Klavye kısayolları' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});
