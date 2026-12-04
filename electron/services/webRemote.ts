import { t } from '../i18n';
import type { RemoteCommandAction, RemotePlaybackState } from '../types';

/** Commands the browser remote may send; it cannot load tracks or touch the library. */
export const WEB_REMOTE_ACTIONS: ReadonlySet<RemoteCommandAction> = new Set<RemoteCommandAction>([
  'TOGGLE_PLAY',
  'NEXT',
  'PREVIOUS',
  'SEEK',
  'SET_VOLUME',
  'TOGGLE_SHUFFLE',
  'CYCLE_REPEAT',
  'TOGGLE_FAVORITE'
]);

/** Playback state for the browser remote: no local paths or stream URLs. */
export function webRemoteState(state: RemotePlaybackState | null, isFavorite = false) {
  const track = state?.currentTrack;
  const artwork = track?.artworkUrl;
  return {
    title: track?.title ?? '',
    artist: track?.artists.map((a) => a.name).join(', ') ?? '',
    artwork: artwork?.startsWith('https://') ? artwork : '',
    isPlaying: state?.isPlaying ?? false,
    positionMs: state?.currentTimeMs ?? 0,
    durationMs: state?.durationMs ?? 0,
    volume: state?.volume ?? 1,
    isFavorite,
    isShuffled: state?.isShuffled ?? false,
    repeatMode: state?.repeatMode ?? 'off'
  };
}

const icon = (paths: string, filled = false) =>
  `<svg viewBox="0 0 24 24" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

const ICONS = {
  heart: icon('<path d="M12 20s-8-4.9-8-11a4.4 4.4 0 0 1 8-2.5A4.4 4.4 0 0 1 20 9c0 6.1-8  11-8 11z"/>'),
  shuffle: icon('<path d="M3 7h3c5 0 7 10 12 10h3M3 17h3c2 0 3.5-1.6 4.7-3.5M13.4 10.4C14.6 8.6 16 7 18 7h3M18 4l3 3-3 3M18 14l3 3-3 3"/>'),
  previous: icon('<path d="M6 5v14M19 5L9 12l10 7z"/>', true),
  next: icon('<path d="M18 5v14M5 5l10 7-10 7z"/>', true),
  play: icon('<path d="M8 5l11 7-11 7z"/>', true),
  pause: icon('<path d="M7 5h3v14H7zM14 5h3v14h-3z"/>', true),
  repeat: icon('<path d="M4 12V10a3 3 0 0 1 3-3h13M17 4l3 3-3 3M20 12v2a3 3 0 0 1-3 3H4M7 20l-3-3 3-3"/>'),
  volume: icon('<path d="M4 9h4l5-4v14l-5-4H4zM17 9a4 4 0 0 1 0 6"/>')
};

/** The remote page served to phones at the device control address; mirrors the app's mobile player. */
export function webRemotePage(): string {
  const text = JSON.stringify({
    pin: t('6-digit pairing code'),
    connect: t('Connect'),
    wrong: t('Incorrect pairing code.'),
    limited: t('Too many failed attempts. Try again later.'),
    offline: t('Could not connect to device.'),
    idle: t('Nothing is playing'),
    play: ICONS.play,
    pause: ICONS.pause
  }).replace(/</g, '\\u003c');
  const button = (id: string, action: string, label: string, content: string) =>
    `<button type="button" id="${id}" data-a="${action}" aria-label="${label.replace(/"/g, '&quot;')}">${content}</button>`;
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#0d0d10"><title>ASIO</title>
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100dvh;background:#0d0d10;color:#fff;font:16px "Segoe UI",system-ui,sans-serif;display:flex;justify-content:center}
main{width:100%;max-width:440px;padding:16px 24px 28px;display:flex;flex-direction:column}
header{text-align:center;font-size:14px;font-weight:600;color:#cfc7e2;padding:6px 0 22px}
button,input{font:inherit;color:inherit}
button{border:0;background:none;padding:10px;cursor:pointer;display:flex;align-items:center;justify-content:center}
svg{width:26px;height:26px}
.art{width:min(100%,48dvh);aspect-ratio:1;margin:0 auto;border-radius:18px;background:#ffffff12;overflow:hidden;box-shadow:0 24px 60px #0007}
.art img{width:100%;height:100%;object-fit:cover}img:not([src]){visibility:hidden}.art img[src*='i.ytimg.com/vi/']{object-fit:contain;background:#000}
.meta{display:flex;align-items:center;gap:12px;margin:30px 0 18px}.meta div{flex:1;min-width:0}
h1{font-size:23px;margin:0 0 4px}h1,p{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}p{margin:0;color:#b4acc8;min-height:1.3em}
#like.on{color:#ff7a59}#like.on svg{fill:currentColor}
input[type=range]{-webkit-appearance:none;appearance:none;width:100%;height:22px;margin:0;background:none}
input[type=range]::-webkit-slider-runnable-track{height:4px;border-radius:2px;background:linear-gradient(90deg,#fff var(--p,0%),#ffffff33 var(--p,0%))}
input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:13px;height:13px;margin-top:-4.5px;border-radius:50%;background:#fff}
.times{display:flex;justify-content:space-between;font-size:12px;color:#b4acc8;font-variant-numeric:tabular-nums}
.controls{display:flex;align-items:center;justify-content:space-between;margin:18px 0 26px}
.controls svg{width:30px;height:30px}
#play{width:78px;height:78px;border-radius:50%;background:#f4f4f5;color:#14101f}
#shuffle.on,#repeat.on{color:#ff7a59}#repeat.one::after{content:"1";font-size:11px;font-weight:700}
.volume{display:flex;align-items:center;gap:12px;color:#cfc7e2}
#login{margin-top:18dvh;text-align:center}#login input,#go{width:100%;border:0;border-radius:14px;padding:14px;margin-top:10px;background:#ffffff14;text-align:center}
#pin{letter-spacing:8px;font-size:22px}#go{background:#ff7a59;color:#150a06;font-weight:600}[hidden]{display:none!important}
</style></head><body><main>
<form id="login"><h1>ASIO</h1><p id="msg"></p><input id="pin" inputmode="numeric" maxlength="6" autocomplete="one-time-code"><button id="go"></button></form>
<section id="player" hidden>
<header>${t('Now playing')}</header>
<div class="art"><img id="art" alt=""></div>
<div class="meta"><div><h1 id="title"></h1><p id="artist"></p></div>${button('like', 'TOGGLE_FAVORITE', t('Like'), ICONS.heart)}</div>
<input id="seek" type="range" min="0" max="1" value="0">
<div class="times"><span id="pos">0:00</span><span id="dur">0:00</span></div>
<div class="controls">${button('shuffle', 'TOGGLE_SHUFFLE', t('Shuffle'), ICONS.shuffle)}${button('previous', 'PREVIOUS', t('Previous'), ICONS.previous)}${button('play', 'TOGGLE_PLAY', t('Play'), ICONS.play)}${button('next', 'NEXT', t('Next'), ICONS.next)}${button('repeat', 'CYCLE_REPEAT', t('Repeat'), ICONS.repeat)}</div>
<div class="volume">${ICONS.volume}<input id="vol" type="range" min="0" max="1" step="0.01" aria-label="${t('Volume')}"></div>
</section></main>
<script>
const T=${text},$=(id)=>document.getElementById(id);
let token=sessionStorage.getItem('asio'),held=null,playing=null;
$('msg').textContent=T.pin;$('go').textContent=T.connect;
const show=(on)=>{$('login').hidden=on;$('player').hidden=!on};
const fill=(el)=>el.style.setProperty('--p',(el.value/el.max*100||0)+'%');
const clock=(ms)=>Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0');
const api=(path,body)=>fetch(path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body&&JSON.stringify(body)});
$('login').onsubmit=async(e)=>{e.preventDefault();try{const r=await fetch('/api/web/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pin:$('pin').value})});
if(!r.ok){$('msg').textContent=r.status===429?T.limited:T.wrong;return}token=(await r.json()).token;sessionStorage.setItem('asio',token);show(true);poll()}catch{$('msg').textContent=T.offline}};
async function poll(){if(!token)return;try{const r=await api('/api/web/state');if(r.status===401){token=null;show(false);$('msg').textContent=T.pin;return}
const s=await r.json();show(true);$('title').textContent=s.title||T.idle;$('artist').textContent=s.artist;
if($('art').getAttribute('src')!==s.artwork){s.artwork?$('art').src=s.artwork:$('art').removeAttribute('src')}
if(playing!==s.isPlaying){playing=s.isPlaying;$('play').innerHTML=playing?T.pause:T.play}
$('like').classList.toggle('on',s.isFavorite);$('shuffle').classList.toggle('on',s.isShuffled);
$('repeat').classList.toggle('on',s.repeatMode!=='off');$('repeat').classList.toggle('one',s.repeatMode==='one');
if(held!=='seek'){$('seek').max=s.durationMs||1;$('seek').value=s.positionMs;fill($('seek'));$('pos').textContent=clock(s.positionMs)}
$('dur').textContent=clock(s.durationMs);if(held!=='vol'){$('vol').value=s.volume;fill($('vol'))}}catch{}}
const send=async(c)=>{await api('/api/web/command',c);setTimeout(poll,250)};
document.querySelectorAll('[data-a]').forEach((b)=>b.onclick=()=>send({action:b.dataset.a}));
for(const id of ['seek','vol']){$(id).oninput=()=>{held=id;fill($(id));if(id==='seek')$('pos').textContent=clock(Number($(id).value))};
$(id).onchange=()=>{held=null;send(id==='seek'?{action:'SEEK',positionMs:Number($(id).value)}:{action:'SET_VOLUME',volume:Number($(id).value)})}}
setInterval(poll,1000);poll();
</script></body></html>`;
}
