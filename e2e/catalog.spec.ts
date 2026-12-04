import { expect, test } from '@playwright/test';

/** Artist and album pages, expanded search, and menu navigation (demo bridge). */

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

test('search shows artist and album results, and cards open their pages', async ({ page }) => {
  await page.getByTitle('Discover', { exact: true }).first().click();
  await page.getByRole('banner').getByRole('textbox').fill('North');

  const artists = page.getByRole('region', { name: 'Artists' });
  const albums = page.getByRole('region', { name: 'Albums' });
  await expect(artists.getByRole('button', { name: 'Open North Signal artist page' })).toBeVisible();
  await expect(albums.getByRole('button', { name: /^Open .* album$/ }).first()).toBeVisible();

  await artists.getByRole('button', { name: 'Open North Signal artist page' }).click();
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1, name: 'North Signal' })).toBeVisible();
  await expect(main.getByText(/.+ monthly listeners/)).toBeVisible();
  await expect(main.getByRole('region', { name: 'Popular' }).getByText('Night Frequency')).toBeVisible();

  // Follow button toggles state
  const follow = main.getByRole('button', { name: 'Follow' });
  await follow.click();
  await expect(main.getByRole('button', { name: 'Following' })).toHaveAttribute('aria-pressed', 'true');

  // Album card on the artist page opens the album page
  await main.getByRole('region', { name: 'Albums' }).getByRole('button', { name: /^Open .* album$/ }).first().click();
  await expect(main.getByRole('heading', { level: 1, name: 'Amber Horizon' })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Save to library' })).toBeVisible();
  await main.getByRole('button', { name: 'Save to library' }).click();
  await expect(main.getByRole('button', { name: 'Remove from library' })).toHaveAttribute('aria-pressed', 'true');

  // Artist name on the album page navigates back to the artist page
  await main.getByRole('button', { name: 'North Signal', exact: true }).click();
  await expect(main.getByRole('heading', { level: 1, name: 'North Signal' })).toBeVisible();
});

test('song menu navigates to artist and album and copies link', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByTitle('Night Drive', { exact: true }).first().click();
  await expect(page.getByText('Night Frequency').first()).toBeVisible();

  const menu = page.getByRole('menu', { name: 'Song menu' });
  await page.getByText('Night Frequency').first().click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'Go to artist' }).click();
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1, name: 'North Signal' })).toBeVisible();

  await main.getByRole('region', { name: 'Popular' }).getByText('Night Frequency').click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'Go to album' }).click();
  await expect(main.getByRole('heading', { level: 1, name: 'Amber Horizon' })).toBeVisible();

  await main.getByText('Night Frequency').first().click({ button: 'right' });
  const copy = menu.getByRole('menuitem', { name: 'Copy link' });
  if (await copy.count()) {
    await copy.click();
    await expect(page.getByText('Link copied')).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toMatch(/^https:\/\/(open\.spotify\.com\/track|music\.youtube\.com\/watch)/);
  } else {
    await page.keyboard.press('Escape');
  }
});

test('artist name in player bar opens the artist page', async ({ page }) => {
  await page.getByTitle('Night Drive', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Play Night Frequency' }).first().click();
  const bar = page.getByRole('contentinfo');
  await bar.getByRole('button', { name: 'North Signal', exact: true }).click();
  await expect(page.getByRole('main').getByRole('heading', { level: 1, name: 'North Signal' })).toBeVisible();
});
