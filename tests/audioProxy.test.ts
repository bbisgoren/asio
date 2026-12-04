import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { LocalAudioProxy } from '../electron/services/audioProxy';
import { MetadataMatchingEngine } from '../electron/services/matcher';
import { LocalDataStore } from '../electron/services/store';
import type { YouTubeMusicService } from '../electron/services/ytmusic';

test('LocalAudioProxy serves full SABR progressive buffer, mid-track Range seeks, and 416 out-of-range', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-proxy-test-'));
  try {
    const store = new LocalDataStore(dir);
    store.upsertTracks([
      {
        canonicalId: 'yt:saki_test',
        title: 'Saki',
        artists: [{ id: 'yt:sila', name: 'Sıla' }],
        durationMs: 243_000,
        ytVideoId: 'y035E2kzLYM'
      }
    ]);

    const totalSize = 4_103_090;
    const fullPayload = Buffer.alloc(totalSize);
    for (let i = 0; i < totalSize; i += 4096) {
      fullPayload[i] = (i >> 12) & 0xff;
    }

    let sabrCalls = 0;
    const fakeYt = {
      openAudioSabrStream: async (videoId: string) => {
        sabrCalls++;
        assert.equal(videoId, 'y035E2kzLYM');
        const chunkSize = 512 * 1024;
        let offset = 0;
        const audioStream = new ReadableStream<Uint8Array>({
          pull(controller) {
            if (offset >= fullPayload.length) {
              controller.close();
              return;
            }
            const end = Math.min(offset + chunkSize, fullPayload.length);
            controller.enqueue(fullPayload.subarray(offset, end));
            offset = end;
          }
        });
        return {
          videoId,
          mimeType: 'audio/webm',
          bitrateBps: 135_000,
          contentLength: totalSize + 1200,
          audioStream,
          abort: async () => {}
        };
      }
    } as unknown as YouTubeMusicService;

    const matcher = new MetadataMatchingEngine(fakeYt, store);
    const proxy = new LocalAudioProxy(store, matcher, fakeYt);
    await proxy.start();
    const url = proxy.getStreamUrl('yt:saki_test', 'ytmusic');

    try {
      // 1. Full stream request (Range: bytes=0-) — may stream progressively (200) or cached (206)
      const r1 = await fetch(url, { headers: { Range: 'bytes=0-' } });
      const b1 = Buffer.from(await r1.arrayBuffer());
      assert.ok(r1.status === 200 || r1.status === 206);
      if (r1.status === 206) {
        assert.equal(r1.headers.get('content-range'), `bytes 0-${totalSize - 1}/${totalSize}`);
      }
      assert.equal(b1.length, totalSize);
      assert.equal(Buffer.compare(b1, fullPayload), 0);

      // 2. Mid-track seek (Range: bytes=2000000-) served from cache without re-opening SABR
      const r2 = await fetch(url, { headers: { Range: 'bytes=2000000-' } });
      const b2 = Buffer.from(await r2.arrayBuffer());
      assert.equal(r2.status, 206);
      assert.equal(r2.headers.get('content-range'), `bytes 2000000-${totalSize - 1}/${totalSize}`);
      assert.equal(b2.length, totalSize - 2_000_000);
      assert.equal(Buffer.compare(b2, fullPayload.subarray(2_000_000)), 0);
      assert.equal(sabrCalls, 1);

      // 3. Out-of-range request returns 416
      const r3 = await fetch(url, { headers: { Range: 'bytes=9999999-' } });
      assert.equal(r3.status, 416);
    } finally {
      proxy.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('LocalAudioProxy streams first SABR chunk immediately without waiting for full track completion', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-proxy-prog-'));
  try {
    const store = new LocalDataStore(dir);
    store.upsertTracks([
      {
        canonicalId: 'yt:prog_test',
        title: 'Progressive Test',
        artists: [{ id: 'yt:artist', name: 'Artist' }],
        durationMs: 180_000,
        ytVideoId: 'progVid123'
      }
    ]);

    const chunk1 = Buffer.alloc(64 * 1024, 0xaa);
    const chunk2 = Buffer.alloc(64 * 1024, 0xbb);
    let releaseChunk2!: () => void;
    const chunk2Gate = new Promise<void>((resolve) => {
      releaseChunk2 = resolve;
    });

    const fakeYt = {
      openAudioSabrStream: async (videoId: string) => {
        let step = 0;
        const audioStream = new ReadableStream<Uint8Array>({
          async pull(controller) {
            if (step === 0) {
              step = 1;
              controller.enqueue(chunk1);
              return;
            }
            if (step === 1) {
              step = 2;
              await chunk2Gate;
              controller.enqueue(chunk2);
              controller.close();
            }
          }
        });
        return {
          videoId,
          mimeType: 'audio/webm',
          bitrateBps: 128_000,
          audioStream,
          abort: async () => {
            releaseChunk2();
          }
        };
      }
    } as unknown as YouTubeMusicService;

    const matcher = new MetadataMatchingEngine(fakeYt, store);
    const proxy = new LocalAudioProxy(store, matcher, fakeYt);
    await proxy.start();
    const url = proxy.getStreamUrl('yt:prog_test', 'ytmusic');

    try {
      const resp = await fetch(url, { headers: { Range: 'bytes=0-' } });
      assert.equal(resp.status, 200);
      const reader = resp.body!.getReader();
      let receivedFirstBytes = 0;
      const timer = setTimeout(() => releaseChunk2(), 300);

      while (receivedFirstBytes < chunk1.length) {
        const { done, value } = await reader.read();
        if (done) break;
        receivedFirstBytes += value.byteLength;
      }
      assert.ok(receivedFirstBytes >= chunk1.length);

      let restBytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        restBytes += value.byteLength;
      }
      clearTimeout(timer);
      assert.equal(receivedFirstBytes + restBytes, chunk1.length + chunk2.length);
    } finally {
      releaseChunk2();
      proxy.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('LocalAudioProxy survives a local file that cannot be read after it was found', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-proxy-unreadable-'));
  try {
    // A directory passes the existence and size checks but fails when it is read
    const unreadable = path.join(dir, 'broken.mp3');
    fs.mkdirSync(unreadable);
    const store = new LocalDataStore(dir);
    store.upsertTracks([
      { canonicalId: 'local:broken', title: 'Broken', artists: [{ id: 'a', name: 'A' }], durationMs: 1000, localPath: unreadable }
    ]);
    const proxy = new LocalAudioProxy(store, {} as MetadataMatchingEngine, {} as YouTubeMusicService);
    await proxy.start();
    try {
      await fetch(proxy.getStreamUrl('local:broken'))
        .then((r) => r.arrayBuffer())
        .catch(() => null);
      await new Promise((resolve) => setTimeout(resolve, 100));
    } finally {
      proxy.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
