import { expect, test } from '@playwright/test';

/** Sanatçı ve albüm sayfaları, genişletilmiş arama ve menüden geçişler (demo köprüsü). */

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

test('arama sanatçı ve albüm sonuçlarını gösterir, kartlar sayfaları açar', async ({ page }) => {
  await page.getByTitle('Keşfet', { exact: true }).first().click();
  await page.getByRole('banner').getByRole('textbox').fill('Kuzey');

  const artists = page.getByRole('region', { name: 'Sanatçılar' });
  const albums = page.getByRole('region', { name: 'Albümler' });
  await expect(artists.getByRole('button', { name: 'Kuzey Sinyali sanatçı sayfasını aç' })).toBeVisible();
  await expect(albums.getByRole('button', { name: /albümünü aç$/ }).first()).toBeVisible();

  await artists.getByRole('button', { name: 'Kuzey Sinyali sanatçı sayfasını aç' }).click();
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1, name: 'Kuzey Sinyali' })).toBeVisible();
  await expect(main.getByText(/Aylık .* dinleyici/)).toBeVisible();
  await expect(main.getByRole('region', { name: 'Popüler' }).getByText('Gece Frekansı')).toBeVisible();

  // Takip et düğmesi durumu değiştirir
  const follow = main.getByRole('button', { name: 'Takip et' });
  await follow.click();
  await expect(main.getByRole('button', { name: 'Takip ediliyor' })).toHaveAttribute('aria-pressed', 'true');

  // Sanatçı sayfasındaki albüm kartı albüm sayfasını açar
  await main.getByRole('region', { name: 'Albümler' }).getByRole('button', { name: /albümünü aç$/ }).first().click();
  await expect(main.getByRole('heading', { level: 1, name: 'Turuncu Ufuk' })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Kitaplığa kaydet' })).toBeVisible();
  await main.getByRole('button', { name: 'Kitaplığa kaydet' }).click();
  await expect(main.getByRole('button', { name: 'Kitaplıktan çıkar' })).toHaveAttribute('aria-pressed', 'true');

  // Albümdeki sanatçı adı sanatçı sayfasına geri götürür
  await main.getByRole('button', { name: 'Kuzey Sinyali', exact: true }).click();
  await expect(main.getByRole('heading', { level: 1, name: 'Kuzey Sinyali' })).toBeVisible();
});

test('şarkı menüsünden sanatçıya ve albüme gidilir, bağlantı kopyalanır', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByTitle('Gece Sürüşü', { exact: true }).first().click();
  await expect(page.getByText('Gece Frekansı').first()).toBeVisible();

  const menu = page.getByRole('menu', { name: 'Şarkı menüsü' });
  await page.getByText('Gece Frekansı').first().click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'Sanatçıya git' }).click();
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1, name: 'Kuzey Sinyali' })).toBeVisible();

  await main.getByRole('region', { name: 'Popüler' }).getByText('Gece Frekansı').click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'Albüme git' }).click();
  await expect(main.getByRole('heading', { level: 1, name: 'Turuncu Ufuk' })).toBeVisible();

  await main.getByText('Gece Frekansı').first().click({ button: 'right' });
  const copy = menu.getByRole('menuitem', { name: 'Bağlantıyı kopyala' });
  if (await copy.count()) {
    await copy.click();
    await expect(page.getByText('Bağlantı kopyalandı')).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toMatch(/^https:\/\/(open\.spotify\.com\/track|music\.youtube\.com\/watch)/);
  } else {
    await page.keyboard.press('Escape');
  }
});

test('oynatıcı çubuğunda sanatçı adı sanatçı sayfasını açar', async ({ page }) => {
  await page.getByTitle('Gece Sürüşü', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Gece Frekansı çal' }).first().click();
  const bar = page.getByRole('contentinfo');
  await bar.getByRole('button', { name: 'Kuzey Sinyali', exact: true }).click();
  await expect(page.getByRole('main').getByRole('heading', { level: 1, name: 'Kuzey Sinyali' })).toBeVisible();
});
