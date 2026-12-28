// 画面と操作。
import { host, join, cleanCode } from './net.js?v=2';
import { R, ISLE, COLORS } from './world.js?v=2';
import { settings, actionOf, firstKey, initSettings, isOpen, openSettings } from './settings.js?v=2';
import { applyVolume, play, startMusic, stopMusic, unlock } from './sound.js?v=2';

const $ = id => document.getElementById(id);
const TOUCH = matchMedia('(pointer: coarse)').matches;
const cv = $('cv'), ctx = cv.getContext('2d');
let session = null, myId = null, room = '';
let players = new Map(); // id -> { 表示中の x,y と、届いた最新の tx,ty }
let state = null, isle = ISLE, splashes = [], notice = '';
let shake = 0;
let stick = null, keys = new Set();

// ---- ロビー ----
try { $('name').value = localStorage.getItem('multi-game-name') || ''; } catch {}
$('code').value = cleanCode(new URLSearchParams(location.search).get('room'));

function busy(on, text = '') {
  $('create').disabled = $('join').disabled = on;
  $('msg').textContent = text;
}
function begin(start, text) {
  if (session) return;
  try { localStorage.setItem('multi-game-name', $('name').value); } catch {}
  busy(true, text);
  session = start({
    onReady(info) {
      myId = info.id; room = info.code;
      $('roomCode').textContent = room;
      $('lobby').hidden = true; $('game').hidden = false;
      $('cpu').checked = true;
      resize(); startMusic(); requestAnimationFrame(draw);
    },
    onState: receive,
    onEnd: toLobby,
  });
}
function toLobby(text = '') {
  session?.stop(); stopMusic();
  session = null; myId = null; players = new Map(); state = null; isle = ISLE; splashes = []; notice = ''; stick = null; keys.clear();
  $('game').hidden = true; $('lobby').hidden = false;
  busy(false, text);
}
$('create').onclick = () => begin(cb => host($('name').value, cb), '部屋をつくっています…');
$('joinForm').onsubmit = e => {
  e.preventDefault();
  const code = cleanCode($('code').value);
  if (code.length !== 5) { $('msg').textContent = '部屋コードは5文字です'; return; }
  begin(cb => join(code, $('name').value, cb), '部屋をさがしています…');
};
$('leave').onclick = () => toLobby();
$('share').onclick = async () => {
  const url = new URL(location.href);
  url.search = '?room=' + room; url.hash = '';
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ text: `部屋 ${room} で待ってるで！`, url: url.href });
    else { await navigator.clipboard.writeText(url.href); say('招待リンクをコピーしました'); }
  } catch (e) {
    if (e.name !== 'AbortError') say(`部屋コード ${room} を伝えてください`);
  }
};

function say(text) {
  notice = text;
  setTimeout(() => { if (notice === text) notice = ''; }, 3000);
}

// 前の状態と見くらべて、起きたことに音と揺れをつける
function sounds(s) {
  if (!state) return;
  if (s.hits !== state.hits) { play('hit', s.power); if (s.phase === 'play') shake = Math.max(shake, s.power * 0.6); }
  if (s.phase === 'count' && Math.ceil(s.timer) !== (state.phase === 'count' ? Math.ceil(state.timer) : 0) && s.timer > 0) play('count');
  if (s.phase === 'play' && state.phase !== 'play') play('go');
  if (s.phase === 'over' && state.phase !== 'over') play('win');
  for (const p of s.players) if (p.hot && !players.get(p.id)?.hot) play('dash');
}

function receive(s) {
  sounds(s);
  const next = new Map(), fresh = state?.phase !== s.phase && (s.phase === 'count' || s.phase === 'wait');
  for (const p of s.players) {
    const old = fresh ? null : players.get(p.id);
    if (old && !old.out && p.out) { splashes.push({ x: p.x, y: p.y, t: 0 }); play('splash'); shake = Math.max(shake, p.id === myId ? 1 : 0.5); }
    next.set(p.id, { ...p, tx: p.x, ty: p.y, x: old ? old.x : p.x, y: old ? old.y : p.y, sink: old ? old.sink : p.out ? 1 : 0 });
  }
  players = next; state = s;

  const people = s.players.filter(p => !p.cpu).length, waiting = s.phase === 'wait', isHost = session?.isHost;
  $('count').textContent = `${people}/4人`;
  $('start').hidden = $('cpuBox').hidden = !(waiting && isHost);
  $('start').disabled = people < 2 && !s.cpu;
  $('dash').hidden = !(waiting || s.phase === 'play') || !!players.get(myId)?.out;
  $('dash').classList.toggle('used', !players.get(myId)?.ready);
  const me = players.get(myId);
  $('hint').textContent = notice
    || (waiting ? (isHost ? (people < 2 && !s.cpu ? '「招待」で友だちを呼んでください' : 'そろったら「はじめる」') : '部屋をつくった人が始めるのを待っています')
      : s.phase === 'play' && me?.out ? '次の試合まで見学' : '');
  if (!TOUCH && $('hint').textContent && !notice && waiting) $('hint').textContent += `　移動 ${['up', 'left', 'down', 'right'].map(firstKey).join(' ')}　ダッシュ ${firstKey('dash')}`;
}
$('start').onclick = () => { session?.start?.(); $('start').blur(); };
$('cpu').onchange = () => session?.setCpu?.($('cpu').checked);
$('dash').addEventListener('pointerdown', e => { e.preventDefault(); session?.dash(); });

// ---- 操作 ----
const DIR = { up: [0, -1], left: [-1, 0], down: [0, 1], right: [1, 0] };
function sendInput() {
  let x = 0, y = 0;
  if (stick) { x = (stick.x - stick.ox) / 50; y = (stick.y - stick.oy) / 50; }
  else for (const a of new Set([...keys].map(actionOf))) if (DIR[a]) { x += DIR[a][0]; y += DIR[a][1]; }
  session?.input({ x, y });
}
cv.addEventListener('pointerdown', e => {
  if (stick || e.pointerType === 'mouse') return;
  cv.setPointerCapture(e.pointerId);
  stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY };
  sendInput();
});
cv.addEventListener('pointermove', e => {
  if (stick?.id !== e.pointerId) return;
  stick.x = e.clientX; stick.y = e.clientY; sendInput();
});
for (const t of ['pointerup', 'pointercancel']) cv.addEventListener(t, e => {
  if (stick?.id === e.pointerId) { stick = null; sendInput(); }
});
addEventListener('keydown', e => {
  unlock();
  if (!myId || isOpen()) return;
  if (e.code === 'Escape') { openSettings(); e.preventDefault(); return; }
  const action = actionOf(e.code);
  if (!action || e.ctrlKey && e.code !== 'ControlLeft' && e.code !== 'ControlRight' || e.metaKey) return;
  // ボタンを選んでいるときのスペースと Enter は、ボタンを押す方を優先する
  if (['BUTTON', 'INPUT'].includes(e.target.tagName) && ['Space', 'Enter'].includes(e.code)) return;
  e.preventDefault();
  if (action === 'dash') { if (!e.repeat) session?.dash(); } else { keys.add(e.code); sendInput(); }
});
addEventListener('pointerdown', unlock);
for (const id of ['gear', 'gear2']) $(id).onclick = () => { keys.clear(); sendInput(); openSettings(); };
// マウスで押したボタンにフォーカスが残ると、スペースのダッシュが効かなくなる
$('game').addEventListener('click', e => { if (e.detail) e.target.closest('button,input')?.blur(); });
$('settings').addEventListener('close', () => document.activeElement?.blur());
initSettings(applyVolume);
addEventListener('keyup', e => { if (keys.delete(e.code)) sendInput(); });
addEventListener('blur', () => { keys.clear(); stick = null; sendInput(); });

// ---- 描画 ----
function resize() {
  const d = Math.min(devicePixelRatio || 1, 2);
  cv.width = innerWidth * d; cv.height = innerHeight * d;
}
addEventListener('resize', resize);

const TAU = Math.PI * 2;
const disc = (x, y, r, f) => { ctx.fillStyle = f; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); };
const oval = (x, y, a, b, f) => { ctx.fillStyle = f; ctx.beginPath(); ctx.ellipse(x, y, a, b, 0, 0, TAU); ctx.fill(); };
const FONT = '"Hiragino Maru Gothic ProN","Hiragino Sans",system-ui,sans-serif';
function outlined(text, x, y, size, line) {
  ctx.font = `bold ${size}px ${FONT}`; ctx.textAlign = 'center'; ctx.lineJoin = 'round';
  ctx.lineWidth = line; ctx.strokeStyle = '#fff'; ctx.strokeText(text, x, y);
  ctx.fillStyle = '#0e2f4f'; ctx.fillText(text, x, y);
}

function drawPenguin(p) {
  const k = 1 - p.sink;
  if (k <= 0) return;
  ctx.save(); ctx.translate(p.x, p.y); ctx.scale(k, k);
  if (!p.out) oval(0, R * 0.85, R * 0.95, R * 0.4, '#5b93b855');
  if (p.hot) disc(-p.fx * 24, -p.fy * 24, R * 0.8, (COLORS[p.color] || '#888') + '77');
  disc(0, 0, R + (p.id === myId ? 7 : 3), p.id === myId ? '#fff' : '#0e2f4f');
  if (p.id === myId) disc(0, 0, R + 3, '#0e2f4f');
  disc(0, 0, R, COLORS[p.color] || '#888');
  oval(p.fx * 5, p.fy * 5 + 7, 18, 17, '#fff');
  const ex = p.fx * 9, ey = p.fy * 8 - 6;
  for (const q of [-9, 9]) { disc(ex + q, ey, 7, '#fff'); disc(ex + q + p.fx * 3, ey + p.fy * 3, 3.5, '#0e2f4f'); }
  oval(p.fx * 14, p.fy * 12 + 4, 6, 4, '#ff8c1a');
  ctx.restore();
  if (!p.out) outlined(p.name + (p.wins ? ` ${p.wins}勝` : ''), p.x, p.y - R - 16, 25, 6);
}

let prev = 0;
function draw(now) {
  if (!myId) return;
  const ms = Math.min(now - prev, 100), k = 1 - Math.exp(-ms / 45); // 届いた位置へなめらかに寄せる
  prev = now;
  const w = innerWidth, h = innerHeight, d = cv.width / w;
  const top = 66, bottom = TOUCH ? 190 : 64, cy = top + (h - top - bottom) / 2;
  const s = Math.min((w - 24) / 2 / (ISLE + 30), (h - top - bottom) / 2 / (ISLE + 30));
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.fillStyle = '#1d74b0'; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#4a9ace'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  for (let i = 0; i < 26; i++) { ctx.beginPath(); ctx.arc((i * 137 % 100) / 100 * w, (i * 61 % 100) / 100 * h, 9, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke(); }
  if (state) {
    isle += (state.isle - isle) * k;
    ctx.save();
    shake *= Math.exp(-ms / 110);
    const sway = settings.shake && shake > 0.02 ? shake * 14 : 0;
    ctx.translate(w / 2 + (Math.random() - 0.5) * 2 * sway, cy + (Math.random() - 0.5) * 2 * sway); ctx.scale(s, s);
    disc(0, 0, isle + 26, '#69b7de'); disc(0, 16, isle + 8, '#7fb0cf'); disc(0, 0, isle + 8, '#d9f1fb'); disc(0, 0, isle - 24, '#eefaff');
    ctx.save(); ctx.beginPath(); ctx.arc(0, 0, isle - 30, 0, TAU); ctx.clip();
    ctx.strokeStyle = '#c3e5f5'; ctx.lineWidth = 10;
    for (let i = 0; i < 7; i++) { const x = -260 + i * 85, y = (i * 173 % 400) - 200; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 60, y - 60); ctx.stroke(); }
    ctx.restore();
    splashes = splashes.filter(q => (q.t += ms / 1000) < 0.7);
    for (const q of splashes) {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 8 * (1 - q.t / 0.7);
      for (const m of [1, 1.7]) { ctx.beginPath(); ctx.arc(q.x, q.y, 20 + q.t * 90 * m, 0, TAU); ctx.stroke(); }
    }
    for (const p of players.values()) {
      p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k;
      if (p.out) p.sink = Math.min(1, p.sink + ms / 400);
    }
    for (const p of [...players.values()].sort((a, b) => a.y - b.y)) drawPenguin(p);
    ctx.restore();
    if (state.phase === 'count') outlined(String(Math.max(1, Math.ceil(state.timer))), w / 2, cy + 30, 96, 14);
    if (state.phase === 'play' && state.timer < 0.8) outlined('ゴー！', w / 2, cy + 20, 64, 12);
    if (state.phase === 'over') outlined(state.winner ? `${state.winner}の勝ち！` : '引き分け！', w / 2, cy + 12, Math.min(44, w / 11), 12);
  }
  if (stick) {
    const dx = stick.x - stick.ox, dy = stick.y - stick.oy, m = Math.max(1, Math.hypot(dx, dy) / 50);
    disc(stick.ox, stick.oy, 50, '#0e2f4f44'); disc(stick.ox + dx / m, stick.oy + dy / m, 22, '#ffffffdd');
  }
  requestAnimationFrame(draw);
}
