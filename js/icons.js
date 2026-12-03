// SVGアイコン（アイテム・ナビ・カード種別・能力値・技分類）
import { typeColor } from './util.js';

const svg = (inner, vb = '0 0 64 64', cls = '') => `<svg class="ico ${cls}" viewBox="${vb}" aria-hidden="true">${inner}</svg>`;
const grad = (id, stops, x2 = '0', y2 = '1') => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient></defs>`;

// ---- 通貨・素材 ----
const ITEMS = {
  gem: () => svg(`${grad('gGem', [[0, '#bff8ff'], [0.45, '#4fd8ff'], [1, '#7a4dff']])}
    <path d="M32 4 L54 22 L32 60 L10 22 Z" fill="url(#gGem)" stroke="#fff" stroke-width="2" stroke-linejoin="round"/>
    <path d="M10 22 H54 M32 4 L22 22 L32 60 L42 22 Z" fill="none" stroke="#ffffffaa" stroke-width="1.6"/>
    <path d="M18 18 L24 12" stroke="#fff" stroke-width="3" stroke-linecap="round"/>`),
  coin: () => svg(`${grad('gCoin', [[0, '#fff3a8'], [0.5, '#ffc83d'], [1, '#c87a12']])}
    <circle cx="32" cy="32" r="26" fill="url(#gCoin)" stroke="#8a4d06" stroke-width="2.5"/>
    <circle cx="32" cy="32" r="19" fill="none" stroke="#fff6c4" stroke-width="2" opacity=".8"/>
    <text x="32" y="41" text-anchor="middle" font-size="24" font-weight="900" fill="#8a4d06" font-family="serif">軌</text>`),
  ticket: () => svg(`${grad('gTk', [[0, '#ffd1f0'], [1, '#ff4f9a']], '1', '1')}
    <path d="M8 18 H56 V27 A5 5 0 0 0 56 37 V46 H8 V37 A5 5 0 0 0 8 27 Z" fill="url(#gTk)" stroke="#fff" stroke-width="2"/>
    <path d="M22 18 V46" stroke="#fff" stroke-width="2" stroke-dasharray="3 3"/>
    <path d="M38 24 l2.5 5 5.5 .8 -4 3.9 1 5.5 -5 -2.6 -5 2.6 1 -5.5 -4 -3.9 5.5 -.8z" fill="#fff"/>`),
  s: () => shard('#8fe6ff', '#2a8cff', 1),
  m: () => shard('#e3b8ff', '#8a3dff', 2),
  l: () => shard('#fff2a8', '#ff9a1f', 3),
  crystal: () => svg(`${grad('gRb', [[0, '#ff7ad9'], [0.33, '#ffe27a'], [0.66, '#7affc8'], [1, '#7a9cff']], '1', '1')}
    <path d="M32 3 L50 20 L44 58 H20 L14 20 Z" fill="url(#gRb)" stroke="#fff" stroke-width="2" stroke-linejoin="round"/>
    <path d="M14 20 H50 M32 3 V58 M20 58 L32 20 L44 58" fill="none" stroke="#ffffff99" stroke-width="1.5"/>
    <circle cx="24" cy="14" r="2.5" fill="#fff"/>`),
  wish: () => svg(`${grad('gWish', [[0, '#fff4fb'], [0.35, '#ff9ad6'], [0.7, '#b07aff'], [1, '#5a8cff']], '1', '1')}
    <path d="M32 58 C12 44 5 32 5 22 A13 13 0 0 1 32 15 A13 13 0 0 1 59 22 C59 32 52 44 32 58 Z" fill="url(#gWish)" stroke="#fff" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M32 15 L25 30 L32 52 L39 30 Z M5 22 L25 30 M59 22 L39 30" fill="none" stroke="#ffffffaa" stroke-width="1.5"/>
    <path d="M14 18 l2 4 4 .6 -3 2.8 .8 4 -3.8 -2 -3.6 2 .7 -4 -3 -2.8 4.2 -.6z" fill="#fff"/>`),
  memo: () => svg(`${grad('gMemo', [[0, '#fffbe0'], [0.5, '#ffd34f'], [1, '#ff7a3d']], '1', '1')}
    <path d="M32 58 C12 44 5 32 5 22 A13 13 0 0 1 32 15 A13 13 0 0 1 59 22 C59 32 52 44 32 58 Z" fill="url(#gMemo)" stroke="#fff" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M32 15 L25 30 L32 52 L39 30 Z M5 22 L25 30 M59 22 L39 30" fill="none" stroke="#ffffffaa" stroke-width="1.5"/>
    <circle cx="18" cy="22" r="3" fill="#fff"/>`),
  ink: () => svg(`${grad('gInk', [[0, '#7ad8ff'], [1, '#2a3aa8']])}
    <path d="M24 6 H40 V16 L50 28 V54 A4 4 0 0 1 46 58 H18 A4 4 0 0 1 14 54 V28 L24 16 Z" fill="#dfe8ff" stroke="#fff" stroke-width="2"/>
    <path d="M16 34 H48 V54 A3 3 0 0 1 45 56 H19 A3 3 0 0 1 16 54 Z" fill="url(#gInk)"/>
    <rect x="22" y="3" width="20" height="7" rx="2" fill="#6a4a2a"/>
    <path d="M24 44 q8 -8 16 0" stroke="#fff8" stroke-width="2" fill="none"/>`),
  exp: () => svg(`${grad('gExp', [[0, '#b8ff9a'], [1, '#1fbf6a']])}<path d="M32 6 L38 26 H58 L42 38 L48 58 L32 46 L16 58 L22 38 L6 26 H26 Z" fill="url(#gExp)" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><text x="32" y="39" text-anchor="middle" font-size="13" font-weight="900" fill="#0a4a2a">EXP</text>`),
};
function shard(c1, c2, n) {
  const id = 'gSh' + n;
  const parts = [
    '<path d="M32 6 L44 28 L36 58 L22 40 L20 22 Z" fill="url(#' + id + ')" stroke="#fff" stroke-width="2" stroke-linejoin="round"/>',
    n >= 2 ? '<path d="M46 20 L56 34 L48 50 L40 36 Z" fill="url(#' + id + ')" stroke="#fff" stroke-width="1.6" opacity=".9"/>' : '',
    n >= 3 ? '<path d="M14 30 L22 42 L16 54 L8 42 Z" fill="url(#' + id + ')" stroke="#fff" stroke-width="1.6" opacity=".9"/>' : '',
    '<path d="M32 6 L30 40 M20 22 L30 40 L36 58" stroke="#ffffffaa" stroke-width="1.4" fill="none"/>',
  ];
  return svg(grad(id, [[0, c1], [1, c2]]) + parts.join(''));
}
export const itemIcon = (k) => (ITEMS[k] ? ITEMS[k]() : '');

// ---- ナビ ----
const NAV = {
  home: '<path d="M8 30 L32 10 L56 30" stroke-width="5"/><path d="M15 27 V54 H49 V27" stroke-width="5"/><path d="M27 54 V40 H37 V54" stroke-width="4"/>',
  stages: '<path d="M12 52 L44 20 M44 20 L50 10 L54 14 L44 20" stroke-width="5"/><path d="M16 44 L22 50" stroke-width="5"/><path d="M52 52 L20 20 M20 20 L14 10 L10 14 L20 20" stroke-width="5"/><path d="M48 44 L42 50" stroke-width="5"/>',
  chars: '<circle cx="24" cy="22" r="9" stroke-width="5"/><path d="M8 54 C8 40 40 40 40 54" stroke-width="5"/><circle cx="44" cy="20" r="7" stroke-width="4"/><path d="M42 36 C52 36 58 42 58 52" stroke-width="4"/>',
  cards: '<rect x="10" y="14" width="26" height="38" rx="4" stroke-width="4" transform="rotate(-12 23 33)"/><rect x="28" y="12" width="26" height="38" rx="4" stroke-width="5" transform="rotate(10 41 31)"/>',
  gacha: '<path d="M32 6 L38 24 L56 26 L42 38 L46 56 L32 46 L18 56 L22 38 L8 26 L26 24 Z" stroke-width="4.5" stroke-linejoin="round"/><circle cx="32" cy="32" r="4" fill="currentColor"/>',
  missions: '<path d="M16 10 H46 A6 6 0 0 1 46 22 H40 V50 A6 6 0 0 1 34 56 H12 A6 6 0 0 1 12 44 H18 V16 A6 6 0 0 1 16 10" stroke-width="4"/><path d="M26 24 H34 M26 32 H34 M26 40 H32" stroke-width="4"/>',
  shop: '<path d="M10 22 H54 L50 54 H14 Z" stroke-width="5" stroke-linejoin="round"/><path d="M22 22 C22 8 42 8 42 22" stroke-width="5"/>',
  settings: '<circle cx="32" cy="32" r="9" stroke-width="5"/><path d="M32 6 V14 M32 50 V58 M6 32 H14 M50 32 H58 M13 13 L19 19 M45 45 L51 51 M13 51 L19 45 M45 19 L51 13" stroke-width="5"/>',
  party: '<circle cx="20" cy="22" r="7" stroke-width="4"/><circle cx="44" cy="22" r="7" stroke-width="4"/><circle cx="32" cy="36" r="8" stroke-width="5"/><path d="M16 58 C16 46 48 46 48 58" stroke-width="5"/>',
  sortie: '<path d="M14 50 L50 14 M50 14 L36 16 M50 14 L48 28" stroke-width="6"/><path d="M14 36 L28 50" stroke-width="6"/>',
};
export const navIcon = (k) => svg(`<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${NAV[k] || ''}</g>`, '0 0 64 64', 'nav');

// ---- カード種別 ----
const KIND = {
  skill: '<path d="M12 52 L46 18 L52 12 L50 20 L18 56 Z" fill="currentColor"/><path d="M14 44 L22 52 M10 50 L16 56" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>',
  ult: '<path d="M32 2 L37 22 L56 12 L44 28 L62 34 L42 38 L50 58 L32 44 L14 58 L22 38 L2 34 L20 28 L8 12 L27 22 Z" fill="currentColor"/>',
  effect: '<path d="M32 4 L58 32 L32 60 L6 32 Z" fill="none" stroke="currentColor" stroke-width="5"/><path d="M32 18 L46 32 L32 46 L18 32 Z" fill="currentColor"/>',
  branch: '<path d="M32 60 V34 M32 34 C32 22 16 24 14 8 M32 34 C32 22 48 24 50 8" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round"/><circle cx="14" cy="8" r="5" fill="currentColor"/><circle cx="50" cy="8" r="5" fill="currentColor"/><circle cx="32" cy="58" r="5" fill="currentColor"/>',
};
export const kindIcon = (k) => svg(KIND[k] || '', '0 0 64 64', 'kind');

// ---- 能力値 ----
const STAT = {
  H: '<path d="M32 56 C10 40 4 28 12 16 C20 6 30 12 32 18 C34 12 44 6 52 16 C60 28 54 40 32 56 Z"/>',
  A: '<path d="M10 54 L42 22 L52 8 L56 12 L42 22 L10 54 Z" stroke-width="5"/><path d="M14 40 L24 50 M8 50 L14 56" stroke-width="5"/>',
  B: '<path d="M32 4 L54 12 V30 C54 44 44 54 32 60 C20 54 10 44 10 30 V12 Z"/>',
  C: '<circle cx="32" cy="32" r="14"/><circle cx="32" cy="32" r="24" fill="none" stroke-width="4" stroke-dasharray="6 6"/>',
  D: '<path d="M32 4 L54 12 V30 C54 44 44 54 32 60 C20 54 10 44 10 30 V12 Z" fill="none" stroke-width="5"/><circle cx="32" cy="30" r="9"/>',
  S: '<path d="M6 40 L30 36 L20 56 L58 22 L34 26 L44 8 Z"/>',
};
export const statIcon = (k) => svg(`<g fill="currentColor" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${STAT[k] || ''}</g>`, '0 0 64 64', 'stat');

// ---- 技分類（カードの絵柄） ----
const CAT = {
  '物理': '<path d="M14 50 L44 20 L50 10 L54 14 L44 20 M18 42 L26 50 M12 48 L18 54" stroke-width="5" fill="none"/><path d="M50 50 L20 20 L14 10 L10 14 L20 20 M46 42 L38 50 M52 48 L46 54" stroke-width="5" fill="none"/>',
  '特殊': '<circle cx="32" cy="32" r="13"/><circle cx="32" cy="32" r="22" fill="none" stroke-width="3"/><path d="M32 2 V10 M32 54 V62 M2 32 H10 M54 32 H62" stroke-width="4"/>',
  '虚空': '<path d="M32 32 m-4 0 a4 4 0 1 1 8 0 a8 8 0 1 1 -16 0 a12 12 0 1 1 24 0 a16 16 0 1 1 -32 0 a20 20 0 1 1 40 0" fill="none" stroke-width="4"/>',
  '変化': '<path d="M32 6 L36 26 L56 32 L36 38 L32 58 L28 38 L8 32 L28 26 Z"/><circle cx="50" cy="12" r="4"/><circle cx="14" cy="50" r="3"/>',
  '反質': '<circle cx="32" cy="32" r="24" fill="none" stroke-width="4"/><path d="M32 8 A12 12 0 0 1 32 32 A12 12 0 0 0 32 56 A24 24 0 0 1 32 8"/>',
  '封印': '<rect x="14" y="28" width="36" height="28" rx="4"/><path d="M22 28 V20 A10 10 0 0 1 42 20 V28" fill="none" stroke-width="5"/>',
};
export function moveArt(cat, type) {
  const c = typeColor(type);
  return `<div class="art-sym" style="--tc:${c}">${svg(`<g fill="currentColor" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${CAT[cat] || CAT['特殊']}</g>`)}<span class="art-type">${type}</span></div>`;
}
export function effectArt(eff) {
  if (eff.k === 'stat') return `<div class="art-sym eff" style="--tc:${({ H: '#ff6b8a', A: '#ff8a3d', B: '#7ab8ff', C: '#c07aff', D: '#5fe3c0', S: '#ffe27a' })[eff.stat]}">${statIcon(eff.stat)}</div>`;
  if (eff.k === 'type') return `<div class="art-sym eff" style="--tc:${typeColor(eff.type)}">${svg(`<g fill="currentColor">${CAT['変化']}</g>`)}<span class="art-type">${eff.type}</span></div>`;
  const icon = { crit: STAT.A, cdr: '<circle cx="32" cy="32" r="24" fill="none" stroke-width="5"/><path d="M32 16 V32 L44 40" stroke-width="5" fill="none"/>', gauge: '<path d="M32 4 C44 20 52 28 52 40 A20 20 0 0 1 12 40 C12 30 20 24 24 14 C28 24 32 26 32 4 Z"/>', dodge: STAT.S, drain: '<path d="M18 8 L26 36 L34 8 M30 8 L38 36 L46 8" stroke-width="5" fill="none"/><path d="M32 56 C20 48 16 42 20 36 C24 32 30 34 32 38 C34 34 40 32 44 36 C48 42 44 48 32 56 Z"/>', branchTime: KIND.branch }[eff.k] || CAT['変化'];
  const col = { crit: '#ffd34f', cdr: '#7ad8ff', gauge: '#ff8a3d', dodge: '#7affc8', drain: '#ff5a7a', branchTime: '#ff9be0' }[eff.k] || '#fff';
  return `<div class="art-sym eff" style="--tc:${col}">${svg(`<g fill="currentColor" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${icon}</g>`)}</div>`;
}

// 召喚演出の魔法陣
export function magicCircle(color = '#7ad8ff') {
  const runes = '軌跡全界分岐世界線時空星月光闇氷炎水風雷';
  let t = '';
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    t += `<text x="${100 + Math.cos(a) * 78}" y="${100 + Math.sin(a) * 78 + 5}" font-size="13" text-anchor="middle" transform="rotate(${(a * 180) / Math.PI + 90} ${100 + Math.cos(a) * 78} ${100 + Math.sin(a) * 78})">${runes[i]}</text>`;
  }
  return `<svg class="mcircle" viewBox="0 0 200 200" style="--mc:${color}"><g fill="none" stroke="currentColor">
    <circle cx="100" cy="100" r="96" stroke-width="2"/><circle cx="100" cy="100" r="88" stroke-width="1"/>
    <circle cx="100" cy="100" r="66" stroke-width="2"/>
    <path d="M100 34 L157 133 H43 Z" stroke-width="1.6"/><path d="M100 166 L43 67 H157 Z" stroke-width="1.6"/>
    <circle cx="100" cy="100" r="22" stroke-width="2"/></g>
    <g fill="currentColor" font-family="serif">${t}</g></svg>`;
}
