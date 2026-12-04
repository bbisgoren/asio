# Technical notes

## Layout

```text
electron/
  main.ts              window, tray, IPC handlers
  preload.ts           the window.asio bridge
  types.ts             shared data and settings models
  playbackRules.ts     source selection and shuffle rules
  windowSecurity.ts    navigation and external link rules
  services/            sources, store, sync, device control
src/
  components/ pages/ hooks/ lib/
  store/useAppStore.ts Zustand state and audio handling
  data/                demo bridge and made-up content
tests/                 unit tests (node:test, tsx)
e2e/                   Playwright scenarios (demo bridge)
scripts/evs-sign.cjs   VMP signature after packaging
```

## Processes

The interface uses the `window.asio` object exposed through `contextBridge`. In a plain browser that object is missing, and `src/data/demoData.ts` provides the same interface with made-up data. Tests and screenshots use that bridge.

## Source selection

`electron/playbackRules.ts` applies three rules: an explicit choice made for a song in this session wins; if a source was picked manually, it is used; in automatic mode the preference stored on the song applies.

## Spotify

Sign-in uses a Spotify web session in a window inside the app. Playback runs in a hidden window (`spotifyInternalPlayer.ts`). Search, artist and album data come from the endpoints the web player uses. They are undocumented and the query hashes can change.

## Data and security

The library is written atomically and recovered from a `.bak` copy. Session tokens are encrypted with Electron `safeStorage` (Windows DPAPI). Without encryption they are not written to disk.

The device control server listens on the first free port in 43825-43835. It accepts only local network addresses, rejects requests from web pages and requires PIN pairing. Traffic is not encrypted.

## Commands

| Command | Does |
| --- | --- |
| `npm run typecheck` | Type check |
| `npm test` | Unit tests |
| `npx playwright test` | UI scenarios; needs `npm run dev:renderer` running and Chrome |
| `npm run build` | Interface and Electron build |
| `npm run dist:win` | Windows packages |
