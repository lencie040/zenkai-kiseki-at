// ゲームルール：ステータス計算・技・特性・カード・育成ボード・ステージ
import { DATA } from './db.js';
import { hashStr, mulberry32, kanjiOf, clamp } from './util.js';

export const CHARS = DATA.chars;
export const TYPES = DATA.types;
export const PLAYABLE = DATA.playable;
export const FAMILY = DATA.family;
export const MOVES = Object.fromEntries(DATA.moves.map((m) => [m.name, m]));
const TI = Object.fromEntries(TYPES.map((t, i) => [t, i]));

export const STAT_KEYS = ['H', 'A', 'B', 'C', 'D', 'S'];
export const STAT_NAMES = { H: 'HP', A: '攻撃', B: '防御', C: '特攻', D: '特防', S: '素早さ' };

// ===== バランス定数（後から調整しやすいように集約） =====
export const BAL = {
  HP_PLAYER: 6, HP_MOB: 4.5, HP_ELITE: 9, HP_BOSS: 26,
  DMG_PLAYER: 1.0, DMG_ENEMY: 0.9,
  IMMUNE_FLOOR: 0.25,          // 相性「無効」でも最低これだけは通る（詰み防止）
  BRANCH_DURATION: 20, BRANCH_EVO_TIME: 8, BRANCH_EVO_CD: 6, BRANCH_COOLDOWN: 45, BRANCH_FIRST_READY: 6,
  LV_CAP_BASE: 20, LV_MAX: 100,
  TIME_LIMIT: 240,             // 制限時間（秒）。過ぎると敗北
  // 敵の強さ：難しさ（0〜1.3、ステージのLv・底上げ・HARDから計算）に応じて
  ENEMY_DMG_UP: 0.7,           // 与ダメージ +70%（難しさ1のとき）
  ENEMY_WIND_CUT: 0.38,        // 予兆の時間 -38%
  ENEMY_CD_CUT: 0.3,           // 攻撃の間隔 -30%
};

export function typeMult(atkType, defTypes) {
  let m = 1;
  for (const d of defTypes) {
    const i = TI[atkType], j = TI[d];
    if (i != null && j != null) m *= DATA.chart[i][j];
  }
  return m;
}

// ポケモン式の実数値（個体値31・努力値0）
export function calcStats(ch, L, bonus = {}) {
  const st = (k) => Math.floor((2 * ch[k] + 31) * L / 100) + 5;
  const hp = Math.floor((2 * ch.H + 31) * L / 100) + L + 10;
  const b = (k) => 1 + (bonus[k] || 0) + (bonus.ALL || 0);
  return {
    H: Math.floor(hp * b('H')), A: Math.floor(st('A') * b('A')), B: Math.floor(st('B') * b('B')),
    C: Math.floor(st('C') * b('C')), D: Math.floor(st('D') * b('D')), S: Math.floor(st('S') * b('S')),
  };
}

export const expToNext = (L) => Math.floor(L * L * 6 + 40);

// ===== 技 → アクション =====
function parseStatus(text) {
  if (!text) return null;
  const pct = (text.match(/(\d+)%の確率/) || [])[1];
  const chance = pct ? Number(pct) / 100 : 1;
  if (/やけど|オーブン/.test(text)) return { s: 'burn', chance };
  if (/まひ|麻痺/.test(text)) return { s: 'para', chance };
  if (/こおり|凍|フローズン/.test(text)) return { s: 'freeze', chance: Math.min(chance, 0.5) };
  if (/もうどく|どく|瘴気/.test(text)) return { s: 'poison', chance };
  if (/怯み|ひるみ|硬直/.test(text)) return { s: 'flinch', chance };
  if (/こんらん|混乱|メロメロ/.test(text)) return { s: 'slow', chance };
  if (/呪い/.test(text)) return { s: 'curse', chance };
  return null;
}

export function moveAction(mv, { ult = false } = {}) {
  const text = (mv.effect || '') + (mv.desc || '');
  let cat = mv.cat;
  let power = mv.power || 0;
  let shape;
  const isSupport = cat === '変化' || cat === '封印' || power <= 0 && cat !== '虚空';
  if (cat === '虚空') power = 30 + 55 * Math.max(1, power);
  if (cat === '反質') power = Math.max(power, 90);
  if (/敵全|全場/.test(mv.range)) shape = 'nova';
  else if (/自分|味方|自編成/.test(mv.range) || isSupport) shape = 'buff';
  else if (mv.contact) shape = 'dash';
  else shape = 'bolt';
  const hitsM = text.match(/(\d)〜(\d)回の連続攻撃/) || text.match(/(\d)回連続/);
  const hits = hitsM ? Number(hitsM[2] || hitsM[1]) : 1;
  const a = {
    name: mv.name, type: mv.type, cat, power: power || 70, shape, hits,
    status: parseStatus(mv.effect), drain: 0, recoil: 0, buff: null, desc: mv.effect || mv.desc || '',
    prio: mv.prio || 0, ult,
  };
  const dr = text.match(/(\d+)%分回復/);
  if (dr) a.drain = Number(dr[1]) / 100;
  if (/反動/.test(text)) a.recoil = /1\/2|半分/.test(text) ? 0.15 : 0.08;
  if (shape === 'buff') {
    if (/回復/.test(text)) a.buff = { kind: 'heal', v: 0.25, party: /味方/.test(mv.range) };
    else if (/守|防|シールド|バリア|まもる/.test(text)) a.buff = { kind: 'shield', v: 0.5, t: 5 };
    else if (/下げ|ダウン|封|無効|減少/.test(text)) a.buff = { kind: 'debuff', v: 0.3, t: 8 };
    else if (/フィールド|天候|場所|時刻/.test(text)) a.buff = { kind: 'field', v: 0.15, t: 10 };
    else a.buff = { kind: 'atk', v: 0.3, t: 8 };
  }
  // クールタイム：威力が高いほど・PPが少ないほど長い
  a.cd = clamp(4 + a.power / 22 + (mv.pp <= 2 ? 2.5 : 0) - (mv.prio || 0) * 1.2, 4, 18);
  if (shape === 'buff') a.cd = 14;
  if (ult) {
    a.shape = mv.contact ? 'rush' : 'meteor';
    if (shape === 'buff') a.shape = 'meteor';
    a.power = Math.max(a.power, 100) * 2.2;
    a.cd = 0;
  }
  return a;
}

function synthMove(ch, name, power, ult) {
  const phys = ch.A >= ch.C;
  return {
    name, type: ch.types[0], types: [ch.types[0]], cat: phys ? '物理' : '特殊', contact: phys,
    power, acc: 100, pp: ult ? 1 : 5, range: ult ? '敵全' : '敵1', prio: 0, effect: '', desc: '', unique: true,
  };
}

// キャラ固有の技（専用技1。無ければタイプに合う技を自動で選ぶ）
export function innateMove(ch) {
  for (const n of ch.moves) {
    const m = MOVES[n];
    if (m && m.cat !== '変化') return m;
  }
  if (ch.moves[0] && !MOVES[ch.moves[0]]) return synthMove(ch, ch.moves[0], 90, false);
  const cands = DATA.moves.filter((m) => !m.unique && m.power > 0 && m.cat !== '虚空' && ch.types.includes(m.type));
  if (cands.length) {
    const r = mulberry32(hashStr(ch.id));
    return cands[Math.floor(r() * cands.length)];
  }
  return synthMove(ch, `${kanjiOf(ch)}撃`, 80, false);
}

// キャラ固有の必殺技（専用技2/3優先）
export function defaultUltMove(ch) {
  const list = [...ch.moves].reverse();
  for (const n of list) {
    if (ch.moves.length > 1 && n === ch.moves[0]) continue;
    const m = MOVES[n];
    if (m && m.cat !== '変化') return m;
    if (!m) return synthMove(ch, n, 130, true);
  }
  return synthMove(ch, `全界軌跡・${kanjiOf(ch)}`, 120, true);
}

// ===== 特性テキスト → 戦闘効果（キーワードで近似） =====
const STAT_WORD = { 'A': 'A', 'B': 'B', 'C': 'C', 'D': 'D', 'S': 'S', '攻撃': 'A', '特攻': 'C', '防御': 'B', '特防': 'D', '素早さ': 'S' };
export function parseAbility(ab) {
  if (!ab) return [];
  const t = ab.text || '';
  const out = [];
  const stages = Number((t.match(/(\d)段階/) || [])[1] || 0);
  if (/HP.{0,3}(1\/2|50%)以下/.test(t)) {
    if (/回避/.test(t)) out.push({ k: 'lowHpEvade', v: 0.1 + 0.08 * (stages || 2) });
    else out.push({ k: 'lowHpDmg', v: 1 + 0.15 * (stages || 2) });
  }
  if (/HPが?50%以上/.test(t)) out.push({ k: 'highHpDmg', v: Math.min(1.6, 1 + 0.2 * Number((t.match(/(\d)倍/) || [])[1] || 2)) });
  const uh = t.match(/攻撃を(一|1|2|２)度?回?受けるまで/);
  if (uh) {
    const n = Number((t.match(/(\d)倍/) || [])[1] || 2);
    const stat = /素早さ/.test(t) ? 'S' : 'dmg';
    out.push({ k: 'untilHit', stat, v: Math.min(2, 1 + (n - 1) * 0.3), hits: uh[1] === '2' || uh[1] === '２' ? 2 : 1 });
  }
  const cut = t.match(/被ダメージを?(\d+)%ダウン/);
  if (cut) out.push({ k: 'dmgCut', v: Math.min(0.4, Number(cut[1]) / 100), cond: null });
  if (/半減/.test(t)) out.push({ k: 'dmgCut', v: 0.4, cond: /満タン/.test(t) ? 'fullHp' : null });
  const re = /(攻撃|特攻|防御|特防|素早さ|[ABCDS])(?:と(攻撃|特攻|防御|特防|素早さ|[ABCDS]))?(?:と(攻撃|特攻|防御|特防|素早さ|[ABCDS]))?を?(\d)段階(上|アップ)/g;
  let m;
  while ((m = re.exec(t))) {
    for (const w of [m[1], m[2], m[3]]) if (w && STAT_WORD[w]) out.push({ k: 'statUp', stat: STAT_WORD[w], v: 0.15 * Number(m[4]) });
  }
  const mul = t.match(/([ABCDS])と([ABCDS])を([\d.]+)倍/);
  if (mul) out.push({ k: 'statUp', stat: mul[1], v: 0.2 }, { k: 'statUp', stat: mul[2], v: 0.2 });
  if (/回避率/.test(t) && !/HP/.test(t)) out.push({ k: 'evade', v: 0.1 * (stages || 1) });
  if (/攻撃時|攻撃した時/.test(t)) {
    const st = parseStatus(t);
    if (st) out.push({ k: 'onHit', s: st.s, chance: Math.min(0.35, st.chance === 1 ? 0.25 : st.chance * 0.7) });
  }
  if (/登場時/.test(t) && /敵/.test(t)) {
    const st = parseStatus(t);
    if (st) out.push({ k: 'startEnemyStatus', s: st.s });
  }
  const fixed = t.match(/固定(\d+)ダメージ/);
  if (fixed) out.push({ k: 'trainHit', v: Number(fixed[1]) });
  const tb = t.match(/(\S)タイプ?の?(技の)?威力を?([\d.]+)倍/) || t.match(/(\S)技の威力を([\d.]+)倍/);
  if (tb) {
    const type = TYPES.includes(tb[1]) ? tb[1] : null;
    const v = Number(tb[3] || tb[2]);
    out.push({ k: 'typeBoost', type, v: Math.min(1.6, 1 + (v - 1) * 0.45) });
  }
  const heal = t.match(/(\d+)%を回復/);
  if (heal) out.push({ k: 'drain', v: Math.min(0.25, Number(heal[1]) / 300) });
  if (/渾身/.test(t)) out.push({ k: 'crit', v: Math.min(0.5, Number((t.match(/(\d+)%/) || [])[1] || 10) / 100) });
  if (/召喚/.test(t)) out.push({ k: 'summon' });
  if (/シールド/.test(t) && /付与/.test(t)) out.push({ k: 'startShield', v: 0.25 });
  if (!out.length) out.push({ k: 'allStat', v: 0.05 });
  return out;
}

// ===== 育成ボード（軌跡ボード） =====
const TIER_SPECIAL = ['slot2', 'ability2', 'eslot2', 'ult'];
const SPECIAL_LABEL = {
  slot2: '技スロット2 解放', ability2: '特性2 解放', eslot2: '効果スロット2 解放', ult: '必殺技 強化(+30%)',
};
export function boardFor(ch) {
  const nodes = [];
  const rf = 1 + ch.rank / 8;
  for (let t = 1; t <= 4; t++) {
    const pct = [0, 0.05, 0.07, 0.09, 0.11][t];
    const seq = [
      { kind: 'H', v: pct }, { kind: 'atk', v: pct }, { kind: 'def', v: pct }, { kind: 'S', v: pct },
      { kind: TIER_SPECIAL[t - 1] }, { kind: 'atk', v: pct }, { kind: 'H', v: pct }, { kind: 'cap', v: 20 + t * 20 },
    ];
    seq.forEach((n, i) => {
      const cost = { coin: Math.floor((100 + 50 * i) * t * t * rf) };
      const h = Math.floor(i / 2);
      if (t === 1) cost.s = 1 + h;
      if (t === 2) { cost.s = 2 + h; cost.m = 1 + Math.floor(i / 4); }
      if (t === 3) { cost.m = 2 + h; const l = Math.floor(i / 3); if (l) cost.l = l; }
      if (t === 4) { cost.l = 2 + h; if (n.kind === 'cap' || TIER_SPECIAL.includes(n.kind)) cost.crystal = 1; }
      nodes.push({ ...n, tier: t, cost, needLv: [0, 1, 18, 38, 58][t] });
    });
  }
  nodes.push({ kind: 'dream', tier: 5, cost: { coin: Math.floor(30000 * rf), l: 10, crystal: 5 }, needLv: 80 });
  return nodes;
}
export function nodeLabel(n) {
  switch (n.kind) {
    case 'H': return `HP +${Math.round(n.v * 100)}%`;
    case 'atk': return `攻撃・特攻 +${Math.round(n.v * 100)}%`;
    case 'def': return `防御・特防 +${Math.round(n.v * 100)}%`;
    case 'S': return `素早さ +${Math.round(n.v * 100)}%`;
    case 'cap': return `レベル上限 ${n.v}`;
    case 'dream': return '夢特性 解放 ＋ 極オーラ';
    default: return SPECIAL_LABEL[n.kind];
  }
}
export function boardEffects(ch, count) {
  const nodes = boardFor(ch).slice(0, count);
  const e = { bonus: { H: 0, A: 0, B: 0, C: 0, D: 0, S: 0 }, cap: BAL.LV_CAP_BASE, slot2: false, ability2: false, eslot2: false, ult: 0, dream: false };
  for (const n of nodes) {
    if (n.kind === 'H') e.bonus.H += n.v;
    else if (n.kind === 'atk') { e.bonus.A += n.v; e.bonus.C += n.v; }
    else if (n.kind === 'def') { e.bonus.B += n.v; e.bonus.D += n.v; }
    else if (n.kind === 'S') e.bonus.S += n.v;
    else if (n.kind === 'cap') e.cap = n.v;
    else if (n.kind === 'ult') e.ult = 0.3;
    else if (n.kind === 'dream') e.dream = true;
    else e[n.kind] = true;
  }
  return e;
}

// ===== カード =====
export const CARDS = {};
const cardOwners = {};
for (const ch of Object.values(CHARS)) for (const n of ch.moves) (cardOwners[n] ||= []).push(ch.id);

function addCard(c) { CARDS[c.id] = c; }
for (const m of DATA.moves) {
  if (m.unique) {
    addCard({ id: 'ul:' + m.name, kind: 'ult', name: m.name, rarity: 'SSR', move: m.name, owners: cardOwners[m.name] || [] });
    continue;
  }
  let r = 'N';
  const p = m.cat === '虚空' ? 60 + 40 * m.power : m.power;
  if (m.cat === '変化' || m.cat === '封印') r = 'R';
  else if (p >= 140) r = 'SSR';
  else if (p >= 100) r = 'SR';
  else if (p >= 70) r = 'R';
  addCard({ id: 'sk:' + m.name, kind: 'skill', name: m.name, rarity: r, move: m.name });
  if (/敵全/.test(m.range) && m.power > 0) addCard({ id: 'ug:' + m.name, kind: 'ult', name: m.name, rarity: 'SR', move: m.name, owners: [] });
}
// 専用技のうちシートに技データが無いもの → キャラ専用必殺カード
for (const ch of Object.values(CHARS)) {
  for (const n of ch.moves) {
    if (!MOVES[n] && !CARDS['ul:' + n]) addCard({ id: 'ul:' + n, kind: 'ult', name: n, rarity: 'SSR', synth: ch.id, owners: [ch.id] });
  }
}
const ROMAN = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ'];
['H', 'A', 'B', 'C', 'D', 'S'].forEach((s) => {
  [['N', 0.05], ['R', 0.08], ['SR', 0.12], ['SSR', 0.18]].forEach(([r, v], i) => {
    addCard({ id: `ef:${s}:${r}`, kind: 'effect', name: `${STAT_NAMES[s]}の軌跡${ROMAN[i]}`, rarity: r, eff: { k: 'stat', stat: s, v } });
  });
});
addCard({ id: 'ef:crit', kind: 'effect', name: '渾身の一閃', rarity: 'SR', eff: { k: 'crit', v: 0.08 } });
addCard({ id: 'ef:cd', kind: 'effect', name: '時の砂時計', rarity: 'SR', eff: { k: 'cdr', v: 0.1 } });
addCard({ id: 'ef:gauge', kind: 'effect', name: '想いの炎', rarity: 'SR', eff: { k: 'gauge', v: 0.2 } });
addCard({ id: 'ef:dodge', kind: 'effect', name: '風切り羽', rarity: 'R', eff: { k: 'dodge', v: 0.25 } });
addCard({ id: 'ef:drain', kind: 'effect', name: '吸命の牙', rarity: 'SSR', eff: { k: 'drain', v: 0.05 } });
addCard({ id: 'ef:branch', kind: 'effect', name: '世界線の栞', rarity: 'SSR', eff: { k: 'branchTime', v: 5 } });
for (const t of TYPES) addCard({ id: 'ef:type:' + t, kind: 'effect', name: `${t}の紋章`, rarity: 'R', eff: { k: 'type', type: t, v: 0.15 } });
// 世界線分岐カード（BC相当 / BCEX相当）
const branchTargets = new Set(Object.values(FAMILY).flat());
for (const tid of branchTargets) {
  const ch = CHARS[tid];
  addCard({ id: 'br:' + tid, kind: 'branch', name: `分岐：${ch.name}`, rarity: 'SSR', target: tid });
  addCard({ id: 'bx:' + tid, kind: 'branch', ex: true, name: `分岐EX：${ch.name}`, rarity: 'UR', target: tid });
}
export const CARD_KIND_NAME = { skill: '技', ult: '必殺技', effect: '効果', branch: '世界線分岐' };

export const cardMaxLv = (inst) => 10 + 5 * inst.lb;
export const cardScale = (inst) => 1 + 0.03 * (inst.lv - 1) + 0.06 * inst.lb;
export const cardLvCost = (card, inst) => ({ coin: 80 * inst.lv * (1 + 'N R SR SSR UR'.split(' ').indexOf(card.rarity)), ink: Math.ceil(inst.lv * (1 + 'N R SR SSR UR'.split(' ').indexOf(card.rarity) * 0.6)) });

export function canEquip(card, charId) {
  if (card.kind === 'branch') return (FAMILY[charId] || []).includes(card.target);
  return true;
}
export function cardDesc(card, inst) {
  const sc = inst ? cardScale(inst) : 1;
  if (card.kind === 'skill' || card.kind === 'ult') {
    const mv = MOVES[card.move];
    const a = mv ? moveAction(mv, { ult: card.kind === 'ult' }) : null;
    const owners = (card.owners || []).map((id) => CHARS[id]?.name).filter(Boolean);
    let s = mv ? `${mv.type}タイプ・${mv.cat}・威力${Math.round(a.power * sc)}` : 'キャラ専用の必殺技';
    if (a && a.shape === 'buff') s = `${mv.type}タイプ・補助（${({ heal: '回復', shield: 'シールド', debuff: '敵弱体', field: '場の強化', atk: '攻撃強化' })[a.buff.kind]}）`;
    if (mv && mv.effect) s += `／${mv.effect}`;
    if (owners.length) s += `／専用：${owners.join('・')}（装備で威力+30%）`;
    return s;
  }
  if (card.kind === 'effect') {
    const e = card.eff;
    const v = (x) => Math.round(x * sc * 1000) / 10;
    if (e.k === 'stat') return `${STAT_NAMES[e.stat]} +${v(e.v)}%`;
    if (e.k === 'crit') return `会心率 +${v(e.v)}%`;
    if (e.k === 'cdr') return `技クールタイム -${v(e.v)}%`;
    if (e.k === 'gauge') return `必殺ゲージ上昇 +${v(e.v)}%`;
    if (e.k === 'dodge') return `回避クールタイム -${v(e.v)}%`;
    if (e.k === 'drain') return `与ダメージの${v(e.v)}%を回復`;
    if (e.k === 'branchTime') return `世界線分岐の持続 +${Math.round(e.v * sc * 10) / 10}秒`;
    if (e.k === 'type') return `${e.type}タイプの与ダメージ +${v(e.v)}%`;
  }
  if (card.kind === 'branch') {
    const ch = CHARS[card.target];
    const fams = Object.entries(FAMILY).filter(([, t]) => t.includes(card.target)).map(([p]) => CHARS[p].name);
    const path = branchPath(card.target);
    let s = path.length > 1
      ? `戦闘中に世界線分岐し、進化ゲージがたまるごとに段階進化：${path.map((x) => CHARS[x].name).join(' → ')}（${branchDuration(inst, 0).toFixed(0)}秒／CT${branchCooldown(inst).toFixed(0)}秒〜）。対応：${fams.join('・')}`
      : `戦闘中に「${ch.name}」へ世界線分岐できる（${branchDuration(inst, 0).toFixed(0)}秒／CT${branchCooldown(inst).toFixed(0)}秒）。対応：${fams.join('・')}`;
    if (card.ex) s += '／EXアクション：分岐時に周囲へ大ダメージ＋HP20%回復＋2秒無敵／EXスキル：常時、分岐先の最も高い能力値 +10%';
    return s;
  }
  return '';
}
// 分岐カードの行き先までの道筋（1段階目 → … → 行き先）。戦闘中に段階進化でたどる
export function branchPath(target) {
  const path = [], seen = new Set();
  for (let x = target; x && CHARS[x]?.branchOf && !seen.has(x); x = CHARS[x].branchParent) { seen.add(x); path.unshift(x); }
  return path.length ? path : [target];
}
export const branchDuration = (inst, extra) => BAL.BRANCH_DURATION + (inst ? (inst.lv - 1) * 0.3 + inst.lb * 1.5 : 0) + (extra || 0);
export const branchCooldown = (inst) => Math.max(30, BAL.BRANCH_COOLDOWN - (inst ? (inst.lv - 1) * 0.4 + inst.lb * 2 : 0));

// ===== 戦闘用スペック組み立て =====
function buildForm(ch, L, bonus, hpMul) {
  const stats = calcStats(ch, L, bonus);
  return {
    ch, L, stats, maxHp: Math.floor(stats.H * hpMul), types: ch.types,
    style: ch.A >= ch.C ? 'melee' : 'ranged',
    innate: moveAction(innateMove(ch)),
    ult: moveAction(defaultUltMove(ch), { ult: true }),
  };
}

// プレイヤー側
// ===== 凸（キャラの限界突破）=====
// キャラが被るともらえる「想い結晶」で凸できる。1凸と完凸(5凸)は特に強い。
export const DUP_MAX = 5;
export const DUP_STEPS = [
  { n: 1, name: '覚醒', big: true, text: '全能力+10%／戦闘開始時に必殺技ゲージ50%／必殺技の威力+25%' },
  { n: 2, name: '2凸', text: '全能力+3%／技の待ち時間-8%' },
  { n: 3, name: '3凸', text: '全能力+3%／会心率+8%' },
  { n: 4, name: '4凸', text: '全能力+3%／受けるダメージ-8%' },
  { n: 5, name: '真覚醒（完凸）', big: true, text: '全能力+15%／与えるダメージ+15%／戦闘不能になったとき1度だけHP50%で復活' },
];
export const dupCost = (n) => ({ coin: 4000 * n }); // n凸目に必要なコイン（＋想い結晶1つ）
export function dupEffects(n = 0) {
  const e = { stat: 0, startGauge: 0, ultMul: 0, cdr: 0, crit: 0, cut: 0, dmgUp: 0, revive: false };
  if (n >= 1) { e.stat += 0.10; e.startGauge = 50; e.ultMul = 0.25; }
  if (n >= 2) { e.stat += 0.03; e.cdr = 0.08; }
  if (n >= 3) { e.stat += 0.03; e.crit = 0.08; }
  if (n >= 4) { e.stat += 0.03; e.cut = 0.08; }
  if (n >= 5) { e.stat += 0.15; e.dmgUp = 0.15; e.revive = true; }
  return e;
}

export function buildSpec(state, charId) {
  const ch = CHARS[charId];
  const cs = state.chars[charId];
  const be = boardEffects(ch, cs.board);
  const bonus = { ...be.bonus };
  const extra = { crit: 0, cdr: 0, gauge: 0, dodge: 0, drain: 0, branchTime: 0, type: {} };
  const inst = (uid) => (uid != null ? state.cards[uid] : null);
  const slotCards = {};
  for (const [slot, uid] of Object.entries(cs.slots)) {
    const i = inst(uid);
    if (!i) continue;
    if ((slot === 's2' && !be.slot2) || (slot === 'e2' && !be.eslot2)) continue;
    slotCards[slot] = { card: CARDS[i.cid], inst: i };
  }
  for (const slot of ['e1', 'e2']) {
    const sc = slotCards[slot];
    if (!sc) continue;
    const e = sc.card.eff, v = e.v * cardScale(sc.inst);
    if (e.k === 'stat') bonus[e.stat] += v;
    else if (e.k === 'type') extra.type[e.type] = (extra.type[e.type] || 0) + v;
    else extra[e.k] += e.k === 'branchTime' ? e.v * cardScale(sc.inst) : v;
  }
  const passives = [...parseAbility(ch.abilities[0])];
  if (be.ability2) passives.push(...(ch.abilities[1] ? parseAbility(ch.abilities[1]) : [{ k: 'allStat', v: 0.05 }]));
  if (be.dream) passives.push(...(ch.dream ? parseAbility(ch.dream) : [{ k: 'allStat', v: 0.1 }]));
  for (const p of passives) if (p.k === 'allStat') { for (const k of STAT_KEYS) bonus[k] += p.v; }
  // 凸
  const dup = Math.min(DUP_MAX, cs.dup || 0);
  const de = dupEffects(dup);
  for (const k of STAT_KEYS) bonus[k] += de.stat;
  extra.cdr += de.cdr; extra.crit += de.crit;
  Object.assign(extra, { startGauge: de.startGauge, ultMul: de.ultMul, cut: de.cut, dmgUp: de.dmgUp, revive: de.revive });
  // 分岐カード
  let branch = null;
  const br = slotCards.br;
  if (br && canEquip(br.card, charId)) {
    const tch = CHARS[br.card.target];
    const bb = { ...bonus };
    if (br.card.ex) {
      const top = ['A', 'B', 'C', 'D', 'S'].reduce((a, k) => (tch[k] > tch[a] ? k : a), 'A');
      bb[top] += 0.1; bonus[top] += 0.1;
      branch = { ex: true, exTop: top };
    }
    // 段階進化の道筋：1段階目から順に変身していき、最後がカードの行き先
    const path = branchPath(br.card.target).map((id) => ({ id, stage: CHARS[id].branchStage || 1, form: buildForm(CHARS[id], cs.lv, bb, BAL.HP_PLAYER), passives: parseAbility(CHARS[id].abilities[0]) }));
    const last = path[path.length - 1];
    branch = {
      ...(branch || {}), ex: !!br.card.ex, cardName: br.card.name,
      path, form: last.form, passives: last.passives,
      duration: branchDuration(br.inst, extra.branchTime), cooldown: branchCooldown(br.inst),
    };
  }
  const skillOf = (slot) => {
    const sc = slotCards[slot];
    if (!sc) return null;
    const mv = MOVES[sc.card.move];
    if (!mv) return null;
    const a = moveAction(mv);
    a.power *= cardScale(sc.inst);
    a.cardName = sc.card.name;
    return a;
  };
  let ultCard = null;
  if (slotCards.ult) {
    const c = slotCards.ult.card;
    const mv = c.synth ? defaultUltMove(CHARS[c.synth]) : MOVES[c.move];
    if (mv) {
      ultCard = moveAction(mv, { ult: true });
      ultCard.power *= cardScale(slotCards.ult.inst);
      ultCard.owners = c.owners || [];
    }
  }
  return {
    charId, L: cs.lv, base: buildForm(ch, cs.lv, bonus, BAL.HP_PLAYER), passives, extra,
    cardSkills: [skillOf('s1'), skillOf('s2')], ultCard, ultBoost: be.ult, dream: be.dream, branch, dup,
  };
}

// 敵側
export function buildEnemySpec(charId, L, role, boost = 0) {
  const ch = CHARS[charId];
  const hpMul = { mob: BAL.HP_MOB, elite: BAL.HP_ELITE, boss: BAL.HP_BOSS }[role];
  return {
    charId, L, role, base: buildForm(ch, L, boost ? { ALL: boost } : {}, hpMul), passives: role === 'mob' ? [] : parseAbility(ch.abilities[0]),
    extra: { crit: 0, cdr: 0, gauge: 0, dodge: 0, drain: 0, type: {} }, cardSkills: [], ultCard: null, ultBoost: 0, branch: null,
  };
}

// ===== ステージ =====
// ストーリーとは別の、このゲーム独自のワールドマップ。
// 属性ごとのエリアを順に進み、各エリアの最後に「主」が待つ。出てくるキャラはエリアの属性から選ぶ。
export const AREAS = [
  { key: 'A1', name: '風の草原', types: ['無', '草', '虫', '飛'], theme: ['#2f8a4e', '#0b2414'],
    stages: ['風わたる丘', '木漏れ日の小道', '綿毛の谷', '旅人の野営地', '大樹の根元', '草原の主'] },
  { key: 'A2', name: '碧の大海', types: ['水'], theme: ['#24688f', '#08182a'],
    stages: ['波打ち際', '珊瑚の浅瀬', '渦潮の海峡', '沈没船の墓場', '深海の灯', '大海の主'] },
  { key: 'A3', name: '雷火の山脈', types: ['炎', '電', '地', '岩', '闘', '竜'], theme: ['#9a4a22', '#26100a'],
    stages: ['赤土の登山道', '落雷の岩棚', '溶岩の川', '竜骨の峠', '噴火口の縁', '山脈の主'] },
  { key: 'A4', name: '白銀の氷原', types: ['氷', '鋼'], theme: ['#5a94b4', '#0c1a26'],
    stages: ['霜の降る林', '凍てつく湖', '鋼の廃工場', '吹雪の回廊', '氷晶の洞', '氷原の主'] },
  { key: 'A5', name: '妖精の森', types: ['妖', '花', '食'], theme: ['#94407e', '#22091c'],
    stages: ['迷いの小径', '花畑の茶会', 'きのこの里', '鏡の泉', '妖精王の庭', '森の主'] },
  { key: 'A6', name: '星読みの塔', types: ['超', '賢', '古', '光', '虹', '月'], theme: ['#5c48b0', '#0e0a26'],
    stages: ['塔の入口', '書架の迷宮', '古代の歯車', '光の回廊', '月見の頂', '塔の主'] },
  { key: 'A7', name: '虚ろの深淵', types: ['闇', '霊', '悪', '虚', '反', '毒', '埃'], theme: ['#4a2e6a', '#0a0612'],
    stages: ['黄昏の境界', '亡霊の街', '毒沼の底', '反転世界', '虚無の門', '深淵の主'] },
  // ---- 第二界：深淵の先。敵はLv上限に達し、エリアを進むごとに能力が底上げされる ----
  // 第二界は「タイプのどれか」または族・勢力・世界線で出てくるキャラを選ぶ（同じキャラが複数のエリアに出てもよい）
  { key: 'A8', world: 2, name: '珊瑚の楽園', types: ['水'], tribes: ['クマノミ', 'ジンベエザメ', 'サメ'], theme: ['#1f8a8f', '#06201f'],
    stages: ['虹色の礁', 'イソギンチャクの森', '群れ泳ぐ入江', '真珠の洞', '潮騒の回廊', '楽園の主'] },
  { key: 'A9', world: 2, name: '海軍の軍港', types: [], factions: ['クミ海軍', 'カーナ海軍', 'クドミ海軍'], theme: ['#3d5f86', '#0a1424'],
    stages: ['桟橋の哨戒', '弾薬庫の裏', '造船ドック', '旗艦の甲板', '提督の司令室', '軍港の主'] },
  { key: 'A10', world: 2, name: '雷鳴の荒野', types: ['電'], theme: ['#8a7a22', '#1c1806'],
    stages: ['帯電する砂丘', '避雷針の墓標', '稲妻の裂け目', '放電の平原', '雷雲の真下', '荒野の主'] },
  { key: 'A11', world: 2, name: '紅蓮の火口', types: ['炎', '地', '岩', '闘', '竜'], theme: ['#a3321e', '#2a0a06'],
    stages: ['灼熱の参道', '黒曜石の谷', '火竜の巣', '煮えたぎる湖', '大噴火の中心', '火口の主'] },
  { key: 'A12', world: 2, name: '永久凍土の城', types: ['氷', '鋼'], theme: ['#4a6fb4', '#0a1028'],
    stages: ['氷柱の城門', '凍れる謁見の間', '鋼鉄の兵舎', '霜の図書室', '玉座への階段', '凍土の主'] },
  { key: 'A13', world: 2, name: 'お菓子の国', types: ['食', '花'], worlds: ['飴', '菓'], theme: ['#c0508a', '#2c0c1e'],
    stages: ['綿あめの雲道', 'クッキーの街並み', 'チョコの滝', 'ゼリーの湖', 'ケーキの宮殿', 'お菓子の国の主'] },
  { key: 'A14', world: 2, name: '幻想の妖精郷', types: ['妖'], theme: ['#3f8f86', '#071f1c'],
    stages: ['蛍の小道', 'ささやく樹海', '月光の花園', '夢見の湖畔', '女王の聖樹', '妖精郷の主'] },
  { key: 'A15', world: 2, name: '零峰の雪嶺', types: [], factions: ['零峰'], worlds: ['零', '零EX', '零IF'], theme: ['#6a7fa8', '#0e1424'],
    stages: ['雪原のふもと', '吹きさらしの尾根', '氷河のクレバス', '山小屋の灯', '頂への氷壁', '雪嶺の主'] },
  { key: 'A16', world: 2, name: '賢者の大図書館', types: ['賢', '古', '超'], theme: ['#9a7a3a', '#20170a'],
    stages: ['禁書の閲覧室', '浮遊する書架', '時計仕掛けの書庫', '星図の天井', '賢者の書斎', '図書館の主'] },
  { key: 'A17', world: 2, name: '天空の浮島', types: ['飛'], theme: ['#5a8ac8', '#0c1630'],
    stages: ['雲の桟橋', '風車の浮島', '渡り鳥の空路', '空中庭園', '嵐の目', '浮島の主'] },
  { key: 'A18', world: 2, name: '光と月の神殿', types: ['光', '月', '虹', '超'], theme: ['#b49a4a', '#221c08'],
    stages: ['白亜の参道', '日輪の間', '月影の間', '虹のステンドグラス', '神託の祭壇', '神殿の主'] },
  { key: 'A19', world: 2, name: '亡霊の古城', types: ['霊', '闇', '悪', '毒'], theme: ['#4a6a4e', '#081208'],
    stages: ['霧の跳ね橋', 'さまよう回廊', '呪われた舞踏会', '地下の霊廟', '血月の塔', '古城の主'] },
  { key: 'A20', world: 2, name: '全界の果て', types: ['*'], theme: ['#8a2a4a', '#1a0610'],
    stages: ['世界線の綻び', '交わる記憶', '色を失った街', '軌跡の残響', '最果ての門', '全界の主'] },
];
export const WORLDS = { 1: '第一界', 2: '第二界' };
const power = (c) => c.rank * 100 + (c.H + c.A + c.B + c.C + c.D + c.S) / 10;

export const STAGES = [];
(() => {
  const all = PLAYABLE.map((id) => CHARS[id]).filter((c) => !c.id.startsWith('EV') && !/\[/.test(c.id));
  const W1 = AREAS.filter((a) => !a.world || a.world === 1);
  // 第一界は1キャラ1エリア：1つ目のタイプで決め、どこにも当てはまらなければ2つ目以降、それでもなければ草原
  const areaOf = (c) => { for (const t of c.types) { const i = W1.findIndex((a) => a.types.includes(t)); if (i >= 0) return i; } return 0; };
  const pools = AREAS.map(() => []);
  for (const c of all) pools[areaOf(c)].push(c);
  // 第二界はタイプ・族・勢力・世界線のどれかが合うキャラ
  AREAS.forEach((a, ai) => {
    if (a.world !== 2) return;
    pools[ai] = all.filter((c) => a.types.includes('*') || c.types.some((t) => a.types.includes(t)) || a.tribes?.includes(c.tribe) || a.factions?.includes(c.faction) || a.worlds?.includes(c.world));
  });
  for (const p of pools) p.sort((a, b) => power(a) - power(b) || (a.id < b.id ? -1 : 1));
  // 第一界のLv（2→95）は従来どおり。第二界はLv96から上限100へ、その後は能力の底上げ（boost）で強くなる
  const total = W1.reduce((n, a) => n + a.stages.length, 0);
  const total2 = AREAS.filter((a) => a.world === 2).reduce((n, a) => n + a.stages.length, 0);
  const used = new Set();
  let idx = 0, k2 = 0;
  AREAS.forEach((area, ai) => {
    const pool = pools[ai].length >= 4 ? pools[ai] : [...pools[ai], ...pools[0]];
    area.stages.forEach((name, j) => {
      const last = j === area.stages.length - 1;
      const w2 = area.world === 2;
      const t = w2 ? Math.min(1, idx / Math.max(1, total - 1)) : idx / Math.max(1, total - 1);
      const t2 = w2 ? k2 / Math.max(1, total2 - 1) : 0;
      // ボス：進むほど強いキャラ。エリアの主はひと回り強い。同じキャラは二度ボスにしない（第二界は第一界のボスとも重ならないよう努める）
      const q = w2 ? Math.min(1, 0.35 + (j / (area.stages.length - 1)) * 0.5 + t2 * 0.15) : Math.min(1, 0.15 + t * 0.7 + (last ? 0.15 : 0));
      const want = Math.round(q * (pool.length - 1));
      const cand = pool.map((c, i) => [c, Math.abs(i - want)]).filter(([c]) => !used.has(c.id)).sort((a, b) => a[1] - b[1]);
      const boss = (cand[0] || [pool[want]])[0];
      used.add(boss.id);
      let mobs = pool.filter((c) => c.id !== boss.id && c.rank <= Math.max(4, boss.rank - 1));
      if (mobs.length < 3) mobs = pool.filter((c) => c.id !== boss.id).slice(0, Math.max(3, Math.ceil(pool.length / 2)));
      STAGES.push({
        id: `${area.key}-${j + 1}`, idx, area: ai, num: `${ai + 1}-${j + 1}`, world: area.world || 1,
        chapterKey: area.key, chapterName: area.name, theme: area.theme, name,
        lv: w2 ? Math.min(100, 96 + Math.floor(k2 / 3)) : Math.min(95, Math.round(2 + t * 93)),
        boost: w2 ? Math.round((0.05 + t2 * 1.75) * 100) / 100 : 0,
        boss: boss.id, mobs: mobs.map((c) => c.id), isVS: last,
      });
      idx++; if (w2) k2++;
    });
  });
  // イベント：季節の軌跡（EVキャラが相手の高難易度）
  const ev = Object.values(CHARS).filter((c) => c.id.startsWith('EV'));
  ev.forEach((c, i) => {
    if (i % 3 !== 0) return;
    STAGES.push({
      id: `ev-${c.id}`, idx: idx++, chapterKey: 'EV', chapterName: 'イベント：季節の軌跡', theme: ['#8f3f6a', '#240b1a'], name: `${c.name} 襲来`,
      lv: Math.min(100, 60 + i * 3), boss: c.id, mobs: ev.filter((e) => e.id !== c.id).map((e) => e.id), isVS: true, event: true,
    });
  });
})();
export const CHAPTERS = [];
for (const s of STAGES) {
  const key = s.chapterKey;
  let c = CHAPTERS.find((x) => x.key === key);
  if (!c) CHAPTERS.push(c = { key, name: s.chapterName, no: s.event ? null : s.area + 1, event: !!s.event, color: s.theme[0], stages: [] });
  c.stages.push(s);
}
export function stageWaves(stage, hard) {
  const r = mulberry32(hashStr(stage.id + (hard ? 'h' : 'n')));
  const lv = Math.min(100, stage.lv + (hard ? 18 : 0));
  // Lv上限を超える分（HARD・第二界）は能力の底上げに回す
  const boost = (stage.boost || 0) + (hard ? Math.max(0, stage.lv + 18 - 100) * 0.04 + (stage.world === 2 ? 0.3 : 0) : 0);
  const pickMob = () => stage.mobs[Math.floor(r() * stage.mobs.length)];
  const waves = [];
  const n = [3, 4, 2];
  for (let w = 0; w < 3; w++) {
    const list = [];
    for (let i = 0; i < n[w] + (hard ? 1 : 0); i++) list.push({ id: pickMob(), L: Math.max(1, lv - 3 + Math.floor(r() * 3)), role: w === 1 && i === 0 ? 'elite' : 'mob', boost });
    if (w === 2) list.unshift({ id: stage.boss, L: lv + 2, role: 'boss', boost });
    waves.push(list);
  }
  return { waves, hard, lv, boost };
}
export function stageRewards(stage, hard) {
  const k = stage.idx + 1;
  return {
    coin: (300 + 120 * k) * (hard ? 2 : 1), exp: expToNext(stage.lv) * (hard ? 1.8 : 1.2),
    s: 3 + Math.floor(k / 4), m: k >= 4 ? 1 + Math.floor(k / 5) : 0, l: k >= 10 ? 1 + Math.floor(k / 8) : 0,
    crystal: hard && stage.isVS ? 1 : 0, ink: 3 + Math.floor(k / 3),
    firstGems: hard ? 200 : 100,
  };
}
// ===== 戦力（総合力）=====
// 実数値に、カード・特性・凸・分岐・技の強さを掛け合わせた目安の数値。戦闘の計算そのものではない
const statScore = (st) => st.H * 0.8 + Math.max(st.A, st.C) * 2.4 + Math.min(st.A, st.C) * 0.6 + (st.B + st.D) * 1.1 + st.S * 0.9;
export function specPower(sp) {
  let p = statScore(sp.base.stats);
  const e = sp.extra || {};
  const typeSum = Object.values(e.type || {}).reduce((a, b) => a + b, 0);
  let m = 1 + (e.crit || 0) * 1.2 + (e.cdr || 0) * 0.8 + (e.dodge || 0) + (e.drain || 0) * 0.5 + typeSum * 0.25
    + (e.dmgUp || 0) + (e.cut || 0) * 0.8 + (e.revive ? 0.12 : 0) + (e.ultMul || 0) * 0.2 + (e.startGauge ? 0.04 : 0)
    + (sp.ultBoost || 0) * 0.25 + (sp.dream ? 0.06 : 0) + (sp.passives?.length || 0) * 0.03;
  for (const a of sp.cardSkills || []) if (a) m += 0.04 + (a.power * (a.hits || 1)) / 100 * 0.05;
  if (sp.ultCard) m += 0.05 + sp.ultCard.power / 100 * 0.04;
  if (sp.branch) {
    p += Math.max(0, statScore(sp.branch.form.stats) - p) * 0.4;
    m += 0.06 + ((sp.branch.path?.length || 1) - 1) * 0.03 + (sp.branch.ex ? 0.05 : 0);
  }
  return Math.round(p * m * 10);
}
// 育成・装備なしのキャラの戦力（推奨戦力の計算に使う）
export const basePower = (ch, L, boost = 0) => Math.round(statScore(calcStats(ch, L, boost ? { ALL: boost } : {})) * 10);
// ステージの推奨戦力（3人の合計の目安）：標準的な能力のキャラが敵と同じLv・底上げで3人いるときの戦力
const STD_CH = { H: 90, A: 95, B: 85, C: 95, D: 85, S: 90 };
const recCache = new Map();
export function stagePower(stage, hard) {
  const key = stage.id + (hard ? 'h' : 'n');
  if (!recCache.has(key)) {
    const w = stageWaves(stage, hard);
    recCache.set(key, Math.round(basePower(STD_CH, w.lv, w.boost) * 3 * 0.85 * (stage.isVS ? 1.1 : 1) / 10) * 10);
  }
  return recCache.get(key);
}

// 高難易度ボス(初回)で確定入手できる分岐カード：ガチャ無しでも分岐を手に入れられる
export function hardFirstClearBranch(stage) {
  const bossFam = Object.entries(FAMILY).find(([p, t]) => p === stage.boss || t.includes(stage.boss));
  const targets = bossFam ? bossFam[1] : [...branchTargets];
  const r = mulberry32(hashStr(stage.id + 'br'));
  return 'br:' + targets[Math.floor(r() * targets.length)];
}
