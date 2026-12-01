/**
 * Küçük karelerde 640px kapak indirip çözmek görsel başına ~1,6 MB bellek harcar.
 * Bilinen CDN adreslerini istenen boyuta çevirir; tanımadığı adrese dokunmaz.
 *
 * `size` ekran pikselidir: 36–44px'lik satır görselleri için 64, daha büyükler için 300.
 */
export function thumbUrl(url: string, size: 64 | 300): string {
  // Spotify albüm kapağı: boyut, görsel kimliğinin ön ekinde kodlu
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
