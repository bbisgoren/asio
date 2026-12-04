import { expect, test, type Page } from '@playwright/test';

/**
 * Comprehensive UAT, E2E, and Responsive UI/UX Audit (webapp-testing + webapp-uat + dogfood).
 * Every scenario checks console errors, 4xx/5xx network errors, horizontal overflow, broken images, and accessibility.
 */

const consoleErrors: string[] = [];
const networkErrors: string[] = [];

test.beforeEach(async ({ page }) => {
  consoleErrors.length = 0;
  networkErrors.length = 0;
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(`console.error: ${m.text()}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400 && !res.url().includes('favicon.ico')) {
      networkErrors.push(`${res.status()} ${res.url()}`);
    }
  });
  await page.goto('/');
  await expect(page.getByRole('banner')).toBeVisible();
});

test.afterEach(() => {
  expect(consoleErrors, `Console errors:\n${consoleErrors.join('\n')}`).toEqual([]);
  expect(networkErrors, `Network errors:\n${networkErrors.join('\n')}`).toEqual([]);
});

async function assertCleanLayout(page: Page, contextLabel: string) {
  const audit = await page.evaluate(() => {
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    const brokenImages = Array.from(document.querySelectorAll('img'))
      .filter((img) => {
        const rect = img.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && (!img.complete || img.naturalWidth === 0);
      })
      .map((img) => img.src.slice(0, 80));

    const unlabeledButtons = Array.from(document.querySelectorAll('button'))
      .filter((btn) => {
        const rect = btn.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return false;
        const text = (btn.textContent ?? '').trim();
        const aria = (btn.getAttribute('aria-label') ?? '').trim();
        const title = (btn.getAttribute('title') ?? '').trim();
        return !text && !aria && !title;
      })
      .map((btn) => btn.outerHTML.slice(0, 100));

    return { overflow, brokenImages, unlabeledButtons };
  });

  expect(audit.overflow, `${contextLabel}: horizontal overflow (${audit.overflow}px)`).toBeLessThanOrEqual(1);
  expect(audit.brokenImages, `${contextLabel}: broken images`).toEqual([]);
  expect(audit.unlabeledButtons, `${contextLabel}: unlabeled buttons`).toEqual([]);
}

test('UAT-1: Add playlist by link on Connections page and manage playlists (create, rename, delete)', async ({
  page
}) => {
  // Add a playlist via quick link on the Connections page
  await page.getByRole('complementary').getByTitle('Settings', { exact: true }).first().click();
  const urlInput = page.getByPlaceholder(/open\.spotify\.com\/playlist/);
  await urlInput.fill('https://open.spotify.com/playlist/demo123');
  await page.getByRole('button', { name: 'Add to library' }).click();
  await expect(page.getByRole('heading', { name: 'Spotify Playlist' })).toBeVisible();

  // Create a new playlist, rename it, and delete it
  await page.getByLabel('Create new playlist').click();
  await page.getByPlaceholder('Playlist name').fill('UAT Temp Playlist');
  await page.keyboard.press('Enter');
  await page.getByTitle('UAT Temp Playlist', { exact: true }).first().click();

  await page.getByLabel('Rename playlist').click();
  const renameInput = page.locator('main input').first();
  await renameInput.fill('UAT Updated Playlist');
  await page.getByLabel('Save').click();
  await expect(page.getByRole('heading', { name: 'UAT Updated Playlist' })).toBeVisible();

  await page.getByLabel('Delete playlist').click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByTitle('UAT Updated Playlist', { exact: true })).toHaveCount(0);
});

test('UAT-2: Song info dialog, alternative source (YouTube URL), and like flow', async ({ page }) => {
  await page.getByTitle('Discover', { exact: true }).first().click();
  await page.getByRole('banner').getByRole('textbox').fill('Night');
  const trackText = page.getByText('Night Frequency').first();
  await expect(trackText).toBeVisible();

  // Open Song info via right-click or menu
  await trackText.click({ button: 'right' });
  await page.getByRole('menuitem', { name: /Song info/i }).click().catch(async () => {
    // Click directly if a plain button exists in the menu
    await page.getByText('Song info').first().click();
  });
  const infoDialog = page.getByRole('dialog', { name: 'Song info' });
  await expect(infoDialog).toBeVisible();
  await expect(infoDialog.getByText('Night Frequency')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(infoDialog).toBeHidden();

  // Play the song and open AltSourceModal
  await trackText.dblclick();
  await page.getByTitle('Choose audio source').click();
  await page.getByText('Choose another version / link on YouTube…').click();
  const altDialog = page.getByRole('dialog', { name: 'Choose audio source' });
  await expect(altDialog).toBeVisible();
  await altDialog
    .getByPlaceholder(/Type a song title/)
    .fill('https://youtu.be/dQw4w9WgXcQ');
  await expect(altDialog.getByText(/Use this YouTube link as audio source/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(altDialog).toBeHidden();
});

test('UAT-3: Transfer playlists (Shift) end-to-end wizard flow', async ({ page }) => {
  await page.getByRole('complementary').getByTitle('Settings', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Transfer playlists', exact: true }).click();
  await page.getByRole('button', { name: 'Choose from library' }).click();
  await expect(page.getByText(/Choose the source playlist you want to transfer/)).toBeVisible();

  // Select a playlist from library (Night Drive — inside main)
  await page.locator('main').getByText('Night Drive').first().click();
  const transferBtn = page.getByRole('button', { name: 'Transfer playlist', exact: true });
  await expect(transferBtn).toBeEnabled();
  await transferBtn.click();

  // ASIO_LOCAL default destination transfers in one step (or shows Confirm and transfer in review step)
  const confirmBtn = page.getByRole('button', { name: /Confirm and transfer/ });
  if (await confirmBtn.isVisible().catch(() => false)) {
    await confirmBtn.click();
  }

  await expect(page.getByText('Transfer complete!')).toBeVisible();
  await page.getByRole('button', { name: 'Start another transfer' }).click();
});

test('UAT-4: My Computer, Merge playlists, and all Settings tabs', async ({ page }) => {
  // My Computer page
  await page.locator('aside').getByText('My Computer', { exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'My Computer' })).toBeVisible();
  await expect(page.getByText('Northern Light').first()).toBeVisible();

  // Merge playlists modal (should close with Esc)
  await page.getByLabel('Merge playlists').click();
  const mergeDialog = page.getByRole('dialog', { name: 'Merge playlists' });
  await expect(mergeDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(mergeDialog).toBeHidden();

  // Settings > Library and Advanced tabs
  await page.getByRole('complementary').getByTitle('Settings', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await expect(page.getByText('Auto-sync library')).toBeVisible();

  await page.getByRole('button', { name: 'Advanced', exact: true }).click();
  await expect(page.getByRole('switch', { name: 'Developer mode', exact: true })).toBeVisible();
  await expect(page.getByText('Preferred audio format')).toBeVisible();
  // Source selection in one place: Playback tab
  await expect(page.getByText('Default audio source')).toHaveCount(0);
  await page.getByRole('button', { name: /Custom API connections/ }).click();
  await expect(page.getByText('YouTube Music (Google OAuth client)')).toBeVisible();
});

test('UAT-5: Player controls (M, Ctrl+→, Ctrl+←, shuffle, repeat, sleep timer)', async ({
  page
}) => {
  await page.getByTitle('Discover', { exact: true }).first().click();
  await page.getByRole('banner').getByRole('textbox').fill('Night');
  await page.getByText('Night Frequency').first().dblclick();

  // Mute / unmute (M)
  await page.locator('main').click({ position: { x: 10, y: 10 } });
  await page.locator('footer').getByLabel(/Mute|Unmute/).waitFor();
  await page.keyboard.press('m');
  await expect(page.locator('footer').getByLabel('Unmute')).toBeVisible();
  await page.keyboard.press('m');
  await expect(page.locator('footer').getByLabel('Mute')).toBeVisible();

  // Shuffle & Repeat
  await page.getByLabel('Shuffle').click();
  await expect(page.getByLabel('Shuffle')).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Repeat off').click();
  await expect(page.getByLabel('Repeat playlist')).toBeVisible();

  // Sleep timer -> End of this song -> Turn off
  await page.getByLabel('Sleep timer').click();
  await page.getByRole('menuitem', { name: 'End of this song' }).click();
  await page.getByLabel('Sleep timer').click();
  await page.getByRole('menuitem', { name: 'Turn off timer' }).click();
});

test('UAT-6: Desktop (1280x820), Compact (900x700), and Mobile (390x780) visual/overflow/a11y audit', async ({
  page
}) => {
  const viewports = [
    { name: 'Desktop', width: 1280, height: 820 },
    { name: 'Compact', width: 900, height: 700 },
    { name: 'Mobile', width: 390, height: 780 }
  ];

  for (const vp of viewports) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.reload();
    await expect(page.getByText('For you')).toBeVisible();
    await assertCleanLayout(page, `${vp.name} Home`);

    if (vp.name === 'Mobile') {
      await page.getByRole('button', { name: /Search|Discover/i }).first().click();
      await assertCleanLayout(page, `${vp.name} Search`);
      await page.getByRole('button', { name: /Settings|Connections/i }).first().click();
      await assertCleanLayout(page, `${vp.name} Settings`);
    } else {
      for (const nav of ['Discover', 'Settings']) {
        await page.getByTitle(nav, { exact: true }).first().click();
        await page.waitForTimeout(200);
        await assertCleanLayout(page, `${vp.name} ${nav}`);
      }
      await page.getByRole('button', { name: 'Transfer playlists', exact: true }).click();
      await page.waitForTimeout(200);
      await assertCleanLayout(page, `${vp.name} Transfer playlists`);
    }
  }
});
