import { expect, test } from '@playwright/test';

/** UI and core behavior tests (demo bridge, no audio verification). */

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

test('home page opens and sections are visible', async ({ page }) => {
  await expect(page.getByText('For you')).toBeVisible();
  await expect(page.getByText('Recently played')).toBeVisible();
});

test('sidebar navigation opens all pages', async ({ page }) => {
  await page.getByTitle('Discover', { exact: true }).first().click();
  await page.waitForTimeout(200);
  await page.getByRole('complementary').getByTitle('Settings', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Transfer playlists', exact: true }).click();
  await expect(page.getByText('Transfer a playlist to another app')).toBeVisible();
  await page.getByTitle('Home', { exact: true }).first().click();
  await page.waitForTimeout(200);
  await page.getByText('My Computer').first().click();
  await expect(page.getByText('My Computer').first()).toBeVisible();
});

test('search returns results', async ({ page }) => {
  await page.getByTitle('Discover', { exact: true }).first().click();
  await page.getByRole('banner').getByRole('textbox').fill('Night');
  await expect(page.getByText('Night Frequency').first()).toBeVisible();
});

test('search source picker works even when advanced mode is off', async ({ page }) => {
  await page.getByTitle('Discover', { exact: true }).first().click();
  const sources = page.getByRole('group', { name: 'Search source' });
  for (const name of ['All', 'Spotify', 'YouTube Music']) {
    await expect(sources.getByRole('button', { name, exact: true })).toBeVisible();
  }
  const spotify = sources.getByRole('button', { name: 'Spotify', exact: true });
  const youtube = sources.getByRole('button', { name: 'YouTube Music', exact: true });
  const spotifyShelf = page.getByRole('heading', { name: 'Spotify · Made for you' });
  const youtubeShelf = page.getByRole('heading', { name: 'YouTube Music · Synced Mix' });

  await youtube.click();
  await expect(youtube).toHaveAttribute('aria-pressed', 'true');
  await expect(youtubeShelf).toBeVisible();
  await expect(spotifyShelf).toHaveCount(0);

  await spotify.click();
  await expect(spotify).toHaveAttribute('aria-pressed', 'true');
  await expect(youtube).toHaveAttribute('aria-pressed', 'false');
  await expect(spotifyShelf).toBeVisible();
  await expect(youtubeShelf).toHaveCount(0);

  await page.getByRole('banner').getByRole('textbox').fill('Night');
  await expect(page.getByText('Night Frequency').first()).toBeVisible();
  await youtube.click();
  await expect(youtube).toHaveAttribute('aria-pressed', 'true');
});

test('player bar updates when a song plays', async ({ page }) => {
  await page.getByTitle('Discover', { exact: true }).first().click();
  await page.getByRole('banner').getByRole('textbox').fill('Night');
  await page.getByText('Night Frequency').first().dblclick();
  const footer = page.locator('footer');
  await expect(footer.getByText('Night Frequency')).toBeVisible();
  await expect(footer.getByLabel(/Pause|Play/)).toBeVisible();
});

test('audio source menu shows 4 options and closes on Esc', async ({ page }) => {
  await page.getByTitle('Discover', { exact: true }).first().click();
  await page.getByRole('banner').getByRole('textbox').fill('Night');
  await page.getByText('Night Frequency').first().dblclick();
  await page.getByTitle('Choose audio source').click();
  const menu = page.getByRole('listbox', { name: 'Audio source' });
  await expect(menu).toBeVisible();
  for (const name of ['Auto', 'Spotify', 'Premium', 'My Computer']) {
    await expect(menu.getByText(name, { exact: false }).first()).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
});

test('queue drawer tabs switch', async ({ page }) => {
  await page.getByTitle('Discover', { exact: true }).first().click();
  await page.getByRole('banner').getByRole('textbox').fill('Night');
  await page.getByText('Night Frequency').first().dblclick();
  await page.getByLabel('Up next').click();
  for (const tab of ['Lyrics', 'Up next']) {
    await page.getByRole('tab', { name: tab }).click();
    await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
  }
  await page.getByLabel('Close panel').click();
});

test('fullscreen player tabs and exit on Esc', async ({ page }) => {
  await page.getByTitle('Discover', { exact: true }).first().click();
  await page.getByRole('banner').getByRole('textbox').fill('Night');
  await page.getByText('Night Frequency').first().dblclick();
  await page.getByLabel('Fullscreen').click();
  const fs = page.getByLabel('Fullscreen player');
  await expect(fs).toBeVisible();
  for (const tab of ['Artist', 'Lyrics', 'Cover']) {
    await page.getByRole('tab', { name: tab }).click();
  }
  await page.keyboard.press('Escape');
  await expect(fs).toBeHidden();
});

test('settings: playback sources and advanced tab', async ({ page }) => {
  await page.getByRole('complementary').getByTitle('Settings', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Playback' }).click();
  const primaryGroup = page.getByRole('radiogroup', { name: 'Default audio source' });
  for (const name of ['Auto', 'Spotify (Premium)', 'YouTube Music', 'My Computer']) {
    await expect(primaryGroup.getByRole('radio', { name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole('switch', { name: 'Advanced mode' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Advanced', exact: true }).click();

  const developer = page.getByRole('switch', { name: 'Developer mode', exact: true });
  const silentLock = page.getByRole('switch', { name: 'Silent lock', exact: true });
  const demo = page.getByRole('switch', { name: 'Demo mode', exact: true });
  const latency = page.getByRole('radiogroup', { name: 'Demo latency' });
  await expect(developer).toHaveAttribute('aria-checked', 'false');
  // Developer rows are hidden when developer mode is off.
  await expect(silentLock).toHaveCount(0);
  await expect(demo).toHaveCount(0);
  await expect(latency).toHaveCount(0);

  await developer.click();
  await expect(developer).toHaveAttribute('aria-checked', 'true');
  // Silent lock is off by default; enabling developer mode does not mute music.
  await expect(silentLock).toBeEnabled();
  await expect(silentLock).toHaveAttribute('aria-checked', 'false');
  // In the browser preview, demo mode is always on and cannot be disabled.
  await expect(demo).toHaveAttribute('aria-checked', 'true');
  await expect(demo).toBeDisabled();
  await latency.getByRole('radio', { name: '300 ms', exact: true }).click();
  await expect(latency.getByRole('radio', { name: '300 ms', exact: true })).toHaveAttribute(
    'aria-checked',
    'true'
  );

  // Turning off detailed technical view does not affect developer mode.
  const detailed = page.getByRole('switch', { name: 'Detailed technical view' });
  await detailed.click();
  await expect(detailed).toHaveAttribute('aria-checked', 'true');
  await detailed.click();
  await expect(detailed).toHaveAttribute('aria-checked', 'false');
  await expect(developer).toHaveAttribute('aria-checked', 'true');
});

test('create new playlist', async ({ page }) => {
  await page.getByLabel('Create new playlist').click();
  await page.getByPlaceholder('Playlist name').fill('Test Playlist');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Test Playlist').first()).toBeVisible();
});

test('mobile layout: UI loads without crashing in a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.reload();
  await expect(page.locator('body')).toBeVisible();
  await expect(page.getByText('For you')).toBeVisible();
});

test('compact layout: renders cleanly at 900px width', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await page.reload();
  await expect(page.getByText('For you')).toBeVisible();
});

test('page transition animation class is applied', async ({ page }) => {
  await page.getByTitle('Discover', { exact: true }).first().click();
  await expect(page.locator('.asio-page-enter').first()).toBeVisible();
});

test('playing indicator tracks play/pause and seek response', async ({ page }) => {
  await page.getByTitle('Discover', { exact: true }).first().click();
  await page.getByRole('banner').getByRole('textbox').fill('Night');
  await page.getByText('Night Frequency').first().dblclick();

  const bars = page.locator('main .asio-eq').first();
  const footer = page.locator('footer');
  const slider = footer.getByRole('slider', { name: 'Seek position' });
  await expect(bars).toHaveAttribute('data-playing', 'true');
  // Verify after duration and initial position are populated
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(0);

  await footer.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(bars).toHaveAttribute('data-playing', 'false');

  // Clicking sends a single seek; position stays at the new spot
  const box = (await slider.boundingBox())!;
  await slider.click({ position: { x: box.width * 0.6, y: box.height / 2 } });
  const ratio = async () =>
    Number(await slider.inputValue()) / Number(await slider.getAttribute('max'));
  await expect.poll(ratio).toBeGreaterThan(0.5);
  await page.waitForTimeout(400);
  expect(await ratio()).toBeGreaterThan(0.5);
  expect(await ratio()).toBeLessThan(0.7);

  await footer.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(bars).toHaveAttribute('data-playing', 'true');
});

test('page transition leaves no lingering transform after finishing', async ({ page }) => {
  await page.getByTitle('Discover', { exact: true }).first().click();
  const container = page.locator('main .asio-page-enter').first();
  await expect
    .poll(() => container.evaluate((el) => getComputedStyle(el).transform))
    .toBe('none');
});

test('sleep timer menu opens and selects an option', async ({ page }) => {
  await page.getByLabel('Sleep timer').click();
  const menu = page.getByRole('menu', { name: 'Sleep timer' });
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name: '15 minutes' }).click();
  await expect(page.getByText('Sleep timer set for 15 minutes.')).toBeVisible();
});

test('keyboard shortcuts modal opens with ? and closes with Esc', async ({ page }) => {
  await page.getByText('For you').click();
  await page.keyboard.type('?');
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});


test('compact playlist menu opens create and merge via keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 720 });
  const trigger = page.getByRole('button', { name: 'Playlist actions' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: 'Playlist actions' });
  const create = menu.getByRole('menuitem', { name: 'Create new playlist' });
  const merge = menu.getByRole('menuitem', { name: 'Merge playlists' });
  await expect(create).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(merge).toBeFocused();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await trigger.click();
  await page.keyboard.press('Enter');
  const field = page.getByPlaceholder('Playlist name');
  await expect(field).toBeFocused();
  await field.fill('Compact test playlist');
  await field.press('Enter');
  await expect(page.getByTitle('Compact test playlist', { exact: true })).toBeVisible();
});

test('song menu supports arrow keys and writable playlist filtering', async ({ page }) => {
  await page.getByTitle('Night Drive', { exact: true }).first().click();
  await expect(page.getByText('Night Frequency').first()).toBeVisible();
  await page.evaluate(async () => {
    const modulePath = '/src/store/useAppStore.ts';
    const { useAppStore } = await import(modulePath);
    const { library } = useAppStore.getState();
    const list = library.playlists[0];
    useAppStore.setState({
      library: {
        ...library,
        playlists: [
          ...library.playlists,
          { ...list, id: 'e2e-write', title: 'IŞIK', source: 'LOCAL' },
          { ...list, id: 'e2e-read', title: 'IŞIK Apple', source: 'APPLE_MUSIC', canAddTracks: false },
          { ...list, id: 'e2e-yt', title: 'IŞIK YouTube', source: 'YOUTUBE_MUSIC' }
        ]
      }
    });
  });

  await page.getByText('Night Frequency').first().click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Song menu' });
  await expect(menu.getByRole('menuitem', { name: 'Play next' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem', { name: 'Add to queue' })).toBeFocused();
  await menu.getByRole('menuitem', { name: 'Add to playlist', exact: true }).click();
  const query = menu.getByRole('searchbox', { name: 'Search playlists' });
  await query.fill('ışık');
  await expect(menu.getByRole('menuitem', { name: 'IŞIK', exact: true })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: /IŞIK (Apple|YouTube)/ })).toHaveCount(0);
  await expect(menu.getByRole('menuitem', { name: 'Create new playlist…' })).toBeVisible();
  await query.fill('no match');
  await expect(menu.getByRole('status')).toHaveText('No matching playlists.');
  await query.press('Escape');
  await expect(menu).toBeHidden();
  await page.getByText('Night Frequency').first().click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'Add to playlist', exact: true }).click();
  await expect(query).toHaveValue('');
});
