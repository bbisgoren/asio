<p align="center">
  <b>English</b> · <a href="README.tr.md">Türkçe</a>
</p>

<p align="center">
  <img src="assets/banner.png" alt="ASIO showing a playlist" width="100%">
</p>

<p align="center">
  ASIO is a Windows music client that puts your Spotify, YouTube Music and Apple Music libraries next to the audio files on your PC.
</p>

<p align="center">
  <a href="https://github.com/bbisgoren/asio/actions/workflows/ci.yml"><img src="https://github.com/bbisgoren/asio/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT">
  <img src="https://img.shields.io/badge/version-0.1-informational" alt="Version 0.1">
  <img src="https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-0078D4" alt="Windows 10 and 11">
  <img src="https://img.shields.io/badge/Electron-34-47848F?logo=electron&logoColor=white" alt="Electron 34">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" alt="React 19">
  <img src="https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white" alt="TypeScript 5">
</p>

<p align="center">
  <a href="#download">Download</a> ·
  <a href="#preview">Preview</a> ·
  <a href="#memory-use">Memory</a> ·
  <a href="#features">Features</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#build-from-source">Build</a> ·
  <a href="#roadmap">Roadmap</a> ·
  <a href="docs/TECHNICAL.md">Technical notes</a>
</p>

## Download

[ASIO 0.1](https://github.com/bbisgoren/asio/releases/tag/v0.1) for Windows 10 and 11.

| Computer | Installer | Portable |
| --- | --- | --- |
| 64-bit (Intel, AMD) | [Setup x64](https://github.com/bbisgoren/asio/releases/download/v0.1/ASIO-0.1-Setup-x64.exe) | [Portable x64](https://github.com/bbisgoren/asio/releases/download/v0.1/ASIO-0.1-Portable-x64.exe) |
| 32-bit | [Setup ia32](https://github.com/bbisgoren/asio/releases/download/v0.1/ASIO-0.1-Setup-ia32.exe) | [Portable ia32](https://github.com/bbisgoren/asio/releases/download/v0.1/ASIO-0.1-Portable-ia32.exe) |
| ARM64 (untested) | [Setup arm64](https://github.com/bbisgoren/asio/releases/download/v0.1/ASIO-0.1-Setup-arm64.exe) | [Portable arm64](https://github.com/bbisgoren/asio/releases/download/v0.1/ASIO-0.1-Portable-arm64.exe) |

The packages have no Windows code signature, so SmartScreen may warn you. Checksums are in [SHA256SUMS.txt](https://github.com/bbisgoren/asio/releases/download/v0.1/SHA256SUMS.txt).

## Preview

![Playing, song menu, browse, devices, lyrics and themes](assets/demo.gif)

[Full quality video (MP4, 40 s, silent)](assets/demo.mp4). Everything on this page was captured in demo mode. The songs, artists, lyrics and output devices are made up.

| | |
| --- | --- |
| ![Playlist](assets/screenshots/playlist.png) | ![Search results](assets/screenshots/search.png) |
| ![Browse categories](assets/screenshots/browse.png) | ![Now playing panel](assets/screenshots/playing.png) |
| ![Devices panel](assets/screenshots/devices.png) | ![Mini player and phone remote](assets/screenshots/mini.png) |
| ![Song menu](assets/screenshots/menu.png) | ![Queue panel](assets/screenshots/queue.png) |
| ![Artist page](assets/screenshots/artist.png) | ![Synced lyrics](assets/screenshots/lyrics.png) |
| ![Playlist transfer](assets/screenshots/transfer.png) | ![Appearance settings](assets/screenshots/appearance.png) |
| ![Light theme](assets/screenshots/light.png) | |

## Features

### Sources

| Source | Library and playlists | Playback | Writes back | Needs |
| --- | --- | --- | --- | --- |
| Spotify | Yes | Inside ASIO | Likes and playlists | Premium account, VMP signed build |
| YouTube Music | Yes | Inside ASIO | No (read only) | Premium for ad-free listening |
| Apple Music | Yes | No, the song plays from another source | Likes and playlists | Apple account |
| Files on your PC | Yes | Inside ASIO | Files are left untouched | FLAC, WAV, MP3, M4A, OGG, OPUS |

Spotify needs no API key or Client ID. You sign in with your own account in a window ASIO opens.

### Listening

Songs from different sources share one queue. Drag to reorder it, or let ASIO continue with similar songs when it runs out. Click the cover in the player bar for the song and its artist, or right-click it to add the song to a playlist, like it, queue it, set the sleep timer or copy its link. The + button next to the heart adds the current song to a playlist. Lyrics come from LRCLIB. With time-stamped lyrics, clicking a line jumps to that moment.

### Finding music

"For you" on the home page mixes recommendations from the Spotify and YouTube Music accounts you connected; your history is listed separately. Discover has category tiles, and you can add your own genres. A song found on both services is listed once. YouTube Music search also returns videos after the songs. When a video has only a video frame as its picture, ASIO looks up the song's album cover and uses it if the title and artist match.

### Library

There are artist and album pages, saved albums and followed artists. You can create a playlist on Spotify, on Apple Music or only in ASIO. Right-clicking a playlist in the sidebar plays, shuffles, customizes, pins or deletes it. The transfer screen reads a public link, matches songs by ISRC and name similarity, and copies them to the destination you pick.

### Devices

- **Speakers and headphones:** pick where ASIO's sound goes in the devices panel; other apps are not affected.
- **Phone remote:** open the address shown in the devices panel in your phone's browser and enter the pairing code. The installer lets devices on the same subnet reach ASIO through Windows Firewall.
- **Other computers:** ASIO on another PC on the same network can be paired and controlled.

### Desktop

Keep playing in the tray after closing the window and use global media keys. The button next to the logo opens a mini player that stays on top; the one beside it switches to a phone-sized window. ASIO can start with Windows (packaged builds). Dark and light themes are included. The interface is in Turkish on Turkish systems and in English otherwise; you can change it under Settings > Appearance > Language.

### Updates

The installed version downloads new GitHub releases by itself and installs them on restart. The portable version does not update itself.

## Memory use

![Memory while playing Spotify: ASIO 321 MB, Spotify desktop 620 MB](assets/ram.png)

| App | While playing (median) | Range of 8 samples | Processes |
| --- | ---: | ---: | ---: |
| ASIO 0.1 (x64) | 321 MB | 314 - 324 | 8 |
| Spotify desktop 1.3.12 | 620 MB | 613 - 624 | 7 |

ASIO uses less when nothing is playing: single readings with it open were 118 and 165 MB. It grows while playing Spotify because it runs a hidden web player.

Method: the private working set of each app's processes was summed, 8 samples 5 seconds apart, while that app was playing a Spotify song and the other one was not playing. 4 December 2026, Windows 11 Pro, Ryzen 9 9955HX, 32 GB RAM. This is one run on one computer; results vary with hardware, account and version.

These figures were taken before the browse page, the phone remote, speaker selection and the other recent additions, and have not been measured again.

## Architecture

```mermaid
flowchart TD
  UI[React interface] --> P[preload: window.asio]
  P --> M[Electron main process]
  M --> S[Spotify: hidden web player, Widevine]
  M --> Y[YouTube Music: web player and fallback stream]
  M --> A[Apple Music: library and playlists]
  M --> L[Local files: scanner and audio server]
  M --> D[(Local store: JSON and DPAPI)]
  M --> N[LAN device control]
```

![Architecture diagram](assets/architecture.png)

The interface has no access to Node APIs. Every request goes through the bridge in `preload.ts` to the main process. Spotify audio comes from a web player in an invisible window, which closes after 90 seconds of inactivity. More in the [technical notes](docs/TECHNICAL.md).

## Build from source

### Requirements

- Windows 10 or 11 (x64)
- Node.js 22 LTS and npm 10 (extracting Electron failed on Node 26)
- Git
- For Spotify audio: Python 3 and a free Castlabs EVS account

### Run

```powershell
git clone https://github.com/bbisgoren/asio.git
cd asio
npm install
npm run dev
```

To try the interface in a browser without connecting any account:

```powershell
npm run dev:renderer
```

Then open `http://localhost:5173`.

### Widevine signature for Spotify

Spotify only licenses audio to VMP signed applications, so ASIO uses [Castlabs Electron](https://github.com/castlabs/electron-releases). In an unsigned build Spotify songs do not play; the other sources work.

```powershell
python -m venv .venv-evs
.venv-evs\Scripts\python -m pip install castlabs-evs
.venv-evs\Scripts\python -m castlabs_evs.account signup
.venv-evs\Scripts\python -m castlabs_evs.vmp sign-pkg node_modules\electron\dist
```

Use `reauth` instead of `signup` if you already have an account. Repeat the last command whenever Electron is reinstalled.

### Package

```powershell
npm run dist:win
```

The NSIS installer and the portable `.exe` are written to `release/`. Packaging applies the VMP signature (`scripts/evs-sign.cjs`) and stops if it cannot be verified.

For auto update to work, the GitHub release tag must match the `package.json` version (for example `v0.2.0`) and the release must include the installer, its `.blockmap` and `latest.yml`.

## Usage

Connect accounts under Settings > Connections. Add music folders on the My Computer page. To use your own Spotify developer app, enter its Client ID under Settings > Advanced (Redirect URI: `http://127.0.0.1:43821/callback`).

| Shortcut | Action |
| --- | --- |
| `Space` | Play or pause |
| `Ctrl+K` | Search box |
| `←` `→` | Seek 5 seconds |
| `Ctrl+←` `Ctrl+→` | Previous or next song |
| `Ctrl+↑` `Ctrl+↓` | Volume |
| `M` `S` `R` | Mute, shuffle, repeat |
| `F` `L` `Q` | Full screen, lyrics, queue |
| `Alt+←` `Alt+→` | Back and forward |
| `?` | Shortcut list |

## Roadmap

- [ ] Podcast search and playback
- [ ] Volume normalization
- [ ] Search, sorting and folders in the library
- [ ] Local listening statistics
- [x] Turkish as a selectable language
- [ ] Upgrade to a supported Electron release (34 no longer gets updates)
- [ ] Encryption for LAN control

## Known limits

- Spotify and YouTube Music support relies on unofficial web endpoints. It can break when those services change, and any risk under their terms of use is yours.
- LAN device control is not encrypted. Turn it off under Settings > App on networks you do not trust.
- The phone remote uses plain HTTP, so someone on the same network could read the pairing code.
- Speaker selection may not apply when Spotify plays through an external Edge or Chrome window.
- There are no offline downloads.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for bug reports and pull requests.

## Legal

ASIO is an independent open source project. It is not affiliated with Spotify AB, Google LLC or Apple Inc. Trademarks belong to their owners.

## License

[MIT](LICENSE)
