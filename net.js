// 通信。部屋をつくった人のスマホが親になり、他の人は親へ直接つなぐ（WebRTC）。
// サーバーは最初に相手を見つけるときだけ、PeerJS の無料の公開サーバーを使う。
import { addPlayer, cleanInput, createWorld, dash, snapshot, startRound, step } from './world.js?v=2';

const PREFIX = 'maro-multi-game-v2-';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 0/O, 1/I は見まちがえるので抜く
const TICK = 33, QUIET_LIMIT = 15000, JOIN_LIMIT = 20000;

// 別のタブを見ていてもゲームが止まらないように、時計は Worker で動かす
function ticker(fn) {
  const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${TICK})`], { type: 'text/javascript' }));
  const worker = new Worker(url);
  worker.onmessage = fn;
  return () => { worker.terminate(); URL.revokeObjectURL(url); };
}

export const cleanCode = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);

const randomCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), n => LETTERS[n % LETTERS.length]).join('');

const TEXT = {
  'peer-unavailable': 'その部屋が見つかりません。コードを確かめてください',
  'browser-incompatible': 'このブラウザでは遊べません。Safari か Chrome で開いてください',
  full: 'その部屋は満員です',
  timeout: 'つながりませんでした。Wi-Fi を変えると直ることがあります',
  'host-lost': '部屋をつくった人との接続が切れました',
};
const explain = type => TEXT[type] || '通信できませんでした。電波を確かめて、もう一度試してください';

export function host(name, { onReady, onState, onEnd }) {
  const world = createWorld(), conns = new Map();
  let peer, stopTicker, code, tries = 0, closed = false;
  let last = performance.now();

  const drop = id => {
    const c = conns.get(id);
    conns.delete(id); world.players.delete(id);
    c?.conn.close();
  };
  const end = type => { if (!closed) { stop(); onEnd(explain(type)); } };
  function stop() { closed = true; stopTicker?.(); peer?.destroy(); }

  function tick() {
    const now = performance.now();
    step(world, Math.min((now - last) / 1000, 0.1));
    // 親の画面が止まっていた間は、相手が黙っていたとは数えない
    const paused = now - last > 1000;
    last = now;
    for (const [id, c] of conns) {
      if (paused) c.seen = now;
      else if (now - c.seen > QUIET_LIMIT) drop(id);
    }
    const state = snapshot(world);
    for (const { conn } of conns.values()) if (conn.open) conn.send({ t: 'state', state });
    onState(state);
  }

  function accept(conn) {
    conn.on('data', m => {
      const c = conns.get(conn.peer);
      if (!c) {
        if (m?.t !== 'hello') return;
        if (!addPlayer(world, conn.peer, m.name)) {
          conn.send({ t: 'full' });
          setTimeout(() => conn.close(), 1000);
          return;
        }
        conns.set(conn.peer, { conn, seen: performance.now() });
        conn.send({ t: 'welcome', id: conn.peer });
      } else if (c.conn === conn) {
        c.seen = performance.now();
        if (m?.t === 'input') world.players.get(conn.peer).input = cleanInput(m);
        else if (m?.t === 'dash') dash(world, world.players.get(conn.peer));
      }
    });
    conn.on('close', () => { if (conns.get(conn.peer)?.conn === conn) drop(conn.peer); });
    conn.on('error', () => {});
  }

  function open() {
    code = randomCode();
    peer = new Peer(PREFIX + code);
    peer.on('open', id => {
      if (world.players.size) return; // 再接続
      addPlayer(world, id, name);
      stopTicker = ticker(tick);
      onReady({ code, id });
    });
    peer.on('connection', accept);
    // 案内サーバーと切れても、今いる人とは遊び続けられる。新しい人のためにつなぎ直す
    peer.on('disconnected', () => setTimeout(() => { if (!closed && !peer.destroyed && peer.disconnected) peer.reconnect(); }, 3000));
    peer.on('error', e => {
      if (closed) return;
      if (e.type === 'unavailable-id' && !world.players.size && ++tries < 5) { peer.destroy(); open(); }
      else if (!world.players.size) end(e.type);
    });
  }
  open();
  return {
    isHost: true,
    input(v) { const me = world.players.get(peer.id); if (me) me.input = cleanInput(v); },
    dash() { dash(world, world.players.get(peer.id)); },
    start() { startRound(world); },
    setCpu(on) { world.cpu = on; },
    stop,
  };
}

export function join(code, name, { onReady, onState, onEnd }) {
  let conn, id, closed = false, stopTicker, lastState = 0, dir = { x: 0, y: 0 };
  const peer = new Peer();
  const giveUp = setTimeout(() => end('timeout'), JOIN_LIMIT);
  const end = type => { if (!closed) { stop(); onEnd(explain(type)); } };
  function stop() { closed = true; clearTimeout(giveUp); stopTicker?.(); peer.destroy(); }

  peer.on('open', () => {
    if (conn) return;
    conn = peer.connect(PREFIX + code, { reliable: true });
    conn.on('open', () => conn.send({ t: 'hello', name }));
    conn.on('data', m => {
      if (closed) return;
      if (m?.t === 'full') end('full');
      else if (m?.t === 'welcome') {
        id = m.id; lastState = performance.now();
        clearTimeout(giveUp);
        let lastTick = performance.now();
        stopTicker = ticker(() => {
          const now = performance.now();
          if (now - lastTick > 1000) lastState = now;
          lastTick = now;
          if (now - lastState > QUIET_LIMIT) end('host-lost');
          else if (conn.open) conn.send({ t: 'input', ...dir });
        });
        onReady({ code, id });
      } else if (m?.t === 'state' && id) { lastState = performance.now(); onState(m.state); }
    });
    conn.on('close', () => end(id ? 'host-lost' : 'timeout'));
    conn.on('error', () => end('timeout'));
  });
  peer.on('error', e => { if (!id) end(e.type); });
  return {
    isHost: false,
    input(v) { dir = cleanInput(v); },
    dash() { if (id && conn.open) { conn.send({ t: 'input', ...dir }); conn.send({ t: 'dash' }); } },
    stop,
  };
}
