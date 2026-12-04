<p align="center">
  <img src="assets/banner.png" alt="ASIO: çalma listesi ekranı" width="100%">
</p>

<p align="center">
  ASIO, Spotify, YouTube Music ve Apple Music kitaplıklarını bilgisayarındaki ses dosyalarıyla aynı arayüzde toplayan bir Windows müzik istemcisidir.
</p>

<p align="center">
  <a href="https://github.com/bbisgoren/asio/actions/workflows/ci.yml"><img src="https://github.com/bbisgoren/asio/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/lisans-MIT-blue" alt="Lisans: MIT">
  <img src="https://img.shields.io/badge/s%C3%BCr%C3%BCm-0.1.0-informational" alt="Sürüm 0.1.0">
  <img src="https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-0078D4" alt="Windows 10 ve 11">
  <img src="https://img.shields.io/badge/Electron-34-47848F?logo=electron&logoColor=white" alt="Electron 34">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" alt="React 19">
  <img src="https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white" alt="TypeScript 5">
</p>

<p align="center">
  <a href="#indir">İndir</a> ·
  <a href="#önizleme">Önizleme</a> ·
  <a href="#bellek-kullanımı">Bellek</a> ·
  <a href="#özellikler">Özellikler</a> ·
  <a href="#mimari">Mimari</a> ·
  <a href="#kurulum">Kurulum</a> ·
  <a href="#yol-haritası">Yol haritası</a> ·
  <a href="docs/TEKNIK.md">Teknik rehber</a>
</p>

## İndir

[ASIO 0.1.0](https://github.com/bbisgoren/asio/releases/tag/v0.1.0), Windows 10 ve 11.

| Bilgisayar | Kurulum | Taşınabilir |
| --- | --- | --- |
| 64 bit (Intel, AMD) | [Setup x64](https://github.com/bbisgoren/asio/releases/download/v0.1.0/ASIO-0.1.0-Setup-x64.exe) | [Portable x64](https://github.com/bbisgoren/asio/releases/download/v0.1.0/ASIO-0.1.0-Portable-x64.exe) |
| 32 bit | [Setup ia32](https://github.com/bbisgoren/asio/releases/download/v0.1.0/ASIO-0.1.0-Setup-ia32.exe) | [Portable ia32](https://github.com/bbisgoren/asio/releases/download/v0.1.0/ASIO-0.1.0-Portable-ia32.exe) |
| ARM64 (denenmedi) | [Setup arm64](https://github.com/bbisgoren/asio/releases/download/v0.1.0/ASIO-0.1.0-Setup-arm64.exe) | [Portable arm64](https://github.com/bbisgoren/asio/releases/download/v0.1.0/ASIO-0.1.0-Portable-arm64.exe) |

Paketlerde Windows kod imzası yoktur, SmartScreen uyarı gösterebilir. Dosya özetleri [SHA256SUMS.txt](https://github.com/bbisgoren/asio/releases/download/v0.1.0/SHA256SUMS.txt) içindedir.

## Önizleme

![Çalma, arama, sözler ve tema ayarları](assets/demo.gif)

[Yüksek kaliteli video (MP4, 41 sn, sessiz)](assets/demo.mp4). Bu sayfadaki bütün görüntüler demo modundan alındı; şarkılar, sanatçılar ve sözler kurgudur.

| | |
| --- | --- |
| ![Çalma listesi](assets/screenshots/playlist.png) | ![Arama sonuçları](assets/screenshots/search.png) |
| ![Sanatçı sayfası](assets/screenshots/artist.png) | ![Sıra paneli](assets/screenshots/queue.png) |
| ![Zamanlı şarkı sözleri](assets/screenshots/lyrics.png) | ![Liste taşıma](assets/screenshots/transfer.png) |
| ![Görünüm ayarları](assets/screenshots/appearance.png) | ![Açık tema](assets/screenshots/light.png) |

## Özellikler

### Kaynaklar

| Kaynak | Kitaplık ve listeler | Çalma | Yazma | Gereken |
| --- | --- | --- | --- | --- |
| Spotify | Var | ASIO içinde | Beğeni ve listeler | Premium hesap, VMP imzalı derleme |
| YouTube Music | Var | ASIO içinde | Yok (salt okunur) | Reklamsız dinleme için Premium |
| Apple Music | Var | Yok; şarkı başka bir kaynaktan çalınır | Beğeni ve listeler | Apple hesabı |
| Bilgisayarındaki dosyalar | Var | ASIO içinde | Dosyalara dokunulmaz | FLAC, WAV, MP3, M4A, OGG, OPUS |

Spotify için API anahtarı ya da Client ID gerekmez. Açılan pencerede kendi hesabınla giriş yaparsın.

### Dinleme

Farklı kaynaklardan gelen şarkılar aynı kuyrukta çalar. Sıradaki şarkıları sürükleyerek yeniden dizebilir, kuyruk bitince benzer şarkılarla devam etmesini isteyebilirsin. Uyku zamanlayıcısı, karıştırma ve tekrar modları çalar çubuğundan ve Ayarlar'dan yönetilir. Şarkı sözleri LRCLIB'den gelir; zaman damgalı sözlerde bir satıra tıklamak şarkıyı o noktaya sarar.

### Kitaplık

Sanatçı ve albüm sayfaları, kaydedilen albümler ve takip edilen sanatçılar vardır. Listeyi Spotify'da, Apple Music'te ya da yalnız ASIO'da oluşturabilirsin. Liste taşıma ekranı herkese açık bir bağlantıyı okur, şarkıları ISRC ve ad benzerliğiyle eşleştirir ve seçtiğin hedefe aktarır.

### Masaüstü

Kapatınca tepside çalmaya devam etme, mini oynatıcı, genel medya tuşları, Windows ile başlatma (paketli sürümde), yerel ağdan cihaz kontrolü, koyu ve açık tema. Pencere daraldıkça düzen tam, kompakt ve mobil görünüme geçer. Arayüz şimdilik yalnız Türkçedir.

## Bellek kullanımı

![Boşta bellek: ASIO 95 MB, YouTube Music web 441 MB, Spotify masaüstü 538 MB](assets/ram.png)

| Uygulama | Ortanca | Üç tur | Süreç | Oturum |
| --- | ---: | ---: | ---: | --- |
| ASIO 0.1.0 (x64) | 95 MB | 93 - 116 | 4 | Hesap bilgileri kayıtlı; Spotify oturumu ölçüm sırasında doğrulanmadı |
| YouTube Music web (Brave) | 441 MB | 437 - 445 | 10 | Giriş yapılı, ayrı profil |
| Spotify masaüstü 1.3.12 | 538 MB | 537 - 544 | 7 | Kurulu uygulama, giriş yapılı |

Bu ölçüm yalnız boşta durumu gösterir. Müzik çalarken ölçüm yapılmadı; ASIO Spotify çalarken gizli bir web oynatıcı daha açtığı için kullanımı belirgin biçimde artar. Pencereler ekranda görünmüyordu (ASIO gizli, Spotify simge durumunda, Brave başsız). YouTube Music'in resmî masaüstü istemcisi olmadığı için web sürümü ölçüldü.

Yöntem: her uygulama açıldıktan 100 saniye sonra, süreçlerinin özel çalışma kümesi toplandı. 4 Aralık 2026, Windows 11 Pro, Ryzen 9 9955HX, 32 GB RAM. Sonuçlar bilgisayara, hesaba ve sürüme göre değişir.

## Mimari

```mermaid
flowchart TD
  UI[React arayüzü] --> P[preload: window.asio]
  P --> M[Electron ana süreç]
  M --> S[Spotify: gizli web oynatıcı, Widevine]
  M --> Y[YouTube Music: web oynatıcı ve yedek akış]
  M --> A[Apple Music: kitaplık ve listeler]
  M --> L[Yerel dosyalar: tarayıcı ve ses sunucusu]
  M --> D[(Yerel depo: JSON ve DPAPI)]
  M --> N[Yerel ağ cihaz kontrolü]
```

![Mimari görseli](assets/architecture.png)

Arayüz Node API'lerine erişmez; her istek `preload.ts` içindeki köprüden ana sürece gider. Spotify sesi, görünmeyen bir pencerede çalışan web oynatıcıdan gelir ve 90 saniye boşta kalınca pencere kapatılır. Ayrıntılar [teknik rehberde](docs/TEKNIK.md).

## Kurulum

### Gereksinimler

- Windows 10 veya 11 (x64)
- Node.js 22 LTS ve npm 10 (Node 26'da Electron arşivi açılırken sorun görüldü)
- Git
- Spotify'dan ses almak için Python 3 ve ücretsiz bir Castlabs EVS hesabı

### Çalıştırma

```powershell
git clone https://github.com/bbisgoren/asio.git
cd asio
npm install
npm run dev
```

Hesap bağlamadan arayüzü denemek için tarayıcıda demo modu:

```powershell
npm run dev:renderer
```

Sonra `http://localhost:5173` adresini aç.

### Spotify için Widevine imzası

Spotify ses lisansını yalnız VMP imzalı uygulamalara verir. ASIO bu yüzden [Castlabs Electron](https://github.com/castlabs/electron-releases) kullanır. İmzasız derlemede Spotify şarkıları çalmaz, diğer kaynaklar çalışır.

```powershell
python -m venv .venv-evs
.venv-evs\Scripts\python -m pip install castlabs-evs
.venv-evs\Scripts\python -m castlabs_evs.account signup
.venv-evs\Scripts\python -m castlabs_evs.vmp sign-pkg node_modules\electron\dist
```

Hesabın varsa `signup` yerine `reauth` kullan. Son komutu Electron her yeniden kurulduğunda tekrarla.

### Kurulum paketi

```powershell
npm run dist:win
```

NSIS kurulum dosyası ve taşınabilir `.exe` `release/` klasörüne yazılır. Paketleme sırasında VMP imzası otomatik atılır (`scripts/evs-sign.cjs`), imza doğrulanmazsa paket üretilmez. Windows kod imzası yoktur, bu yüzden SmartScreen uyarı gösterebilir.

## Kullanım

Ayarlar > Bağlantılar bölümünden hesaplarını bağla. Yerel müzik için Bilgisayarım sayfasından klasör ekle. Spotify'da kendi geliştirici uygulamanı kullanmak istersen Client ID'yi Ayarlar > Gelişmiş altına girebilirsin (Redirect URI: `http://127.0.0.1:43821/callback`).

| Kısayol | İşlev |
| --- | --- |
| `Space` | Oynat veya duraklat |
| `Ctrl+K` | Arama kutusu |
| `←` `→` | 5 saniye geri veya ileri sar |
| `Ctrl+←` `Ctrl+→` | Önceki veya sonraki şarkı |
| `Ctrl+↑` `Ctrl+↓` | Ses |
| `M` `S` `R` | Sessize al, karıştır, tekrar |
| `F` `L` `Q` | Tam ekran, sözler, sıra |
| `Alt+←` `Alt+→` | Sayfalarda geri ve ileri |
| `?` | Kısayol listesi |

## Yol haritası

- [ ] Podcast arama ve dinleme
- [ ] Ses seviyesi eşitleme
- [ ] Kitaplıkta arama, sıralama ve klasörler
- [ ] Yerel dinleme istatistikleri
- [ ] İngilizce arayüz
- [ ] Çalma sırasında bellek ölçümü
- [ ] Desteklenen bir Electron sürümüne yükseltme (34 artık güncelleme almıyor)
- [ ] Yerel ağ kontrolünde şifreleme

## Bilinen sınırlar

- Spotify ve YouTube Music bağlantısı resmî olmayan web uçlarına dayanır. Bu servisler değişince bozulabilir ve kullanım koşulları açısından risk sana aittir.
- Yerel ağdan cihaz kontrolü şifresizdir. Güvenmediğin ağlarda Ayarlar > Uygulama altından kapat.
- Çevrimdışı indirme yoktur.

## Katkı

Hata bildirimi ve katkı adımları [CONTRIBUTING.md](CONTRIBUTING.md) dosyasında.

## Yasal not

ASIO bağımsız bir açık kaynak projesidir. Spotify AB, Google LLC ya da Apple Inc. ile bağlantısı yoktur. Ticari markalar sahiplerine aittir.

## Lisans

[MIT](LICENSE)
