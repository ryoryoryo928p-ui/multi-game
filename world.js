// ゲームのルール。通信も描画も知らない純粋な部分なので、ジャンルが決まったらここを育てる。
export const W = 900, H = 1200, R = 34, SPEED = 330, MAX_PLAYERS = 8;
export const COLORS = ['#ef476f', '#ffd166', '#06d6a0', '#4cc9f0', '#b388ff', '#ff9f1c', '#f4a6c8', '#a7c957'];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function cleanName(s) {
  return String(s ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 8) || 'プレイヤー';
}

export function cleanInput(m) {
  let x = Number(m?.x), y = Number(m?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { x: 0, y: 0 };
  const len = Math.hypot(x, y);
  return len > 1 ? { x: x / len, y: y / len } : { x, y };
}

export function addPlayer(world, id, name) {
  if (world.size >= MAX_PLAYERS) return null;
  const used = new Set([...world.values()].map(p => p.color));
  const color = COLORS.findIndex((_, i) => !used.has(i));
  const a = color / MAX_PLAYERS * Math.PI * 2;
  const p = { id, name: cleanName(name), color, x: W / 2 + Math.cos(a) * 200, y: H / 2 + Math.sin(a) * 200, input: { x: 0, y: 0 } };
  world.set(id, p);
  return p;
}

export function step(world, dt) {
  const ps = [...world.values()];
  for (const p of ps) {
    p.x += p.input.x * SPEED * dt;
    p.y += p.input.y * SPEED * dt;
  }
  // ぶつかったら押し合う
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
    const a = ps[i], b = ps[j];
    let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    if (d >= R * 2) continue;
    if (d < 0.01) { dx = 1; dy = 0; d = 1; }
    const push = (R * 2 - Math.min(d, R * 2)) / 2;
    a.x -= dx / d * push; a.y -= dy / d * push;
    b.x += dx / d * push; b.y += dy / d * push;
  }
  for (const p of ps) { p.x = clamp(p.x, R, W - R); p.y = clamp(p.y, R, H - R); }
}

export function snapshot(world) {
  return [...world.values()].map(p => ({ id: p.id, name: p.name, color: p.color, x: Math.round(p.x), y: Math.round(p.y) }));
}
