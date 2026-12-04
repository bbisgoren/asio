import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type * as YtSabrRuntimeMod from './ytSabrRuntime';

let cachedRuntime: Promise<typeof YtSabrRuntimeMod> | null = null;

/**
 * Keeps the youtubei.js + googlevideo packages out of app startup and loads them
 * into memory only when the SABR/BotGuard fallback is needed.
 */
export function loadYtSabrRuntime(): Promise<typeof YtSabrRuntimeMod> {
  if (!cachedRuntime) {
    cachedRuntime = (async () => {
      const bundledPath = path.join(__dirname, 'yt-sabr-runtime.cjs');
      let mod: typeof YtSabrRuntimeMod;
      if (fs.existsSync(bundledPath)) {
        const req = createRequire(path.join(__dirname, 'main.cjs'));
        mod = req(bundledPath) as typeof YtSabrRuntimeMod;
      } else {
        mod = await import('./ytSabrRuntime');
      }
      mod.ensureYouTubePlatformShim();
      return mod;
    })().catch((err) => {
      cachedRuntime = null;
      throw err;
    });
  }
  return cachedRuntime;
}
