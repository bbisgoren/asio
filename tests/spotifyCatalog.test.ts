import { pickAutoplayTracks } from '../src/lib/playlist';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isSpotifyId,
  mapCatalogTrack,
  parseAlbum,
  parseArtistOverview,
  parseCatalogSearch,
  parseSavedLibrary,
  parseTrackUnion,
  spotifyIdFromAsioId
} from '../electron/services/spotifyCatalog';

// Abbreviated structure of real Pathfinder responses (2026-12-03)
const ARTIST = 'spotify:artist:1GMwSpFzrLd12jUX15bHB6';
const ALBUM = 'spotify:album:0gWJ1CcNLmXTdlgT8e9QRp';
const cover = (w: number) => ({ sources: [{ url: `https://i.scdn.co/image/w${w}`, width: w }, { url: 'https://i.scdn.co/image/w64', width: 64 }] });

const artistResponse = {
  data: {
    artistUnion: {
      profile: { name: 'BLOK3' },
      saved: true,
      stats: { followers: 9362680, monthlyListeners: 9152873 },
      visuals: { avatarImage: cover(640) },
      discography: {
        topTracks: {
          items: [
            {
              track: {
                id: '1gd1TicErR4bwjR3CYxyra',
                uri: 'spotify:track:1gd1TicErR4bwjR3CYxyra',
                name: 'Sebebi Yar',
                duration: { totalMilliseconds: 186475 },
                contentRating: { label: 'EXPLICIT' },
                artists: { items: [{ uri: ARTIST, profile: { name: 'BLOK3' } }] },
                albumOfTrack: { uri: ALBUM, coverArt: cover(300) }
              }
            },
            { track: { uri: 'spotify:track:invalid', name: 'Invalid ID' } }
          ]
        },
        albums: {
          items: [
            { releases: { items: [{ id: '0gWJ1CcNLmXTdlgT8e9QRp', uri: ALBUM, name: 'KAYIP PERSONA', type: 'ALBUM', date: { year: 2026 }, coverArt: cover(300) }] } }
          ]
        },
        singles: {
          items: [
            { releases: { items: [{ uri: 'spotify:album:06jvhVjkzizEpZQ3goLOmf', name: 'KUSURA BAKMA', type: 'SINGLE', date: { year: 2025 } }] } }
          ]
        }
      },
      relatedContent: {
        relatedArtists: {
          items: [{ uri: 'spotify:artist:4LXGQlzq9GZdMIGSn5Sc2c', profile: { name: 'Poizi' }, visuals: { avatarImage: cover(640) } }]
        }
      }
    }
  }
};

test('parseArtistOverview reads profile, top tracks, discography and related artists', () => {
  const page = parseArtistOverview(artistResponse, '1GMwSpFzrLd12jUX15bHB6');
  assert.ok(page);
  assert.equal(page.name, 'BLOK3');
  assert.equal(page.isFollowing, true);
  assert.equal(page.monthlyListeners, 9152873);
  assert.equal(page.imageUrl, 'https://i.scdn.co/image/w640');
  // Track with invalid ID is skipped without breaking the page
  assert.equal(page.topTracks.length, 1);
  assert.deepEqual(
    [page.topTracks[0].canonicalId, page.topTracks[0].spotifyAlbumId, page.topTracks[0].isExplicit],
    ['sp:1gd1TicErR4bwjR3CYxyra', '0gWJ1CcNLmXTdlgT8e9QRp', true]
  );
  assert.equal(page.topTracks[0].artists[0].id, 'sp:1GMwSpFzrLd12jUX15bHB6');
  assert.deepEqual(page.albums.map((a) => [a.id, a.year, a.type]), [['0gWJ1CcNLmXTdlgT8e9QRp', 2026, 'ALBUM']]);
  assert.deepEqual(page.singles.map((a) => a.title), ['KUSURA BAKMA']);
  assert.deepEqual(page.related.map((a) => [a.id, a.name]), [['4LXGQlzq9GZdMIGSn5Sc2c', 'Poizi']]);
});

test('parseArtistOverview returns null for an empty or unknown response', () => {
  assert.equal(parseArtistOverview({}, 'x'), null);
  assert.equal(parseArtistOverview({ data: { artistUnion: { __typename: 'NotFound' } } }, 'x'), null);
});

test('parseAlbum fills album artwork and id into tracks that do not carry them', () => {
  const page = parseAlbum(
    {
      data: {
        albumUnion: {
          name: 'KAYIP PERSONA',
          type: 'ALBUM',
          label: 'Mundo Music',
          saved: false,
          date: { isoString: '2026-06-05T00:00:00Z' },
          coverArt: cover(300),
          artists: { items: [{ uri: ARTIST, profile: { name: 'BLOK3' } }] },
          tracksV2: {
            totalCount: 1,
            items: [
              {
                uid: 'u1',
                track: {
                  uri: 'spotify:track:3H4aYDeSswC31fSOWJtWdg',
                  name: 'Kayıp Kalp',
                  trackNumber: 1,
                  duration: { totalMilliseconds: 153230 },
                  artists: { items: [{ uri: ARTIST, profile: { name: 'BLOK3' } }] }
                }
              }
            ]
          }
        }
      }
    },
    '0gWJ1CcNLmXTdlgT8e9QRp'
  );
  assert.ok(page);
  assert.equal(page.year, 2026);
  assert.equal(page.label, 'Mundo Music');
  assert.equal(page.isSaved, false);
  const [track] = page.tracks;
  assert.equal(track.albumTitle, 'KAYIP PERSONA');
  assert.equal(track.artworkUrl, 'https://i.scdn.co/image/w300');
  assert.equal(track.spotifyAlbumId, '0gWJ1CcNLmXTdlgT8e9QRp');
  assert.equal(track.durationMs, 153230);
});

test('parseCatalogSearch reads albums, artists and playlists in both item layouts', () => {
  const result = parseCatalogSearch({
    data: {
      searchV2: {
        albumsV2: {
          items: [
            { data: { uri: ALBUM, name: 'KAYIP PERSONA', date: { year: 2026 }, artists: { items: [{ profile: { name: 'BLOK3' } }] }, coverArt: cover(300) } }
          ]
        },
        artists: { items: [{ item: { data: { uri: ARTIST, profile: { name: 'BLOK3' } } } }] },
        playlists: {
          items: [
            {
              data: {
                uri: 'spotify:playlist:37i9dQZF1DZ06evO1BwUHf',
                name: 'This Is BLOK3',
                ownerV2: { data: { name: 'Spotify' } },
                images: { items: [{ sources: [{ url: 'https://i.scdn.co/image/pl', width: 300 }] }] }
              }
            },
            { data: { uri: 'spotify:user:abc', name: 'Not a playlist' } }
          ]
        }
      }
    }
  });
  assert.deepEqual(result.albums.map((a) => [a.title, a.artistNames, a.year]), [['KAYIP PERSONA', 'BLOK3', 2026]]);
  assert.deepEqual(result.artists.map((a) => a.id), ['1GMwSpFzrLd12jUX15bHB6']);
  assert.deepEqual(result.playlists.map((p) => [p.id, p.ownerName, p.artworkUrl]), [
    ['37i9dQZF1DZ06evO1BwUHf', 'Spotify', 'https://i.scdn.co/image/pl']
  ]);
  assert.deepEqual(parseCatalogSearch(null), { albums: [], artists: [], playlists: [] });
});

test('Spotify id helpers reject non-Spotify ids', () => {
  assert.equal(isSpotifyId('1GMwSpFzrLd12jUX15bHB6'), true);
  assert.equal(isSpotifyId('short'), false);
  assert.equal(spotifyIdFromAsioId('sp:1GMwSpFzrLd12jUX15bHB6'), '1GMwSpFzrLd12jUX15bHB6');
  assert.equal(spotifyIdFromAsioId('yt:UCxyz'), null);
  assert.equal(spotifyIdFromAsioId('sp:BLOK3'), null);
  assert.equal(mapCatalogTrack({ uri: 'spotify:episode:1GMwSpFzrLd12jUX15bHB6', name: 'Podcast' }), null);
});

test('parseTrackUnion merges the first and other artists', () => {
  const artist = (id: string, name: string) => ({ uri: `spotify:artist:${id}`, profile: { name } });
  const track = parseTrackUnion({
    data: {
      trackUnion: {
        uri: 'spotify:track:3H4aYDeSswC31fSOWJtWdg',
        name: 'Kayıp Kalp',
        duration: { totalMilliseconds: 153230 },
        firstArtist: { items: [artist('1GMwSpFzrLd12jUX15bHB6', 'BLOK3')] },
        otherArtists: { items: [artist('4LXGQlzq9GZdMIGSn5Sc2c', 'Poizi')] },
        albumOfTrack: { uri: 'spotify:album:0gWJ1CcNLmXTdlgT8e9QRp', name: 'KAYIP PERSONA' }
      }
    }
  });
  assert.deepEqual(track?.artists.map((a) => a.name), ['BLOK3', 'Poizi']);
  assert.equal(track?.spotifyAlbumId, '0gWJ1CcNLmXTdlgT8e9QRp');
  assert.equal(parseTrackUnion({}), null);
});

test('parseSavedLibrary reads saved albums and followed artists, skipping other items', () => {
  const entry = (uri: string, data: object) => ({ item: { _uri: uri, data } });
  const result = parseSavedLibrary({
    data: {
      me: {
        libraryV3: {
          items: [
            entry('spotify:album:0gWJ1CcNLmXTdlgT8e9QRp', { __typename: 'Album', name: 'KAYIP PERSONA', date: { year: 2026 } }),
            entry('spotify:artist:1GMwSpFzrLd12jUX15bHB6', { __typename: 'Artist', profile: { name: 'BLOK3' } }),
            entry('spotify:playlist:37i9dQZF1DZ06evO1BwUHf', { __typename: 'Playlist', name: 'x' })
          ]
        }
      }
    }
  });
  assert.deepEqual(result.albums.map((a) => [a.id, a.title]), [['0gWJ1CcNLmXTdlgT8e9QRp', 'KAYIP PERSONA']]);
  assert.deepEqual(result.artists.map((a) => a.name), ['BLOK3']);
});

test('pickAutoplayTracks skips queued and duplicate tracks and respects the limit', () => {
  const t = (id: string) => ({ canonicalId: id });
  const picked = pickAutoplayTracks([t('a')], [t('a'), t('b'), t('b'), t('c'), t('d')], 2, () => 0.99);
  assert.deepEqual(picked.map((x) => x.canonicalId), ['b', 'c']);
});
