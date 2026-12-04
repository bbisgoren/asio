<p align="center">
  <a href="README.md">English</a> · <b>Türkçe</b>
</p>

<p align="center">
  <img src="assets/banner.png" alt="Bir çalma listesi gösteren ASIO" width="100%">
</p>

<p align="center">
  ASIO; Spotify, YouTube Music ve Apple Music kitaplıklarını bilgisayarındaki ses dosyalarının yanına koyan bir Windows müzik istemcisidir.
</p>

<p align="center">
  <a href="https://github.com/bbisgoren/asio/actions/workflows/ci.yml"><img src="https://github.com/bbisgoren/asio/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="Lisans: MIT">
  <img src="https://img.shields.io/badge/version-0.1.1-informational" alt="Sürüm 0.1.1">
  <img src="https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-0078D4" alt="Windows 10 ve 11">
</p>

<p align="center">
  <a href="#indirme">İndirme</a> ·
  <a href="#önizleme">Önizleme</a> ·
  <a href="#bellek-kullanımı">Bellek</a> ·
  <a href="#özellikler">Özellikler</a> ·
  <a href="#mimari">Mimari</a> ·
  <a href="#kaynaktan-derleme">Derleme</a> ·
  <a href="#yol-haritası">Yol haritası</a> ·
  <a href="docs/TECHNICAL.md">Teknik notlar (İngilizce)</a>
</p>

## İndirme

Windows 10 ve 11 için [ASIO 0.1](https://github.com/bbisgoren/asio/releases/tag/v0.1).

| Bilgisayar | Kurulum | Taşınabilir |
| --- | --- | --- |
| 64 bit (Intel, AMD) | [Setup x64](https://github.com/bbisgoren/asio/releases/download/v0.1/ASIO-0.1-Setup-x64.exe) | [Portable x64](https://github.com/bbisgoren/asio/releases/download/v0.1/ASIO-0.1-Portable-x64.exe) |
| 32 bit | [Setup ia32](https://github.com/bbisgoren/asio/releases/download/v0.1/ASIO-0.1-Setup-ia32.exe) | [Portable ia32](https://github.com/bbisgoren/asio/releases/download/v0.1/ASIO-0.1-Portable-ia32.exe) |
| ARM64 (denenmedi) | [Setup arm64](https://github.com/bbisgoren/asio/releases/download/v0.1/ASIO-0.1-Setup-arm64.exe) | [Portable arm64](https://github.com/bbisgoren/asio/releases/download/v0.1/ASIO-0.1-Portable-arm64.exe) |

Paketlerde Windows kod imzası yoktur; SmartScreen uyarı verebilir. Sağlama toplamları [SHA256SUMS.txt](https://github.com/bbisgoren/asio/releases/download/v0.1/SHA256SUMS.txt) dosyasındadır.

## Önizleme

![Çalma, arama, şarkı sözleri ve tema ayarları](assets/demo.gif)

[Tam kalite video (MP4, 40 sn, sessiz)](assets/demo.mp4). Bu sayfadaki her şey demo modunda kaydedildi. Şarkılar, sanatçılar ve sözler uydurmadır.

| | |
| --- | --- |
| ![Çalma listesi](assets/screenshots/playlist.png) | ![Arama sonuçları](assets/screenshots/search.png) |
| ![Sanatçı sayfası](assets/screenshots/artist.png) | ![Sıra paneli](assets/screenshots/queue.png) |
| ![Eşzamanlı sözler](assets/screenshots/lyrics.png) | ![Çalma listesi aktarımı](assets/screenshots/transfer.png) |
| ![Görünüm ayarları](assets/screenshots/appearance.png) | ![Açık tema](assets/screenshots/light.png) |

## Özellikler

### Kaynaklar

| Kaynak | Kitaplık ve listeler | Çalma | Geri yazma | Gereken |
| --- | --- | --- | --- | --- |
| Spotify | Var | ASIO içinde | Beğeniler ve listeler | Premium hesap, VMP imzalı derleme |
| YouTube Music | Var | ASIO içinde | Yok (salt okunur) | Reklamsız dinleme için Premium |
| Apple Music | Var | Yok, şarkı başka kaynaktan çalar | Beğeniler ve listeler | Apple hesabı |
| Bilgisayarındaki dosyalar | Var | ASIO içinde | Dosyalara dokunulmaz | FLAC, WAV, MP3, M4A, OGG, OPUS |

Spotify için API anahtarı veya Client ID gerekmez. ASIO'nun açtığı pencerede kendi hesabınla giriş yaparsın.

### Dinleme

Farklı kaynaklardaki şarkılar tek sırayı paylaşır. Sürükleyip yeniden sıralayabilir veya sıra bitince ASIO'nun benzer şarkılarla devam etmesini sağlayabilirsin. Oynatıcı çubuğu ve Ayarlar; uyku zamanlayıcısı, karıştırma ve tekrar seçeneklerini içerir. Sözler LRCLIB'den gelir. Zaman damgalı sözlerde bir satıra tıklayınca o ana atlanır.

### Kitaplık

Sanatçı ve albüm sayfaları, kaydedilen albümler ve takip edilen sanatçılar vardır. Spotify'da, Apple Music'te veya yalnız ASIO'da çalma listesi oluşturabilirsin. Aktarım ekranı herkese açık bir bağlantıyı okur, şarkıları ISRC ve ad benzerliğiyle eşleştirir ve seçtiğin hedefe kopyalar. Kenar çubuğunda bir listeye sağ tıklayınca çalma, karıştırma, kişiselleştirme, sabitleme ve (yerel listelerde) silme seçenekleri açılır.

### Masaüstü

Pencere kapanınca tepside çalmaya devam etme, mini oynatıcı ve genel medya tuşları, Windows ile başlatma (paketlenmiş sürümler) ve ağdaki diğer cihazları kontrol etme. Koyu ve açık tema vardır. Pencere daraldıkça düzen tam, kompakt ve mobil arasında değişir. Arayüz İngilizce ve Türkçedir (Ayarlar > Görünüm > Dil).

### Güncellemeler

Kurulu sürüm yeni GitHub sürümlerini kendiliğinden indirir ve yeniden başlatınca kurar. Taşınabilir sürüm kendini güncellemez.

## Bellek kullanımı

![Boştaki bellek: ASIO 95 MB, YouTube Music web 441 MB, Spotify masaüstü 538 MB](assets/ram.png)

| Uygulama | Medyan | Üç ölçüm | İşlem sayısı | Oturum |
| --- | ---: | ---: | ---: | --- |
| ASIO 0.1 (x64) | 95 MB | 93 - 116 | 4 | Hesap verisi kayıtlı; ölçüm sırasında Spotify oturumu doğrulanmadı |
| YouTube Music web (Brave) | 441 MB | 437 - 445 | 10 | Giriş yapılmış, ayrı profil |
| Spotify masaüstü 1.3.12 | 538 MB | 537 - 544 | 7 | Kurulu uygulama, giriş yapılmış |

Bunlar boştaki değerlerdir. Çalma sırasında ölçüm yapılmadı; ASIO, Spotify çalarken gizli bir web oynatıcı açtığı için belirgin biçimde daha fazla bellek kullanır. Görünür pencere yoktu (ASIO gizli, Spotify simge durumunda, Brave arayüzsüz). YouTube Music'in resmî masaüstü istemcisi olmadığından web sürümü ölçüldü.

Yöntem: açılıştan 100 saniye sonra her uygulamanın işlemlerinin özel çalışma kümesi toplandı. 4 Aralık 2026, Windows 11 Pro, Ryzen 9 9955HX, 32 GB RAM, ASIO 0.1'in önceki Türkçe derlemesi. Sonuçlar donanıma, hesaba ve sürüme göre değişir.

## Mimari

![Mimari şeması](assets/architecture.png)

Arayüzün Node API'lerine erişimi yoktur. Her istek `preload.ts` köprüsünden ana işleme gider. Spotify sesi, görünmez bir penceredeki web oynatıcıdan gelir; pencere 90 saniye hareketsizlikten sonra kapanır. Ayrıntılar [teknik notlarda](docs/TECHNICAL.md).

## Kaynaktan derleme

### Gereksinimler

- Windows 10 veya 11 (x64)
- Node.js 22 LTS ve npm 10 (Node 26'da Electron açılamadı)
- Git
- Spotify sesi için: Python 3 ve ücretsiz Castlabs EVS hesabı

### Çalıştırma

```powershell
git clone https://github.com/bbisgoren/asio.git
cd asio
npm install
npm run dev
```

Hiçbir hesap bağlamadan arayüzü tarayıcıda denemek için:

```powershell
npm run dev:renderer
```

Ardından `http://localhost:5173` adresini aç.

### Spotify için Widevine imzası

Spotify sesi yalnız VMP imzalı uygulamalara lisanslar; bu yüzden ASIO [Castlabs Electron](https://github.com/castlabs/electron-releases) kullanır. İmzasız derlemede Spotify şarkıları çalmaz; diğer kaynaklar çalışır.

```powershell
python -m venv .venv-evs
.venv-evs\Scripts\python -m pip install castlabs-evs
.venv-evs\Scripts\python -m castlabs_evs.account signup
.venv-evs\Scripts\python -m castlabs_evs.vmp sign-pkg node_modules\electron\dist
```

Hesabın varsa `signup` yerine `reauth` kullan. Electron her yeniden kurulduğunda son komutu tekrarla.

### Paketleme

```powershell
npm run dist:win
```

NSIS kurulum dosyası ve taşınabilir `.exe` `release/` klasörüne yazılır. Paketleme VMP imzasını uygular (`scripts/evs-sign.cjs`) ve doğrulayamazsa durur.

Otomatik güncellemenin çalışması için GitHub sürümünün etiketi `package.json` sürümüyle aynı olmalı (ör. `v0.2.0`) ve sürüme kurulum dosyası, `.blockmap` ve `latest.yml` eklenmelidir.

## Kullanım

Hesapları Ayarlar > Bağlantılar bölümünden bağla. Müzik klasörlerini Bilgisayarım sayfasından ekle. Kendi Spotify geliştirici uygulamanı kullanmak için Client ID'yi Ayarlar > Gelişmiş bölümüne gir (Redirect URI: `http://127.0.0.1:43821/callback`).

| Kısayol | İşlem |
| --- | --- |
| `Space` | Oynat / duraklat |
| `Ctrl+K` | Arama kutusu |
| `←` `→` | 5 saniye sar |
| `Ctrl+←` `Ctrl+→` | Önceki / sonraki şarkı |
| `Ctrl+↑` `Ctrl+↓` | Ses düzeyi |
| `M` `S` `R` | Sessiz, karıştır, tekrar |
| `F` `L` `Q` | Tam ekran, sözler, sıra |
| `Alt+←` `Alt+→` | Geri / ileri |
| `?` | Kısayol listesi |

## Yol haritası

- [ ] Podcast arama ve çalma
- [ ] Ses düzeyi eşitleme
- [ ] Kitaplıkta arama, sıralama ve klasörler
- [ ] Yerel dinleme istatistikleri
- [x] Seçilebilir Türkçe dil
- [ ] Çalma sırasında bellek ölçümü
- [ ] Desteklenen bir Electron sürümüne geçiş (34 artık güncelleme almıyor)
- [ ] Yerel ağ kontrolünde şifreleme

## Bilinen sınırlar

- Spotify ve YouTube Music desteği resmî olmayan web uçlarına dayanır. Bu hizmetler değişince bozulabilir; kullanım koşullarından doğan risk sana aittir.
- Yerel ağ cihaz kontrolü şifreli değildir. Güvenmediğin ağlarda Ayarlar > Uygulama bölümünden kapat.
- Çevrimdışı indirme yoktur.

## Katkı

Hata bildirimi ve pull request için [CONTRIBUTING.md](CONTRIBUTING.md).

## Yasal

ASIO bağımsız bir açık kaynak projesidir. Spotify AB, Google LLC veya Apple Inc. ile bağlantılı değildir. Ticari markalar sahiplerine aittir.

## Lisans

[MIT](LICENSE)
