// 画面UI
import {
  CHARS, PLAYABLE, FAMILY, CARDS, MOVES, CHAPTERS, STAGES, STAT_KEYS, STAT_NAMES, CARD_KIND_NAME, TYPES,
  BAL, boardFor, boardEffects, nodeLabel, calcStats, expToNext, buildSpec, canEquip, cardDesc, cardMaxLv, cardLvCost,
  AREAS, WORLDS, specPower, stagePower, stageWaves, stageRewards, innateMove, defaultUltMove, parseAbility,
 branchPath, DUP_MAX, DUP_STEPS, dupCost,
} from './game.js';
import * as SV from './save.js';
import { Battle } from './battle.js';
import { portraitHTML, esc, typeColor, RARITY_COLOR, fmt, toast, RARITIES, charColors } from './util.js';
import { itemIcon, navIcon, kindIcon, statIcon, moveArt, effectArt, magicCircle } from './icons.js';
import * as SFX from './sfx.js';
import * as BGM from './bgm.js';
import { DATA } from './db.js';
import { Room, coopReady, sbConfig, saveSbConfig, isLocalMode, newCode, MAX_PLAYERS } from './coop.js';

const app = document.getElementById('app');
let current = 'title';
let battle = null;
const S = () => SV.S;

// ---------- 共通部品 ----------
const typeChips = (types) => types.map((t) => `<span class="tchip" style="--tc:${typeColor(t)}">${esc(t)}</span>`).join('');
const tierOf = (id) => SV.charTier(id);
const tierStars = (id) => `<span class="tier t${tierOf(id)}">${'★'.repeat(tierOf(id))}</span>`;
const rankBadge = (n) => `<span class="rankb">RANK <b>${n}</b></span>`;
const ico = (k) => `<span class="i-item">${itemIcon(k)}</span>`;
const scenery = (key) => `--scene:url('${new URL('../img/scenes/' + key + '.webp', import.meta.url)}')`;
const MAT_KEYS = Object.keys(SV.MAT_NAMES);
// 戦力（総合力）：カード・ボード・凸・分岐を含めた目安
const powerOf = (id) => (S().chars[id] ? specPower(buildSpec(S(), id)) : 0);
const partyPower = () => S().party.reduce((n, id) => n + powerOf(id), 0);
const powerBadge = (v, cls = '') => `<span class="pw ${cls}"><i>戦力</i><b>${fmt(v)}</b></span>`;
// 推奨戦力との比較：足りていれば緑、少し足りなければ黄、大きく足りなければ赤
const powerJudge = (have, need) => (have >= need ? 'ok' : have >= need * 0.8 ? 'near' : 'low');
// キャラのタイプから、そのキャラが暮らしていそうなエリアの風景を選ぶ
const homeArea = (c) => (AREAS.find((a) => a.types.includes(c.types[0])) || AREAS.find((a) => c.types.some((t) => a.types.includes(t))) || { key: 'A6' }).key;

function costHTML(cost) {
  const p = [];
  if (cost.coin) p.push(`<span class="cost ${S().coins >= cost.coin ? '' : 'short'}">${ico('coin')}${fmt(cost.coin)}</span>`);
  if (cost.gems) p.push(`<span class="cost">${ico('gem')}${fmt(cost.gems)}</span>`);
  for (const k of MAT_KEYS) if (cost[k]) p.push(`<span class="cost ${S().mats[k] >= cost[k] ? '' : 'short'}" title="${SV.MAT_NAMES[k]}">${ico(k)}×${cost[k]}</span>`);
  return p.join('');
}
function rewardHTML(r) {
  const p = [];
  if (r.gems) p.push(`<span class="cost">${ico('gem')}${fmt(r.gems)}</span>`);
  if (r.coin) p.push(`<span class="cost">${ico('coin')}${fmt(r.coin)}</span>`);
  for (const k of MAT_KEYS) if (r[k]) p.push(`<span class="cost" title="${SV.MAT_NAMES[k]}">${ico(k)}×${r[k]}</span>`);
  if (r.card && CARDS[r.card]) p.push(`<span class="cost card-r-${CARDS[r.card].rarity}">${kindIcon(CARDS[r.card].kind)}${esc(CARDS[r.card].name)}</span>`);
  return p.join('');
}

function header() {
  const s = S();
  return `<header class="topbar">
    <div class="logo" data-go="home"><span>全界軌跡</span><b>AT</b></div>
    <div class="cur">
      <span class="pill" title="軌跡石（ガチャ用）">${ico('gem')}<b>${fmt(s.gems)}</b></span>
      <span class="pill" title="コイン">${ico('coin')}<b>${fmt(s.coins)}</b></span>
      <span class="pill hide-sm" title="ガチャポイント">${ico('ticket')}<b>${fmt(s.gpt)}</b></span>
    </div></header>`;
}
function nav() {
  const badge = SV.claimableCount();
  const items = [['home', 'ホーム'], ['stages', 'ステージ'], ['chars', 'キャラ'], ['cards', 'カード'], ['gacha', 'ガチャ'], ['missions', 'ミッション']];
  const on = { charDetail: 'chars', party: 'chars', shop: 'gacha', settings: 'home', coop: 'home' }[current] || current;
  return `<nav class="bottomnav">${items.map(([k, n]) => `<button data-go="${k}" class="${on === k ? 'on' : ''}">${navIcon(k)}<span>${n}</span>${k === 'missions' && badge ? `<em>${badge}</em>` : ''}</button>`).join('')}</nav>`;
}
function page(inner, cls = '') {
  app.innerHTML = `<div class="bg-fx"></div>${header()}<main class="page ${cls}">${inner}</main>${nav()}`;
}
const pageTitle = (icon, title, sub = '') => `<div class="ptitle">${navIcon(icon)}<h2>${title}</h2>${sub ? `<span class="psub">${sub}</span>` : ''}</div>`;

export function go(screen, arg) {
  current = screen;
  window.scrollTo(0, 0);
  if (screen !== 'title') BGM.play('home');
  ({ title, home, stages, party, chars, charDetail, cards, gacha, missions, shop, settings, coop })[screen](arg);
}
app.addEventListener('click', (e) => {
  const g = e.target.closest('[data-go]');
  if (g) { SFX.play('tab'); go(g.dataset.go, g.dataset.arg); return; }
  if (e.target.closest('button, .clickable')) SFX.play('click');
});
document.addEventListener('pointerdown', () => SFX.unlock(), { once: true });

function modal(html, cls = '') {
  closeModal();
  const m = document.createElement('div');
  m.className = 'modal-bg';
  m.innerHTML = `<div class="modal ${cls}"><button class="x" data-close aria-label="閉じる">×</button>${html}</div>`;
  m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-close]')) { SFX.play('tab'); closeModal(); } });
  document.body.appendChild(m);
  return m.querySelector('.modal');
}
function closeModal() { document.querySelectorAll('.modal-bg').forEach((m) => m.remove()); }

// カード（レアリティ枠・絵柄・種別アイコン）
export function cardTile(cid, inst, extra = '') {
  const c = CARDS[cid];
  let art;
  if (c.kind === 'branch') { const st = CHARS[c.target].branchStage; art = `<div class="art-pt">${portraitHTML(CHARS[c.target], 'card-art')}${st > 1 ? `<div class="art-stage">第${st}段階</div>` : ''}<div class="art-branch">${kindIcon('branch')}</div></div>`; }
  else if (c.kind === 'ult' && c.owners?.length && CHARS[c.owners[0]]) art = `<div class="art-pt">${portraitHTML(CHARS[c.owners[0]], 'card-art')}<div class="art-burst"></div></div>`;
  else if (c.kind === 'effect') art = effectArt(c.eff);
  else { const mv = MOVES[c.move]; art = moveArt(mv?.cat || '特殊', mv?.type || '無'); }
  const lb = inst ? `<span class="lb">${'<i class="on"></i>'.repeat(inst.lb)}${'<i></i>'.repeat(4 - inst.lb)}</span>` : '';
  return `<div class="card r-${c.rarity} k-${c.kind}${c.ex ? ' ex' : ''}" style="--rc:${RARITY_COLOR[c.rarity]}" ${extra}>
    <div class="card-in">${art}
      <div class="card-top"><span class="card-r">${c.rarity}</span><span class="card-k" title="${CARD_KIND_NAME[c.kind]}">${kindIcon(c.kind)}</span></div>
      <div class="card-n">${esc(c.name)}</div>
      ${inst ? `<div class="card-lv"><span>Lv.${inst.lv}</span>${lb}</div>` : `<div class="card-lv"><span>${CARD_KIND_NAME[c.kind]}${c.ex ? ' EX' : ''}</span></div>`}
    </div></div>`;
}

// ---------- タイトル ----------
function title() {
  app.innerHTML = `<main class="title-screen">
    <div class="title-frame" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    <div class="title-sparks" aria-hidden="true">${Array.from({ length: 20 }, (_, i) => `<i style="--x:${(i * 37) % 100}%;--d:-${i * 2.4}s;--s:${0.45 + (i % 5) * 0.2}"></i>`).join('')}</div>
    <div class="title-main">
      <div class="title-brand">
        <div class="title-emblem" aria-hidden="true"><img src="img/compass.svg" alt=""></div>
        <h1 class="title-logo">全界軌跡<span>AT</span></h1>
        <div class="title-pre" lang="en">ZENKAI KISEKI</div>
        <div class="title-sub">世界線を越えて、軌跡は分岐する</div>
      </div>
      <button id="startBtn" aria-label="ゲームを始める">TAP TO START</button>
    </div>
    <div class="title-note">オリジナルキャラクター育成型3Dアクション <span>全${PLAYABLE.length}キャラ</span></div>
  </main>`;
  document.getElementById('startBtn').onclick = () => { SFX.unlock(); SFX.play('unlock'); go('home'); };
}

// ---------- ホーム ----------
function home() {
  const s = S();
  const lead = CHARS[s.party[0]];
  const [c1, c2] = charColors(lead);
  const fam = SV.pickupFamily();
  const pick = FAMILY[fam].map((id) => CHARS[id]);
  const cleared = Object.values(s.stages).filter((x) => x.n).length;
  const line = lead.abilities[0]?.name || lead.name;
  const next = STAGES.find((st) => !s.stages[st.id]?.n && stageUnlocked(st));
  page(`
    <section class="home-hero" style="${scenery(next?.chapterKey || 'A6')};--c1:${c1};--c2:${c2};--tc:${typeColor(lead.types[0])}">
      <div class="hero-stage">
        <div class="hero-aura"></div><div class="hero-ring">${magicCircle(typeColor(lead.types[0]))}</div>
        <div class="hero-pt">${portraitHTML(lead, 'hero')}</div>
        <div class="hero-bubble">「${esc(line)}」</div>
      </div>
      <div class="hero-info">
        <div class="hero-no">No.${esc(lead.id)} ${tierStars(lead.id)}</div>
        <div class="hero-name">${esc(lead.name)}</div>
        <div>${typeChips(lead.types)} ${rankBadge(lead.rank)}</div>
        <div class="hero-lv">Lv <b>${s.chars[lead.id].lv}</b> ${powerBadge(partyPower(), 'party')}</div>
        <div class="party-mini">${s.party.map((id, i) => `<div class="pmini ${i === 0 ? 'lead' : ''}">${portraitHTML(CHARS[id], 'mini')}</div>`).join('')}</div>
        ${next ? `<div class="next-stage"><b>NEXT</b> ${esc(next.chapterName)} ${esc(next.num || '')}「${esc(next.name)}」</div>` : ''}
        <div class="row">
          <button class="btn big primary shine sortie" data-go="stages">${navIcon('sortie')}出撃</button>
          <button class="btn" data-go="party">${navIcon('party')}編成</button>
        </div>
      </div>
    </section>
    <section class="banner-pick clickable" data-go="gacha">
      <div class="bp-label"><span class="lim">期間限定</span>世界線ピックアップ召喚</div>
      <div class="bp-row">${pick.slice(0, 6).map((c) => portraitHTML(c, 'mini')).join('')}</div>
      <div class="bp-name">${esc(CHARS[fam].name)} 系統の世界線分岐カード 確率UP中！</div>
    </section>
    <section class="menu-tiles">
      <button class="tile" data-go="chars">${navIcon('chars')}<b>キャラ育成</b><small>軌跡ボード・装備</small></button>
      <button class="tile" data-go="cards">${navIcon('cards')}<b>カード</b><small>強化・限界突破</small></button>
      <button class="tile" data-go="shop">${navIcon('shop')}<b>交換所</b><small>${ico('ticket')}${fmt(s.gpt)}pt</small></button>
      <button class="tile" data-go="missions">${navIcon('missions')}<b>ミッション</b><small>${SV.claimableCount() ? `<em class="dot">${SV.claimableCount()}件 受取可</em>` : 'デイリー・実績'}</small></button>
      <button class="tile coop-tile" data-go="coop">${navIcon('party')}<b>協力プレイ</b><small>2〜3人で一緒に戦う</small></button>
      <button class="tile" data-go="settings">${navIcon('settings')}<b>設定</b><small>遊び方・音量</small></button>
    </section>
    <section class="mats glass">${MAT_KEYS.map((k) => `<span title="${SV.MAT_NAMES[k]}">${ico(k)}<b>${fmt(s.mats[k])}</b><small>${SV.MAT_NAMES[k]}</small></span>`).join('')}</section>
    <p class="muted center small">クリア済みステージ ${cleared}/${STAGES.length} ・ 所持キャラ ${Object.keys(s.chars).length}/${PLAYABLE.length}</p>`, 'home');
  const nt = SV.takeNotice();
  if (nt?.kind === 'gift' && CHARS[nt.id]) {
    const gc = CHARS[nt.id];
    modal(`<h2>${ico('memo')} 凸が実装されました</h2>
      <div class="newchar">${portraitHTML(gc, 'mini')}<b>${esc(gc.name)}の想い結晶 ×${nt.n}</b></div>
      <p>キャラが被ると、そのキャラ専用の凸素材「想い結晶」が手に入るようになりました。実装前に被っていた分をお届けしました。キャラ画面の「凸」で使えます（1凸と完凸は特に強力）。</p>
      <div class="row center"><button class="btn primary" data-close>OK</button></div>`);
  }
}

// ---------- ステージ ----------
function stageUnlocked(st) {
  if (st.event) return Object.values(S().stages).filter((x) => x.n).length >= 10;
  if (st.idx === 0) return true;
  const prev = STAGES.find((x) => x.idx === st.idx - 1);
  return !!S().stages[prev.id]?.n;
}
const starsOf = (n) => `<span class="stars">${[0, 1, 2].map((i) => `<i class="${n > i ? 'on' : ''}">★</i>`).join('')}</span>`;
// 開いているエリア（null なら「次に挑むステージ」のエリア）
let openArea = null;
const nextStage = () => STAGES.find((st) => !S().stages[st.id]?.n && stageUnlocked(st));
function nextRecHTML() {
  const nx = nextStage();
  if (!nx) return '';
  const need = stagePower(nx, false), have = partyPower();
  return `<small class="rec ${powerJudge(have, need)}">次 ${esc(nx.num || '')}「${esc(nx.name)}」推奨 ${fmt(need)}</small>`;
}
function stages() {
  const s = S();
  const have = partyPower();
  const nx = nextStage();
  const open = openArea ?? nx?.chapterKey ?? CHAPTERS[0].key;
  let lastWorld = 0;
  page(pageTitle('stages', 'ステージ選択', '全界のエリアを巡り、各地の主を倒そう') + `<div class="party-total glass sm"><span>編成の総戦力</span><b>${fmt(have)}</b><button class="btn sm" data-go="party">編成</button></div>` + CHAPTERS.map((ch) => {
    const col = ch.event ? '#ff5a9a' : ch.color;
    const done = ch.stages.filter((st) => s.stages[st.id]?.n).length;
    const unlocked = ch.stages.some((st) => stageUnlocked(st));
    const isOpen = ch.key === open;
    const w = ch.stages[0].world || 1;
    let sep = '';
    if (!ch.event && w !== lastWorld) { lastWorld = w; sep = `<div class="world-sep"><span>${WORLDS[w]}</span>${w === 2 ? '<small>敵はLv上限に達し、エリアを進むごとに能力が底上げされる</small>' : ''}</div>`; }
    if (ch.event && lastWorld !== -1) { lastWorld = -1; sep = '<div class="world-sep ev"><span>イベント</span></div>'; }
    const rec = stagePower(ch.stages[ch.stages.length - 1], false);
    return `${sep}<section class="chapter ${isOpen ? 'open' : ''} ${unlocked ? '' : 'locked'} ${done === ch.stages.length ? 'done' : ''}" style="${scenery(ch.key)};--cc:${col}">
      <div class="ch-head clickable" data-area="${ch.key}"><div class="ch-season">${ch.event ? 'EVENT' : `AREA ${ch.no}`}</div><h2>${esc(ch.name)}</h2>
        <div class="ch-meta">${unlocked ? `主の推奨戦力 <b class="${powerJudge(have, rec)}">${fmt(rec)}</b>` : '<span class="lock" role="img" aria-label="未解放"></span> 未解放'}</div>
        <div class="ch-prog">${done}/${ch.stages.length}</div><i class="ch-arrow" aria-hidden="true"></i></div>
      ${isOpen ? `<div class="stage-list">${ch.stages.map((st) => {
        const r = s.stages[st.id] || {};
        const un = stageUnlocked(st);
        const boss = CHARS[st.boss];
        const need = stagePower(st, false);
        return `<div class="stage ${un ? '' : 'locked'} ${r.n ? 'cleared' : ''}">
          <div class="st-boss">${portraitHTML(boss, 'mini')}${st.isVS ? '<span class="vs">VS</span>' : ''}</div>
          <div class="st-info"><div class="st-name">${st.num ? `<small>${st.num}</small> ` : ''}${esc(st.name)}</div>
            <div class="st-sub">推奨戦力 <b class="${powerJudge(have, need)}">${fmt(need)}</b> ・ 敵Lv${st.lv}${st.boost ? `<span class="boost">+${Math.round(st.boost * 100)}%</span>` : ''} ・ BOSS ${esc(boss.name)} ${typeChips(boss.types)}</div>
            <div class="st-stars"><span>NORMAL ${starsOf(r.n || 0)}</span><span class="hd">HARD ${starsOf(r.h || 0)}</span></div></div>
          <div class="st-btns">${un ? `<button class="btn primary sm" data-stage="${st.id}">挑戦</button>
            ${r.n ? `<button class="btn danger sm" data-stage="${st.id}" data-hard="1">HARD</button>` : ''}` : '<span class="lock" role="img" aria-label="未解放"></span>'}</div>
        </div>`;
      }).join('')}</div>` : ''}</section>`;
  }).join(''));
  app.querySelectorAll('[data-stage]').forEach((b) => (b.onclick = () => preBattle(STAGES.find((x) => x.id === b.dataset.stage), !!b.dataset.hard)));
  app.querySelectorAll('[data-area]').forEach((h) => (h.onclick = () => {
    const k = h.dataset.area;
    openArea = open === k ? '' : k;
    const y = h.getBoundingClientRect().top;
    stages();
    // 開いたエリアの見出しが画面上の同じ位置に来るようにする
    const nh = app.querySelector(`[data-area="${k}"]`);
    if (nh) window.scrollBy(0, nh.getBoundingClientRect().top - y);
  }));
}

function preBattle(st, hard) {
  const s = S();
  const w = stageWaves(st, hard);
  const rw = stageRewards(st, hard);
  const boss = CHARS[st.boss];
  const m = modal(`<div style="${scenery(st.chapterKey)}" class="pb-head ${hard ? 'hard' : ''}"><div class="pb-boss">${portraitHTML(boss, 'big')}</div>
      <div><div class="pb-tag">${hard ? 'HARD' : 'NORMAL'}</div><h2>${esc(st.name)}</h2>
      <div>敵Lv ${w.lv} 前後${w.boost ? `（能力+${Math.round(w.boost * 100)}%）` : ''} ・ 3WAVE</div><div>BOSS <b>${esc(boss.name)}</b> ${typeChips(boss.types)}</div></div></div>
    <div class="pb-power ${powerJudge(partyPower(), stagePower(st, hard))}"><div><small>総戦力</small><b>${fmt(partyPower())}</b></div><div class="vs-mark">VS</div><div><small>推奨戦力</small><b>${fmt(stagePower(st, hard))}</b></div>
      <p>${{ ok: '戦力は十分です', near: '少し戦力が足りません。立ち回りでカバーしよう', low: '戦力が大きく足りません。育成・カード編成をしてから挑もう' }[powerJudge(partyPower(), stagePower(st, hard))]}</p></div>
    <h3>出撃メンバー</h3>
    <div class="party-confirm">${s.party.map((id, i) => {
      const sp = buildSpec(s, id);
      return `<div class="pc">${portraitHTML(CHARS[id], 'mini')}<div class="pc-i"><b>${esc(CHARS[id].name)}</b> <small>${i === 0 ? '操作' : 'AI'}</small><br>Lv${s.chars[id].lv} ・ 戦力${fmt(specPower(sp))} ${typeChips(CHARS[id].types)}<br>${sp.branch ? `<span class="brtag">${kindIcon('branch')}分岐→${(sp.branch.path || [sp.branch]).map((p) => esc(p.form.ch.name)).join('→')}</span>` : '<span class="muted small">分岐カード未装備</span>'}</div></div>`;
    }).join('')}</div>
    <div class="rewards"><span class="muted small">報酬</span>${rewardHTML({ coin: rw.coin, s: rw.s, m: rw.m, l: rw.l, ink: rw.ink })}<span class="cost">${ico('exp')}${fmt(rw.exp)}</span></div>
    <div class="rewards"><span class="muted small">初回</span>${rewardHTML({ gems: rw.firstGems })}${hard && st.isVS ? `<span class="cost">${kindIcon('branch')}分岐カード確定</span>` : ''}</div>
    <div class="row end"><button class="btn" data-go="party">編成を変える</button><button class="btn big primary shine" id="goBattle">${navIcon('sortie')}出撃！</button></div>`, 'prebattle');
  m.querySelector('[data-go]').addEventListener('click', closeModal);
  m.querySelector('#goBattle').onclick = () => { closeModal(); startBattle(st, hard); };
}

function startBattle(st, hard) {
  const s = S();
  current = 'battle';
  BGM.play('battle', 0.6);
  app.innerHTML = '<div class="battle-wrap" id="battleWrap"></div>';
  const wrap = document.getElementById('battleWrap');
  const party = s.party.map((id) => buildSpec(s, id));
  try {
    battle = new Battle(wrap, {
      party, stage: st, waves: stageWaves(st, hard), settings: s.settings,
      onEnd: (r) => {
        battle?.destroy(); battle = null;
        SV.count('kills', r.kills); SV.count('branch', r.branch); SV.count('ult', r.ult);
        const before = Object.fromEntries(s.party.map((id) => [id, { lv: s.chars[id].lv, exp: s.chars[id].exp }]));
        const out = SV.applyBattleResult(st, hard, r);
        result(st, hard, r, out, before);
      },
    });
  } catch (e) {
    console.error(e);
    toast('3D表示の初期化に失敗しました（WebGL非対応の可能性）');
    go('stages');
  }
}

function result(st, hard, r, out, before, coopIds) {
  current = 'result';
  const s = S();
  const ids = coopIds || s.party;
  SFX.play(r.win ? 'win' : 'lose');
  setTimeout(() => { if (current === 'result') BGM.play(r.win ? 'victory' : 'home'); }, r.win ? 1200 : 1800);
  const lead = CHARS[ids[0]];
  app.innerHTML = `<div class="bg-fx"></div><div class="result ${r.win ? 'win' : 'lose'}">
    <div class="res-pt">${portraitHTML(lead, 'hero')}</div>
    <div class="res-body">
    <h1 data-t="${r.win ? 'STAGE CLEAR' : 'DEFEAT'}">${r.win ? 'STAGE CLEAR' : 'DEFEAT'}</h1>
    ${r.win ? `<div class="big-stars">${[0, 1, 2].map((i) => `<i class="${r.stars > i ? 'on' : ''}" style="--d:${0.3 + i * 0.25}s">★</i>`).join('')}</div>
      <div class="star-cond"><span class="${r.stars >= 1 ? 'ok' : ''}">クリア</span><span class="${out && r.stars >= 2 ? 'ok' : ''}">誰も倒れない</span><span class="${r.stars >= 3 ? 'ok' : ''}">2分30秒以内</span></div>` : (r.timeup ? `<p>時間切れ！（制限時間 ${Math.floor(BAL.TIME_LIMIT / 60)}分）火力を上げて、素早く倒そう</p>` : '<p>キャラを育成・カードを編成して再挑戦しよう！</p>')}
    <div class="res-stats"><span>TIME <b>${Math.floor(r.time / 60)}:${String(Math.floor(r.time % 60)).padStart(2, '0')}</b></span><span>撃破 <b>${r.kills}</b></span><span>分岐 <b>${r.branch}</b></span><span>必殺 <b>${r.ult}</b></span><span>最大 <b>${r.combo || 0}</b> HIT</span></div>
    ${r.win ? `<div class="res-chars">${ids.map((id, i) => {
      const cs = s.chars[id], b = before[id];
      const pct = Math.min(100, (cs.exp / expToNext(cs.lv)) * 100);
      return `<div class="rc" style="--d:${0.2 + i * 0.15}s">${portraitHTML(CHARS[id], 'mini')}<div class="rc-i"><div>${esc(CHARS[id].name)}</div>
        <div>Lv${b.lv}${cs.lv > b.lv ? ` → <b class="up">Lv${cs.lv} LEVEL UP!</b>` : ''}</div><div class="expbar"><i style="--w:${pct}%"></i></div></div></div>`;
    }).join('')}</div>
      <div class="rewards center">${rewardHTML({ coin: out.mats.coin, s: out.mats.s, m: out.mats.m, l: out.mats.l, crystal: out.mats.crystal, ink: out.mats.ink, wish: out.wish })}${out.first ? `<span class="cost first">${ico('gem')}${out.mats.firstGems} 初回</span>` : ''}</div>
      ${out.newChar ? `<div class="newchar">${portraitHTML(CHARS[out.newChar], 'mini')}<b>${esc(CHARS[out.newChar].name)}</b> が仲間になった！</div>` : ''}
      ${out.drops.length ? `<div class="card-row">${out.drops.map((c) => cardTile(c)).join('')}</div>` : ''}` : ''}
    <div class="row center">${coopIds ? `<button class="btn primary" data-go="coop">${navIcon('party')}ルームに戻る</button>` : `<button class="btn" data-go="home">ホーム</button>
      <button class="btn" id="retry">もう一度</button><button class="btn primary" data-go="stages">ステージ選択</button>`}</div></div></div>`;
  if (r.win && Object.values(out.ups).some((n) => n > 0)) setTimeout(() => SFX.play('levelup'), 900);
  const rt = document.getElementById('retry');
  if (rt) rt.onclick = () => startBattle(st, hard);
}

// ---------- 編成 ----------
let partySel = 0;
let partyQ = '';
function party() {
  const s = S();
  const q = partyQ.trim();
  const owned = Object.keys(s.chars).filter((id) => !q || CHARS[id].name.includes(q) || CHARS[id].kana?.includes(q))
    .sort((a, b) => s.chars[b].lv - s.chars[a].lv || CHARS[b].rank - CHARS[a].rank);
  page(pageTitle('party', '編成', '1人目を操作／2・3人目はAI（戦闘中Qで切替）') + `
    <div class="party-slots">${[0, 1, 2].map((i) => {
      const id = s.party[i];
      return `<div class="pslot clickable ${partySel === i ? 'sel' : ''}" data-ps="${i}"><div class="ps-no">${i === 0 ? 'LEADER・操作' : `AI ${i}`}</div>
        ${id ? `${portraitHTML(CHARS[id], 'mid')}<div class="ps-name">${esc(CHARS[id].name)}</div><div class="muted small">Lv${s.chars[id].lv} ${typeChips(CHARS[id].types)}</div><div class="ps-pw">${powerBadge(powerOf(id))}</div>` : '<div class="empty">＋</div>'}</div>`;
    }).join('')}</div>
    <div class="party-total glass"><span>編成の総戦力</span><b>${fmt(partyPower())}</b>${nextRecHTML()}</div>
    <div class="filters"><input type="search" id="pq" placeholder="名前で検索" value="${esc(partyQ)}"></div>
    <div class="char-grid">${owned.map((id) => charCell(id, s.party.includes(id) ? 'inparty' : '', `data-pc="${id}"`)).join('')}</div>`);
  app.querySelectorAll('[data-ps]').forEach((el) => (el.onclick = () => { partySel = Number(el.dataset.ps); party(); }));
  const pq = document.getElementById('pq');
  pq.oninput = () => { partyQ = pq.value; const pos = pq.selectionStart; party(); const n = document.getElementById('pq'); n.focus(); n.setSelectionRange(pos, pos); };
  app.querySelectorAll('[data-pc]').forEach((el) => (el.onclick = () => {
    const id = el.dataset.pc;
    const p = s.party;
    const at = p.indexOf(id);
    if (at >= 0) { [p[at], p[partySel]] = [p[partySel], p[at]]; } else p[partySel] = id;
    s.party = p.filter(Boolean);
    SV.save();
    partySel = Math.min(2, partySel + 1);
    party();
  }));
}
function charCell(id, cls, attrs) {
  const c = CHARS[id], cs = S().chars[id];
  return `<div class="cg clickable ${cls} t${tierOf(id)}" ${attrs} style="--tc:${typeColor(c.types[0])}">${portraitHTML(c, 'mid')}
    <div class="cg-n">${esc(c.name)}</div><div class="cg-lv">${cs ? `Lv${cs.lv}` : '未所持'} ${tierStars(id)}</div>${cs ? `<div class="cg-pw">${fmt(powerOf(id))}</div>` : ''}
    <div class="cg-types">${c.types.map((t) => `<i style="background:${typeColor(t)}" title="${esc(t)}"></i>`).join('')}</div>
    ${FAMILY[id] ? `<span class="brmark" title="世界線分岐あり">${kindIcon('branch')}</span>` : ''}${cs?.dup ? `<span class="dupmark ${cs.dup >= DUP_MAX ? 'max' : ''}">${dupLabel(cs.dup)}</span>` : ''}</div>`;
}
const dupLabel = (n) => (n >= DUP_MAX ? '完凸' : `${n}凸`);

// ---------- キャラ ----------
const CF = { own: 'owned', q: '', type: '', tier: '', sort: 'no', branch: false, limit: 120 };
function chars() {
  const s = S();
  const q = CF.q.trim();
  let list = PLAYABLE.filter((id) => {
    const c = CHARS[id];
    if (CF.own === 'owned' && !s.chars[id]) return false;
    if (q && !c.name.includes(q) && !(c.kana || '').includes(q) && !c.id.includes(q)) return false;
    if (CF.type && !c.types.includes(CF.type)) return false;
    if (CF.tier && tierOf(id) !== Number(CF.tier)) return false;
    if (CF.branch && !FAMILY[id]) return false;
    return true;
  });
  const pw = {};
  const sorters = {
    no: (a, b) => (CHARS[a].no ?? 1e9) - (CHARS[b].no ?? 1e9) || a.localeCompare(b),
    rank: (a, b) => CHARS[b].rank - CHARS[a].rank,
    lv: (a, b) => (s.chars[b]?.lv || 0) - (s.chars[a]?.lv || 0),
    power: (a, b) => (pw[b] ??= powerOf(b)) - (pw[a] ??= powerOf(a)),
    total: (a, b) => STAT_KEYS.reduce((t, k) => t + CHARS[b][k] - CHARS[a][k], 0),
  };
  list.sort(sorters[CF.sort]);
  const total = list.length;
  list = list.slice(0, CF.limit);
  const usedTypes = TYPES.filter((t) => PLAYABLE.some((id) => CHARS[id].types.includes(t)));
  page(pageTitle('chars', 'キャラクター', `所持 ${Object.keys(s.chars).length} / ${PLAYABLE.length}`) + `
    <div class="tabs"><button class="${CF.own === 'owned' ? 'on' : ''}" data-cf="owned">所持キャラ</button><button class="${CF.own === 'all' ? 'on' : ''}" data-cf="all">全キャラ図鑑</button><button data-go="party">${navIcon('party')}編成</button></div>
    <div class="filters">
      <input type="search" id="cq" placeholder="名前・番号で検索" value="${esc(CF.q)}">
      <select id="ct"><option value="">全タイプ</option>${usedTypes.map((t) => `<option ${CF.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <select id="cr"><option value="">全レア</option>${[3, 2, 1].map((t) => `<option value="${t}" ${CF.tier == t ? 'selected' : ''}>${'★'.repeat(t)}</option>`).join('')}</select>
      <select id="cs">${[['no', '番号順'], ['power', '戦力順'], ['rank', 'ランク順'], ['lv', 'Lv順'], ['total', '合計種族値順']].map(([k, n]) => `<option value="${k}" ${CF.sort === k ? 'selected' : ''}>${n}</option>`).join('')}</select>
      <label class="chk"><input type="checkbox" id="cb" ${CF.branch ? 'checked' : ''}>分岐ありのみ</label>
    </div>
    <p class="muted small">${total}体${total > list.length ? `（${list.length}体まで表示）` : ''}</p>
    <div class="char-grid">${list.map((id) => charCell(id, s.chars[id] ? '' : 'unowned', `data-ch="${id}"`)).join('')}</div>
    ${total > list.length ? '<div class="center"><button class="btn" id="more">もっと見る</button></div>' : ''}`);
  app.querySelectorAll('[data-cf]').forEach((b) => (b.onclick = () => { CF.own = b.dataset.cf; CF.limit = 120; chars(); }));
  app.querySelectorAll('[data-ch]').forEach((b) => (b.onclick = () => go('charDetail', b.dataset.ch)));
  const cq = document.getElementById('cq');
  cq.oninput = () => { CF.q = cq.value; CF.limit = 120; const pos = cq.selectionStart; chars(); const n = document.getElementById('cq'); n.focus(); n.setSelectionRange(pos, pos); };
  document.getElementById('ct').onchange = (e) => { CF.type = e.target.value; chars(); };
  document.getElementById('cr').onchange = (e) => { CF.tier = e.target.value; chars(); };
  document.getElementById('cs').onchange = (e) => { CF.sort = e.target.value; chars(); };
  document.getElementById('cb').onchange = (e) => { CF.branch = e.target.checked; chars(); };
  const more = document.getElementById('more');
  if (more) more.onclick = () => { CF.limit += 120; const y = scrollY; chars(); scrollTo(0, y); };
}

function radar(c) {
  const keys = ['H', 'A', 'B', 'S', 'D', 'C'];
  const max = Math.max(150, ...keys.map((k) => c[k]));
  const pt = (i, r) => { const a = -Math.PI / 2 + (i / 6) * Math.PI * 2; return [100 + Math.cos(a) * r, 100 + Math.sin(a) * r]; };
  const poly = (r) => keys.map((_, i) => pt(i, r).join(',')).join(' ');
  const data = keys.map((k, i) => pt(i, 12 + (c[k] / max) * 68).join(',')).join(' ');
  const col = typeColor(c.types[0]);
  return `<svg class="radar" viewBox="0 0 200 200">
    ${[0.25, 0.5, 0.75, 1].map((f) => `<polygon points="${poly(80 * f)}" fill="none" stroke="#ffffff22"/>`).join('')}
    ${keys.map((_, i) => `<line x1="100" y1="100" x2="${pt(i, 80)[0]}" y2="${pt(i, 80)[1]}" stroke="#ffffff22"/>`).join('')}
    <polygon points="${data}" fill="${col}55" stroke="${col}" stroke-width="2.5" stroke-linejoin="round"/>
    ${keys.map((k, i) => { const [x, y] = pt(i, 94); return `<text x="${x}" y="${y + 4}" text-anchor="middle" font-size="11" fill="#cfd6ff">${STAT_NAMES[k]}</text>`; }).join('')}
  </svg>`;
}

let detailTab = 'status';
function charDetail(id) {
  const s = S();
  const c = CHARS[id];
  const cs = s.chars[id];
  const owned = !!cs;
  const L = owned ? cs.lv : 50;
  const be = owned ? boardEffects(c, cs.board) : boardEffects(c, 0);
  const spec = owned ? buildSpec(s, id) : null;
  const real = owned ? spec.base.stats : calcStats(c, L);
  const fam = FAMILY[id] || [];
  const tabs = owned ? ['status', 'equip', 'board'] : ['status'];
  if (!owned) detailTab = 'status';
  const tabName = { status: 'ステータス', equip: 'カード装備', board: '軌跡ボード' };
  const [c1, c2] = charColors(c);
  let body = '';
  if (detailTab === 'status') {
    const maxStat = Math.max(...STAT_KEYS.map((k) => c[k]), 150);
    body = `<div class="stat-wrap glass">${radar(c)}<div class="stat-table">${STAT_KEYS.map((k) => `<div class="sr"><span class="sn">${statIcon(k)}${STAT_NAMES[k]}</span><span class="bar"><i style="width:${(c[k] / maxStat) * 100}%"></i></span><b>${c[k]}</b><span class="rv">${fmt(k === 'H' ? (spec ? spec.base.maxHp : real.H) : real[k])}</span></div>`).join('')}
      <div class="muted small">左：種族値（シート）合計${STAT_KEYS.reduce((t, k) => t + c[k], 0)}／右：Lv${L}の実数値${owned ? '（ボード・カード込み）' : ''}${c.estimated ? '<br>※能力値が空欄のため元キャラから推定' : ''}</div></div></div>
      ${dupHTML(s, c, cs)}
      <h3>特性</h3>
      ${c.abilities.map((a, i) => `<div class="ab ${owned && (i === 0 || be.ability2) ? '' : 'lock'}"><b>「${esc(a.name)}」</b> ${i === 1 ? '<small class="muted">ボード段階2で解放</small>' : ''}<div>${esc(a.text)}</div><div class="eff">⚔ ${effText(parseAbility(a))}</div></div>`).join('') || '<p class="muted">なし</p>'}
      ${c.dream ? `<div class="ab dream ${be.dream ? '' : 'lock'}"><b>夢特性「${esc(c.dream.name)}」</b> <small class="muted">ボード「極」で解放</small><div>${esc(c.dream.text)}</div><div class="eff">⚔ ${effText(parseAbility(c.dream))}</div></div>` : ''}
      <h3>技</h3>
      <div class="ab mv">${moveArt(innateMove(c).cat || '特殊', innateMove(c).type || c.types[0])}<div><b>固有技：${esc(innateMove(c).name)}</b><div class="small muted">Kキー／常に使用可能</div></div></div>
      <div class="ab mv">${moveArt(defaultUltMove(c).cat || '特殊', defaultUltMove(c).type || c.types[0])}<div><b>必殺技：${esc(defaultUltMove(c).name)}</b><div class="small muted">Uキー／必殺技カード未装備時</div></div></div>
      <h3>世界線分岐</h3>
      ${fam.length ? `<div class="fam">${fam.map((t) => {
        const has = Object.values(s.cards).some((x) => x.cid === 'br:' + t || x.cid === 'bx:' + t);
        const via = branchPath(t).slice(0, -1).map((x) => CHARS[x].name);
        return `<div class="fm ${has ? 'has' : ''}">${portraitHTML(CHARS[t], 'mini')}<div><b>${esc(CHARS[t].name)}</b> <span class="stg">第${CHARS[t].branchStage || 1}段階</span><br><small>${typeChips(CHARS[t].types)} ${has ? '<span class="ok">カード所持</span>' : '未所持'}</small>${via.length ? `<br><small class="muted">経由：${via.map(esc).join(' → ')}</small>` : ''}</div></div>`;
      }).join('')}</div><p class="muted small">対応する「世界線分岐カード」を装備すると、戦闘中にBキーで一時的に変身します。2段階目以降のカードは、1段階目から変身し、進化ゲージがたまるたびにBキーで次の段階へ進みます。</p>` : '<p class="muted">このキャラには分岐先がありません。</p>'}
      <h3>プロフィール</h3>
      <div class="profile glass small"><span>読み<b>${esc(c.kana || '-')}</b></span><span>誕生日<b>${esc(c.birthday || '?')}</b></span><span>族<b>${esc(c.tribe || '-')}</b></span><span>勢力<b>${esc(c.faction || '-')}</b></span><span>世界線<b>${esc(c.world || '-')}</b></span><span>漢字<b>${esc(c.kanji || '-')}</b></span></div>`;
  } else if (detailTab === 'equip') {
    const slotDef = [['s1', '技1', 'skill', true, 'L'], ['s2', '技2', 'skill', be.slot2, 'I'], ['ult', '必殺技', 'ult', true, 'U'], ['e1', '効果1', 'effect', true, ''], ['e2', '効果2', 'effect', be.eslot2, ''], ['br', '世界線分岐', 'branch', true, 'B']];
    body = `<p class="muted small">固有技（K）は常に使えます。カードをタップして付け替え。</p><div class="slots">${slotDef.map(([k, n, kind, open, key]) => {
      const uid = cs.slots[k];
      const inst = uid != null ? s.cards[uid] : null;
      return `<div class="slot k-${kind} ${open ? 'clickable' : 'locked'}" data-slot="${k}" data-kind="${kind}"><div class="slot-n">${kindIcon(kind)}${n}${key ? `<kbd>${key}</kbd>` : ''}</div>
        ${!open ? '<div class="slot-empty">🔒<br><small>ボードで解放</small></div>' : inst ? cardTile(inst.cid, inst) : '<div class="slot-empty">＋<br><small>装備する</small></div>'}</div>`;
    }).join('')}</div>
    ${spec.branch ? `<div class="ab branch-info">${portraitHTML(spec.branch.form.ch, 'mini')}<div><b>世界線分岐：${esc(spec.branch.form.ch.name)}</b> ${typeChips(spec.branch.form.types)}${spec.branch.path?.length > 1 ? `<div class="small">段階進化：${[c.name, ...spec.branch.path.map((p) => p.form.ch.name)].map(esc).join(' → ')}</div>` : ''}<div class="small">持続${spec.branch.duration.toFixed(1)}秒 ・ CT${spec.branch.cooldown.toFixed(0)}秒 ・ 分岐後HP${fmt(spec.branch.form.maxHp)} ・ 固有技「${esc(spec.branch.form.innate.name)}」${spec.branch.ex ? ' ・ <b class="ex">EX</b>' : ''}</div></div></div>` : ''}`;
  } else if (detailTab === 'board') {
    const nodes = boardFor(c);
    const next = nodes[cs.board];
    body = `<div class="lvline">Lv <b>${cs.lv}</b> / 上限 ${be.cap}<div class="expbar"><i style="--w:${Math.min(100, (cs.exp / expToNext(cs.lv)) * 100)}%"></i></div><small>EXP ${fmt(cs.exp)}/${fmt(expToNext(cs.lv))}</small></div>
      <div class="board glass">${[1, 2, 3, 4, 5].map((t) => `<div class="btier ${cs.board >= nodes.findIndex((n) => n.tier === t) ? 'reached' : ''}"><div class="tier-n">${t === 5 ? '極' : `段階${t}`}</div><div class="nodes">${nodes.map((n, i) => n.tier !== t ? '' :
        `<div class="node ${i < cs.board ? 'done' : i === cs.board ? 'next' : ''} k-${n.kind}" title="${esc(nodeLabel(n))}"><span>${nodeIcon(n)}</span></div>`).join('')}</div></div>`).join('')}</div>
      ${next ? `<div class="next-node glass"><div class="nn-h"><span class="node next k-${next.kind}"><span>${nodeIcon(next)}</span></span><b>${esc(nodeLabel(next))}</b></div>
        <div class="costs">${costHTML(next.cost)}${next.needLv > 1 ? `<span class="cost ${cs.lv >= next.needLv ? '' : 'short'}">Lv${next.needLv}以上</span>` : ''}</div>
        <button class="btn primary shine" id="unlockBtn" ${SV.canPay(next.cost) && cs.lv >= next.needLv ? '' : 'disabled'}>解放する</button></div>` : '<p class="hl center">全マス解放済み！ 極オーラが発動中。</p>'}`;
  }
  page(`<button class="btn sm ghost" data-go="chars">← 一覧</button>
    <section class="cd-head" style="${scenery(homeArea(c))};--c1:${c1};--c2:${c2};--tc:${typeColor(c.types[0])}"><div class="cd-pt"><div class="cd-ring">${magicCircle(typeColor(c.types[0]))}</div>${portraitHTML(c, 'big')}</div>
      <div class="cd-info"><div class="cd-no">No.${esc(c.id)} ${tierStars(id)}</div><h2>${esc(c.name)}</h2><div>${typeChips(c.types)} ${rankBadge(c.rank)}</div>
      ${owned ? `<div class="cd-pw">${powerBadge(powerOf(id), 'big')}</div><div class="cd-lv">Lv <b>${cs.lv}</b> ・ ボード ${cs.board}/${boardFor(c).length}${cs.dup ? ` ・ <span class="dupb ${cs.dup >= DUP_MAX ? 'max' : ''}">${dupLabel(cs.dup)}</span>` : ''}</div>` : '<div class="muted">未所持（ガチャ・ステージ初回クリア・交換所で入手）</div>'}</div></section>
    <div class="tabs">${tabs.map((t) => `<button class="${detailTab === t ? 'on' : ''}" data-dt="${t}">${tabName[t]}</button>`).join('')}</div>
    <section class="cd-body">${body}</section>`);
  app.querySelectorAll('[data-dt]').forEach((b) => (b.onclick = () => { detailTab = b.dataset.dt; charDetail(id); }));
  const db = document.getElementById('dupBtn');
  if (db) db.onclick = () => {
    const r = SV.dupUp(id);
    if (r.err) { toast(r.err); return; }
    const st = DUP_STEPS[r.n - 1];
    SFX.play(st.big ? 'rare' : 'unlock');
    toast(`${dupLabel(r.n)}！${st.big ? `「${st.name}」` : ''} ${st.text}`);
    charDetail(id);
  };
  const ub = document.getElementById('unlockBtn');
  if (ub) ub.onclick = () => { const r = SV.unlockNode(id); if (r.err) toast(r.err); else { SFX.play('unlock'); toast(`解放：${nodeLabel(r.node)}`); } charDetail(id); };
  app.querySelectorAll('.slot[data-slot]').forEach((el) => {
    if (el.classList.contains('locked')) return;
    el.onclick = () => pickCard(id, el.dataset.slot, el.dataset.kind);
  });
}
function dupHTML(s, c, cs) {
  const n = cs ? cs.dup || 0 : 0, memo = cs ? cs.memo || 0 : 0;
  const next = cs && n < DUP_MAX ? dupCost(n + 1) : null;
  const hasMat = memo > 0 || s.mats.wish > 0;
  return `<h3>凸 <small class="muted">キャラが被ると手に入る「想い結晶」で強化</small></h3>
    <div class="dupbox glass ${n >= DUP_MAX ? 'max' : ''}">
      <div class="dup-head"><div class="dup-pips">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? 'on' : ''} ${i === 1 || i === 5 ? 'big' : ''}"></i>`).join('')}</div>
        <b class="dup-n">${n ? dupLabel(n) : '未凸'}</b>
        ${cs ? `<span class="dup-have"><span title="${esc(c.name)}の想い結晶（このキャラ専用）">${ico('memo')}専用 <b>${memo}</b></span><span title="虹の想い結晶（どのキャラにも使える）">${ico('wish')}虹 <b>${s.mats.wish}</b></span></span>` : ''}</div>
      <div class="dup-steps">${DUP_STEPS.map((st) => `<div class="dstep ${st.n <= n ? 'got' : ''} ${st.big ? 'big' : ''}"><span class="dn">${dupLabel(st.n)}</span><div><b>${esc(st.name)}</b><small>${esc(st.text)}</small></div></div>`).join('')}</div>
      ${next ? `<div class="dup-act"><span class="costs">${costHTML(next)}<span class="cost ${hasMat ? '' : 'short'}">${ico(memo > 0 ? 'memo' : 'wish')}×1</span></span>
        <button class="btn primary shine" id="dupBtn" ${hasMat && s.coins >= next.coin ? '' : 'disabled'}>${n + 1 >= DUP_MAX ? '完凸する' : `${n + 1}凸する`}</button></div>
        <p class="muted small">専用の想い結晶があればそれを、無ければ虹の想い結晶を使います。</p>` : ''}
    </div>`;
}
function nodeIcon(n) {
  const k = { H: 'H', atk: 'A', def: 'B', S: 'S' }[n.kind];
  if (k) return statIcon(k);
  return { cap: '⇧', slot2: '技', ability2: '特', eslot2: '効', ult: '必', dream: '極' }[n.kind] || '・';
}
function effText(list) {
  const pct = (v) => Math.round(v * 100);
  const F = {
    lowHpDmg: (p) => `HP50%以下で与ダメ×${p.v.toFixed(2)}`, lowHpEvade: (p) => `HP50%以下で回避+${pct(p.v)}%`, highHpDmg: (p) => `HP50%以上で与ダメ×${p.v.toFixed(2)}`,
    untilHit: (p) => `${p.hits}回被弾するまで${p.stat === 'S' ? '素早さ' : '与ダメ'}×${p.v.toFixed(1)}`, dmgCut: (p) => `被ダメ-${pct(p.v)}%${p.cond ? '（HP満タン時）' : ''}`,
    statUp: (p) => `${STAT_NAMES[p.stat]}+${pct(p.v)}%`, evade: (p) => `回避+${pct(p.v)}%`, onHit: (p) => `攻撃時${pct(p.chance)}%で状態異常`,
    startEnemyStatus: () => '開始時に敵へ状態異常', trainHit: () => '4回攻撃ごとに周囲へ固定ダメージ', typeBoost: (p) => `${p.type || '全'}タイプ与ダメ×${p.v.toFixed(2)}`,
    drain: (p) => `与ダメの${pct(p.v)}%回復`, crit: (p) => `会心率+${pct(p.v)}%`, summon: () => 'HP50%以下で同族を召喚', startShield: () => '開始時シールド', allStat: (p) => `全能力+${pct(p.v)}%`,
  };
  return list.map((p) => (F[p.k] ? F[p.k](p) : '')).join('／');
}

function pickCard(charId, slot, kind) {
  const s = S();
  const list = Object.entries(s.cards).filter(([, i]) => CARDS[i.cid].kind === kind && canEquip(CARDS[i.cid], charId))
    .sort(([, a], [, b]) => RARITIES.indexOf(CARDS[b.cid].rarity) - RARITIES.indexOf(CARDS[a.cid].rarity) || b.lv - a.lv);
  const m = modal(`<h2>${kindIcon(kind)} ${CARD_KIND_NAME[kind]}カードを選ぶ</h2>
    ${kind === 'branch' ? `<p class="muted small">装備できるのは「${esc(CHARS[charId].name)}」の分岐先カードのみ：${(FAMILY[charId] || []).map((t) => esc(CHARS[t].name)).join('・') || 'なし'}</p>` : ''}
    <div class="row"><button class="btn sm" id="unequip">外す</button></div>
    <div class="pick-list">${list.map(([uid, i]) => {
      const by = SV.equippedBy(Number(uid));
      return `<div class="pick clickable" data-uid="${uid}">${cardTile(i.cid, i)}<div class="pick-d"><b>${esc(CARDS[i.cid].name)}</b><div class="small">${esc(cardDesc(CARDS[i.cid], i))}</div>${by ? `<div class="eqby">装備中：${esc(CHARS[by].name)}</div>` : ''}</div></div>`;
    }).join('') || '<p class="muted">該当するカードがありません。ガチャ・ステージ・ミッションで入手しよう。</p>'}</div>`, 'wide');
  m.querySelector('#unequip').onclick = () => { SV.equip(charId, slot, null); closeModal(); charDetail(charId); };
  m.querySelectorAll('[data-uid]').forEach((el) => (el.onclick = () => { SV.equip(charId, slot, Number(el.dataset.uid)); SFX.play('unlock'); closeModal(); charDetail(charId); }));
}

// ---------- カード ----------
let cardFilter = 'all';
function cards() {
  const s = S();
  const list = Object.entries(s.cards).filter(([, i]) => cardFilter === 'all' || CARDS[i.cid].kind === cardFilter)
    .sort(([, a], [, b]) => RARITIES.indexOf(CARDS[b.cid].rarity) - RARITIES.indexOf(CARDS[a.cid].rarity) || CARDS[a.cid].kind.localeCompare(CARDS[b.cid].kind));
  page(pageTitle('cards', 'カード', `${Object.keys(s.cards).length}枚`) + `
    <div class="tabs">${[['all', 'すべて'], ['skill', '技'], ['ult', '必殺技'], ['effect', '効果'], ['branch', '世界線分岐']].map(([k, n]) => `<button class="${cardFilter === k ? 'on' : ''}" data-kf="${k}">${k !== 'all' ? kindIcon(k) : ''}${n}</button>`).join('')}</div>
    <p class="muted small">${ico('ink')}軌跡インク ${s.mats.ink} ・ ${ico('coin')}${fmt(s.coins)} ／ 同じカードを入手すると自動で限界突破します。</p>
    <div class="card-grid">${list.map(([uid, i]) => `<div data-card="${uid}" class="cwrap clickable">${cardTile(i.cid, i)}${SV.equippedBy(Number(uid)) ? `<div class="eqby">${esc(CHARS[SV.equippedBy(Number(uid))].name)}</div>` : ''}</div>`).join('')}</div>`);
  app.querySelectorAll('[data-kf]').forEach((b) => (b.onclick = () => { cardFilter = b.dataset.kf; cards(); }));
  app.querySelectorAll('[data-card]').forEach((el) => (el.onclick = () => cardModal(Number(el.dataset.card))));
}
function cardModal(uid) {
  const s = S();
  const i = s.cards[uid];
  const c = CARDS[i.cid];
  const cost = cardLvCost(c, i);
  const by = SV.equippedBy(uid);
  const m = modal(`<div class="cm"><div class="cm-card">${cardTile(i.cid, i)}</div><div>
    <div class="cm-kind">${kindIcon(c.kind)}${CARD_KIND_NAME[c.kind]}カード <span class="rar" style="color:${RARITY_COLOR[c.rarity]}">${c.rarity}</span></div>
    <h2>${esc(c.name)}</h2>
    <div class="cm-lv">Lv <b>${i.lv}</b>/${cardMaxLv(i)} ・ 限界突破 ${i.lb}/4</div>
    <p>${esc(cardDesc(c, i))}</p>${by ? `<p class="eqby">装備中：${esc(CHARS[by].name)}</p>` : ''}
    <div class="costs">${costHTML(cost)}</div>
    <button class="btn primary shine" id="lvup" ${i.lv >= cardMaxLv(i) || !SV.canPay(cost) ? 'disabled' : ''}>強化する</button></div></div>`);
  m.querySelector('#lvup').onclick = () => { const r = SV.levelCard(uid); if (r.err) toast(r.err); else SFX.play('levelup'); cardModal(uid); cards(); };
}

// ---------- ガチャ ----------
function gacha() {
  const s = S();
  const fam = SV.pickupFamily();
  const art = {
    char: ['0150', '0777', '0666'].map((id) => CHARS[id]).filter(Boolean),
    card: null,
    limited: FAMILY[fam].slice(0, 3).map((id) => CHARS[id]),
  };
  page(pageTitle('gacha', '召喚', '軌跡石で召喚。🎫ポイントは交換所で使えます') + Object.entries(SV.GACHA).map(([k, g]) => `<section class="gacha g-${k}">
      <div class="g-art">${art[k] ? art[k].map((c) => portraitHTML(c, 'mid')).join('') : ['skill', 'ult', 'branch'].map((kk) => `<div class="g-kind">${kindIcon(kk)}</div>`).join('')}</div>
      <div class="g-body"><div class="g-title">${k === 'limited' ? '<span class="lim">期間限定</span>' : ''}${esc(g.name)}</div>
      ${k === 'limited' ? `<div class="small">PICK UP：<b>${esc(CHARS[fam].name)}</b> 系統（${FAMILY[fam].map((t) => esc(CHARS[t].name)).join('・')}）</div>` : ''}
      <div class="small muted">${esc(g.desc)}</div>
      <div class="row"><button class="btn" data-pull="${k}" data-n="1">1回 ${ico('gem')}${g.cost1}</button><button class="btn primary shine" data-pull="${k}" data-n="10">10連 ${ico('gem')}${g.cost10}</button></div></div>
    </section>`).join('') + `<button class="btn" data-go="shop">${navIcon('shop')}交換所へ（${ico('ticket')}${fmt(s.gpt)}pt）</button>`);
  app.querySelectorAll('[data-pull]').forEach((b) => (b.onclick = () => {
    const r = SV.pull(b.dataset.pull, Number(b.dataset.n));
    if (r.err) { toast(r.err); return; }
    summonAnim(r.res, () => gacha());
  }));
}
const resRarity = (r) => (r.type === 'char' ? ['R', 'R', 'SR', 'SSR'][tierOf(r.id)] : CARDS[r.cid].rarity);
function summonAnim(res, done) {
  const best = res.map(resRarity).sort((a, b) => RARITIES.indexOf(b) - RARITIES.indexOf(a))[0];
  const col = { UR: '#ff4f9a', SSR: '#ffc83d', SR: '#c070ff' }[best] || '#5fc8ff';
  const ov = document.createElement('div');
  ov.className = `summon r-${best}`;
  ov.style.setProperty('--sc', col);
  ov.innerHTML = `<div class="sm-stage"><div class="sm-circle">${magicCircle(col)}</div><div class="sm-beam"></div><div class="sm-flash"></div></div>
    <div class="sm-results"></div><div class="sm-skip">TAP でスキップ</div>`;
  document.body.appendChild(ov);
  SFX.play('summon');
  BGM.setDuck(true);
  let phase = 0;
  const timers = [];
  const showResults = () => {
    if (phase >= 1) return;
    phase = 1;
    timers.forEach(clearTimeout);
    ov.classList.add('reveal');
    const box = ov.querySelector('.sm-results');
    box.innerHTML = `<div class="sm-title"><span>SUMMON RESULT</span><b>召喚結果</b></div><div class="pull-grid n${res.length}">${res.map((r, i) => {
      const rar = resRarity(r);
      const inner = r.type === 'char'
        ? `<div class="pull-char t${tierOf(r.id)}">${portraitHTML(CHARS[r.id], 'mid')}<div class="pc-n">${esc(CHARS[r.id].name)}</div>${tierStars(r.id)}</div>`
        : cardTile(r.cid);
      const tag = r.isNew ? '<b class="new">NEW!</b>' : r.lb ? '<b class="lbup">限界突破</b>' : r.dup ? `<span class="dupget" title="想い結晶+1・${SV.MAT_NAMES.m}×${r.mats.m}・${SV.MAT_NAMES.l}×${r.mats.l}${r.mats.crystal ? `・${SV.MAT_NAMES.crystal}×${r.mats.crystal}` : ''}">${ico('memo')}+1 ${ico('m')}${r.mats.m} ${ico('l')}${r.mats.l}${r.mats.crystal ? ` ${ico('crystal')}${r.mats.crystal}` : ''}</span>` : r.converted ? '🎫+20' : '';
      return `<div class="pull r-${rar}" style="--rc:${RARITY_COLOR[rar]};--d:${i * 0.14}s"><div class="flip"><div class="back">${kindIcon(r.type === 'char' ? 'branch' : 'ult')}</div><div class="front">${inner}<div class="tag">${tag}</div></div></div></div>`;
    }).join('')}</div><button class="btn primary" id="smOk">OK</button>`;
    res.forEach((r, i) => timers.push(setTimeout(() => SFX.play(['SSR', 'UR'].includes(resRarity(r)) ? 'rare' : 'reveal', 0), 300 + i * 140)));
    box.querySelector('#smOk').onclick = (e) => { e.stopPropagation(); ov.remove(); BGM.setDuck(false); done?.(); };
  };
  ov.addEventListener('click', () => { if (phase === 0) showResults(); else ov.querySelectorAll('.pull').forEach((p) => p.style.setProperty('--d', '0s')); });
  timers.push(setTimeout(() => { ov.classList.add('burst'); SFX.play(['SSR', 'UR'].includes(best) ? 'rare' : 'reveal'); }, 1500));
  timers.push(setTimeout(showResults, 2100));
}

// ---------- ミッション ----------
function missions() {
  const list = (daily) => SV.MISSIONS.filter((m) => m.daily === daily).map((m) => {
    const p = Math.min(m.goal, SV.missionProgress(m)), done = SV.missionClaimed(m);
    return `<div class="mission ${done ? 'done' : p >= m.goal ? 'ready' : ''}"><div class="ms-i"><b>${esc(m.label)}</b>
      <div class="prog"><i style="width:${(p / m.goal) * 100}%"></i><span>${p}/${m.goal}</span></div><div class="rewards">${rewardHTML(m.reward)}</div></div>
      <button class="btn sm ${p >= m.goal && !done ? 'primary shine' : ''}" data-mid="${m.id}" ${p >= m.goal && !done ? '' : 'disabled'}>${done ? '受取済' : '受け取る'}</button></div>`;
  }).join('');
  page(pageTitle('missions', 'ミッション') + `<div class="row"><button class="btn primary" id="claimAll">まとめて受け取る</button></div>
    <h3>デイリー <small class="muted">毎日リセット</small></h3>${list(true)}<h3>通常・実績</h3>${list(false)}`);
  app.querySelectorAll('[data-mid]').forEach((b) => (b.onclick = () => {
    const r = SV.claimMission(SV.MISSIONS.find((m) => m.id === b.dataset.mid));
    if (r) { SFX.play('levelup'); toast('獲得：' + rewardHTML(r)); }
    missions();
  }));
  document.getElementById('claimAll').onclick = () => {
    let n = 0;
    for (const m of SV.MISSIONS) if (SV.claimMission(m)) n++;
    if (n) SFX.play('levelup');
    toast(n ? `${n}件受け取りました` : '受け取れるミッションはありません');
    missions();
  };
}

// ---------- 交換所 ----------
function shop() {
  const s = S();
  const items = SV.shopItems();
  page(pageTitle('shop', '交換所', `${ico('ticket')}${fmt(s.gpt)}pt`) + `<p class="muted small">ガチャポイントで交換。ラインナップは毎週の期間限定ピックアップに合わせて変わります。</p>
    <div class="shop">${items.map((it, i) => {
      let inner = '';
      if (it.kind === 'card') inner = cardTile(it.cid);
      else if (it.kind === 'char') inner = `<div class="pull-char t${tierOf(it.id)}">${portraitHTML(CHARS[it.id], 'mid')}<div class="pc-n">${esc(CHARS[it.id].name)}</div>${tierStars(it.id)}</div>`;
      else inner = `<div class="matbox">${itemIcon(it.key)}<span>${SV.MAT_NAMES[it.key]}</span><b>×${it.n}</b></div>`;
      return `<div class="shop-item">${inner}<button class="btn sm ${s.gpt >= it.cost ? 'primary' : ''}" data-buy="${i}" ${s.gpt >= it.cost ? '' : 'disabled'}>${ico('ticket')}${it.cost}</button></div>`;
    }).join('')}</div>`);
  app.querySelectorAll('[data-buy]').forEach((b) => (b.onclick = () => { const r = SV.buyShop(items[Number(b.dataset.buy)]); if (!r.err) SFX.play('unlock'); toast(r.err || '交換しました'); shop(); }));
}

// ---------- 設定 ----------
function dataStatus() {
  const when = DATA.at ? new Date(DATA.at).toLocaleString('ja-JP') : '';
  const src = { live: `スプレッドシートから最新を取得（${when}）`, cache: `前回取得したデータ（${when}）を使用中。シートを読み込めませんでした`, bundled: 'ゲームに同梱の予備データを使用中。シートを読み込めませんでした' }[DATA.source] || '';
  const n = `キャラ ${Object.keys(DATA.chars).length}体（使用可 ${DATA.playable.length}体・分岐後 ${Object.values(DATA.family).reduce((a, f) => a + f.length, 0)}体）`;
  const warn = DATA.warnings?.length ? `<br><span class="muted">シートの注意 ${DATA.warnings.length}件：${DATA.warnings.slice(0, 5).map(esc).join('／')}${DATA.warnings.length > 5 ? ' ほか' : ''}</span>` : '';
  return `${esc(src)}<br>${n}${warn}`;
}
function settings() {
  const s = S();
  const st = s.settings;
  page(pageTitle('settings', '設定・遊び方') + `
    <section class="glass pad"><h3>オプション</h3>
      <label class="opt">BGMの音量<input type="range" id="optBgm" min="0" max="1" step="0.05" value="${st.bgm ?? 0.5}"></label>
      <label class="opt">効果音の音量<input type="range" id="optVol" min="0" max="1" step="0.05" value="${st.volume ?? 0.6}"></label>
      <label class="opt">グラフィック品質<select id="optQ"><option value="high" ${st.quality !== 'low' ? 'selected' : ''}>高（光の演出あり）</option><option value="low" ${st.quality === 'low' ? 'selected' : ''}>低（軽量）</option></select></label>
      <label class="chk"><input type="checkbox" id="optHint" ${st.hints !== false ? 'checked' : ''}> 戦闘中に操作ヒントを表示</label></section>
    <section class="howto glass pad">
      <h3>操作</h3>
      <ul><li><b>PC</b>：移動 WASD/矢印、攻撃 J or 左クリック（長押しで連撃）、固有技 K、技カード L・I、必殺技 U、回避 Space、世界線分岐 B、操作キャラ切替 Q、ポーズ Esc</li>
      <li><b>スマホ</b>：左下をドラッグで移動、右側のボタンで攻撃・技</li>
      <li>敵の赤い範囲が出たら回避！ギリギリで避けると<b>ジャスト回避</b>（スロー＋必殺ゲージ増加）</li></ul>
      <h3>世界線分岐</h3>
      <p>「世界線分岐カード」をキャラに装備すると、戦闘中にそのキャラの亜種キャラへ一時的に変身できます（例：はにょ→超氷獣はにょ）。どのキャラがどれに分岐できるかは、スプレッドシートの「世界線分岐」タブのとおりです。分岐中は分岐先のステータス・タイプ・固有技・特性になり、約20秒で解除、クールタイム後に再使用できます。<br><b>段階進化</b>：2段階目以降のカードは、まず1段階目に変身します。分岐中に時間経過・攻撃・被弾で「進化ゲージ」がたまり、満タンでもう一度Bキー（分岐ボタン）を押すと、タブの順に次の段階へ進化します。進化すると残り時間が延び、周囲にダメージ。深い段階まで進むほど解除後のクールタイムが長くなります。分岐後のキャラは単体では使えず、分岐カードでのみ登場します。</p>
      <h3>育成</h3>
      <p>戦闘でEXP・素材を集め、キャラの「軌跡ボード」のマスを順番に解放。ステータス強化・レベル上限解放・技/効果スロット・特性2・必殺強化、最後に夢特性と極オーラが解放されます。</p>
      <h3>凸</h3>
      <p>持っているキャラが被ると、そのキャラ専用の「想い結晶」が手に入ります。キャラ画面の「凸」で使うと最大5回まで強化（完凸）。<b>1凸「覚醒」</b>は戦闘開始時から必殺技ゲージ50%＋必殺技の威力アップ、<b>完凸「真覚醒」</b>は大幅な能力アップと、1戦闘に1度だけの復活。どのキャラにも使える「虹の想い結晶」は、交換所・ミッション・エリアの主のHARD初回クリアで入手できます。</p>
      <h3>ステータス</h3>
      <p>シートのH・A・B・C・D・S（種族値）からポケモン式で実数値を計算。A≧Cのキャラは近接、C＞Aは遠距離。タイプ相性はシートの相性表どおりです（無効は「ほぼ無効」に緩和）。</p>
    </section>
    <section class="glass pad"><h3>ゲームデータ</h3>
      <p class="small">${dataStatus()}</p>
      <div class="row"><button class="btn sm" id="reloadData">シートから読み込み直す</button></div></section>
    <section class="glass pad"><h3>セーブデータ</h3>
      <p class="muted small">ブラウザに自動保存されます。別の端末へ移す時はエクスポート文字列をコピーしてください。</p>
      <div class="row"><button class="btn" id="exp">エクスポート</button><button class="btn" id="imp">インポート</button><button class="btn danger" id="rst">データ初期化</button></div>
      <textarea id="saveTxt" rows="3" placeholder="ここにセーブ文字列"></textarea></section>
    <p class="muted small center">全界軌跡AT ／ キャラクター・設定：オリジナル</p>`);
  document.getElementById('optVol').oninput = (e) => { st.volume = Number(e.target.value); SFX.setVolume(st.volume); SV.save(); };
  document.getElementById('optVol').onchange = () => SFX.play('click');
  document.getElementById('optBgm').oninput = (e) => { st.bgm = Number(e.target.value); BGM.setVolume(st.bgm); SV.save(); };
  document.getElementById('optQ').onchange = (e) => { st.quality = e.target.value; SV.save(); };
  document.getElementById('reloadData').onclick = () => location.reload();
  document.getElementById('optHint').onchange = (e) => { st.hints = e.target.checked; SV.save(); };
  const ta = document.getElementById('saveTxt');
  document.getElementById('exp').onclick = () => { ta.value = SV.exportSave(); ta.select(); toast('セーブ文字列を出力しました'); };
  document.getElementById('imp').onclick = () => { try { SV.importSave(ta.value); toast('読み込みました'); go('home'); } catch (e) { toast('読み込み失敗：' + esc(e.message)); } };
  document.getElementById('rst').onclick = () => { if (confirm('セーブデータを初期化します。元に戻せません。よろしいですか？')) { SV.reset(); toast('初期化しました'); go('home'); } };
}

// ---------- 協力プレイ ----------
let room = null;
const COOP_NAME = 'zenkai_kiseki_at_coop_name';
const coopName = () => localStorage.getItem(COOP_NAME) || `プレイヤー${Math.floor(Math.random() * 900 + 100)}`;
let coopChar = null;
// 連れて行くキャラの育成状態・装備カードをそのまま渡す（相手側でも同じ戦力のキャラを作れる）
function loadoutOf(id) {
  const s = S(), cs = s.chars[id];
  const cards = {};
  for (const uid of Object.values(cs.slots || {})) if (uid != null && s.cards[uid]) cards[uid] = s.cards[uid];
  return JSON.parse(JSON.stringify({ charId: id, cs, cards }));
}
const specOf = (lo) => buildSpec({ chars: { [lo.charId]: lo.cs }, cards: lo.cards || {} }, lo.charId);
const loPower = (lo) => specPower(specOf(lo));
function myCoopChar() {
  const s = S();
  if (!coopChar || !s.chars[coopChar]) coopChar = s.party[0];
  return coopChar;
}
// ホスト：3人に満たない分は自分の編成からAIで連れて行く
function fillLoadouts(members) {
  const used = new Set(members.map((m) => m.loadout.charId));
  return S().party.filter((id) => !used.has(id)).slice(0, Math.max(0, 3 - members.length)).map(loadoutOf);
}
function coopHandlers() {
  return {
    update: () => { if (current === 'coop') coop(); },
    start: (m) => startCoopBattle(m),
    closed: (reason) => {
      room = null;
      if (battle) { battle.destroy(); battle = null; }
      if (reason) toast(esc(reason));
      if (['coop', 'battle', 'result'].includes(current)) go('coop');
    },
  };
}
async function openRoom(host, code) {
  const name = (document.getElementById('cpName')?.value || coopName()).slice(0, 12);
  localStorage.setItem(COOP_NAME, name);
  const lo = loadoutOf(myCoopChar());
  const r = new Room({ code, host, name, loadout: lo, power: loPower(lo), handlers: coopHandlers() });
  window.__zkRoom = r; // デバッグ用
  room = r;
  coop();
  try {
    await r.open();
    if (host) { const nx = nextStage() || STAGES[0]; r.setStage({ id: nx.id, hard: false }); }
    if (current === 'coop') coop();
  } catch (e) {
    console.error(e);
    room = null;
    toast('接続できませんでした：' + esc(e.message || e));
    if (current === 'coop') coop();
  }
}
// 接続の状態：ホストから見た各ゲスト／ゲストから見たホスト
const LINK_TEXT = { open: 'P2P', connecting: '接続中', relay: '中継' };
function linkBadge(r, m) {
  if (m.pid === r.pid || (!r.isHost && !m.host)) return '';
  const st = r.linkState(m.pid);
  return `<span class="cm-link ${st}" title="${st === 'relay' ? '直接つながらなかったため、Supabase経由で中継しています' : st === 'open' ? '直接つながっています' : ''}">${LINK_TEXT[st]}</span>`;
}
function coopStageOptions(sel) {
  const s = S();
  return CHAPTERS.map((ch) => {
    const list = ch.stages.filter((st) => stageUnlocked(st));
    if (!list.length) return '';
    return `<optgroup label="${esc(ch.name)}">${list.map((st) => `<option value="${st.id}" ${sel === st.id ? 'selected' : ''}>${esc(st.num || '')} ${esc(st.name)}${s.stages[st.id]?.n ? ' ★' : ''}</option>`).join('')}</optgroup>`;
  }).join('');
}
function coop() {
  const s = S();
  const owned = Object.keys(s.chars).sort((a, b) => powerOf(b) - powerOf(a));
  const charSel = (id) => `<select id="cpChar">${owned.map((c) => `<option value="${c}" ${c === id ? 'selected' : ''}>${esc(CHARS[c].name)}（Lv${s.chars[c].lv}・戦力${fmt(powerOf(c))}）</option>`).join('')}</select>`;
  if (!room) {
    const cfg = sbConfig();
    page(pageTitle('party', '協力プレイ', '2〜3人で同じステージに挑む（エリア1〜20）') + (coopReady() ? '' : `
      <section class="glass pad coop-setup"><h3>接続先の設定（Supabase）</h3>
        <p class="small muted">協力プレイは Supabase の Realtime でつながります。Supabase のプロジェクト設定 → API の「Project URL」と「anon public」キーを入れてください（このブラウザに保存されます）。</p>
        <label class="opt">Project URL<input id="sbUrl" placeholder="https://xxxx.supabase.co" value="${esc(cfg.url)}"></label>
        <label class="opt">anon キー<input id="sbKey" placeholder="eyJhbGciOi..." value="${esc(cfg.key)}"></label>
        <div class="row end"><button class="btn primary" id="sbSave">保存</button></div></section>`) + `
      <section class="glass pad coop-lobby ${coopReady() ? '' : 'disabled'}">
        <label class="opt">プレイヤー名<input id="cpName" maxlength="12" value="${esc(coopName())}"></label>
        <label class="opt">連れて行くキャラ${charSel(myCoopChar())}</label>
        <div class="coop-actions">
          <button class="btn big primary shine" id="cpCreate">${navIcon('party')}ルームを作る</button>
          <div class="coop-join"><input id="cpCode" maxlength="5" placeholder="ルームコード" autocomplete="off"><button class="btn big" id="cpJoin">参加</button></div>
        </div>
        <ul class="small muted coop-note"><li>ルームを作るとコードが出ます。友だちに伝えて「参加」してもらいましょう（最大3人）。</li>
        <li>ステージはルームを作った人（ホスト）が、自分が解放済みのステージから選びます。3人に満たない分はホストの編成からAIが参加します。</li>
        <li>報酬は各自が受け取り、経験値は連れて行ったキャラに入ります。まだ解放していないステージをクリアしても、クリア記録は付きません。</li>
        <li>戦闘中はホストと直接（P2P）つながります。回線の都合で直接つながらない場合は自動で中継に切り替わります。</li></ul>
        ${isLocalMode() ? '<p class="small">テストモード：同じブラウザの別タブとつながります</p>' : ''}
      </section>`, 'coop');
    const sv = document.getElementById('sbSave');
    if (sv) sv.onclick = () => { saveSbConfig(document.getElementById('sbUrl').value, document.getElementById('sbKey').value); toast('保存しました'); coop(); };
    document.getElementById('cpChar').onchange = (e) => { coopChar = e.target.value; };
    document.getElementById('cpCreate').onclick = () => { if (coopReady()) openRoom(true, newCode()); else toast('先に接続先を設定してください'); };
    const code = document.getElementById('cpCode');
    code.oninput = () => { code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); };
    document.getElementById('cpJoin').onclick = () => {
      if (!coopReady()) { toast('先に接続先を設定してください'); return; }
      if (code.value.length !== 5) { toast('5文字のルームコードを入れてください'); return; }
      openRoom(false, code.value);
    };
    return;
  }
  const r = room;
  const st = r.stage && STAGES.find((x) => x.id === r.stage.id);
  const fill = r.isHost ? fillLoadouts(r.members) : [];
  const total = r.members.reduce((n, m) => n + (m.power || 0), 0) + fill.reduce((n, lo) => n + loPower(lo), 0);
  const need = st ? stagePower(st, r.stage.hard) : 0;
  const slots = [...r.members.map((m) => ({ m })), ...fill.map((lo) => ({ lo }))];
  while (slots.length < MAX_PLAYERS) slots.push({});
  page(pageTitle('party', '協力プレイ', r.isHost ? 'あなたがホストです' : 'ホストの出撃を待っています') + `
    <section class="coop-code glass"><span>ルームコード</span><b>${esc(r.code)}</b><button class="btn sm" id="cpCopy">コピー</button>${r.tr ? '' : '<small class="muted">接続中…</small>'}</section>
    <div class="coop-members">${slots.map(({ m, lo }) => {
      if (m) { const c = CHARS[m.loadout.charId]; return `<div class="cm-slot ${m.pid === r.pid ? 'me' : ''}">${m.host ? '<span class="cm-host">HOST</span>' : ''}${linkBadge(r, m)}${portraitHTML(c, 'mid')}<div class="cm-name">${esc(m.name)}${m.pid === r.pid ? '<small>あなた</small>' : ''}</div><div class="cm-char">${esc(c.name)} Lv${m.loadout.cs.lv}</div>${powerBadge(m.power || 0)}</div>`; }
      if (lo) { const c = CHARS[lo.charId]; return `<div class="cm-slot ai">${portraitHTML(c, 'mid')}<div class="cm-name">AI</div><div class="cm-char">${esc(c.name)} Lv${lo.cs.lv}</div>${powerBadge(loPower(lo))}</div>`; }
      return `<div class="cm-slot empty"><div class="cm-wait">募集中</div><small>${r.isHost ? '空きはあなたの編成からAIが参加' : 'ホストの編成からAIが参加'}</small></div>`;
    }).join('')}</div>
    <div class="party-total glass"><span>${r.isHost ? '総戦力' : '参加者の戦力'}</span><b>${fmt(total)}</b>${st ? `<small class="rec ${powerJudge(total, need)}">推奨 ${fmt(need)}</small>` : ''}</div>
    <section class="glass pad">
      <h3>ステージ</h3>
      ${r.isHost ? `<div class="coop-stage"><select id="cpStage">${coopStageOptions(r.stage?.id)}</select>
        <label class="chk"><input type="checkbox" id="cpHard" ${r.stage?.hard ? 'checked' : ''} ${st && s.stages[st.id]?.n ? '' : 'disabled'}> HARD</label></div>`
        : st ? `<div class="coop-stage-view" style="${scenery(st.chapterKey)}"><small>${esc(st.chapterName)} ${esc(st.num || '')}</small><b>${esc(st.name)}</b>${r.stage.hard ? '<span class="hd">HARD</span>' : ''}</div>` : '<p class="muted small">ホストがステージを選んでいます…</p>'}
      ${st ? `<p class="small muted">敵Lv ${stageWaves(st, r.stage.hard).lv}${st.boost ? `（能力+${Math.round(st.boost * 100)}%）` : ''} ・ BOSS ${esc(CHARS[st.boss].name)} ・ 推奨戦力 ${fmt(need)}</p>` : ''}
      <label class="opt">連れて行くキャラ${charSel(r.me.loadout.charId)}</label>
    </section>
    <div class="row end"><button class="btn" id="cpLeave">退出</button>${r.isHost ? `<button class="btn big primary shine" id="cpGo" ${r.tr ? '' : 'disabled'}>${navIcon('sortie')}出撃！</button>` : ''}</div>`, 'coop');
  document.getElementById('cpCopy').onclick = () => { navigator.clipboard?.writeText(r.code); toast('コピーしました'); };
  document.getElementById('cpLeave').onclick = () => { r.close(); room = null; coop(); };
  document.getElementById('cpChar').onchange = async (e) => { coopChar = e.target.value; const lo = loadoutOf(coopChar); await r.updateMe({ loadout: lo, power: loPower(lo) }); coop(); };
  if (r.isHost) {
    document.getElementById('cpStage').onchange = (e) => r.setStage({ id: e.target.value, hard: false });
    document.getElementById('cpHard').onchange = (e) => r.setStage({ id: r.stage.id, hard: e.target.checked });
    const g = document.getElementById('cpGo');
    if (g) g.onclick = () => {
      if (!r.stage) return;
      const msg = { t: 'start', stage: r.stage, roster: r.members.map((m) => ({ pid: m.pid, name: m.name, lo: m.loadout })), fill: fillLoadouts(r.members) };
      r.send(msg);
      startCoopBattle(msg);
    };
  }
}
function startCoopBattle(msg) {
  const r = room;
  if (!r) return;
  closeModal();
  document.querySelector('.summon')?.remove();
  const st = STAGES.find((x) => x.id === msg.stage.id);
  if (!st) { toast('ステージが見つかりません（データの版が違う可能性があります）'); return; }
  const hard = !!msg.stage.hard;
  const units = [...msg.roster.map((x) => ({ pid: x.pid, name: x.name, lo: x.lo })), ...msg.fill.map((lo) => ({ pid: null, name: '', lo }))].slice(0, 3);
  const mine = units.find((u) => u.pid === r.pid);
  if (!mine) return; // 出撃後に入った人は次の出撃から
  if (battle) { battle.destroy(); battle = null; }
  current = 'battle';
  BGM.play('battle', 0.6);
  app.innerHTML = '<div class="battle-wrap" id="battleWrap"></div>';
  const wrap = document.getElementById('battleWrap');
  const myChar = mine.lo.charId;
  try {
    battle = new Battle(wrap, {
      party: units.map((u) => specOf(u.lo)), stage: st, waves: stageWaves(st, hard), settings: S().settings,
      net: { role: r.isHost ? 'host' : 'guest', me: r.pid, owners: units.map((u) => u.pid), names: units.map((u) => u.name), send: (m) => r.send(m), rate: () => (r.anyRelay() ? 100 : 50) },
      onEnd: (res) => {
        battle?.destroy(); battle = null;
        r.handlers.battle = null; r.handlers.left = null;
        if (res.left) { r.close(); room = null; go('coop'); return; }
        const s = S();
        SV.count('kills', res.kills); SV.count('branch', res.branch); SV.count('ult', res.ult);
        const before = { [myChar]: { lv: s.chars[myChar].lv, exp: s.chars[myChar].exp } };
        const out = SV.applyBattleResult(st, hard, res, { party: [myChar], noRecord: !r.isHost && !stageUnlocked(st) });
        result(st, hard, res, out, before, [myChar]);
      },
    });
    r.handlers.battle = (m) => battle?.onNet(m);
    r.handlers.left = (pid) => battle?.netLeft(pid);
  } catch (e) {
    console.error(e);
    toast('3D表示の初期化に失敗しました（WebGL非対応の可能性）');
    go('coop');
  }
}

window.addEventListener('pagehide', () => room?.close());

export function boot() {
  SV.load();
  SFX.setVolume(S().settings.volume ?? 0.6);
  BGM.setVolume(S().settings.bgm ?? 0.5);
  go('title');
}
