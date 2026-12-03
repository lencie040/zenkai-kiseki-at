// 画面UI
import {
  CHARS, PLAYABLE, FAMILY, CARDS, MOVES, CHAPTERS, STAGES, STAT_KEYS, STAT_NAMES, CARD_KIND_NAME,
  boardFor, boardEffects, nodeLabel, calcStats, expToNext, buildSpec, canEquip, cardDesc, cardMaxLv, cardLvCost,
  stageWaves, stageRewards, innateMove, defaultUltMove, parseAbility,
} from './game.js';
import * as SV from './save.js';
import { Battle } from './battle.js';
import { portraitHTML, esc, typeColor, RARITY_COLOR, fmt, toast, imgPath, RARITIES } from './util.js';

const app = document.getElementById('app');
let current = 'title';
let battle = null;
const S = () => SV.S;

// ---------- 共通部品 ----------
const typeChips = (types) => types.map((t) => `<span class="tchip" style="--tc:${typeColor(t)}">${esc(t)}</span>`).join('');
const stars = (n) => `<span class="rank">${'★'.repeat(Math.min(n, 6))}${n > 6 ? `<small>+${n - 6}</small>` : ''}</span>`;

function header() {
  const s = S();
  return `<header class="topbar">
    <div class="logo" data-go="home">全界軌跡<b>AT</b></div>
    <div class="cur">
      <span title="軌跡石（ガチャ用）">💎${fmt(s.gems)}</span>
      <span title="コイン">🪙${fmt(s.coins)}</span>
      <span title="ガチャポイント" class="hide-sm">🎫${fmt(s.gpt)}</span>
    </div></header>`;
}
function nav() {
  const badge = SV.claimableCount();
  const items = [['home', '🏠', 'ホーム'], ['stages', '⚔️', 'ステージ'], ['chars', '👥', 'キャラ'], ['cards', '🃏', 'カード'], ['gacha', '✨', 'ガチャ'], ['missions', '📜', 'ミッション']];
  return `<nav class="bottomnav">${items.map(([k, i, n]) => `<button data-go="${k}" class="${current === k ? 'on' : ''}"><span class="i">${i}</span><span>${n}</span>${k === 'missions' && badge ? `<em>${badge}</em>` : ''}</button>`).join('')}</nav>`;
}
function page(inner, cls = '') {
  app.innerHTML = `${header()}<main class="page ${cls}">${inner}</main>${nav()}`;
}
export function go(screen, arg) {
  current = screen;
  window.scrollTo(0, 0);
  ({ title, home, stages, party, chars, charDetail, cards, gacha, missions, shop, settings })[screen](arg);
}
app.addEventListener('click', (e) => {
  const g = e.target.closest('[data-go]');
  if (g) { go(g.dataset.go, g.dataset.arg); }
});

function modal(html, cls = '') {
  closeModal();
  const m = document.createElement('div');
  m.className = 'modal-bg';
  m.innerHTML = `<div class="modal ${cls}"><button class="x" data-close>×</button>${html}</div>`;
  m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-close]')) closeModal(); });
  document.body.appendChild(m);
  return m.querySelector('.modal');
}
function closeModal() { document.querySelectorAll('.modal-bg').forEach((m) => m.remove()); }

function cardTile(cid, inst, extra = '') {
  const c = CARDS[cid];
  let art = '';
  if (c.kind === 'branch') art = portraitHTML(CHARS[c.target], 'card-art');
  else if (c.kind === 'ult' && c.owners?.length && CHARS[c.owners[0]]) art = portraitHTML(CHARS[c.owners[0]], 'card-art');
  else {
    const mv = MOVES[c.move];
    const t = c.kind === 'effect' ? (c.eff.type || '') : mv?.type || '無';
    art = `<div class="card-art sym" style="--tc:${typeColor(t || '無')}">${c.kind === 'effect' ? (c.eff.k === 'type' ? esc(t) : '◆') : esc(t)}</div>`;
  }
  const lb = inst ? `<span class="lb">${'◆'.repeat(inst.lb)}${'◇'.repeat(4 - inst.lb)}</span>` : '';
  return `<div class="card r-${c.rarity} k-${c.kind}${c.ex ? ' ex' : ''}" style="--rc:${RARITY_COLOR[c.rarity]}" ${extra}>
    <div class="card-r">${c.rarity}</div>${art}
    <div class="card-k">${CARD_KIND_NAME[c.kind]}${c.ex ? ' EX' : ''}</div>
    <div class="card-n">${esc(c.name)}</div>
    ${inst ? `<div class="card-lv">Lv${inst.lv}${lb}</div>` : ''}</div>`;
}

// ---------- タイトル ----------
function title() {
  const picks = ['0150', '3152', '0001', '0777', '0666', '0333', '1000', '0888'].map((id) => CHARS[id]).filter(Boolean);
  app.innerHTML = `<div class="title-screen">
    <div class="title-bg">${picks.map((c, i) => `<div class="tb" style="--i:${i}">${portraitHTML(c)}</div>`).join('')}</div>
    <div class="title-main">
      <div class="title-logo">全界軌跡<span>AT</span></div>
      <div class="title-sub">― 世界線を越えて、軌跡は分岐する ―</div>
      <button class="btn big primary" id="startBtn">タップしてはじめる</button>
      <div class="title-note">オリジナルキャラクター育成型3Dアクション</div>
    </div></div>`;
  document.getElementById('startBtn').onclick = () => go('home');
}

// ---------- ホーム ----------
function home() {
  const s = S();
  const lead = CHARS[s.party[0]];
  const fam = SV.pickupFamily();
  const pick = FAMILY[fam].map((id) => CHARS[id]);
  const cleared = Object.values(s.stages).filter((x) => x.n).length;
  page(`
    <section class="home-hero">
      <div class="hero-pt">${portraitHTML(lead, 'hero')}</div>
      <div class="hero-info">
        <div class="hero-name">${esc(lead.name)}</div>
        <div>${typeChips(lead.types)} ${stars(lead.rank)}</div>
        <div class="hero-lv">Lv ${s.chars[lead.id].lv}</div>
        <div class="party-mini">${s.party.map((id) => `<div>${portraitHTML(CHARS[id], 'mini')}</div>`).join('')}</div>
        <div class="row">
          <button class="btn big primary" data-go="stages">⚔️ 出撃</button>
          <button class="btn" data-go="party">編成</button>
        </div>
      </div>
    </section>
    <section class="banner-pick" data-go="gacha">
      <div class="bp-label">期間限定 世界線ピックアップ</div>
      <div class="bp-row">${pick.slice(0, 5).map((c) => portraitHTML(c, 'mini')).join('')}</div>
      <div class="bp-name">${esc(CHARS[fam].name)} 系統の分岐カード 確率UP中！</div>
    </section>
    <section class="grid-btns">
      <button class="btn" data-go="shop">🎫 交換所</button>
      <button class="btn" data-go="missions">📜 ミッション${SV.claimableCount() ? ` <em class="dot">${SV.claimableCount()}</em>` : ''}</button>
      <button class="btn" data-go="settings">⚙️ 設定・遊び方</button>
    </section>
    <section class="mats">${Object.entries(SV.MAT_NAMES).map(([k, n]) => `<span>${n} <b>${fmt(s.mats[k])}</b></span>`).join('')}</section>
    <p class="muted center">クリア済みステージ ${cleared} / 所持キャラ ${Object.keys(s.chars).length}</p>`);
}

// ---------- ステージ ----------
function stageUnlocked(st) {
  if (st.event) return Object.values(S().stages).filter((x) => x.n).length >= 10;
  if (st.idx === 0) return true;
  const prev = STAGES.find((x) => x.idx === st.idx - 1);
  return !!S().stages[prev.id]?.n;
}
function stages() {
  const s = S();
  page(CHAPTERS.map((ch) => `
    <section class="chapter">
      <h2>${ch.season === 'EV' ? '' : `S${ch.season} `}${esc(ch.name)}</h2>
      <div class="stage-list">${ch.stages.map((st) => {
        const rec = s.stages[st.id] || {};
        const un = stageUnlocked(st);
        const boss = CHARS[st.boss];
        return `<div class="stage ${un ? '' : 'locked'}">
          <div class="st-boss">${portraitHTML(boss, 'mini')}</div>
          <div class="st-info"><div class="st-name">${esc(st.name)}</div>
            <div class="st-sub">推奨Lv${st.lv}・BOSS ${esc(boss.name)} ${typeChips(boss.types)}</div>
            <div class="st-stars">通常 ${starsOf(rec.n)}　高難易度 ${starsOf(rec.h)}</div></div>
          <div class="st-btns">${un ? `<button class="btn primary sm" data-stage="${st.id}">挑戦</button>
            ${rec.n ? `<button class="btn danger sm" data-stage="${st.id}" data-hard="1">HARD</button>` : ''}` : '<span class="muted">🔒</span>'}</div>
        </div>`;
      }).join('')}</div></section>`).join(''));
  app.querySelectorAll('[data-stage]').forEach((b) => (b.onclick = () => preBattle(STAGES.find((x) => x.id === b.dataset.stage), !!b.dataset.hard)));
}
const starsOf = (n) => (n ? `<span class="stars">${'★'.repeat(n)}${'☆'.repeat(3 - n)}</span>` : '<span class="muted">―</span>');

function preBattle(st, hard) {
  const s = S();
  const w = stageWaves(st, hard);
  const rw = stageRewards(st, hard);
  const m = modal(`<h2>${esc(st.name)} ${hard ? '<span class="hardtag">HARD</span>' : ''}</h2>
    <p>敵Lv ${w.lv} 前後／BOSS：${esc(CHARS[st.boss].name)} ${typeChips(CHARS[st.boss].types)}</p>
    <div class="party-confirm">${s.party.map((id) => {
      const sp = buildSpec(s, id);
      return `<div class="pc">${portraitHTML(CHARS[id], 'mini')}<div><b>${esc(CHARS[id].name)}</b><br>Lv${s.chars[id].lv}・HP${fmt(sp.base.maxHp)}<br>${sp.branch ? `<span class="brtag">分岐→${esc(sp.branch.form.ch.name)}</span>` : '<span class="muted">分岐なし</span>'}</div></div>`;
    }).join('')}</div>
    <p class="muted">報酬：🪙${fmt(rw.coin)}・EXP${Math.floor(rw.exp)}・素材／初回 💎${rw.firstGems}${hard && st.isVS ? '・世界線分岐カード確定' : ''}</p>
    <div class="row"><button class="btn" data-go="party">編成を変える</button><button class="btn big primary" id="goBattle">出撃！</button></div>`);
  m.querySelector('[data-go]').addEventListener('click', closeModal);
  m.querySelector('#goBattle').onclick = () => { closeModal(); startBattle(st, hard); };
}

function startBattle(st, hard) {
  const s = S();
  current = 'battle';
  app.innerHTML = '<div class="battle-wrap" id="battleWrap"></div>';
  const wrap = document.getElementById('battleWrap');
  const party = s.party.map((id) => buildSpec(s, id));
  try {
    battle = new Battle(wrap, {
      party, stage: st, waves: stageWaves(st, hard), settings: s.settings,
      onEnd: (r) => {
        battle?.destroy(); battle = null;
        SV.count('kills', r.kills); SV.count('branch', r.branch); SV.count('ult', r.ult);
        const out = SV.applyBattleResult(st, hard, r);
        result(st, hard, r, out);
      },
    });
  } catch (e) {
    console.error(e);
    toast('3D表示の初期化に失敗しました（WebGL非対応の可能性）');
    go('stages');
  }
}

function result(st, hard, r, out) {
  current = 'result';
  const s = S();
  app.innerHTML = `<div class="result ${r.win ? 'win' : 'lose'}">
    <h1>${r.win ? 'STAGE CLEAR' : 'DEFEAT'}</h1>
    ${r.win ? `<div class="big-stars">${'★'.repeat(r.stars)}${'☆'.repeat(3 - r.stars)}</div>
      <p class="muted">★1 クリア／★2 誰も倒れない／★3 2分30秒以内</p>` : '<p>キャラを育成・カードを編成して再挑戦しよう！</p>'}
    <p>タイム ${Math.floor(r.time / 60)}:${String(Math.floor(r.time % 60)).padStart(2, '0')}・撃破 ${r.kills}・世界線分岐 ${r.branch}回・必殺技 ${r.ult}回</p>
    ${r.win ? `<div class="res-chars">${s.party.map((id) => `<div>${portraitHTML(CHARS[id], 'mini')}<div>Lv${s.chars[id].lv}${out.ups[id] ? ` <b class="up">LvUP+${out.ups[id]}</b>` : ''}</div></div>`).join('')}</div>
      <p>🪙${fmt(out.mats.coin)} ${Object.entries(SV.MAT_NAMES).filter(([k]) => out.mats[k]).map(([k, n]) => `${n}×${out.mats[k]}`).join(' ')}${out.first ? ` 💎${out.mats.firstGems}（初回）` : ''}</p>
      ${out.newChar ? `<p class="hl">🎉 ${esc(CHARS[out.newChar].name)} が仲間になった！</p>` : ''}
      ${out.drops.length ? `<div class="card-row">${out.drops.map((c) => cardTile(c)).join('')}</div>` : ''}` : ''}
    <div class="row center"><button class="btn" data-go="home">ホーム</button>
      <button class="btn" id="retry">もう一度</button><button class="btn primary" data-go="stages">ステージ選択</button></div></div>`;
  document.getElementById('retry').onclick = () => startBattle(st, hard);
}

// ---------- 編成 ----------
let partySel = 0;
function party() {
  const s = S();
  const owned = Object.keys(s.chars).sort((a, b) => CHARS[b].rank - CHARS[a].rank || s.chars[b].lv - s.chars[a].lv);
  page(`<h2>編成</h2><p class="muted">1人目を操作し、2・3人目はAIが戦います（戦闘中にQ／アイコンで操作キャラを切り替え可能）。</p>
    <div class="party-slots">${[0, 1, 2].map((i) => {
      const id = s.party[i];
      return `<div class="pslot ${partySel === i ? 'sel' : ''}" data-ps="${i}"><div class="ps-no">${i === 0 ? '操作' : 'AI'}</div>
        ${id ? `${portraitHTML(CHARS[id], 'mid')}<div class="ps-name">${esc(CHARS[id].name)}</div><div class="muted">Lv${s.chars[id].lv}</div>` : '<div class="empty">空き</div>'}</div>`;
    }).join('')}</div>
    <p>枠を選んでから、下のキャラをタップ：</p>
    <div class="char-grid">${owned.map((id) => `<div class="cg ${s.party.includes(id) ? 'inparty' : ''}" data-pc="${id}">${portraitHTML(CHARS[id], 'mid')}<div class="cg-n">${esc(CHARS[id].name)}</div><div class="cg-lv">Lv${s.chars[id].lv}</div></div>`).join('')}</div>`);
  app.querySelectorAll('[data-ps]').forEach((el) => (el.onclick = () => { partySel = Number(el.dataset.ps); party(); }));
  app.querySelectorAll('[data-pc]').forEach((el) => (el.onclick = () => {
    const id = el.dataset.pc;
    const p = s.party;
    const at = p.indexOf(id);
    if (at >= 0) { [p[at], p[partySel]] = [p[partySel], p[at]]; }
    else p[partySel] = id;
    s.party = p.filter(Boolean);
    SV.save();
    partySel = Math.min(2, partySel + 1);
    party();
  }));
}

// ---------- キャラ ----------
let charFilter = 'owned';
function chars() {
  const s = S();
  const list = PLAYABLE.filter((id) => charFilter === 'all' || s.chars[id]).sort((a, b) => (s.chars[b] ? 1 : 0) - (s.chars[a] ? 1 : 0) || CHARS[b].rank - CHARS[a].rank);
  page(`<h2>キャラクター <small class="muted">${Object.keys(s.chars).length}/${PLAYABLE.length}</small></h2>
    <div class="tabs"><button class="${charFilter === 'owned' ? 'on' : ''}" data-cf="owned">所持</button><button class="${charFilter === 'all' ? 'on' : ''}" data-cf="all">全キャラ図鑑</button></div>
    <div class="char-grid">${list.map((id) => {
      const c = CHARS[id], cs = s.chars[id];
      return `<div class="cg ${cs ? '' : 'unowned'}" data-ch="${id}">${portraitHTML(c, 'mid')}
        <div class="cg-n">${esc(c.name)}</div><div class="cg-lv">${cs ? `Lv${cs.lv}` : '未所持'} ${stars(c.rank)}</div>${FAMILY[id] ? '<span class="brmark">分岐</span>' : ''}</div>`;
    }).join('')}</div>`);
  app.querySelectorAll('[data-cf]').forEach((b) => (b.onclick = () => { charFilter = b.dataset.cf; chars(); }));
  app.querySelectorAll('[data-ch]').forEach((b) => (b.onclick = () => go('charDetail', b.dataset.ch)));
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
  const tabName = { status: 'ステータス', equip: 'カード装備', board: '軌跡ボード' };
  let body = '';
  if (detailTab === 'status' || !owned) {
    const maxStat = Math.max(...STAT_KEYS.map((k) => c[k]), 150);
    body = `<div class="stat-table">${STAT_KEYS.map((k) => `<div class="sr"><span>${STAT_NAMES[k]}</span><span class="bar"><i style="width:${(c[k] / maxStat) * 100}%"></i></span><b>${c[k]}</b><span class="rv">${fmt(k === 'H' ? (spec ? spec.base.maxHp : real.H) : real[k])}</span></div>`).join('')}
      <div class="muted small">左：種族値（シート）／右：Lv${L}の実数値${owned ? '（ボード・カード込み、HPはアクション用倍率）' : ''}</div></div>
      <h3>特性</h3>
      ${c.abilities.map((a, i) => `<div class="ab ${owned && (i === 0 || be.ability2) ? '' : 'lock'}"><b>${esc(a.name)}</b> ${i === 1 ? '<small>（ボード解放）</small>' : ''}<div>${esc(a.text)}</div><div class="eff">戦闘効果：${effText(parseAbility(a))}</div></div>`).join('') || '<p class="muted">なし</p>'}
      ${c.dream ? `<div class="ab dream ${be.dream ? '' : 'lock'}"><b>夢特性：${esc(c.dream.name)}</b> <small>（ボード最終マス）</small><div>${esc(c.dream.text)}</div><div class="eff">戦闘効果：${effText(parseAbility(c.dream))}</div></div>` : ''}
      <h3>技</h3>
      <div class="ab"><b>固有技：${esc(innateMove(c).name)}</b>（Kキー）</div>
      <div class="ab"><b>必殺技：${esc(defaultUltMove(c).name)}</b>（必殺技カード未装備時）</div>
      <h3>世界線分岐</h3>
      ${fam.length ? `<div class="fam">${fam.map((t) => {
        const has = Object.values(s.cards).some((x) => x.cid === 'br:' + t || x.cid === 'bx:' + t);
        return `<div class="fm ${has ? 'has' : ''}">${portraitHTML(CHARS[t], 'mini')}<div>${esc(CHARS[t].name)}<br><small>${has ? 'カード所持' : '未所持'}</small></div></div>`;
      }).join('')}</div><p class="muted small">対応する「世界線分岐カード」を装備すると、戦闘中にBキーでそのキャラへ一時的に変身します。</p>` : '<p class="muted">このキャラには分岐先がありません。</p>'}
      <h3>プロフィール</h3>
      <p class="small">全界番号 ${esc(c.id)}・${esc(c.kana)}・誕生日 ${esc(c.birthday || '?')}・族 ${esc(c.tribe || '-')}・勢力 ${esc(c.faction || '-')}・世界線 ${esc(c.world || '-')}</p>`;
  } else if (detailTab === 'equip') {
    const slotDef = [['s1', '技1', 'skill', true], ['s2', '技2', 'skill', be.slot2], ['ult', '必殺技', 'ult', true], ['e1', '効果1', 'effect', true], ['e2', '効果2', 'effect', be.eslot2], ['br', '世界線分岐', 'branch', true]];
    body = `<p class="muted small">固有技（K）は常に使えます。技1=L・技2=I・必殺=U・分岐=B。</p><div class="slots">${slotDef.map(([k, n, kind, open]) => {
      const uid = cs.slots[k];
      const inst = uid != null ? s.cards[uid] : null;
      return `<div class="slot ${open ? '' : 'locked'}" data-slot="${k}" data-kind="${kind}"><div class="slot-n">${n}</div>
        ${!open ? '<div class="muted">🔒 ボードで解放</div>' : inst ? cardTile(inst.cid, inst) : '<div class="slot-empty">＋ 装備</div>'}</div>`;
    }).join('')}</div>
    ${spec.branch ? `<div class="ab"><b>世界線分岐：${esc(spec.branch.form.ch.name)}</b><div>持続${spec.branch.duration.toFixed(1)}秒・CT${spec.branch.cooldown.toFixed(0)}秒・分岐後HP${fmt(spec.branch.form.maxHp)}・固有技「${esc(spec.branch.form.innate.name)}」</div></div>` : ''}`;
  } else if (detailTab === 'board') {
    const nodes = boardFor(c);
    const next = nodes[cs.board];
    body = `<p class="small">Lv ${cs.lv} / 上限 ${be.cap}　EXP ${cs.exp}/${expToNext(cs.lv)}</p>
      <div class="board">${[1, 2, 3, 4, 5].map((t) => `<div class="tier"><div class="tier-n">${t === 5 ? '極' : '段階' + t}</div><div class="nodes">${nodes.map((n, i) => n.tier !== t ? '' :
        `<div class="node ${i < cs.board ? 'done' : i === cs.board ? 'next' : ''} k-${n.kind}" title="${esc(nodeLabel(n))}"><span>${nodeIcon(n)}</span></div>`).join('')}</div></div>`).join('')}</div>
      ${next ? `<div class="next-node"><b>次のマス：${esc(nodeLabel(next))}</b><div>必要：${SV.costText(next.cost)}${next.needLv > 1 ? `・Lv${next.needLv}以上` : ''}</div>
        <button class="btn primary" id="unlockBtn" ${SV.canPay(next.cost) && cs.lv >= next.needLv ? '' : 'disabled'}>解放する</button></div>` : '<p class="hl">全マス解放済み！極オーラが発動中。</p>'}
      <p class="muted small">所持：${Object.entries(SV.MAT_NAMES).map(([k, n]) => `${n}${s.mats[k]}`).join('・')}</p>`;
  }
  page(`<button class="btn sm" data-go="chars">← 一覧</button>
    <section class="cd-head">${portraitHTML(c, 'big')}
      <div><div class="cd-no">No.${esc(c.id)}</div><h2>${esc(c.name)}</h2><div>${typeChips(c.types)} ${stars(c.rank)}</div>
      ${owned ? `<div>Lv ${cs.lv}／ボード ${cs.board}/${boardFor(c).length}</div>` : '<div class="muted">未所持（ガチャ・ステージ・交換所で入手）</div>'}</div></section>
    <div class="tabs">${tabs.map((t) => `<button class="${detailTab === t ? 'on' : ''}" data-dt="${t}">${tabName[t]}</button>`).join('')}</div>
    <section class="cd-body">${body}</section>`);
  app.querySelectorAll('[data-dt]').forEach((b) => (b.onclick = () => { detailTab = b.dataset.dt; charDetail(id); }));
  const ub = document.getElementById('unlockBtn');
  if (ub) ub.onclick = () => { const r = SV.unlockNode(id); if (r.err) toast(r.err); else toast(`解放：${nodeLabel(r.node)}`); charDetail(id); };
  app.querySelectorAll('.slot[data-slot]').forEach((el) => {
    if (el.classList.contains('locked')) return;
    el.onclick = () => pickCard(id, el.dataset.slot, el.dataset.kind);
  });
}
function nodeIcon(n) { return { H: '♥', atk: '⚔', def: '🛡', S: '➤', cap: '⇧', slot2: '技', ability2: '特', eslot2: '効', ult: '必', dream: '極' }[n.kind] || '・'; }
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
  const m = modal(`<h2>${CARD_KIND_NAME[kind]}カードを選ぶ</h2>
    ${kind === 'branch' ? `<p class="muted small">装備できるのは「${esc(CHARS[charId].name)}」の分岐先カードのみ：${(FAMILY[charId] || []).map((t) => esc(CHARS[t].name)).join('・') || 'なし'}</p>` : ''}
    <div class="row"><button class="btn sm" id="unequip">外す</button></div>
    <div class="card-grid">${list.map(([uid, i]) => {
      const by = SV.equippedBy(Number(uid));
      return `<div class="pick" data-uid="${uid}">${cardTile(i.cid, i)}<div class="small">${esc(cardDesc(CARDS[i.cid], i))}</div>${by ? `<div class="eqby">装備中：${esc(CHARS[by].name)}</div>` : ''}</div>`;
    }).join('') || '<p class="muted">該当するカードがありません。ガチャ・ステージ・ミッションで入手しよう。</p>'}</div>`, 'wide');
  m.querySelector('#unequip').onclick = () => { SV.equip(charId, slot, null); closeModal(); charDetail(charId); };
  m.querySelectorAll('[data-uid]').forEach((el) => (el.onclick = () => { SV.equip(charId, slot, Number(el.dataset.uid)); closeModal(); charDetail(charId); }));
}

// ---------- カード ----------
let cardFilter = 'all';
function cards() {
  const s = S();
  const list = Object.entries(s.cards).filter(([, i]) => cardFilter === 'all' || CARDS[i.cid].kind === cardFilter)
    .sort(([, a], [, b]) => RARITIES.indexOf(CARDS[b.cid].rarity) - RARITIES.indexOf(CARDS[a.cid].rarity) || CARDS[a.cid].kind.localeCompare(CARDS[b.cid].kind));
  page(`<h2>カード <small class="muted">${Object.keys(s.cards).length}枚</small></h2>
    <div class="tabs">${[['all', 'すべて'], ['skill', '技'], ['ult', '必殺技'], ['effect', '効果'], ['branch', '世界線分岐']].map(([k, n]) => `<button class="${cardFilter === k ? 'on' : ''}" data-kf="${k}">${n}</button>`).join('')}</div>
    <p class="muted small">軌跡インク ${s.mats.ink}・🪙${fmt(s.coins)}　同じカードを入手すると自動で限界突破（◆）します。</p>
    <div class="card-grid">${list.map(([uid, i]) => `<div data-card="${uid}" class="cwrap">${cardTile(i.cid, i)}${SV.equippedBy(Number(uid)) ? `<div class="eqby">${esc(CHARS[SV.equippedBy(Number(uid))].name)}</div>` : ''}</div>`).join('')}</div>`);
  app.querySelectorAll('[data-kf]').forEach((b) => (b.onclick = () => { cardFilter = b.dataset.kf; cards(); }));
  app.querySelectorAll('[data-card]').forEach((el) => (el.onclick = () => cardModal(Number(el.dataset.card))));
}
function cardModal(uid) {
  const s = S();
  const i = s.cards[uid];
  const c = CARDS[i.cid];
  const cost = cardLvCost(c, i);
  const by = SV.equippedBy(uid);
  const m = modal(`<div class="cm">${cardTile(i.cid, i)}<div>
    <h2>${esc(c.name)}</h2><p>${CARD_KIND_NAME[c.kind]}カード・${c.rarity}・Lv${i.lv}/${cardMaxLv(i)}・限界突破${i.lb}/4</p>
    <p>${esc(cardDesc(c, i))}</p>${by ? `<p>装備中：${esc(CHARS[by].name)}</p>` : ''}
    <p class="small">強化コスト：🪙${cost.coin}・軌跡インク×${cost.ink}</p>
    <button class="btn primary" id="lvup">強化</button></div></div>`);
  m.querySelector('#lvup').onclick = () => { const r = SV.levelCard(uid); if (r.err) toast(r.err); cardModal(uid); cards(); };
}

// ---------- ガチャ ----------
function gacha() {
  const s = S();
  const fam = SV.pickupFamily();
  page(`<h2>ガチャ</h2><p class="muted small">💎は初回クリア・ミッションで入手。ガチャを引くと🎫ガチャポイントが貯まり、交換所で分岐カードと交換できます。</p>
    ${Object.entries(SV.GACHA).map(([k, g]) => `<section class="gacha g-${k}">
      <div class="g-title">${esc(g.name)}</div>
      ${k === 'limited' ? `<div class="bp-row">${FAMILY[fam].slice(0, 6).map((t) => portraitHTML(CHARS[t], 'mini')).join('')}</div><div class="small">ピックアップ：${esc(CHARS[fam].name)} 系統（${FAMILY[fam].map((t) => esc(CHARS[t].name)).join('・')}）</div>` : ''}
      <div class="small">${esc(g.desc)}</div>
      <div class="row"><button class="btn" data-pull="${k}" data-n="1">1回 💎${g.cost1}</button><button class="btn primary" data-pull="${k}" data-n="10">10連 💎${g.cost10}</button></div>
    </section>`).join('')}
    <button class="btn" data-go="shop">🎫 交換所へ（${fmt(s.gpt)}pt）</button>`);
  app.querySelectorAll('[data-pull]').forEach((b) => (b.onclick = () => {
    const r = SV.pull(b.dataset.pull, Number(b.dataset.n));
    if (r.err) { toast(r.err); return; }
    gacha();
    showPull(r.res);
  }));
}
function showPull(res) {
  const m = modal(`<h2>召喚結果</h2><div class="pull-grid">${res.map((r, i) => {
    const inner = r.type === 'char'
      ? `<div class="pull-char r${CHARS[r.id].rank >= 10 ? ' rare' : ''}">${portraitHTML(CHARS[r.id], 'mid')}<div class="small">${esc(CHARS[r.id].name)}</div><div class="small">${r.isNew ? '<b class="new">NEW</b>' : '重複→素材'}</div></div>`
      : `${cardTile(r.cid)}<div class="small">${r.isNew ? '<b class="new">NEW</b>' : r.lb ? '限界突破！' : '🎫+20'}</div>`;
    const rar = r.type === 'char' ? (CHARS[r.id].rank >= 10 ? 'SSR' : 'R') : CARDS[r.cid].rarity;
    return `<div class="pull" style="--d:${i * 0.12}s;--rc:${RARITY_COLOR[rar]}">${inner}</div>`;
  }).join('')}</div><button class="btn primary" data-close>OK</button>`, 'wide');
  return m;
}

// ---------- ミッション ----------
function missions() {
  const list = (daily) => SV.MISSIONS.filter((m) => m.daily === daily).map((m) => {
    const p = Math.min(m.goal, SV.missionProgress(m)), done = SV.missionClaimed(m);
    return `<div class="mission ${done ? 'done' : p >= m.goal ? 'ready' : ''}"><div><b>${esc(m.label)}</b><div class="small">${esc(SV.rewardText(m.reward))}</div>
      <div class="prog"><i style="width:${(p / m.goal) * 100}%"></i></div><div class="small">${p}/${m.goal}</div></div>
      <button class="btn sm ${p >= m.goal && !done ? 'primary' : ''}" data-mid="${m.id}" ${p >= m.goal && !done ? '' : 'disabled'}>${done ? '受取済' : '受け取る'}</button></div>`;
  }).join('');
  page(`<h2>ミッション</h2><div class="row"><button class="btn primary" id="claimAll">まとめて受け取る</button></div>
    <h3>デイリー</h3>${list(true)}<h3>通常・実績</h3>${list(false)}`);
  app.querySelectorAll('[data-mid]').forEach((b) => (b.onclick = () => {
    const r = SV.claimMission(SV.MISSIONS.find((m) => m.id === b.dataset.mid));
    if (r) toast('獲得：' + esc(SV.rewardText(r)));
    missions();
  }));
  document.getElementById('claimAll').onclick = () => {
    let n = 0;
    for (const m of SV.MISSIONS) if (SV.claimMission(m)) n++;
    toast(n ? `${n}件受け取りました` : '受け取れるミッションはありません');
    missions();
  };
}

// ---------- 交換所 ----------
function shop() {
  const s = S();
  const items = SV.shopItems();
  page(`<h2>交換所 <small>🎫${fmt(s.gpt)}pt</small></h2><p class="muted small">ガチャポイント（専用ポイント）で交換。ラインナップは毎週の期間限定ピックアップに合わせて変わります。</p>
    <div class="shop">${items.map((it, i) => {
      let inner = '';
      if (it.kind === 'card') inner = cardTile(it.cid);
      else if (it.kind === 'char') inner = `<div class="pull-char">${portraitHTML(CHARS[it.id], 'mid')}<div class="small">${esc(CHARS[it.id].name)}</div></div>`;
      else inner = `<div class="matbox">${SV.MAT_NAMES[it.key]}<br>×${it.n}</div>`;
      return `<div class="shop-item">${inner}<button class="btn sm" data-buy="${i}" ${s.gpt >= it.cost ? '' : 'disabled'}>🎫${it.cost}</button></div>`;
    }).join('')}</div>`);
  app.querySelectorAll('[data-buy]').forEach((b) => (b.onclick = () => { const r = SV.buyShop(items[Number(b.dataset.buy)]); toast(r.err || '交換しました'); shop(); }));
}

// ---------- 設定 ----------
function settings() {
  const s = S();
  page(`<h2>設定・遊び方</h2>
    <section class="howto">
      <h3>操作</h3>
      <ul><li>PC：移動 WASD/矢印、攻撃 J or 左クリック（押しっぱなしで連撃）、固有技 K、技カード L・I、必殺技 U、回避 Space、世界線分岐 B、操作キャラ切替 Q、ポーズ Esc</li>
      <li>スマホ：左下をドラッグで移動、右側のボタンで攻撃・技</li></ul>
      <h3>世界線分岐</h3>
      <p>「世界線分岐カード」をキャラに装備すると、戦闘中に名前が同じ・似ているキャラへ一時的に変身できます（例：レンシェー→超古獣レンシェー／レシェ姫、フルリーア→多元軌跡フルリーア／超氷獣フルリーア、もちのー→モチノナイト、くるみ→鉄塊クルルミ）。分岐中は分岐先のステータス・タイプ・固有技・特性になり、${20}秒ほどで解除、クールタイム後に再使用できます。どのキャラに分岐するかは装備したカードで決まります。EXカードは分岐時に周囲へ大ダメージ＋回復、常時ステータスアップが付きます。</p>
      <h3>育成</h3>
      <p>戦闘でEXP・素材を集め、キャラの「軌跡ボード」のマスを順番に解放。ステータス強化・レベル上限解放・技/効果スロット・特性2・必殺強化、最後に夢特性と極オーラが解放されます。</p>
      <h3>ステータス</h3>
      <p>シートのH・A・B・C・D・S（種族値）からポケモン式で実数値を計算。A≧Cのキャラは近接、C＞Aは遠距離。タイプ相性はシートの相性表どおりです（無効は「ほぼ無効」に緩和）。</p>
    </section>
    <section><h3>オプション</h3>
      <label class="chk"><input type="checkbox" id="optHint" ${s.settings.hints !== false ? 'checked' : ''}> 戦闘中に操作ヒントを表示</label></section>
    <section><h3>セーブデータ</h3>
      <p class="muted small">ブラウザに自動保存されます。別の端末へ移す時はエクスポート文字列をコピーしてください。</p>
      <div class="row"><button class="btn" id="exp">エクスポート</button><button class="btn" id="imp">インポート</button><button class="btn danger" id="rst">データ初期化</button></div>
      <textarea id="saveTxt" rows="3" placeholder="ここにセーブ文字列"></textarea></section>
    <p class="muted small center">全界軌跡AT ／ キャラクター・設定：オリジナル（スプレッドシートより）</p>`);
  document.getElementById('optHint').onchange = (e) => { s.settings.hints = e.target.checked; SV.save(); };
  const ta = document.getElementById('saveTxt');
  document.getElementById('exp').onclick = () => { ta.value = SV.exportSave(); ta.select(); toast('セーブ文字列を出力しました'); };
  document.getElementById('imp').onclick = () => { try { SV.importSave(ta.value); toast('読み込みました'); go('home'); } catch (e) { toast('読み込み失敗：' + esc(e.message)); } };
  document.getElementById('rst').onclick = () => { if (confirm('セーブデータを初期化します。元に戻せません。よろしいですか？')) { SV.reset(); toast('初期化しました'); go('home'); } };
}

export function boot() {
  SV.load();
  go('title');
}
