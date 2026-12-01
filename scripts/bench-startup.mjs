import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import WebSocket from 'ws';

const ROOT = path.resolve(import.meta.dirname, '..');
const EXE_PATH = path.join(ROOT, 'release', 'win-unpacked', 'ASIO.exe');
const MAIN_CJS = path.join(ROOT, 'dist-electron', 'main.cjs');
const SABR_CJS = path.join(ROOT, 'dist-electron', 'yt-sabr-runtime.cjs');
const CDP_PORT = 9339;
const RUNS = 3;

function killAsio() {
  try {
    execFileSync('taskkill', ['/IM', 'ASIO.exe', '/F'], { stdio: 'ignore' });
  } catch {
    // not running
  }
}

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(data));
          } catch (err) {
            reject(err);
          }
        });
      })
      .on('error', reject);
  });
}

function startVisibilityWatcher() {
  const psScript = `
    Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class W32 { [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd); }'
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $hwndSent = $false
    while ($sw.ElapsedMilliseconds -lt 18000) {
      $p = Get-Process -Name ASIO -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
      if ($p) {
        if (-not $hwndSent) { $hwndSent = $true; Write-Output "HWND:$($sw.ElapsedMilliseconds)" }
        if ([W32]::IsWindowVisible($p.MainWindowHandle)) {
          Write-Output "VIS:$($sw.ElapsedMilliseconds)"
          break
        }
      }
      Start-Sleep -Milliseconds 25
    }
  `;
  return spawn('powershell', ['-NoProfile', '-Command', psScript], {
    stdio: ['ignore', 'pipe', 'pipe']
  });
}

async function runSingleBench(runIndex) {
  killAsio();
  await new Promise((r) => setTimeout(r, 700));

  const stderrLines = [];
  const spawnEpoch = Date.now();
  const t0 = performance.now();

  const child = spawn(EXE_PATH, [`--remote-debugging-port=${CDP_PORT}`, '--enable-logging'], {
    stdio: ['ignore', 'ignore', 'pipe']
  });
  child.stderr?.on('data', (d) => {
    for (const line of d.toString('utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed) stderrLines.push({ t: Math.round(performance.now() - t0), line: trimmed });
    }
  });

  const psWatcher = startVisibilityWatcher();
  let tHwnd = null;
  let tVisible = null;
  psWatcher.stdout?.on('data', (d) => {
    for (const line of d.toString('utf8').split(/\r?\n/)) {
      if (line.startsWith('HWND:')) tHwnd = Math.round(performance.now() - t0);
      if (line.startsWith('VIS:')) tVisible = Math.round(performance.now() - t0);
    }
  });

  let target = null;
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    try {
      const list = await fetchJson(`http://127.0.0.1:${CDP_PORT}/json/list`);
      const found = list.find((x) => x.type === 'page' && !x.url.startsWith('devtools://'));
      if (found?.webSocketDebuggerUrl) {
        target = found;
        break;
      }
    } catch {
      // retry until DevTools comes up
    }
    await new Promise((r) => setTimeout(r, 35));
  }

  if (!target) {
    psWatcher.kill();
    killAsio();
    throw new Error(`Run ${runIndex}: CDP hedefi 20s içinde açılmadı.`);
  }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });

  let msgId = 1;
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const cur = msgId++;
      const handler = (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.id === cur) {
          ws.off('message', handler);
          if (msg.error) reject(new Error(msg.error.message));
          else resolve(msg.result);
        }
      };
      ws.on('message', handler);
      ws.send(JSON.stringify({ id: cur, method, params }));
    });

  await send('Runtime.enable');

  let emptyFlashSeen = false;
  let tHydrated = null;
  const timeline = [];
  for (let i = 0; i < 40; i++) {
    const ev = await send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const root = document.getElementById('root');
        const h1 = document.querySelector('h1')?.textContent || '';
        const h2 = document.querySelector('h2')?.textContent || '';
        const hasBody = Boolean(root && root.innerHTML.length > 400);
        if (h1.includes("ASIO'ya Hoş Geldin")) window.__asioSawEmptyFlash = true;
        return {
          readyState: document.readyState,
          hasBody,
          sawEmptyFlash: Boolean(window.__asioSawEmptyFlash),
          h1,
          h2,
          timeOrigin: Math.round(performance.timeOrigin)
        };
      })()`
    });
    const val = ev?.result?.value;
    const wallMs = Math.round(performance.now() - t0);
    if (val?.sawEmptyFlash) emptyFlashSeen = true;
    timeline.push({ wallMs, ...val });
    if (val?.readyState === 'complete' && val.hasBody && tHydrated === null) {
      tHydrated = wallMs;
    }
    if (val?.readyState === 'complete' && val.hasBody && tVisible !== null) break;
    await new Promise((r) => setTimeout(r, 80));
  }

  const perfEval = await send('Runtime.evaluate', {
    returnByValue: true,
    expression: `(() => {
      const nav = performance.getEntriesByType('navigation')[0];
      const paints = performance.getEntriesByType('paint').map((p) => ({
        name: p.name,
        start: Math.round(p.startTime)
      }));
      const externalNonImg = performance.getEntriesByType('resource')
        .filter((r) => r.initiatorType !== 'img' && /^https?:/i.test(r.name))
        .map((r) => ({ name: r.name, initiator: r.initiatorType, dur: Math.round(r.duration) }));
      return {
        timeOrigin: Math.round(performance.timeOrigin),
        domInteractive: nav ? Math.round(nav.domInteractive) : null,
        domContentLoaded: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
        loadEventEnd: nav ? Math.round(nav.loadEventEnd) : null,
        paints,
        blockingExternalCount: externalNonImg.length,
        blockingExternal: externalNonImg
      };
    })()`
  });

  const perf = perfEval?.result?.value ?? {};
  ws.close();
  await new Promise((r) => setTimeout(r, 250));
  psWatcher.kill();
  killAsio();

  const spawnToTimeOrigin =
    typeof perf.timeOrigin === 'number' ? perf.timeOrigin - spawnEpoch : null;
  const fp = perf.paints?.find((p) => p.name === 'first-paint')?.start ?? null;
  const fcp = perf.paints?.find((p) => p.name === 'first-contentful-paint')?.start ?? null;
  const trayWarnings = stderrLines.filter((l) => l.line.includes('notify_icon.cc')).length;

  return {
    run: runIndex,
    spawnToRendererTimeOriginMs: spawnToTimeOrigin,
    domContentLoadedMs: perf.domContentLoaded ?? null,
    firstPaintMs: fp,
    firstContentfulPaintMs: fcp,
    totalToFcpMs:
      spawnToTimeOrigin !== null && fcp !== null ? spawnToTimeOrigin + fcp : null,
    tHwndMs: tHwnd,
    tVisibleMs: tVisible,
    tHydratedMs: tHydrated,
    emptyFlashSeen,
    blockingExternalCount: perf.blockingExternalCount ?? 0,
    trayWarnings,
    stderrErrors: stderrLines.filter((l) => l.line.includes('ERROR')).length
  };
}

function median(values) {
  const nums = values.filter((v) => typeof v === 'number').sort((a, b) => a - b);
  if (nums.length === 0) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 === 0 ? Math.round((nums[mid - 1] + nums[mid]) / 2) : nums[mid];
}

async function main() {
  if (!fs.existsSync(EXE_PATH)) {
    throw new Error(`Eksik çalıştırılabilir dosya: ${EXE_PATH}`);
  }

  const mainBytes = fs.existsSync(MAIN_CJS) ? fs.statSync(MAIN_CJS).size : 0;
  const sabrBytes = fs.existsSync(SABR_CJS) ? fs.statSync(SABR_CJS).size : 0;

  const results = [];
  for (let i = 1; i <= RUNS; i++) {
    results.push(await runSingleBench(i));
  }
  killAsio();

  const summary = {
    bundleSizesKb: {
      mainCjsKb: Math.round((mainBytes / 1024) * 10) / 10,
      ytSabrRuntimeCjsKb: Math.round((sabrBytes / 1024) * 10) / 10
    },
    median: {
      spawnToRendererTimeOriginMs: median(results.map((r) => r.spawnToRendererTimeOriginMs)),
      domContentLoadedMs: median(results.map((r) => r.domContentLoadedMs)),
      firstPaintMs: median(results.map((r) => r.firstPaintMs)),
      firstContentfulPaintMs: median(results.map((r) => r.firstContentfulPaintMs)),
      totalToFcpMs: median(results.map((r) => r.totalToFcpMs)),
      tVisibleMs: median(results.map((r) => r.tVisibleMs)),
      tHydratedMs: median(results.map((r) => r.tHydratedMs)),
      emptyFlashSeenCount: results.filter((r) => r.emptyFlashSeen).length,
      blockingExternalTotal: results.reduce((s, r) => s + r.blockingExternalCount, 0),
      trayWarningsTotal: results.reduce((s, r) => s + r.trayWarnings, 0)
    },
    runs: results
  };

  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  killAsio();
  console.error(err);
  process.exit(1);
});
