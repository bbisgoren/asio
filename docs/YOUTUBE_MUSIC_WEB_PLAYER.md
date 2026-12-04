# YouTube Music Web Player (Dahili Oynatıcı)

ASIO, YouTube Music parçalarını **harici bir tarayıcı (Edge/Chrome) açmadan** doğrudan kendi içindeki gizli, düşük bellekli bir Electron `BrowserWindow` (`persist:asio-ytmusic`) üzerinden oynatabilir.

## Nasıl Çalışır?
- **Yalnızca Ses Kipi (Düşük RAM):** `music.youtube.com` yüklenirken CSS, yazı tipleri, kapak görselleri/küçük resimler ve telemetri ağ katmanında (`session.webRequest.onBeforeRequest`) engellenir; DOM tarafında `display: none` uygulanarak düzen/boyama (layout/paint) maliyeti ortadan kaldırılır.
- **Akıllı Boşta Kapanma:** 90 saniye boyunca oynatma yapılmadığında veya Spotify / Bilgisayarım kaynağına geçildiğinde pencere yok edilerek **0 MB** bellek tüketimine düşer.
- **Yedek Akış (Fallback):** Web Player başlatılamazsa veya demo modundaysa ASIO otomatik olarak dahili `LocalAudioProxy` (`SabrStream` / chunked stream) yoluna düşer.

