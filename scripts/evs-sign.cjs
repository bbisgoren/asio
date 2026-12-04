// electron-builder `afterSign` kancası: paketlenmiş ASIO.exe'ye Castlabs EVS ile Widevine VMP
// üretim imzası atar. Spotify, imzasız uygulamaya ses lisansı vermez (HTTP 403/500).
// Windows'ta VMP imzası kod imzasından SONRA atılmalıdır; afterSign bu sırayı sağlar.
// Gerekenler: `.venv-evs` (pip install castlabs-evs) ve `python -m castlabs_evs.account reauth`
// ile açılmış EVS oturumu. Başka bir Python için ASIO_EVS_PYTHON ortam değişkeni verilebilir.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

function evsPython() {
  if (process.env.ASIO_EVS_PYTHON) return process.env.ASIO_EVS_PYTHON;
  const local = path.join(__dirname, '..', '.venv-evs', 'Scripts', 'python.exe');
  return fs.existsSync(local) ? local : 'python';
}

function evs(args) {
  execFileSync(evsPython(), ['-m', 'castlabs_evs.vmp', '-n', ...args], { stdio: 'inherit' });
}

exports.default = async function evsSign(context) {
  const dir = context.appOutDir;
  console.log(`[evs] VMP imzası: ${dir}`);
  evs(['sign-pkg', dir]);
  // İmza geçersizse paket üretilmez: imzasız ASIO'da Spotify çalmaz
  evs(['verify-pkg', dir]);
};
