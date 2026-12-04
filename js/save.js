// セーブデータ・ガチャ・ミッション・報酬
import { CHARS, PLAYABLE, CARDS, FAMILY, boardFor, boardEffects, expToNext, cardMaxLv, cardLvCost, stageRewards, hardFirstClearBranch, BAL, STAGES, DUP_MAX, dupCost } from './game.js';
import { pick, todayStr, RARITIES } from './util.js';

const KEY = 'zenkai_kiseki_at_save_v1';
export const MAT_NAMES = { s: '軌跡の欠片・小', m: '軌跡の欠片・中', l: '軌跡の欠片・大', crystal: '虹の結晶', ink: '軌跡インク', wish: '虹の想い結晶' };
const STARTERS = ['0001', '0002', '0003'];

export let S = null;

// 分岐カードのID：分岐タブの内容に合わせて決める（prefer が元キャラの分岐先にあればそれ、なければ最初の分岐先）
function famCard(kind, rootId, prefer, last = false) {
  const fam = FAMILY[rootId] || [];
  const t = fam.includes(prefer) ? prefer : last ? fam[fam.length - 1] : fam[0];
  return t ? `${kind}:${t}` : null;
}
// 一番ランクの高い分岐先（報酬用）
function topBranch(kind) {
  let best = null;
  for (const fam of Object.values(FAMILY)) for (const id of fam) if (!best || CHARS[id].rank > CHARS[best].rank) best = id;
  return best ? `${kind}:${best}` : null;
}
function newChar() { return { lv: 5, exp: 0, board: 0, dup: 0, memo: 0, slots: { s1: null, s2: null, ult: null, e1: null, e2: null, br: null } }; }

function fresh() {
  const s = {
    v: 1, gems: 3000, coins: 5000, gpt: 0,
    mats: { s: 20, m: 0, l: 0, crystal: 0, ink: 20, wish: 0 },
    retroV2: true,
    chars: {}, cards: {}, nextUid: 1, party: [...STARTERS],
    stages: {}, counters: {}, claimed: {}, daily: { date: todayStr(), counters: {}, claimed: {} },
    settings: { sfx: true, hints: true }, created: Date.now(),
  };
  S = s;
  STARTERS.forEach((id) => (s.chars[id] = newChar()));
  // 初期カード：世界線分岐をすぐ体験できるよう、はにょ用の分岐カードを配布
  const starterBr = famCard('br', '0001', '0176');
  const give = [starterBr, 'sk:狩り', 'ef:H:N', 'ef:A:N', 'ef:C:N'];
  give.forEach((cid) => cid && CARDS[cid] && addCard(cid, true));
  const brUid = Object.keys(s.cards).find((u) => s.cards[u].cid === starterBr);
  if (brUid) s.chars['0001'].slots.br = Number(brUid);
  return s;
}

// シート（分岐タブ・キャラシート）の変更にセーブを合わせる。
// 使えなくなったキャラ・無くなったカードは消さずに退避し、シートが元に戻れば育成状態ごと復元する。
function syncWithSheet() {
  S.stash ||= { chars: {}, cards: {} };
  const st = S.stash;
  // 退避していたものが使えるようになっていれば戻す
  for (const [id, c] of Object.entries(st.chars)) {
    if (!PLAYABLE.includes(id)) continue;
    if (c.givenCard != null) delete S.cards[c.givenCard]; // 退避のときに代わりに渡した分岐カードは回収
    delete c.givenCard;
    if (!S.chars[id]) S.chars[id] = c;
    delete st.chars[id];
  }
  for (const [u, card] of Object.entries(st.cards)) if (CARDS[card.cid] && !S.cards[u]) { S.cards[u] = card; delete st.cards[u]; }
  // 使えなくなったキャラ（分岐後になった・シートから消えた）を退避。分岐後なら代わりに分岐カードを渡す
  for (const id of Object.keys(S.chars)) {
    if (PLAYABLE.includes(id)) continue;
    const c = S.chars[id];
    delete S.chars[id];
    if (CARDS['br:' + id]) c.givenCard = addCard('br:' + id, true).uid; // 必ず新しい1枚として渡す（戻すときに回収するため）
    st.chars[id] = c;
  }
  // 無くなったカードを退避。別キャラ扱いになった分岐カードは、そのキャラ本人に変換
  for (const u of Object.keys(S.cards)) {
    const cid = S.cards[u].cid;
    if (CARDS[cid]) continue;
    const id = cid.startsWith('br:') ? cid.slice(3) : null;
    if (id && PLAYABLE.includes(id) && !S.chars[id]) addChar(id);
    st.cards[u] = S.cards[u];
    delete S.cards[u];
  }
  for (const c of Object.values(S.chars)) for (const k in c.slots) if (c.slots[k] != null && !S.cards[c.slots[k]]) c.slots[k] = null;
  S.party = S.party.filter((id) => S.chars[id]);
  for (const id of Object.keys(S.chars)) if (S.party.length < 3 && !S.party.includes(id)) S.party.push(id);
}

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    S = raw ? JSON.parse(raw) : fresh();
  } catch (e) { S = fresh(); }
  // 欠けた項目の補完（バージョンアップ対策）
  const f = { gems: 0, coins: 0, gpt: 0, mats: {}, chars: {}, cards: {}, nextUid: 1, party: [...STARTERS], stages: {}, counters: {}, claimed: {}, daily: { date: todayStr(), counters: {}, claimed: {} }, settings: { sfx: true, hints: true } };
  for (const k in f) if (S[k] == null) S[k] = f[k];
  for (const k of Object.keys(MAT_NAMES)) S.mats[k] ??= 0;
  migrateStages();
  retroV2();
  syncWithSheet();
  if (S.daily.date !== todayStr()) S.daily = { date: todayStr(), counters: {}, claimed: {} };
  count('login', 0); dailyCount('login', 1, true);
  save();
  return S;
}
// 旧ステージ（ストーリーの章・節）の進行を、新しいエリアのステージへ同じ数だけ引き継ぐ
function migrateStages() {
  const old = Object.keys(S.stages).filter((id) => /^s[^-]*-\d+-\d+$/.test(id));
  if (!old.length) return;
  const recs = old.map((id) => S.stages[id]).filter((r) => r && r.n);
  for (const id of old) delete S.stages[id];
  const list = STAGES.filter((st) => !st.event);
  recs.forEach((r, i) => { if (list[i] && !S.stages[list[i].id]) S.stages[list[i].id] = { n: r.n, h: r.h ?? null }; });
}
// 凸の実装（2026-12-04）より前からあるセーブへの対応（1回だけ）
// ・ガチャ回数からの換算配布（虹の想い結晶）は取りやめ。すでに届いていたら回収する
// ・代わりに、実装前の被りが分かっているエンクリシェーの想い結晶を1つ渡す
const DUP_RELEASE = 1796313200000;
function retroV2() {
  if (S.retroV2) return;
  S.retroV2 = true;
  const old = !S.created || S.created < DUP_RELEASE;
  if (S.notice?.kind === 'dupRetro') { S.mats.wish = Math.max(0, S.mats.wish - S.notice.n); delete S.notice; }
  else if (S.dupRetro && old) S.mats.wish = Math.max(0, S.mats.wish - Math.ceil((S.counters.gacha || 0) / 5));
  delete S.dupRetro;
  const ENC = '1000';
  if (old && S.chars[ENC]) { S.chars[ENC].memo = (S.chars[ENC].memo || 0) + 1; S.notice = { kind: 'gift', id: ENC, n: 1 }; }
}
export function takeNotice() { const n = S.notice; delete S.notice; if (n) save(); return n; }
export function save() { localStorage.setItem(KEY, JSON.stringify(S)); }
export function reset() { localStorage.removeItem(KEY); S = fresh(); load(); }
export function exportSave() { return btoa(unescape(encodeURIComponent(JSON.stringify(S)))); }
export function importSave(str) {
  const obj = JSON.parse(decodeURIComponent(escape(atob(str.trim()))));
  if (!obj || !obj.chars) throw new Error('形式が違います');
  localStorage.setItem(KEY, JSON.stringify(obj));
  load();
}

// ===== カウンタ（ミッション用） =====
export function count(k, n = 1) { S.counters[k] = (S.counters[k] || 0) + n; dailyCount(k, n); }
function dailyCount(k, n, set) {
  if (S.daily.date !== todayStr()) S.daily = { date: todayStr(), counters: {}, claimed: {} };
  S.daily.counters[k] = set ? n : (S.daily.counters[k] || 0) + n;
}

// ===== 所持品 =====
export function addCard(cid, silent) {
  // 同じカードを持っていれば限界突破(最大4)、超えた分はガチャポイントへ
  const same = Object.entries(S.cards).find(([, c]) => c.cid === cid && c.lb < 4);
  if (same && !silent) {
    same[1].lb++;
    return { uid: Number(same[0]), lb: true };
  }
  const maxed = Object.values(S.cards).find((c) => c.cid === cid);
  if (maxed && !silent) { S.gpt += 20; return { uid: null, converted: true }; }
  const uid = S.nextUid++;
  S.cards[uid] = { cid, lv: 1, lb: 0 };
  return { uid, isNew: true };
}
export function addChar(id) {
  if (S.chars[id]) {
    // 被ったら：そのキャラ専用の凸素材「想い結晶」＋育成素材
    const hi = CHARS[id].rank >= 10;
    const mats = { m: 5, l: hi ? 5 : 3, crystal: hi ? 2 : 0 };
    addMats(mats);
    S.chars[id].memo = (S.chars[id].memo || 0) + 1;
    count('dupes');
    return { dup: true, memo: 1, mats };
  }
  S.chars[id] = newChar();
  count('chars');
  return { isNew: true };
}
export function addMats(r) {
  for (const k of Object.keys(MAT_NAMES)) if (r[k]) S.mats[k] += r[k];
  if (r.coin) S.coins += r.coin;
  if (r.gems) S.gems += r.gems;
}
export function canPay(cost) {
  if ((cost.coin || 0) > S.coins) return false;
  if ((cost.gems || 0) > S.gems) return false;
  for (const k of Object.keys(MAT_NAMES)) if ((cost[k] || 0) > S.mats[k]) return false;
  return true;
}
export function pay(cost) {
  if (!canPay(cost)) return false;
  S.coins -= cost.coin || 0; S.gems -= cost.gems || 0;
  for (const k of Object.keys(MAT_NAMES)) S.mats[k] -= cost[k] || 0;
  return true;
}
export function costText(cost) {
  const parts = [];
  if (cost.coin) parts.push(`🪙${cost.coin.toLocaleString()}`);
  if (cost.gems) parts.push(`💎${cost.gems}`);
  for (const k of Object.keys(MAT_NAMES)) if (cost[k]) parts.push(`${MAT_NAMES[k]}×${cost[k]}`);
  return parts.join(' ');
}

// ===== 凸 =====
// 専用の想い結晶を優先して使い、無ければ虹の想い結晶を使う
export function dupUp(charId) {
  const cs = S.chars[charId];
  const n = (cs.dup || 0) + 1;
  if (n > DUP_MAX) return { err: 'すでに完凸です' };
  const useMemo = (cs.memo || 0) > 0;
  if (!useMemo && S.mats.wish <= 0) return { err: '想い結晶が足りません' };
  if (!pay(dupCost(n))) return { err: 'コインが足りません' };
  if (useMemo) cs.memo--; else S.mats.wish--;
  cs.dup = n;
  count('dup');
  save();
  return { ok: true, n, used: useMemo ? 'memo' : 'wish' };
}

// ===== 育成 =====
export function unlockNode(charId) {
  const cs = S.chars[charId];
  const nodes = boardFor(CHARS[charId]);
  const n = nodes[cs.board];
  if (!n) return { err: 'すべて解放済みです' };
  if (cs.lv < n.needLv) return { err: `Lv${n.needLv}以上で解放できます` };
  if (!pay(n.cost)) return { err: '素材が足りません' };
  cs.board++;
  count('board');
  if (n.kind === 'dream') count('dream');
  save();
  return { ok: true, node: n };
}
export function lvCap(charId) { return boardEffects(CHARS[charId], S.chars[charId].board).cap; }
export function giveExp(charId, exp) {
  const cs = S.chars[charId];
  const cap = lvCap(charId);
  let ups = 0;
  cs.exp += Math.floor(exp);
  while (cs.lv < cap && cs.exp >= expToNext(cs.lv)) { cs.exp -= expToNext(cs.lv); cs.lv++; ups++; }
  if (cs.lv >= cap) cs.exp = Math.min(cs.exp, expToNext(cs.lv) - 1);
  return ups;
}
export function equip(charId, slot, uid) {
  // 他のキャラが装備していたら外す（1枚のカードは1キャラだけ）
  if (uid != null) for (const c of Object.values(S.chars)) for (const k in c.slots) if (c.slots[k] === uid) c.slots[k] = null;
  S.chars[charId].slots[slot] = uid;
  save();
}
export function equippedBy(uid) {
  for (const [id, c] of Object.entries(S.chars)) for (const k in c.slots) if (c.slots[k] === uid) return id;
  return null;
}
export function levelCard(uid) {
  const inst = S.cards[uid];
  const card = CARDS[inst.cid];
  if (inst.lv >= cardMaxLv(inst)) return { err: 'レベル上限です（同じカードで限界突破）' };
  if (!pay(cardLvCost(card, inst))) return { err: '素材が足りません' };
  inst.lv++;
  save();
  return { ok: true };
}

// ===== ガチャ =====
const allCards = Object.values(CARDS);
const byRarity = Object.fromEntries(RARITIES.map((r) => [r, allCards.filter((c) => c.rarity === r)]));
export function pickupFamily() {
  const fams = [...new Map(Object.entries(FAMILY).map(([p, t]) => [[p, ...t].sort().join(','), p])).values()];
  const week = Math.floor(Date.now() / (7 * 864e5));
  return fams[week % fams.length];
}
export const GACHA = {
  char: { name: 'キャラ召喚', cost1: 300, cost10: 2700, pt: 3, desc: `全${PLAYABLE.length}キャラから召喚。★3(ランク10以上) 3%／★2(ランク7〜9) 17%。10連は★2以上1体確定。被ったキャラは専用の凸素材「想い結晶」＋育成素材に。` },
  card: { name: 'カード召喚', cost1: 100, cost10: 900, pt: 1, desc: '技・必殺技・効果・世界線分岐カード。SSR 3.5% / UR 0.5%。10連はSR以上1枚確定。' },
  limited: { name: '期間限定：世界線ピックアップ', cost1: 150, cost10: 1350, pt: 2, desc: '今週のピックアップ系統の分岐カードが出やすい！SSR 7% / UR 1%。' },
};
function rollRarity(rates, floor) {
  let x = Math.random() * 100;
  for (const [r, p] of rates) { if ((x -= p) < 0) return RARITIES.indexOf(r) < RARITIES.indexOf(floor || 'N') ? floor : r; }
  return floor || 'N';
}
function rollCard(kind, floor) {
  if (kind === 'limited') {
    const r = rollRarity([['UR', 1], ['SSR', 7], ['SR', 15], ['R', 32], ['N', 45]], floor);
    const fam = pickupFamily();
    const targets = FAMILY[fam];
    if (r === 'UR' && Math.random() < 0.7) return 'bx:' + pick(targets);
    if (r === 'SSR' && Math.random() < 0.6) return 'br:' + pick(targets);
    return pick(byRarity[r]).id;
  }
  const r = rollRarity([['UR', 0.5], ['SSR', 3.5], ['SR', 11], ['R', 30], ['N', 55]], floor);
  return pick(byRarity[r]).id;
}
// キャラのレア度：ランク10以上=★★★(3%)／7〜9=★★(17%)／それ以外=★(80%)
export const charTier = (id) => (CHARS[id].rank >= 10 ? 3 : CHARS[id].rank >= 7 ? 2 : 1);
const tierPool = { 1: [], 2: [], 3: [] };
PLAYABLE.forEach((id) => tierPool[charTier(id)].push(id));
function rollChar(floor = 1) {
  const x = Math.random() * 100;
  let t = x < 3 ? 3 : x < 20 ? 2 : 1;
  t = Math.max(t, floor);
  return pick(tierPool[t]);
}
export function pull(kind, n) {
  const g = GACHA[kind];
  const cost = n === 10 ? g.cost10 : g.cost1 * n;
  if (S.gems < cost) return { err: '💎が足りません' };
  S.gems -= cost;
  S.gpt += g.pt * n;
  const res = [];
  for (let i = 0; i < n; i++) {
    if (kind === 'char') {
      const id = rollChar(n === 10 && i === 9 ? 2 : 1);
      res.push({ type: 'char', id, ...addChar(id) });
    } else {
      const cid = rollCard(kind, n === 10 && i === 9 ? 'SR' : null);
      res.push({ type: 'card', cid, ...addCard(cid) });
    }
  }
  count('gacha', n);
  save();
  return { res };
}

// ===== 交換所（ガチャポイント・専用ポイント交換） =====
export function shopItems() {
  const fam = pickupFamily();
  const items = [
    ...FAMILY[fam].map((t) => ({ kind: 'card', cid: 'br:' + t, cost: 200 })),
    ...FAMILY[fam].slice(0, 2).map((t) => ({ kind: 'card', cid: 'bx:' + t, cost: 450 })),
    { kind: 'mat', key: 'wish', n: 1, cost: 300 },
    { kind: 'mat', key: 'crystal', n: 1, cost: 60 },
    { kind: 'mat', key: 'l', n: 5, cost: 40 },
    { kind: 'mat', key: 'ink', n: 20, cost: 20 },
    { kind: 'card', cid: 'ef:branch', cost: 300 },
  ];
  // 未所持のランク10以上キャラ（3体まで）
  PLAYABLE.filter((id) => !S.chars[id] && CHARS[id].rank >= 10).slice(0, 3).forEach((id) => items.push({ kind: 'char', id, cost: 500 }));
  return items;
}
export function buyShop(item) {
  if (S.gpt < item.cost) return { err: 'ポイントが足りません' };
  S.gpt -= item.cost;
  if (item.kind === 'card') addCard(item.cid);
  if (item.kind === 'mat') S.mats[item.key] += item.n;
  if (item.kind === 'char') addChar(item.id);
  save();
  return { ok: true };
}

// ===== ミッション =====
const M = (id, label, key, goal, reward, daily = false) => ({ id, label, key, goal, reward, daily });
export const MISSIONS = [
  M('d_login', 'ログインする', 'login', 1, { gems: 50 }, true),
  M('d_clear', 'ステージを3回クリア', 'clear', 3, { gems: 80, s: 5 }, true),
  M('d_kill', '敵を30体倒す', 'kills', 30, { coin: 2000, ink: 5 }, true),
  M('d_branch', '世界線分岐を1回使う', 'branch', 1, { gems: 50 }, true),
  M('d_ult', '必殺技を3回使う', 'ult', 3, { m: 2 }, true),
  ...[1, 5, 20, 50].map((g, i) => M('clear' + g, `ステージを${g}回クリア`, 'clear', g, [{ gems: 150 }, { gems: 300 }, { gems: 500, crystal: 1 }, { gems: 800, card: 'ef:branch' }][i])),
  ...[50, 300, 1000, 3000].map((g, i) => M('kill' + g, `敵を${g}体倒す`, 'kills', g, [{ coin: 3000 }, { gems: 200, m: 5 }, { gems: 400, l: 5 }, { gems: 800, crystal: 3 }][i])),
  ...[1, 10, 50, 150].map((g, i) => M('branch' + g, `世界線分岐を${g}回使う`, 'branch', g, [{ card: famCard('br', '0002') }, { gems: 300 }, { card: famCard('bx', '0001', '0176') }, { gems: 1000, crystal: 3 }][i])),
  ...[5, 30, 100].map((g, i) => M('ult' + g, `必殺技を${g}回使う`, 'ult', g, [{ gems: 150 }, { gems: 300, l: 3 }, { gems: 600, crystal: 2 }][i])),
  ...[5, 30, 100, 200].map((g, i) => M('board' + g, `ボードのマスを${g}個解放`, 'board', g, [{ s: 10, m: 3 }, { m: 10, l: 3 }, { l: 10, crystal: 2 }, { crystal: 5, gems: 1000 }][i])),
  ...[1, 5, 15].map((g, i) => M('hard' + g, `高難易度を${g}回クリア`, 'hardClear', g, [{ gems: 300 }, { card: famCard('bx', CHARS['0175']?.branchOf, '0175') || topBranch('bx') }, { gems: 1500, crystal: 5 }][i])),
  ...[10, 50, 100].map((g, i) => M('gacha' + g, `ガチャを${g}回引く`, 'gacha', g, [{ gems: 200 }, { gems: 500 }, { gems: 1000 }][i])),
  ...[5, 10, 20, 40].map((g, i) => M('own' + g, `キャラを${g}体集める`, 'ownChars', g, [{ gems: 200 }, { gems: 400 }, { gems: 800, crystal: 2 }, { gems: 2000, crystal: 5 }][i])),
  ...[1, 5, 15, 30].map((g, i) => M('dup' + g, `キャラを${g}回凸する`, 'dup', g, [{ gems: 300 }, { wish: 1, gems: 300 }, { wish: 2, crystal: 3 }, { wish: 3, gems: 1500 }][i])),
  ...[1, 10, 30].map((g, i) => M('dupes' + g, `キャラが${g}回被る`, 'dupes', g, [{ wish: 1 }, { wish: 1, l: 5 }, { wish: 2, crystal: 3 }][i])),
  M('noKO', 'ノーダメージKOでボスを倒す(★3クリア)', 'star3', 1, { gems: 300 }),
  M('dream', '夢特性を解放する', 'dream', 1, { gems: 1000, card: topBranch('bx') }),
];
export function missionProgress(m) {
  if (m.key === 'ownChars') return Object.keys(S.chars).length;
  if (m.daily) return S.daily.counters[m.key] || 0;
  return S.counters[m.key] || 0;
}
export function missionClaimed(m) { return m.daily ? !!S.daily.claimed[m.id] : !!S.claimed[m.id]; }
export function claimMission(m) {
  if (missionClaimed(m) || missionProgress(m) < m.goal) return null;
  if (m.daily) S.daily.claimed[m.id] = true; else S.claimed[m.id] = true;
  const r = m.reward;
  addMats(r);
  if (r.card && CARDS[r.card]) addCard(r.card);
  save();
  return r;
}
export function rewardText(r) {
  const p = [];
  if (r.gems) p.push(`💎${r.gems}`);
  if (r.coin) p.push(`🪙${r.coin}`);
  for (const k of Object.keys(MAT_NAMES)) if (r[k]) p.push(`${MAT_NAMES[k]}×${r[k]}`);
  if (r.card && CARDS[r.card]) p.push(`カード「${CARDS[r.card].name}」`);
  return p.join(' / ');
}
export function claimableCount() { return MISSIONS.filter((m) => !missionClaimed(m) && missionProgress(m) >= m.goal).length; }

// ===== バトル結果 =====
// opt.party：経験値を渡すキャラ（協力プレイでは自分が連れて行ったキャラだけ）
// opt.noRecord：クリア記録を付けない（まだ解放していないステージを協力プレイで遊んだとき）
export function applyBattleResult(stage, hard, result, opt = {}) {
  const out = { exp: 0, ups: {}, drops: [], first: false };
  if (!result.win) {
    // 負けても少しだけ報酬
    S.coins += 100; save();
    return out;
  }
  const rw = stageRewards(stage, hard);
  const rec = opt.noRecord ? { n: 1, h: 1 } : (S.stages[stage.id] ||= { n: null, h: null });
  const key = hard ? 'h' : 'n';
  const firstClear = !rec[key];
  rec[key] = Math.max(rec[key] || 0, result.stars);
  addMats({ coin: rw.coin, s: rw.s, m: rw.m, l: rw.l, crystal: rw.crystal, ink: rw.ink });
  out.mats = rw;
  for (const id of opt.party || S.party) if (S.chars[id]) out.ups[id] = giveExp(id, rw.exp);
  out.exp = rw.exp;
  if (firstClear) {
    out.first = true;
    S.gems += rw.firstGems;
    if (hard && stage.isVS) {
      const cid = hardFirstClearBranch(stage);
      addCard(cid); out.drops.push(cid);
      S.mats.wish += 1; out.wish = 1; // エリアの主・イベントのHARD初回で虹の想い結晶
    }
    // ボスキャラが遊べるキャラなら初回で仲間に
    if (!hard && PLAYABLE.includes(stage.boss) && !S.chars[stage.boss]) { addChar(stage.boss); out.newChar = stage.boss; }
  }
  // カードドロップ
  const roll = Math.random();
  const dropR = hard ? (roll < 0.03 ? 'SSR' : roll < 0.25 ? 'SR' : roll < 0.6 ? 'R' : null) : (roll < 0.05 ? 'SR' : roll < 0.35 ? 'R' : roll < 0.6 ? 'N' : null);
  if (dropR) { const c = pick(byRarity[dropR].filter((c) => c.kind !== 'branch') || byRarity.N); addCard(c.id); out.drops.push(c.id); }
  count('clear'); if (hard) count('hardClear');
  if (result.stars >= 3) count('star3');
  save();
  return out;
}
export { BAL };
