// スプレッドシートからゲームデータを作る（ブラウザでも Node でも動く）
// ゲーム起動時にシートを直接読むので、シートを更新すればそのまま反映される。
export const SHEET_ID = '1v2nMhZftw4EIEVcpOMluSK8nlz62roy7OMkh23AyvE4';
export const TABS = { // 名前: gid
  characters: '0',
  moves: '1597249880',
  typechart: '1535860723',
  story: '1564436044',
  branch: '783740137', // 世界線分岐（元キャラ → 1段階目, 2段階目…の亜種キャラ。列を増やせば何段階でも可）
};
// 「アクション用ステータス」タブ(gid=1116326289)は別ゲーム用なので使わない
export const FORMAT = 3; // 出力形式を変えたら上げる（古いキャッシュを捨てるため）

export const csvUrl = (gid) => `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${gid}`;

export async function fetchSheets(timeoutMs = 10000) {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const to = setTimeout(() => ctl?.abort(), timeoutMs);
  try {
    const ent = await Promise.all(Object.entries(TABS).map(async ([k, gid]) => {
      const r = await fetch(csvUrl(gid), { signal: ctl?.signal, cache: 'no-store' });
      if (!r.ok) throw new Error(`${k}: HTTP ${r.status}`);
      const t = await r.text();
      if (/^\s*<(!doctype|html)/i.test(t)) throw new Error(`${k}: CSVではなくHTMLが返った（共有設定を確認）`);
      return [k, t];
    }));
    return Object.fromEntries(ent);
  } finally { clearTimeout(to); }
}

// ---- CSV ----
export function parseCSV(text) {
  const rows = []; let row = [], f = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(f); f = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(f); rows.push(row); row = []; f = '';
    } else f += ch;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows;
}
function records(text) {
  const [head, ...rest] = parseCSV(text);
  return rest.filter((r) => r.some((x) => x !== '')).map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

const num = (v, d = 0) => { const n = parseFloat(v); return Number.isFinite(n) ? Math.trunc(n) : d; };
const splitTypes = (t) => (t || '').split(/[／/]/).filter(Boolean);
export const nameKey = (n) => (n || '').replace(/[\s　]/g, '').replace(/（/g, '(').replace(/）/g, ')');
function ability(text) {
  if (!text) return null;
  const m = text.match(/^「(.*?)」([\s\S]*)$/);
  return m ? { name: m[1], text: m[2] } : { name: text.slice(0, 12), text };
}

// ---- 本体 ----
export function buildData(csv, images = {}) {
  const warnings = [];
  // キャラ
  const chars = {};
  for (const r of records(csv.characters)) {
    const cid = (r['全界番号'] || '').trim();
    if (!cid || cid.includes('[CC]')) continue; // [CC]はカラーチェンジ(スキン)扱いなので今は除外
    const m = cid.match(/^(\d+)/);
    chars[cid] = {
      id: cid,
      no: m && !cid.startsWith('EV') ? Number(m[1]) : null,
      name: r['キャラ名'],
      kana: r['キャラ名読み'] || '',
      rank: num(r['最大ランク(並び替え用)'], 1),
      types: splitTypes(r['タイプ']).length ? splitTypes(r['タイプ']) : ['無'],
      H: num(r.H, 50), A: num(r.A, 50), B: num(r.B, 50), C: num(r.C, 50), D: num(r.D, 50), S: num(r.S, 50),
      colors: [r['カラー1'], r['カラー2'], r['カラー3']].filter(Boolean),
      kanji: r['漢字'] || '',
      tribe: r['族'] && r['族'] !== '-' ? r['族'] : '',
      faction: r['勢力'] || '',
      world: r['世界線1'] || '',
      birthday: r['誕生日'] || '',
      abilities: [ability(r['通常特性1']), ability(r['通常特性2'])].filter(Boolean),
      dream: ability(r['夢特性']),
      dreamUnlock: r['夢特性解禁方法'] || '',
      moves: [r['専用技1'], r['専用技2'], r['専用技3']].filter(Boolean),
      song: r['モーチーフ曲'] ?? r['モチーフ曲'] ?? '',
      img: images[cid] || null,
      _noH: !(r.H || '').trim(),
    };
  }
  const byName = {};
  for (const [cid, c] of Object.entries(chars)) byName[nameKey(c.name)] ??= cid;

  // 世界線分岐：分岐タブに書かれた「元キャラ → 亜種キャラ」だけを分岐とする
  const parent = {}, stage = {}, placed = [];
  for (const r of csv.branch ? parseCSV(csv.branch).slice(1) : []) {
    const [rawId = '', rawName = ''] = r;
    if (!rawId.trim() && !rawName.trim()) continue;
    const pid = /^\d+$/.test(rawId.trim()) ? rawId.trim().padStart(4, '0') : rawId.trim();
    let base = chars[pid] && nameKey(chars[pid].name) === nameKey(rawName) ? pid : byName[nameKey(rawName)] || (chars[pid] ? pid : null);
    if (!base) { warnings.push(`分岐タブ：元キャラ「${rawName}」(${rawId}) がキャラシートにありません`); continue; }
    for (let s = 1; 1 + s < r.length; s++) { // 3列目以降がすべて「s段階目」
      let cur = base;
      for (let it of (r[1 + s] || '').split(/[、,，]/)) {
        it = it.trim();
        if (!it) continue;
        const m = it.match(/^[（(](.+?)(?:→|->|＞|>)[）)](.*)$/); // (親→)子
        if (m) {
          const p = byName[nameKey(m[1])];
          if (!p) warnings.push(`分岐タブ：親「${m[1]}」がキャラシートにありません（${rawName}の行）`);
          cur = p || base; it = m[2].trim();
          if (!it) continue;
        }
        const c = byName[nameKey(it)];
        if (!c) { warnings.push(`分岐タブ：「${it}」がキャラシートにありません（${rawName}の行）`); continue; }
        if (c === cur || c === base) continue;
        parent[c] = cur; stage[c] = s; placed.push([c, base, s]);
      }
    }
  }
  const root = (cid) => { const seen = new Set(); while (parent[cid] && !seen.has(cid)) { seen.add(cid); cid = parent[cid]; } return cid; };
  // 書かれた行と、親をたどった系統が食い違うもの（親の指定を優先する）
  for (const [c, base, s] of placed) {
    const rt = root(c);
    const anc = new Set(); for (let x = c; parent[x] && !anc.has(parent[x]); x = parent[x]) anc.add(parent[x]);
    if (parent[c] && stage[c] === s && !anc.has(base) && rt !== c) warnings.push(`分岐タブ：「${chars[c].name}」は${chars[base].name}の行にありますが、親をたどると${chars[rt].name}の系統なので、${chars[rt].name}の分岐として扱います`);
  }

  // 能力値が空欄：分岐後なら元キャラ×1.2で補完、それ以外は使用不可
  const noStats = new Set();
  for (const [cid, c] of Object.entries(chars)) {
    if (c._noH) {
      const rt = root(cid);
      if (rt !== cid) { for (const k of 'HABCDS') c[k] = Math.trunc(chars[rt][k] * 1.2); c.estimated = true; }
      else { noStats.add(cid); c.noStats = true; }
    }
    delete c._noH;
  }
  const family = {};
  for (const cid of Object.keys(chars)) {
    const rt = root(cid);
    if (rt === cid) continue;
    (family[rt] ||= []).push(cid);
    chars[cid].branchOf = rt; chars[cid].branchStage = stage[cid]; chars[cid].branchParent = parent[cid];
  }
  for (const rt in family) family[rt].sort((a, b) => (stage[a] - stage[b]) || (chars[a].rank - chars[b].rank) || ((chars[a].no ?? 99999) - (chars[b].no ?? 99999)));
  const playable = Object.keys(chars).filter((cid) => !parent[cid] && !noStats.has(cid))
    .sort((a, b) => ((chars[a].no == null) - (chars[b].no == null)) || ((chars[a].no || 0) - (chars[b].no || 0)) || (a < b ? -1 : a > b ? 1 : 0));

  // 技
  const moves = records(csv.moves).filter((r) => r['技名']).map((r) => ({
    name: r['技名'], type: splitTypes(r['タイプ'])[0] || '無', types: splitTypes(r['タイプ']), cat: r['分類'], contact: r['接触'] === 'YES',
    power: num(r['威力'], 0), acc: num(r['命中'], 100), pp: num(r['PP'], 5), range: r['範囲'] || '', prio: num((r['優先度'] || '').replace('+', ''), 0),
    effect: r['追加効果'] || '', desc: r['説明'] || '', unique: r['誰かの専用技'] === 'YES',
  }));
  // 相性表
  const tc = parseCSV(csv.typechart);
  const types = tc[0].slice(1).map((x) => x.trim()).filter(Boolean);
  const chart = tc.slice(1, 1 + types.length).map((row) => types.map((_, i) => { const v = parseFloat(row[1 + i]); return Number.isFinite(v) ? v : 1; }));
  // ストーリー
  const story = []; const cur = {};
  for (const r of records(csv.story)) {
    if (r['シーズン']) cur.season = num(r['シーズン']);
    if (r['章']) { cur.chapter = num(r['章']); cur.chapterName = r['章名']; cur.hero = r['主人公']; }
    story.push({ season: cur.season ?? null, chapter: cur.chapter ?? null, section: num(r['節']), chapterName: cur.chapterName ?? null, sectionName: r['節名'], range: r['全界番号'], hero: r['主人公'] || cur.hero || null });
  }

  // 最低限の確認（シートの編集途中などで壊れていたら使わない）
  if (Object.keys(chars).length < 50 || playable.length < 10 || types.length < 5 || !story.length) throw new Error('シートの内容が足りません');
  return { format: FORMAT, types, chart, chars, playable, family, moves, story, warnings };
}
