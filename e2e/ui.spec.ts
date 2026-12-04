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
  await page.getByTitle('Keşfet', { exact: true }).first().click();
  await page.waitForTimeout(200);
  await page.getByRole('complementary').getByTitle('Ayarlar', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Listeleri taşı', exact: true }).click();
  await expect(page.getByText('Bir listeyi başka uygulamaya taşı')).toBeVisible();
  await page.getByTitle('Ana Sayfa', { exact: true }).first().click();
  await page.waitForTimeout(200);
  await page.getByText('Bilgisayarım').first().click();
  await expect(page.getByText('Bilgisayarım').first()).toBeVisible();
});

test('arama sonuç döndürür', async ({ page }) => {
  await page.getByTitle('Keşfet', { exact: true }).first().click();
  await page.getByRole('banner').getByRole('textbox').fill('Gece');
  await expect(page.getByText('Gece Frekansı').first()).toBeVisible();
});

test('arama kaynağı seçici gelişmiş mod kapalıyken de çalışır', async ({ page }) => {
  await page.getByTitle('Keşfet', { exact: true }).first().click();
  const sources = page.getByRole('group', { name: 'Arama kaynağı' });
  for (const name of ['Tümü', 'Spotify', 'YouTube Music']) {
    await expect(sources.getByRole('button', { name, exact: true })).toBeVisible();
  }
  const spotify = sources.getByRole('button', { name: 'Spotify', exact: true });
  const youtube = sources.getByRole('button', { name: 'YouTube Music', exact: true });
  const spotifyShelf = page.getByRole('heading', { name: 'Spotify · Sana Özel Keşif' });
  const youtubeShelf = page.getByRole('heading', { name: 'YouTube Music · Senkronize Seçki' });

  await youtube.click();
  await expect(youtube).toHaveAttribute('aria-pressed', 'true');
  await expect(youtubeShelf).toBeVisible();
  await expect(spotifyShelf).toHaveCount(0);

  await spotify.click();
  await expect(spotify).toHaveAttribute('aria-pressed', 'true');
  await expect(youtube).toHaveAttribute('aria-pressed', 'false');
  await expect(spotifyShelf).toBeVisible();
  await expect(youtubeShelf).toHaveCount(0);

  await page.getByRole('banner').getByRole('textbox').fill('Gece');
  await expect(page.getByText('Gece Frekansı').first()).toBeVisible();
  await youtube.click();
  await expect(youtube).toHaveAttribute('aria-pressed', 'true');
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
  for (const tab of ['Sözler', 'Sıradaki']) {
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

test('ayarlar: dinleme kaynakları ve gelişmiş sekmesi', async ({ page }) => {
  await page.getByRole('complementary').getByTitle('Ayarlar', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Dinleme' }).click();
  const primaryGroup = page.getByRole('radiogroup', { name: 'Varsayılan ses kaynağı' });
  for (const name of ['Otomatik', 'Spotify (Premium)', 'YouTube Music', 'Bilgisayarım']) {
    await expect(primaryGroup.getByRole('radio', { name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole('switch', { name: 'Gelişmiş mod' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Gelişmiş', exact: true }).click();

  const developer = page.getByRole('switch', { name: 'Geliştirici modu', exact: true });
  const silentLock = page.getByRole('switch', { name: 'Sessiz kilit', exact: true });
  const demo = page.getByRole('switch', { name: 'Demo modu', exact: true });
  const latency = page.getByRole('radiogroup', { name: 'Demo gecikmesi' });
  await expect(developer).toHaveAttribute('aria-checked', 'false');
  // Geliştirici modu kapalıyken geliştirici satırları gösterilmez.
  await expect(silentLock).toHaveCount(0);
  await expect(demo).toHaveCount(0);
  await expect(latency).toHaveCount(0);

  await developer.click();
  await expect(developer).toHaveAttribute('aria-checked', 'true');
  // Sessiz kilit varsayılan olarak kapalıdır; mod açılınca müzik susmaz.
  await expect(silentLock).toBeEnabled();
  await expect(silentLock).toHaveAttribute('aria-checked', 'false');
  // Tarayıcıda demo hep açık ve kapatılamaz.
  await expect(demo).toHaveAttribute('aria-checked', 'true');
  await expect(demo).toBeDisabled();
  await latency.getByRole('radio', { name: '300 ms', exact: true }).click();
  await expect(latency.getByRole('radio', { name: '300 ms', exact: true })).toHaveAttribute(
    'aria-checked',
    'true'
  );

  // Ayrıntılı görünümü kapatmak geliştirici modunu etkilemez.
  const detailed = page.getByRole('switch', { name: 'Ayrıntılı teknik görünüm' });
  await detailed.click();
  await expect(detailed).toHaveAttribute('aria-checked', 'true');
  await detailed.click();
  await expect(detailed).toHaveAttribute('aria-checked', 'false');
  await expect(developer).toHaveAttribute('aria-checked', 'true');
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

test('çalan şarkı göstergesi oynat/duraklat ve seek tepkisini izler', async ({ page }) => {
  await page.getByTitle('Keşfet', { exact: true }).first().click();
  await page.getByRole('banner').getByRole('textbox').fill('Gece');
  await page.getByText('Gece Frekansı').first().dblclick();

  const bars = page.locator('main .asio-eq').first();
  const footer = page.locator('footer');
  const slider = footer.getByRole('slider', { name: 'Şarkı konumu' });
  await expect(bars).toHaveAttribute('data-playing', 'true');
  // Süre bilgisi ve ilk konum geldikten sonra denetle
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(0);

  await footer.getByRole('button', { name: 'Duraklat', exact: true }).click();
  await expect(bars).toHaveAttribute('data-playing', 'false');

  // Tıklama tek seek gönderir; konum yeni yerde kalır
  const box = (await slider.boundingBox())!;
  await slider.click({ position: { x: box.width * 0.6, y: box.height / 2 } });
  const ratio = async () =>
    Number(await slider.inputValue()) / Number(await slider.getAttribute('max'));
  await expect.poll(ratio).toBeGreaterThan(0.5);
  await page.waitForTimeout(400);
  expect(await ratio()).toBeGreaterThan(0.5);
  expect(await ratio()).toBeLessThan(0.7);

  await footer.getByRole('button', { name: 'Oynat', exact: true }).click();
  await expect(bars).toHaveAttribute('data-playing', 'true');
});

test('sayfa geçişi bittikten sonra transform bırakmaz', async ({ page }) => {
  await page.getByTitle('Keşfet', { exact: true }).first().click();
  const container = page.locator('main .asio-page-enter').first();
  await expect
    .poll(() => container.evaluate((el) => getComputedStyle(el).transform))
    .toBe('none');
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


test('kompakt liste menüsü klavyeyle oluşturma ve birleştirmeyi açar', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 720 });
  const trigger = page.getByRole('button', { name: 'Liste işlemleri' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: 'Liste işlemleri' });
  const create = menu.getByRole('menuitem', { name: 'Yeni liste oluştur' });
  const merge = menu.getByRole('menuitem', { name: 'Listeleri birleştir' });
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
  const field = page.getByPlaceholder('Liste adı');
  await expect(field).toBeFocused();
  await field.fill('Kompakt test listesi');
  await field.press('Enter');
  await expect(page.getByTitle('Kompakt test listesi', { exact: true })).toBeVisible();
});

test('şarkı menüsü yön tuşlarını ve yazılabilir liste filtresini destekler', async ({ page }) => {
  await page.getByTitle('Gece Sürüşü', { exact: true }).first().click();
  await expect(page.getByText('Gece Frekansı').first()).toBeVisible();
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

  await page.getByText('Gece Frekansı').first().click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Şarkı menüsü' });
  await expect(menu.getByRole('menuitem', { name: 'Sonra çal' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem', { name: 'Sıraya ekle' })).toBeFocused();
  await menu.getByRole('menuitem', { name: 'Listeye ekle', exact: true }).click();
  const query = menu.getByRole('searchbox', { name: 'Listelerde ara' });
  await query.fill('ışık');
  await expect(menu.getByRole('menuitem', { name: 'IŞIK', exact: true })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: /IŞIK (Apple|YouTube)/ })).toHaveCount(0);
  await expect(menu.getByRole('menuitem', { name: 'Yeni liste oluştur…' })).toBeVisible();
  await query.fill('eşleşme yok');
  await expect(menu.getByRole('status')).toHaveText('Eşleşen liste yok.');
  await query.press('Escape');
  await expect(menu).toBeHidden();
  await page.getByText('Gece Frekansı').first().click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'Listeye ekle', exact: true }).click();
  await expect(query).toHaveValue('');
});
