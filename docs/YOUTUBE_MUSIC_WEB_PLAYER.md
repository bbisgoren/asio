# YouTube Music web player

ASIO can play YouTube Music songs in its own hidden Electron `BrowserWindow` (`persist:asio-ytmusic`) without opening an external browser.

## How it works

- Audio-only mode: while `music.youtube.com` loads, CSS, fonts, artwork, thumbnails and telemetry are blocked at the network layer (`session.webRequest.onBeforeRequest`), and `display: none` removes layout and paint cost.
- Idle shutdown: after 90 seconds without playback, or when you switch to Spotify or local files, the window is destroyed.
- Fallback: if the web player cannot start, or in demo mode, ASIO uses the built-in `LocalAudioProxy` stream.
