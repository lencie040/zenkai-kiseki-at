// 共通ユーティリティ
export const COLOR_MAP = {
  '白': '#f4f4f6', '水': '#5ec8f0', '橙': '#f39a2b', '薄水': '#aee6f7', '黄': '#f5d742', '黒': '#2b2b33',
  '灰': '#9a9aa5', '緑': '#3dbb5c', '黄緑': '#a5d64a', '薄桃': '#f7c6d9', '紫': '#8e5bd1', '薄橙': '#f8c99a',
  '薄黄': '#fbeea6', '赤': '#e2413c', '桃': '#f06fa4', '薄紫': '#c9b1ee', '薄赤': '#f19a96', '虹': '#ff7ad9',
  '薄青': '#9cb8f2', '濃緑': '#1f6b3a', '青': '#3062d8', '青緑': '#2bb5a6', '茶': '#8b5a2b', '薄黄緑': '#d4ef9e',
  '濃茶': '#5a3518', '濃黄': '#d8a800', '薄茶': '#c49a6c',
};

export const TYPE_COLOR = {
  '無': '#c8c2b0', '炎': '#ff6a3d', '水': '#3d9bff', '電': '#ffd53d', '草': '#5ccf5c', '氷': '#8fe6ff',
  '闘': '#d9573f', '毒': '#b05fd6', '地': '#d1a65a', '飛': '#a9bcff', '超': '#ff5c9e', '虫': '#a6c23a',
  '岩': '#b59e5a', '霊': '#8a70c8', '竜': '#7a5cff', '悪': '#6e5a50', '鋼': '#a8b8c8', '妖': '#ff9be0',
  '食': '#ffb36b', '古': '#c9a86b', '闇': '#6a4fb0', '虚': '#8d7dff', '埃': '#c0ae96', '賢': '#4fd1c5',
  '虹': '#ff7ad9', '花': '#ff8fb8', '反': '#e6e6ff', '光': '#fff0a0', '月': '#d8d0ff',
};

export const RARITY_COLOR = { N: '#9aa4b2', R: '#4fa3ff', SR: '#c070ff', SSR: '#ffb400', UR: '#ff4f9a' };
export const RARITIES = ['N', 'R', 'SR', 'SSR', 'UR'];

export const colorOf = (name, fb = '#cccccc') => COLOR_MAP[name] || fb;
export const typeColor = (t) => TYPE_COLOR[t] || '#cccccc';

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const fmt = (n) => Math.floor(n).toLocaleString('ja-JP');

export function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const pick = (arr, r = Math.random) => arr[Math.floor(r() * arr.length)];

export function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

export const kanjiOf = (ch) => (ch.kanji && ch.kanji.trim()) ? [...ch.kanji.trim()][0] : [...ch.name][0];
export const imgPath = (ch) => (ch && ch.img ? 'img/' + encodeURIComponent(ch.img) : null);

export function charColors(ch) {
  const c = ch.colors || [];
  const c1 = colorOf(c[0], typeColor(ch.types[0]));
  const c2 = colorOf(c[1], '#ffffff');
  const c3 = colorOf(c[2], luminance(c1) > 0.6 ? '#222222' : '#ffffff');
  return [c1, c2, c3];
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 立ち絵 or 漢字アイコンのHTML
export function portraitHTML(ch, cls = '') {
  const src = imgPath(ch);
  if (src) return `<div class="portrait ${cls}"><img src="${src}" alt="${esc(ch.name)}" loading="lazy"></div>`;
  const [c1, c2] = charColors(ch);
  const fg = luminance(c1) > 0.6 ? '#1d1d26' : '#ffffff';
  return `<div class="portrait kanji ${cls}" style="--c1:${c1};--c2:${c2};color:${fg}"><span>${esc(kanjiOf(ch))}</span></div>`;
}

// 3D用：漢字アイコンのキャンバス
export function kanjiCanvas(ch, size = 256) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d');
  const [c1, c2] = charColors(ch);
  const r = size / 2;
  const grad = g.createRadialGradient(r * 0.8, r * 0.7, r * 0.1, r, r, r);
  grad.addColorStop(0, c1);
  grad.addColorStop(0.57, c1);
  grad.addColorStop(1, '#162a47');
  g.fillStyle = grad;
  g.beginPath(); g.arc(r, r, r * 0.92, 0, Math.PI * 2); g.fill();
  g.lineWidth = size * 0.06; g.strokeStyle = c2; g.stroke();
  // 外周の金属縁と文字盤
  const trim = g.createLinearGradient(0, 0, size, size);
  for (const [pos, col] of [[0,'#795837'], [.32,'#fff7ce'], [.68,'#ac8351'], [1,'#ffe0a1']]) trim.addColorStop(pos, col);
  g.strokeStyle = trim;
  for (const [radius, width] of [[.965, .024], [.86, .015], [.75, .006]]) {
    g.lineWidth = size * width;
    g.beginPath(); g.arc(r, r, r * radius, 0, Math.PI * 2); g.stroke();
  }
  g.save(); g.translate(r, r); g.fillStyle = '#fff2c9';
  for (let i = 0; i < 32; i++) {
    g.fillRect(-r * .015, -r * .84, r * .03, r * (i % 8 ? .04 : .12));
    g.rotate(Math.PI / 16);
  }
  g.restore();
  const fg = luminance(c1) > 0.6 ? '#1d1d26' : '#ffffff';
  g.font = `900 ${size * 0.56}px "Hiragino Mincho ProN","Yu Mincho","Noto Serif JP",serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = size * 0.04; g.strokeStyle = fg === '#ffffff' ? '#00000088' : '#ffffffaa';
  g.strokeText(kanjiOf(ch), r, r * 1.04);
  g.fillStyle = fg; g.fillText(kanjiOf(ch), r, r * 1.04);
  return cv;
}

export function toast(msg, ms = 2200) {
  let box = document.getElementById('toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
  const t = document.createElement('div');
  t.className = 'toast'; t.innerHTML = msg;
  box.appendChild(t);
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 400);
}

export const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
