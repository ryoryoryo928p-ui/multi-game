// 設定（明るさ・音量・画面揺れ・キー）。この端末のブラウザに保存する。
const $ = id => document.getElementById(id);
const STORE = 'multi-game-settings';
const ACTIONS = { up: '上へ', left: '左へ', down: '下へ', right: '右へ', dash: 'ダッシュ' };
const defaultKeys = () => ({ up: ['KeyW', 'ArrowUp'], left: ['KeyA', 'ArrowLeft'], down: ['KeyS', 'ArrowDown'], right: ['KeyD', 'ArrowRight'], dash: ['Space', 'Enter'] });

export const settings = { bright: 100, bgm: 40, se: 70, shake: false, keys: defaultKeys() };
const LIMIT = { bright: [50, 150], bgm: [0, 100], se: [0, 100] };

try {
  const s = JSON.parse(localStorage.getItem(STORE)) || {};
  for (const [k, [lo, hi]] of Object.entries(LIMIT)) if (Number.isFinite(s[k])) settings[k] = Math.min(hi, Math.max(lo, s[k]));
  if (typeof s.shake === 'boolean') settings.shake = s.shake;
  for (const a in ACTIONS) if (Array.isArray(s.keys?.[a])) settings.keys[a] = [0, 1].map(i => typeof s.keys[a][i] === 'string' ? s.keys[a][i] : null);
} catch {}

export const actionOf = code => Object.keys(ACTIONS).find(a => settings.keys[a].includes(code));

const NAMES = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: 'スペース', Enter: 'Enter', ShiftLeft: '左Shift', ShiftRight: '右Shift', ControlLeft: '左Ctrl', ControlRight: '右Ctrl', AltLeft: '左Alt', AltRight: '右Alt' };
export const keyName = code => !code ? 'なし' : NAMES[code] || code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'テンキー');
export const firstKey = a => keyName(settings.keys[a].find(Boolean));

let onChange = () => {}, listening = null; // 変更待ちのキー { action, slot }

function apply() {
  document.documentElement.style.filter = settings.bright === 100 ? '' : `brightness(${settings.bright / 100})`;
  for (const k in LIMIT) { $(k).value = settings[k]; $(k + 'Val').textContent = settings[k] + '%'; }
  $('shake').checked = settings.shake;
  try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch {}
  onChange();
}

function drawKeys() {
  $('keys').replaceChildren(...Object.entries(ACTIONS).map(([action, label]) => {
    const row = document.createElement('div'), name = document.createElement('span');
    name.textContent = label;
    row.append(name, ...[0, 1].map(slot => {
      const b = document.createElement('button');
      const on = listening?.action === action && listening.slot === slot;
      b.type = 'button'; b.textContent = on ? 'キーを押す…' : keyName(settings.keys[action][slot]);
      b.className = on ? 'on' : ''; b.dataset.key = action + slot;
      b.setAttribute('aria-label', `${label} ${slot + 1}つ目のキー: ${b.textContent}`);
      b.onclick = () => { listening = on ? null : { action, slot }; $('keyMsg').textContent = listening ? 'Escでやめる、Deleteで空にする' : ''; drawKeys(); };
      return b;
    }));
    return row;
  }));
}

function assign(code) {
  const { action, slot } = listening, before = settings.keys[action][slot];
  let msg = '';
  if (code) for (const a in ACTIONS) settings.keys[a].forEach((c, i) => {
    // 別の場所で使っているキーなら入れ替える
    if (c === code && !(a === action && i === slot)) { settings.keys[a][i] = before; msg = `「${ACTIONS[a]}」のキーと入れ替えました`; }
  });
  if (!code && settings.keys[action].filter(Boolean).length < 2 && before) msg = 'キーは1つは残してください';
  else settings.keys[action][slot] = code;
  $('keyMsg').textContent = msg;
}

export const isOpen = () => $('settings').open;
export function openSettings() { listening = null; $('keyMsg').textContent = ''; drawKeys(); $('settings').showModal(); }

export function initSettings(changed) {
  onChange = changed;
  for (const k in LIMIT) $(k).oninput = () => { settings[k] = Number($(k).value); apply(); };
  $('shake').onchange = () => { settings.shake = $('shake').checked; apply(); };
  $('resetKeys').onclick = () => { settings.keys = defaultKeys(); listening = null; $('keyMsg').textContent = 'キーを最初の設定に戻しました'; drawKeys(); apply(); };
  $('closeSettings').onclick = () => $('settings').close();
  addEventListener('keydown', e => {
    if (!listening) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.code !== 'Escape' && e.code) assign(e.code === 'Delete' || e.code === 'Backspace' ? null : e.code);
    const focus = listening.action + listening.slot;
    listening = null; drawKeys(); apply();
    document.querySelector(`[data-key="${focus}"]`)?.focus();
  }, true);
  // ボタンは keyup で押されたことになるので、割り当てたスペースでまた待ち状態になるのを防ぐ
  addEventListener('keyup', e => { if (isOpen() && e.target.dataset?.key && e.code === 'Space') e.preventDefault(); }, true);
  apply();
}
