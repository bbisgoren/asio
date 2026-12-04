# Contributing

## Reporting a bug

Say how you run ASIO, your Windows version, the source involved (Spotify, YouTube Music, Apple Music, local files) and the steps. Hide your account name in screenshots. Never share session tokens, cookies or PINs.

## Sending a change

1. Fork the repository and branch from `main`.
2. Keep one topic per change.
3. Before sending, run:

```powershell
npm run typecheck
npm test
npm run build
```

If the interface changed, also run `npx playwright test` and attach a screenshot to the pull request.

## Style

TypeScript, following the file you are editing. Interface text is in English. Explain in an issue before adding a dependency.
