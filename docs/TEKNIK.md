# Teknik rehber

## Klasör yapısı

```text
electron/
  main.ts              pencere, tepsi, IPC işleyicileri
  preload.ts           window.asio köprüsü
  types.ts             ortak veri ve ayar modelleri
  playbackRules.ts     kaynak seçimi ve karıştırma kuralları
  windowSecurity.ts    gezinme ve dış bağlantı kuralları
  services/            kaynaklar, depo, eşitleme, cihaz kontrolü
src/
  components/ pages/ hooks/ lib/
  store/useAppStore.ts Zustand durumu ve ses yönetimi
  data/                demo köprüsü ve kurgu içerik
tests/                 birim testleri (node:test, tsx)
e2e/                   Playwright senaryoları (demo köprüsü)
scripts/evs-sign.cjs   paketleme sonrası VMP imzası
```

## Süreçler

Arayüz `contextBridge` ile verilen `window.asio` nesnesini kullanır. Tarayıcıda bu nesne yoksa `src/data/demoData.ts` aynı arayüzü kurgu verilerle sağlar. Testler ve ekran görüntüleri bu köprüyü kullanır.

## Kaynak seçimi

`electron/playbackRules.ts` üç kural uygular: oturumda şarkı için yapılan açık seçim geçerlidir; kaynak elle seçildiyse o kullanılır; otomatik modda şarkıya kayıtlı tercih uygulanır.

## Spotify

Giriş, uygulama içindeki bir pencerede Spotify web oturumuyla yapılır. Çalma `spotifyInternalPlayer.ts` içindeki gizli pencerede yürür. Arama, sanatçı ve albüm verisi web oynatıcının kullandığı uçlardan okunur. Bu uçlar belgelenmemiştir ve sorgu özetleri değişebilir.

## Veri ve güvenlik

Kitaplık atomik olarak yazılır ve `.bak` yedeğinden kurtarılır. Oturum anahtarları Electron `safeStorage` (Windows DPAPI) ile şifrelenir. Şifreleme yoksa diske yazılmaz.

Cihaz kontrolü sunucusu 43825-43835 aralığındaki ilk boş portu dinler. Yalnız yerel ağ adreslerini kabul eder, web sayfalarından gelen istekleri reddeder ve PIN ile eşleşme ister. Trafik şifresizdir.

## Komutlar

| Komut | İş |
| --- | --- |
| `npm run typecheck` | Tip denetimi |
| `npm test` | Birim testleri |
| `npx playwright test` | Arayüz senaryoları; `npm run dev:renderer` açık olmalı, Chrome gerekir |
| `npm run build` | Arayüz ve Electron derlemesi |
| `npm run dist:win` | Windows paketi |
