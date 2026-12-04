// electron-builder `afterSign` hook: applies a production Widevine VMP signature to the packaged ASIO.exe with Castlabs EVS.
// Spotify does not issue audio licenses to unsigned apps (HTTP 403/500).
// On Windows, the VMP signature must be applied AFTER the code signature; afterSign ensures this order.
// Requirements: `.venv-evs` (pip install castlabs-evs) and `python -m castlabs_evs.account reauth`.
// EVS session opened with the environment variable above. Set ASIO_EVS_PYTHON to use another Python executable.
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
  console.log(`[evs] VMP signature: ${dir}`);
  evs(['sign-pkg', dir]);
  // Do not produce a package if the signature is invalid; Spotify will not play in unsigned ASIO.
  evs(['verify-pkg', dir]);
};
