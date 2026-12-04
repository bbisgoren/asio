import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { LocalDataStore } from '../electron/services/store';
import type { Track } from '../electron/types';

test('LocalDataStore writes atomically and recovers from .bak if library.json is corrupted', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-store-'));
  try {
    const store1 = new LocalDataStore(dir);
    const pl = store1.createLocalPlaylist('Initial Playlist');
    // Second write pushes previous valid JSON into library.json.bak
    store1.renamePlaylist(pl.id, 'Updated Playlist');

    assert.ok(fs.existsSync(path.join(dir, 'library.json')));
    assert.ok(fs.existsSync(path.join(dir, 'library.json.bak')));

    // Simulate power-loss corruption of primary library.json
    fs.writeFileSync(path.join(dir, 'library.json'), '{corrupted-json', 'utf8');

    const recovered = new LocalDataStore(dir);
    const snap = recovered.getLibrarySnapshot();
    assert.equal(snap.playlists.length, 1);
    assert.equal(snap.playlists[0]?.title, 'Initial Playlist');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('LocalDataStore supports playlist rename/delete and local track matching', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-store-local-'));
  try {
    const audioFile = path.join(dir, 'dummy.flac');
    fs.writeFileSync(audioFile, Buffer.from('fLaC'));

    const store = new LocalDataStore(dir);
    const created = store.createLocalPlaylist('Draft');
    store.renamePlaylist(created.id, 'Favorite Selection');
    assert.equal(store.getPlaylist(created.id)?.title, 'Favorite Selection');

    const localTrack: Track = {
      canonicalId: 'local:test1',
      title: 'Northern Light',
      artists: [{ id: 'a1', name: 'Atlas Ensemble' }],
      durationMs: 262_000,
      isrc: 'TRDM02600005',
      localPath: audioFile,
      localFormat: 'FLAC'
    };
    store.addLocalFiles([localTrack]);

    const spotifyTrack: Track = {
      canonicalId: 'sp:remote1',
      title: 'Northern Light - Remastered',
      artists: [{ id: 'sp_a1', name: 'Atlas Ensemble' }],
      durationMs: 262_500,
      isrc: 'TRDM02600005',
      spotifyId: 'remote1'
    };

    const matched = store.findMatchingLocalTrack(spotifyTrack);
    assert.ok(matched);
    assert.equal(matched.canonicalId, 'local:test1');

    assert.equal(store.deletePlaylist(created.id), true);
    assert.equal(store.getPlaylist(created.id), undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('LocalDataStore mergeFavorites returns only newly discovered tracks and links remote playlists', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-store-sync-'));
  try {
    const store = new LocalDataStore(dir);
    const t1: Track = {
      canonicalId: 'isrc:TR1',
      title: 'Track 1',
      artists: [{ id: 'a1', name: 'Artist 1' }],
      durationMs: 180_000
    };
    const t2: Track = {
      canonicalId: 'isrc:TR2',
      title: 'Track 2',
      artists: [{ id: 'a2', name: 'Artist 2' }],
      durationMs: 200_000
    };

    const first = store.mergeFavorites([t1]);
    assert.equal(first.length, 1);
    assert.equal(store.isFavoriteMirrored('isrc:TR1'), true);

    const second = store.mergeFavorites([t1, t2]);
    assert.equal(second.length, 1);
    assert.equal(second[0]?.canonicalId, 'isrc:TR2');

    const pl = store.createLocalPlaylist('Shared Playlist');
    store.linkPlaylistRemoteId(pl.id, 'YOUTUBE_MUSIC', 'VLPL_TEST');
    assert.equal(store.getPlaylist(pl.id)?.linkedRemoteIds?.youtubeMusic, 'VLPL_TEST');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('LocalDataStore preserves non-Spotify secrets when clearing Spotify tokens and persists spotify preferredSource', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-store-sp-'));
  try {
    const store = new LocalDataStore(dir);
    store.updateSecrets({
      spotifyAccessToken: 'sp_tok',
      spotifyProduct: 'premium',
      ytMusicCookies: 'SAPISID=123',
      appleMusicUserToken: 'am_tok'
    });
    assert.equal(store.getSecrets().spotifyProduct, 'premium');

    store.clearSpotifyTokens();
    const afterClear = store.getSecrets();
    assert.equal(afterClear.spotifyAccessToken, undefined);
    assert.equal(afterClear.spotifyProduct, undefined);
    assert.equal(afterClear.ytMusicCookies, 'SAPISID=123');
    assert.equal(afterClear.appleMusicUserToken, 'am_tok');

    const track: Track = {
      canonicalId: 'sp:prem1',
      title: 'Premium Track',
      artists: [{ id: 'a1', name: 'Artist' }],
      durationMs: 210_000,
      spotifyId: 'prem1'
    };
    store.upsertTracks([track]);
    const updated = store.setTrackPreferredSource('sp:prem1', 'spotify');
    assert.equal(updated?.preferredSource, 'spotify');

    const reloaded = new LocalDataStore(dir);
    assert.equal(reloaded.getTrack('sp:prem1')?.preferredSource, 'spotify');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('playlist personalization is validated and survives a remote sync', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-pl-'));
  try {
    const store = new LocalDataStore(dir);
    const base = { id: 'sp:list', title: 'Remote', source: 'SPOTIFY' as const, trackCount: 0, tracks: [], lastSyncedAt: 1 };
    store.upsertPlaylists([base]);
    store.updatePlaylist('sp:list', { color: '#0f9d6e', pinned: true, customArtworkUrl: 'https://evil/x.png' });
    assert.equal(store.getPlaylist('sp:list')?.customArtworkUrl, undefined);
    store.upsertPlaylists([{ ...base, title: 'Remote renamed' }]);
    const after = store.getPlaylist('sp:list');
    assert.equal(after?.title, 'Remote renamed');
    assert.equal(after?.color, '#0f9d6e');
    assert.equal(after?.pinned, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
