/**
 * Downloading and decoding 640px artwork for small squares costs ~1.6 MB per image.
 * Rewrites known CDN URLs to the requested size; leaves unknown URLs untouched.
 *
 * `size` is in screen pixels: 64 for 36–44px list thumbnails, 300 for larger covers.
 */
export function thumbUrl(url: string, size: 64 | 300): string {
  // Spotify album artwork: size is encoded in the image ID prefix
  const spotify = /^(https:\/\/i\.scdn\.co\/image\/)ab67616d0000(?:b273|1e02|4851)(\w+)$/.exec(url);
  if (spotify) {
    return `${spotify[1]}ab67616d0000${size === 64 ? '4851' : '1e02'}${spotify[2]}`;
  }
  // YouTube Music (lh3.googleusercontent / yt3.ggpht): =w544-h544-...
  if (/^https:\/\/[\w-]+\.(googleusercontent|ggpht)\.com\//.test(url)) {
    return url.replace(/=w\d+-h\d+/, `=w${size}-h${size}`);
  }
  return url;
}
