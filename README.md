# ASIO — All Songs In One

**ASIO**, Spotify ve Apple Music kitaplıklarını, beğenilen şarkıları ve çalma listelerini tek masaüstü arayüzünde birleştiren, bilgisayarındaki yerel ses dosyalarıyla (`FLAC`, `WAV`, `MP3`, `M4A`, `OGG`, `OPUS`) çevrimiçi akışı aynı çalma kuyruğunda buluşturan açık kaynaklı bir **Windows masaüstü müzik istemcisidir**.

---

## Öne Çıkan Özellikler

- **Tek Birleşik Kitaplık ve Çift Yönlü Eşitleme:** Spotify (OAuth 2.0 PKCE) ve Apple Music (ücretsiz gömülü web girişi veya manuel anahtar) hesaplarındaki çalma listelerini ve beğenileri çeker; ASIO içinde yaptığın beğeni/liste değişikliklerini bağlı hesaplarına geri yazar.
- **Bilgisayarım (Kayıpsız Yerel Müzik):** Klasörlerini veya ses dosyalarını kopyalamadan olduğu yerden tarar (`ID3v2`, `FLAC STREAMINFO/Vorbis`, `WAV RIFF/INFO`, `M4A/MP4`, `OGG/Opus` etiket, süre ve gömülü kapak okuma). Şarkı bilgisayarında varsa önce kayıpsız yerel dosyadan, yoksa çevrimiçi kaynaktan otomatik çalar.
- **Listeleri Taşı (SongShift Tarzı Aktarım):** Giriş yapmadan bile herkese açık Spotify ve Apple Music liste/albüm bağlantılarını önizleyip ASIO yerel kitaplığına, Spotify'a veya Apple Music'e eşleştirerek aktarır.
- **Senkronize Şarkı Sözleri ve Tam Ekran Tuvali:** LRCLIB üzerinden saniyeye duyarlı tıkla-sar şarkı sözleri; **Kapak**, **Sanatçı** ve **Sözler** görünümlü sürükleyici tam ekran oynatıcı.
- **Uyarlanabilir v3 Arayüz:** Pencere boyutuna göre **Tam** (`≥1100px`), **Kompakt** (`720–1099px`) ve **Mobil** (`<720px`) düzene kesintisiz geçiş; Windows medya tuşları (`MediaSession`) desteği.
- **Yerel Güvenlik:** Hesap oturum anahtarları Windows **DPAPI** (`Electron safeStorage`) ile şifrelenerek yalnızca kendi bilgisayarında saklanır; kütüphane verisi atomik yazma ve `.bak` yedek kurtarma korumalıdır.

---

## Gereksinimler

- **Windows 10 / 11 (x64)**
- **Node.js 20+** ve **npm 10+**

---

## Kurulum ve Çalıştırma

```bash
# 1. Bağımlılıkları kur
npm install

# 2. Masaüstü uygulamasını geliştirme modunda başlat (Vite + Electron)
npm run dev
```

Yalnızca arayüzü tarayıcıda (sessiz **Demo Modu** ile) önizlemek için:

```bash
npm run dev:renderer
```

---

## Derleme ve Windows Kurulum Paketi (`.exe`)

```bash
# Tip kontrolü ve birim testleri
npm run typecheck
npm test

# Üretim derlemesi (dist + dist-electron)
npm run build

# Windows kurulum sihirbazı (NSIS .exe) ve taşınabilir (Portable .exe) paket üretimi
npm run dist:win
```

Üretilen kurulum ve taşınabilir `.exe` dosyaları `release/` klasörüne kaydedilir.

---

## Hesap Bağlama Notları

### Apple Music
1. **Ayarlar › Hesaplar** sekmesinden **Apple Music ile giriş yap** düğmesine tıkla.
2. Açılan pencerede Apple hesabınla giriş yaptığında oturum otomatik olarak bağlanır (\$99 Apple Developer üyeliği gerekmez).

### Spotify
1. [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) üzerinden ücretsiz bir uygulama oluştur.
2. **Redirect URI** alanına `http://127.0.0.1:43821/callback` adresini ekle.
3. Aldığın **Client ID** değerini **Ayarlar › Gelişmiş › Bağlantı ayarları** bölümüne yapıştırıp **Ayarlar › Hesaplar** sekmesinden **Spotify ile bağlan** düğmesine tıkla.

---

## Klavye Kısayolları

| Kısayol | İşlev |
| --- | --- |
| `Space` | Oynat / Duraklat |
| `Ctrl + K` | Hızlı arama kutusuna odaklan |
| `Esc` | Tam ekran oynatıcıdan veya açık pencerelerden çık |
| `Ctrl + Shift + G` | Geliştirici seçeneklerini aç / kapat |
| `Ctrl + Shift + D` | Demo modunu aç / kapat *(geliştirici modunda)* |

---

## Proje Yapısı

```text
ASIO/
├── electron/
│   ├── main.ts                 # Çerçevesiz Electron penceresi ve IPC işleyicileri
│   ├── preload.ts              # Tip güvenli window.asio köprüsü (contextBridge)
│   ├── types.ts                # Paylaşılan veri ve ayar modelleri
│   └── services/
│       ├── appleMusic.ts       # Apple Music API v1, gömülü web girişi ve link ayrıştırıcı
│       ├── audioProxy.ts       # Yerel HTTP Range ses ve gömülü kapak sunucusu
│       ├── audioQuality.ts     # Ses kalitesi ve codec seçici
│       ├── localMusic.ts       # Sıfır bağımlılıklı yerel ses tarayıcı ve etiket okuyucu
│       ├── matcher.ts          # ISRC + Jaro-Winkler çapraz platform eşleştirme motoru
│       ├── shiftEngine.ts      # Platformlar arası çalma listesi aktarım motoru
│       ├── spotify.ts          # Spotify OAuth 2.0 PKCE ve Web API istemcisi
│       ├── store.ts            # Atomik JSON + DPAPI şifreli yerel veri deposu
│       └── syncEngine.ts       # İki yönlü Pull / Outbox Push senkronizasyon motoru
├── src/
│   ├── components/             # Oynatıcı, kenar çubuğu, sağ tık menüsü, tam ekran, modallar
│   ├── pages/                  # Ana Sayfa, Keşfet, Bilgisayarım, Listeler, Taşıma, Ayarlar
│   ├── hooks/                  # Uyarlanabilir düzen ve senkronize şarkı sözü hook'ları
│   ├── store/useAppStore.ts    # Zustand durum yönetimi, Audio motoru ve MediaSession
│   └── data/                   # Çevrimdışı SVG kapak üreticisi ve telifsiz Demo köprüsü
├── build/                      # Uygulama ikonları (icon.ico, icon.png)
└── tests/                      # Birim testleri (matcher, shift, audioQuality, localMusic, store)
```

---

## Yasal Uyarı

Bu proje kişisel kullanım ve eğitim amacıyla geliştirilmiş bağımsız bir açık kaynak istemcisidir; Spotify AB, Apple Inc. veya Google LLC ile herhangi bir bağlantısı veya resmi ortaklığı yoktur. Tüm ticari markalar ilgili sahiplerine aittir.

## Lisans

[MIT](LICENSE)
