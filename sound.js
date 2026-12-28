// 音。音声ファイルは使わず、その場で合成する。
import { settings } from './settings.js?v=2';
let ac, bgm, se, noise, timer, nextAt = 0, beat = 0;

export function applyVolume() {
  if (!ac) return;
  bgm.gain.setTargetAtTime((settings.bgm / 100) ** 2 * 0.5, ac.currentTime, 0.03);
  se.gain.setTargetAtTime((settings.se / 100) ** 2, ac.currentTime, 0.03);
}

// ブラウザの決まりで、最初のクリックかキー操作のあとでないと音を出せない
export function unlock() {
  if (!ac) {
    try { ac = new AudioContext(); } catch { return; }
    const squash = ac.createDynamicsCompressor(); squash.connect(ac.destination);
    bgm = ac.createGain(); se = ac.createGain(); bgm.gain.value = se.gain.value = 0;
    bgm.connect(squash); se.connect(squash);
    noise = ac.createBuffer(1, ac.sampleRate * 0.5, ac.sampleRate);
    const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    applyVolume();
  }
  if (ac.state === 'suspended') ac.resume();
}

function tone(out, at, from, to, len, vol, type = 'triangle') {
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(from, at); o.frequency.exponentialRampToValueAtTime(to, at + len);
  g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.001, at + len);
  o.connect(g).connect(out); o.start(at); o.stop(at + len);
}
function hiss(at, freq, len, vol) {
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noise; f.type = 'bandpass'; f.frequency.setValueAtTime(freq, at); f.frequency.exponentialRampToValueAtTime(freq / 3, at + len);
  g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.001, at + len);
  s.connect(f).connect(g).connect(se); s.start(at); s.stop(at + len);
}

const SOUND = {
  hit: (t, p) => { tone(se, t, 240, 70, 0.14, 0.25 + 0.5 * p); hiss(t, 1800, 0.06, 0.3 * p); },
  dash: t => hiss(t, 2400, 0.22, 0.5),
  splash: t => { hiss(t, 1200, 0.5, 0.9); tone(se, t, 500, 120, 0.35, 0.25, 'sine'); },
  count: t => tone(se, t, 520, 520, 0.14, 0.3),
  go: t => tone(se, t, 1040, 1040, 0.35, 0.35),
  win: t => [523, 659, 784, 1047].forEach((f, i) => tone(se, t + i * 0.11, f, f, 0.3, 0.3)),
};
export function play(name, power = 1) { if (ac?.state === 'running') SOUND[name](ac.currentTime, power); }

const hz = n => 440 * 2 ** ((n - 69) / 12);
const MELODY = [76, 0, 79, 0, 81, 79, 76, 0, 74, 0, 76, 0, 72, 0, 0, 0, 77, 0, 81, 0, 84, 81, 77, 0, 79, 0, 77, 0, 74, 0, 0, 0];
const BASS = [48, 55, 45, 52, 53, 60, 55, 50];
export function startMusic() {
  if (timer) return;
  nextAt = 0;
  timer = setInterval(() => {
    if (ac?.state !== 'running') return;
    if (nextAt < ac.currentTime) nextAt = ac.currentTime + 0.05;
    while (nextAt < ac.currentTime + 1.5) {
      const m = MELODY[beat % 32];
      if (m) tone(bgm, nextAt, hz(m), hz(m), 0.22, 0.3);
      if (beat % 2 === 0) { const b = hz(BASS[(beat >> 2) % 8]); tone(bgm, nextAt, b, b, 0.2, 0.4); }
      beat++; nextAt += 0.17;
    }
  }, 200);
}
export function stopMusic() { clearInterval(timer); timer = null; }
