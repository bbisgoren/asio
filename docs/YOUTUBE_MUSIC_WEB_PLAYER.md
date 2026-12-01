# YouTube Music Web Player (Dahili Oynatıcı)

ASIO, YouTube Music parçalarını **harici bir tarayıcı (Edge/Chrome) açmadan** doğrudan kendi içindeki gizli, düşük bellekli bir Electron `BrowserWindow` (`persist:asio-ytmusic`) üzerinden oynatabilir.

## Nasıl Çalışır?
- **Yalnızca Ses Kipi (Düşük RAM):** `music.youtube.com` yüklenirken CSS, yazı tipleri, kapak görselleri/küçük resimler, telemetri ve reklam alanları ağ katmanında (`session.webRequest.onBeforeRequest`) engellenir; DOM tarafında `display: none` uygulanarak düzen/boyama (layout/paint) maliyeti ortadan kaldırılır.
- **Akıllı Boşta Kapanma:** 90 saniye boyunca oynatma yapılmadığında veya Spotify / Bilgisayarım kaynağına geçildiğinde pencere yok edilerek **0 MB** bellek tüketimine düşer.
- **Yedek Akış (Fallback):** Web Player başlatılamazsa veya demo modundaysa ASIO otomatik olarak dahili `LocalAudioProxy` (`SabrStream` / chunked stream) yoluna düşer.

---

## YouTube Premium ve Ücretsiz Hesap Notları (GitHub Release / README İçin)

> [!NOTE]
> **Varsayılan Senaryo — YouTube Premium:**
> ASIO, YouTube Music Web Player modunda kullanıcının **YouTube Premium** hesabına sahip olduğunu varsayar. Premium hesapla oturum açıldığında şarkılar reklamsız ve kesintisiz çalar; dinleme geçmişiniz YouTube Music hesabınıza işlenir.

- **YouTube Premium Olmayan / Ücretsiz Hesaplar İçin Otomatik Koruma:**
  - Şarkı öncesinde veya ortasında reklam (`#movie_player.ad-showing`) algılandığında ses otomatik olarak **susturulur (`muted = true`)**.
  - **"Reklamı Atla" (Skip Ad)** düğmesi görünür görünmez otomatik olarak tıklanır.
  - Reklam bittiğinde kullanıcının ASIO içindeki hedef ses seviyesi ve oynatma hızı otomatik olarak geri yüklenir.
