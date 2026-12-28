// 画面と操作。
import { host, join, cleanCode } from './net.js';
import { W, H, R, COLORS } from './world.js';

const $ = id => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d');
let session = null, myId = null, room = '';
let players = new Map(); // id -> { 表示中の x,y と、届いた最新の tx,ty }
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
      resize(); requestAnimationFrame(draw);
    },
    onState: receive,
    onEnd: toLobby,
  });
}
function toLobby(text = '') {
  session?.stop();
  session = null; myId = null; players = new Map(); stick = null; keys.clear();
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
    if (navigator.share) await navigator.share({ text: `部屋 ${room} で待ってるで！`, url: url.href });
    else { await navigator.clipboard.writeText(url.href); $('hint').textContent = '招待リンクをコピーしました'; }
  } catch (e) {
    if (e.name !== 'AbortError') $('hint').textContent = `部屋コード ${room} を伝えてください`;
  }
};

function receive(list) {
  const next = new Map();
  for (const p of list) {
    const old = players.get(p.id);
    next.set(p.id, { ...p, tx: p.x, ty: p.y, x: old ? old.x : p.x, y: old ? old.y : p.y });
  }
  players = next;
  $('count').textContent = players.size + '人';
}

// ---- 操作 ----
const KEY = { ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0], ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1] };
function sendInput() {
  let x = 0, y = 0;
  if (stick) { x = (stick.x - stick.ox) / 50; y = (stick.y - stick.oy) / 50; }
  else for (const k of keys) { x += KEY[k][0]; y += KEY[k][1]; }
  session?.input({ x, y });
}
cv.addEventListener('pointerdown', e => {
  if (stick) return;
  cv.setPointerCapture(e.pointerId);
  stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY };
  $('hint').textContent = '';
});
cv.addEventListener('pointermove', e => {
  if (stick?.id !== e.pointerId) return;
  stick.x = e.clientX; stick.y = e.clientY; sendInput();
});
for (const t of ['pointerup', 'pointercancel']) cv.addEventListener(t, e => {
  if (stick?.id === e.pointerId) { stick = null; sendInput(); }
});
addEventListener('keydown', e => { if (myId && KEY[e.code]) { keys.add(e.code); sendInput(); e.preventDefault(); } });
addEventListener('keyup', e => { if (keys.delete(e.code)) sendInput(); });
addEventListener('blur', () => { keys.clear(); stick = null; sendInput(); });

// ---- 描画 ----
function resize() {
  const d = Math.min(devicePixelRatio || 1, 2);
  cv.width = innerWidth * d; cv.height = innerHeight * d;
}
addEventListener('resize', resize);

let prev = 0;
function draw(now) {
  if (!myId) return;
  const k = 1 - Math.exp(-Math.min(now - prev, 100) / 50); // 届いた位置へなめらかに寄せる
  prev = now;
  const d = cv.width / innerWidth, top = 64, bottom = 48;
  const s = Math.min((innerWidth - 16) / W, (innerHeight - top - bottom) / H);
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  ctx.save();
  ctx.translate((innerWidth - W * s) / 2, top + (innerHeight - top - bottom - H * s) / 2);
  ctx.scale(s, s);
  ctx.fillStyle = '#22355f'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#2c4274'; ctx.lineWidth = 3; ctx.beginPath();
  for (let x = 100; x < W; x += 100) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
  for (let y = 100; y < H; y += 100) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
  ctx.stroke();
  ctx.textAlign = 'center';
  for (const p of players.values()) {
    p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k;
    ctx.fillStyle = COLORS[p.color] || '#fff';
    ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, 7); ctx.fill();
    if (p.id === myId) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 6; ctx.stroke(); }
    ctx.fillStyle = '#14213d';
    ctx.beginPath(); ctx.arc(p.x - 11, p.y - 4, 5, 0, 7); ctx.arc(p.x + 11, p.y - 4, 5, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.fillText(p.name, p.x, p.y - R - 14);
  }
  ctx.restore();
  if (stick) {
    const dx = stick.x - stick.ox, dy = stick.y - stick.oy, m = Math.max(1, Math.hypot(dx, dy) / 50);
    ctx.fillStyle = '#ffffff33'; ctx.beginPath(); ctx.arc(stick.ox, stick.oy, 50, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffffffaa'; ctx.beginPath(); ctx.arc(stick.ox + dx / m, stick.oy + dy / m, 22, 0, 7); ctx.fill();
  }
  requestAnimationFrame(draw);
}
