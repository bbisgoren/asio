import { t } from '../i18n';
import crypto from 'node:crypto';
import http from 'node:http';

/** Fixed error codes the page can report; raw SDK error text is never forwarded anywhere. */
export const SDK_PAGE_ERRORS = [
  'initialization_error',
  'authentication_error',
  'account_error',
  'playback_error',
  'autoplay_failed',
  'connect_failed',
  'script_load_error',
  'token_unavailable'
] as const;

export type SdkPageError = (typeof SDK_PAGE_ERRORS)[number];

export const SDK_READY_PREFIX = 'ASIO_SDK_READY:';
export const SDK_ERROR_PREFIX = 'ASIO_SDK_ERR:';

const PLAYER_PAGE = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>ASIO Spotify Player</title></head>
<body>
<script>
  const fail = (code) => console.error('${SDK_ERROR_PREFIX}' + code);
  window.onSpotifyWebPlaybackSDKReady = () => {
    const player = new Spotify.Player({
      name: 'ASIO',
      getOAuthToken: async (cb) => {
        try {
          const r = await fetch('token', { cache: 'no-store' });
          const tok = r.ok ? await r.text() : '';
          if (tok) cb(tok);
          else fail('token_unavailable');
        } catch { fail('token_unavailable'); }
      },
      volume: 0.8
    });
    player.addListener('ready', ({ device_id }) => {
      console.log('${SDK_READY_PREFIX}' + device_id);
    });
    for (const code of ['initialization_error', 'authentication_error', 'account_error', 'playback_error', 'autoplay_failed']) {
      player.addListener(code, () => fail(code));
    }
    player.connect().then((ok) => { if (!ok) fail('connect_failed'); }, () => fail('connect_failed'));
  };
</script>
<script src="https://sdk.scdn.co/spotify-player.js" onerror="fail('script_load_error')"></script>
</body>
</html>`;

export interface SdkPlayerServer {
  /** Player page URL containing a nonce; bearer tokens are never written to any URL. */
  url: string;
  close(): void;
}

/**
 * Serves the Web Playback SDK page and token endpoint under an unpredictable path
 * unique to this launch. The token endpoint only responds to same-origin requests from
 * the page itself; no CORS headers are sent.
 */
export async function startSdkPlayerServer(
  getAccessToken: () => Promise<string | null>
): Promise<SdkPlayerServer> {
  const base = `/${crypto.randomBytes(32).toString('base64url')}/`;
  let host = '';
  let closed = false;

  const server = http.createServer((req, res) => {
    const reply = (status: number, type?: string, body?: string) => {
      if (closed || res.writableEnded) return;
      res.writeHead(status, {
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'strict-origin',
        'X-Content-Type-Options': 'nosniff',
        ...(type ? { 'Content-Type': type } : {})
      });
      res.end(body);
    };

    const remote = req.socket.remoteAddress;
    if ((remote !== '127.0.0.1' && remote !== '::ffff:127.0.0.1') || req.headers.host !== host) {
      reply(403);
      return;
    }
    const isPage = req.url === base;
    if (!isPage && req.url !== `${base}token`) {
      reply(404);
      return;
    }
    if (req.method !== 'GET') {
      reply(405);
      return;
    }
    const origin = req.headers.origin;
    const site = req.headers['sec-fetch-site'];
    const sameOrigin = origin === undefined || origin === `http://${host}`;
    // The page is opened via CDP navigation ('none'); the token can only be requested by the page itself
    const siteAllowed = isPage
      ? site === undefined || site === 'none' || site === 'same-origin'
      : site === 'same-origin';
    if (!sameOrigin || !siteAllowed) {
      reply(403);
      return;
    }

    if (isPage) {
      reply(200, 'text/html; charset=utf-8', PLAYER_PAGE);
      return;
    }
    getAccessToken().then(
      (token) => {
        if (token) reply(200, 'text/plain; charset=utf-8', token);
        else reply(401);
      },
      () => reply(500)
    );
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error(t('Could not start the Spotify player server.'));
  }
  host = `127.0.0.1:${address.port}`;

  return {
    url: `http://${host}${base}`,
    close: () => {
      if (closed) return;
      closed = true;
      server.close();
      server.closeAllConnections();
    }
  };
}
