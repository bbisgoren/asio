import { expect, test, type Page } from '@playwright/test';

/**
 * Kapsamlı UAT, E2E ve Responsive UI/UX Denetimi (webapp-testing + webapp-uat + dogfood).
 * Her senaryoda konsol hataları, 4xx/5xx ağ hataları, yatay taşma, kırık görseller ve erişilebilirlik kontrol edilir.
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
  expect(consoleErrors, `Konsol hataları:\n${consoleErrors.join('\n')}`).toEqual([]);
  expect(networkErrors, `Ağ hataları:\n${networkErrors.join('\n')}`).toEqual([]);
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

  expect(audit.overflow, `${contextLabel}: yatay taşma (${audit.overflow}px)`).toBeLessThanOrEqual(1);
  expect(audit.brokenImages, `${contextLabel}: kırık görseller`).toEqual([]);
  expect(audit.unlabeledButtons, `${contextLabel}: etiketsiz butonlar`).toEqual([]);
}

test('UAT-1: Bağlantılar sayfasında link ile liste ekleme ve çalma listesi yönetimi (oluştur, yeniden adlandır, sil)', async ({
  page
}) => {
  // Bağlantılar sayfasında hızlı link ile liste ekle
  await page.getByRole('complementary').getByTitle('Ayarlar', { exact: true }).first().click();
  const urlInput = page.getByPlaceholder(/open\.spotify\.com\/playlist/);
  await urlInput.fill('https://open.spotify.com/playlist/demo123');
  await page.getByRole('button', { name: 'Kitaplığıma Ekle' }).click();
  await expect(page.getByRole('heading', { name: 'Spotify Liste' })).toBeVisible();

  // Yeni liste oluştur, adını değiştir, sil
  await page.getByLabel('Yeni liste oluştur').click();
  await page.getByPlaceholder('Liste adı').fill('UAT Geçici Liste');
  await page.keyboard.press('Enter');
  await page.getByTitle('UAT Geçici Liste', { exact: true }).first().click();

  await page.getByLabel('Liste adını değiştir').click();
  const renameInput = page.locator('main input').first();
  await renameInput.fill('UAT Güncel Liste');
  await page.getByLabel('Kaydet').click();
  await expect(page.getByRole('heading', { name: 'UAT Güncel Liste' })).toBeVisible();

  await page.getByLabel('Listeyi sil').click();
  await page.getByRole('button', { name: 'Sil', exact: true }).click();
  await expect(page.getByTitle('UAT Güncel Liste', { exact: true })).toHaveCount(0);
});

test('UAT-2: Şarkı bilgi penceresi, alternatif kaynak (YouTube URL) ve beğeni akışı', async ({ page }) => {
  await page.getByTitle('Keşfet', { exact: true }).first().click();
  await page.getByRole('banner').getByRole('textbox').fill('Gece');
  const trackText = page.getByText('Gece Frekansı').first();
  await expect(trackText).toBeVisible();

  // Sağ tık veya menü ile Şarkı bilgisi aç
  await trackText.click({ button: 'right' });
  await page.getByRole('menuitem', { name: /Şarkı bilgisi/i }).click().catch(async () => {
    // Menüde doğrudan buton varsa tıkla
    await page.getByText('Şarkı bilgisi').first().click();
  });
  const infoDialog = page.getByRole('dialog', { name: 'Şarkı bilgisi' });
  await expect(infoDialog).toBeVisible();
  await expect(infoDialog.getByText('Gece Frekansı')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(infoDialog).toBeHidden();

  // Şarkıyı çal ve AltSourceModal aç
  await trackText.dblclick();
  await page.getByTitle('Ses kaynağını seç').click();
  await page.getByText("YouTube'da başka sürüm / link seç…").click();
  const altDialog = page.getByRole('dialog', { name: 'Ses kaynağını seç' });
  await expect(altDialog).toBeVisible();
  await altDialog
    .getByPlaceholder(/Şarkı adı yaz/)
    .fill('https://youtu.be/dQw4w9WgXcQ');
  await expect(altDialog.getByText(/Bu YouTube bağlantısını ses kaynağı yap/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(altDialog).toBeHidden();
});

test('UAT-3: Listeleri Taşı (Shift) uçtan uca sihirbaz akışı', async ({ page }) => {
  await page.getByRole('complementary').getByTitle('Ayarlar', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Listeleri taşı', exact: true }).click();
  await page.getByRole('button', { name: 'Kitaplığından seç' }).click();
  await expect(page.getByText(/Aktarmak istediğin kaynak çalma listesini seç/)).toBeVisible();

  // Kitaplıktan bir liste seç (Gece Sürüşü — main içindeki)
  await page.locator('main').getByText('Gece Sürüşü').first().click();
  const transferBtn = page.getByRole('button', { name: /Listeyi Aktar/ });
  await expect(transferBtn).toBeEnabled();
  await transferBtn.click();

  // ASIO_LOCAL varsayılan hedefte tek adımda aktarılır (veya review adımında Onayla ve Aktar görünür)
  const confirmBtn = page.getByRole('button', { name: /Onayla ve Aktar/ });
  if (await confirmBtn.isVisible().catch(() => false)) {
    await confirmBtn.click();
  }

  await expect(page.getByText('Aktarım Tamamlandı!')).toBeVisible();
  await page.getByRole('button', { name: 'Yeni Aktarım Yap' }).click();
});

test('UAT-4: Bilgisayarım, Listeleri Birleştir ve Ayarlar tüm sekmeleri', async ({ page }) => {
  // Bilgisayarım sayfası
  await page.locator('aside').getByText('Bilgisayarım', { exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Bilgisayarım' })).toBeVisible();
  await expect(page.getByText('Kuzey Işığı').first()).toBeVisible();

  // Listeleri birleştir modalı (Esc ile kapanmalı)
  await page.getByLabel('Listeleri birleştir').click();
  const mergeDialog = page.getByRole('dialog', { name: 'Listeleri birleştir' });
  await expect(mergeDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(mergeDialog).toBeHidden();

  // Ayarlar > Kitaplık ve Gelişmiş sekmeleri
  await page.getByRole('complementary').getByTitle('Ayarlar', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Kitaplık' }).click();
  await expect(page.getByText('Kitaplığı otomatik güncelle')).toBeVisible();

  await page.getByRole('button', { name: 'Gelişmiş', exact: true }).click();
  await expect(page.getByRole('switch', { name: 'Geliştirici modu', exact: true })).toBeVisible();
  await expect(page.getByText('Dosya biçimi tercihi')).toBeVisible();
  // Kaynak seçimi tek yerde: Dinleme sekmesi
  await expect(page.getByText('Öncelikli ses kaynağı')).toHaveCount(0);
  await page.getByRole('button', { name: /Özel API bağlantıları/ }).click();
  await expect(page.getByText('YouTube Music (Google OAuth istemcisi)')).toBeVisible();
});

test('UAT-5: Oynatıcı denetimleri (M, Ctrl+→, Ctrl+←, karıştır, tekrar, uyku zamanlayıcısı)', async ({
  page
}) => {
  await page.getByTitle('Keşfet', { exact: true }).first().click();
  await page.getByRole('banner').getByRole('textbox').fill('Gece');
  await page.getByText('Gece Frekansı').first().dblclick();

  // Sessize al / aç (M)
  await page.locator('main').click({ position: { x: 10, y: 10 } });
  await page.locator('footer').getByLabel(/Sessize al|Sesi aç/).waitFor();
  await page.keyboard.press('m');
  await expect(page.locator('footer').getByLabel('Sesi aç')).toBeVisible();
  await page.keyboard.press('m');
  await expect(page.locator('footer').getByLabel('Sessize al')).toBeVisible();

  // Karıştır & Tekrar
  await page.getByLabel('Karıştır').click();
  await expect(page.getByLabel('Karıştır')).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Tekrar kapalı').click();
  await expect(page.getByLabel('Listeyi tekrarla')).toBeVisible();

  // Uyku zamanlayıcısı -> Bu şarkı bitince -> Kapat
  await page.getByLabel('Uyku zamanlayıcısı').click();
  await page.getByRole('menuitem', { name: 'Bu şarkı bitince' }).click();
  await page.getByLabel('Uyku zamanlayıcısı').click();
  await page.getByRole('menuitem', { name: 'Zamanlayıcıyı kapat' }).click();
});

test('UAT-6: Masaüstü (1280x820), Kompakt (900x700) ve Mobil (390x780) görsel/taşma/a11y denetimi', async ({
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
    await expect(page.getByText('Senin için')).toBeVisible();
    await assertCleanLayout(page, `${vp.name} Home`);

    if (vp.name === 'Mobile') {
      await page.getByRole('button', { name: /Ara|Keşfet/i }).first().click();
      await assertCleanLayout(page, `${vp.name} Search`);
      await page.getByRole('button', { name: /Ayarlar|Bağlantılar/i }).first().click();
      await assertCleanLayout(page, `${vp.name} Settings`);
    } else {
      for (const nav of ['Keşfet', 'Ayarlar']) {
        await page.getByTitle(nav, { exact: true }).first().click();
        await page.waitForTimeout(200);
        await assertCleanLayout(page, `${vp.name} ${nav}`);
      }
      await page.getByRole('button', { name: 'Listeleri taşı', exact: true }).click();
      await page.waitForTimeout(200);
      await assertCleanLayout(page, `${vp.name} Listeleri taşı`);
    }
  }
});
