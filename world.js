// ゲームのルール。通信も描画も知らない部分。部屋をつくった人の端末だけがこれを動かす。
export const R = 30, ISLE = 350, ISLE_MIN = 120, MAX_PLAYERS = 4;
// 前の4色が人、後ろの4色が CPU
export const COLORS = ['#f2545b', '#ffb627', '#2fbf71', '#8a5cf6', '#6b7a8f', '#8a7a6b', '#5f8a8b', '#8b6b84'];
const COUNT = 3, OVER = 4, DASH = 600, DASH_WAIT = 1.2, ACCEL = 780, FRICTION = 2.4;

export function cleanName(s) {
  return String(s ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 8) || 'プレイヤー';
}

export function cleanInput(m) {
  const x = Number(m?.x), y = Number(m?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { x: 0, y: 0 };
  const len = Math.hypot(x, y);
  return len > 1 ? { x: x / len, y: y / len } : { x, y };
}

export function createWorld() {
  return { players: new Map(), phase: 'wait', timer: 0, isle: ISLE, cpu: true, winner: null, hits: 0, power: 0 };
}

const humans = w => [...w.players.values()].filter(p => !p.cpu);

function newPlayer(id, name, color, cpu) {
  return { id, name, color, cpu, wins: 0, x: 0, y: 0, vx: 0, vy: 0, fx: 0, fy: 1, input: { x: 0, y: 0 }, wait: 0, hot: 0, out: false, think: 0, target: null };
}

function place(p, i, n) {
  const a = Math.PI / 2 + i / n * Math.PI * 2;
  Object.assign(p, { x: Math.cos(a) * 200, y: Math.sin(a) * 200, vx: 0, vy: 0, fx: -Math.cos(a), fy: -Math.sin(a), wait: 0, hot: 0, out: false });
}

export function addPlayer(w, id, name) {
  const hs = humans(w);
  if (hs.length >= MAX_PLAYERS) return null;
  const color = [0, 1, 2, 3].find(i => !hs.some(p => p.color === i));
  const p = newPlayer(id, cleanName(name), color, false);
  place(p, color, 4);
  // 試合の途中で来た人は、次の試合まで見学
  p.out = w.phase === 'play' || w.phase === 'over';
  w.players.set(id, p);
  return p;
}

export function startRound(w) {
  if (w.phase !== 'wait') return false;
  const n = humans(w).length;
  if (n < 2 && !w.cpu) return false;
  if (w.cpu) for (let i = n; i < MAX_PLAYERS; i++) w.players.set('cpu' + i, newPlayer('cpu' + i, 'CPU', 4 + i, true));
  const all = [...w.players.values()];
  all.forEach((p, i) => place(p, i, all.length));
  Object.assign(w, { phase: 'count', timer: COUNT, isle: ISLE, winner: null });
  return true;
}

export function dash(w, p) {
  if (!p || p.out || p.wait > 0 || w.phase === 'count' || w.phase === 'over') return;
  p.vx += p.fx * DASH; p.vy += p.fy * DASH;
  p.wait = p.cpu ? DASH_WAIT * 2 : DASH_WAIT; p.hot = 0.3;
}

function think(w, p, dt) {
  p.think -= dt;
  if (p.think > 0) return;
  p.think = 0.12 + Math.random() * 0.15;
  let x = -p.x, y = -p.y;
  // 滑るので、いまの勢いで少し先にいる場所を見て、端なら中へ戻る
  if (Math.hypot(p.x + p.vx * 0.35, p.y + p.vy * 0.35) < w.isle - 70) {
    let best = null, bd = Infinity;
    for (const q of w.players.values()) {
      if (q === p || q.out) continue;
      const d = Math.hypot(q.x - p.x, q.y - p.y) - (q.id === p.target ? 60 : 0);
      if (d < bd) { bd = d; best = q; }
    }
    if (best) {
      p.target = best.id; x = best.x - p.x; y = best.y - p.y;
      if (bd < 130 && Math.random() < 0.1) {
        const l = Math.hypot(x, y) || 1;
        p.fx = x / l; p.fy = y / l; dash(w, p);
      }
    }
  }
  const l = Math.hypot(x, y) || 1, wob = (Math.random() - 0.5) * 0.7;
  p.input = cleanInput({ x: x / l - y / l * wob, y: y / l + x / l * wob });
}

function collide(w, a, b) {
  let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
  if (d >= R * 2) return;
  if (d < 0.01) { dx = 1; dy = 0; d = 1; }
  dx /= d; dy /= d;
  const o = (R * 2 - d) / 2;
  a.x -= dx * o; a.y -= dy * o; b.x += dx * o; b.y += dy * o;
  const v = (a.vx - b.vx) * dx + (a.vy - b.vy) * dy;
  if (v <= 0) return;
  if (v > 90) { w.hits++; w.power = Math.min(1, v / 700); }
  const ka = v * (b.hot && !a.hot ? 1.3 : 0.9), kb = v * (a.hot && !b.hot ? 1.3 : 0.9);
  a.vx -= dx * ka; a.vy -= dy * ka; b.vx += dx * kb; b.vy += dy * kb;
}

function finish(w) {
  const live = [...w.players.values()].filter(p => !p.out);
  const people = live.filter(p => !p.cpu);
  if (live.length > 1 && people.length) return;
  // 人が全員落ちたら CPU どうしの続きは見せずに終える
  if (people.length) { people[0].wins++; w.winner = people[0].name; } else w.winner = live.length ? 'CPU' : '';
  w.phase = 'over'; w.timer = OVER;
}

export function step(w, dt) {
  for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 60) substep(w, Math.min(left, 1 / 60));
}

function substep(w, dt) {
  if (w.phase === 'count') {
    w.timer -= dt;
    if (w.timer <= 0) { w.phase = 'play'; w.timer = 0; }
    return;
  }
  if (w.phase === 'over') {
    w.timer -= dt;
    if (w.timer <= 0) {
      for (const p of [...w.players.values()]) if (p.cpu) w.players.delete(p.id); else place(p, p.color, 4);
      w.phase = 'wait'; w.isle = ISLE;
    }
    return;
  }
  if (w.phase === 'play') {
    w.timer += dt;
    w.isle = Math.max(ISLE_MIN, ISLE - Math.max(0, w.timer - 8) * 6);
  }
  const ps = [...w.players.values()].filter(p => !p.out);
  const f = Math.exp(-FRICTION * dt);
  for (const p of ps) {
    p.wait = Math.max(0, p.wait - dt); p.hot = Math.max(0, p.hot - dt);
    if (p.cpu) think(w, p, dt);
    const l = Math.hypot(p.input.x, p.input.y), a = p.cpu ? ACCEL * 0.6 : ACCEL;
    if (l > 0.15) { p.fx = p.input.x / l; p.fy = p.input.y / l; }
    p.vx = (p.vx + p.input.x * a * dt) * f; p.vy = (p.vy + p.input.y * a * dt) * f;
    p.x += p.vx * dt; p.y += p.vy * dt;
  }
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) collide(w, ps[i], ps[j]);
  for (const p of ps) {
    const d = Math.hypot(p.x, p.y);
    if (w.phase === 'play') { if (d > w.isle + 6) p.out = true; }
    else if (d > w.isle - R) { // 待っている間は落ちない
      const k = (w.isle - R) / d;
      p.x *= k; p.y *= k; p.vx *= 0.5; p.vy *= 0.5;
    }
  }
  if (w.phase === 'play') finish(w);
}

const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100;
export function snapshot(w) {
  return {
    phase: w.phase, timer: r1(w.timer), isle: r1(w.isle), cpu: w.cpu, winner: w.winner, hits: w.hits, power: r2(w.power),
    players: [...w.players.values()].map(p => ({ id: p.id, name: p.name, color: p.color, cpu: p.cpu, wins: p.wins, x: r1(p.x), y: r1(p.y), fx: r2(p.fx), fy: r2(p.fy), hot: p.hot > 0, ready: p.wait <= 0, out: p.out })),
  };
}
