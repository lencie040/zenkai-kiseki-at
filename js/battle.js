// 3Dアクションバトル（Three.js）
import * as THREE from 'three';
import { CHARS, typeMult, BAL, buildEnemySpec } from './game.js';
import { kanjiCanvas, imgPath, typeColor, clamp, portraitHTML, esc, charColors } from './util.js';

const ARENA_R = 23;
const UP = new THREE.Vector3(0, 1, 0);
const tmpV = new THREE.Vector3();

// ---------- テクスチャ ----------
const texCache = new Map();
const loader = new THREE.TextureLoader();
function charTex(ch) {
  if (texCache.has(ch.id)) return texCache.get(ch.id);
  const kt = new THREE.CanvasTexture(kanjiCanvas(ch, 256));
  kt.colorSpace = THREE.SRGBColorSpace;
  const entry = { tex: kt, flip: kt, aspect: 1, isImg: false, listeners: [] };
  texCache.set(ch.id, entry);
  const src = imgPath(ch);
  if (src) {
    loader.load(src, (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      const f = t.clone();
      f.wrapS = THREE.RepeatWrapping; f.repeat.x = -1; f.offset.x = 1; f.needsUpdate = true;
      entry.tex = t; entry.flip = f; entry.isImg = true;
      entry.aspect = t.image.width / t.image.height || 1;
      entry.listeners.forEach((fn) => fn());
    }, undefined, () => {});
  }
  return entry;
}
let dotTex = null;
function getDotTex() {
  if (dotTex) return dotTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  dotTex = new THREE.CanvasTexture(c);
  return dotTex;
}
function gridTex(color) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = color; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(255,255,255,0.13)'; g.lineWidth = 2;
  for (let i = 0; i <= 256; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(256, i); g.stroke(); }
  g.fillStyle = 'rgba(0,0,0,0.08)';
  for (let i = 0; i < 40; i++) g.fillRect(Math.random() * 256, Math.random() * 256, 6, 6);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(10, 10);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const CHAPTER_THEME = {
  '1-1': ['#24597a', '#0b1d2e'], '1-2': ['#8a7a2a', '#221d08'], '1-3': ['#8a6a44', '#24190c'],
  '2-1': ['#4b3f8f', '#0e0b24'], 'EV-0': ['#8f3f6a', '#240b1a'],
};

// ---------- ユニット ----------
class Unit {
  constructor(b, spec, team, pos) {
    this.b = b; this.spec = spec; this.team = team; this.role = spec.role || 'player';
    this.form = spec.base; this.formKey = 'base';
    this.maxHp = this.form.maxHp; this.hp = this.maxHp;
    this.pos = pos.clone(); this.vel = new THREE.Vector3(); this.face = new THREE.Vector3(0, 0, team === 'ally' ? -1 : 1);
    this.radius = this.role === 'boss' ? 1.4 : this.role === 'elite' ? 0.95 : 0.75;
    this.cds = { atk: 0, s0: 2, s1: 3, s2: 4, dodge: 0, ai: 0, ult: 10 };
    this.combo = 0; this.comboT = 0; this.gauge = 0;
    this.branchCd = BAL.BRANCH_FIRST_READY; this.branchCdMax = BAL.BRANCH_FIRST_READY; this.branchT = 0;
    this.inv = 0; this.dashT = 0; this.dashV = new THREE.Vector3(); this.dashHit = null; this.dashAct = null;
    this.stun = 0; this.statuses = {}; this.dotT = 0; this.buffs = []; this.hitsTaken = 0;
    this.alive = true; this.summoned = false; this.flash = 0; this.windup = null; this.moving = false;
    this.lifeT = Infinity; this.hitCount = 0; this.dodgedArea = new Set();
    this.build();
    // 登場時特性
    for (const p of this.passives()) {
      if (p.k === 'startShield') this.addBuff('shield', p.v, 10);
    }
  }
  passives() {
    const p = this.spec.passives || [];
    return this.formKey === 'branch' ? [...p, ...(this.spec.branch.passives || [])] : p;
  }
  build() {
    const b = this.b;
    this.g = new THREE.Group();
    const h = this.role === 'boss' ? 3.8 : this.role === 'elite' ? 2.8 : this.team === 'ally' ? 2.4 : 2.1;
    this.h = h;
    const glowMat = new THREE.SpriteMaterial({ map: getDotTex(), color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 });
    this.glow = new THREE.Sprite(glowMat);
    this.glow.center.set(0.5, 0.25); this.glow.scale.set(h * 1.8, h * 1.8, 1);
    this.g.add(this.glow);
    this.mat = new THREE.SpriteMaterial({ transparent: true, alphaTest: 0.05 });
    this.sprite = new THREE.Sprite(this.mat);
    this.sprite.center.set(0.5, 0);
    this.g.add(this.sprite);
    this.applyTexture();
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(this.radius * 1.05, 24), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.02;
    this.g.add(shadow);
    const ringColor = this.team === 'ally' ? 0x4fc3ff : this.role === 'boss' ? 0xff2a6a : 0xff5a4f;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(this.radius * 0.95, this.radius * 1.15, 40), new THREE.MeshBasicMaterial({ color: ringColor, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.04;
    this.g.add(this.ring);
    if (this.role !== 'boss') {
      const w = 1.5;
      this.hpBg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x111111, transparent: true, opacity: 0.7, depthTest: false }));
      this.hpBg.center.set(0, 0.5); this.hpBg.scale.set(w, 0.13, 1); this.hpBg.position.set(-w / 2, h + 0.35, 0);
      this.hpFill = new THREE.Sprite(new THREE.SpriteMaterial({ color: this.team === 'ally' ? 0x5dff8a : 0xff5a5a, depthTest: false }));
      this.hpFill.center.set(0, 0.5); this.hpFill.scale.set(w, 0.1, 1); this.hpFill.position.set(-w / 2, h + 0.35, 0.01);
      this.hpFill.renderOrder = 11; this.hpBg.renderOrder = 10; this.hpW = w;
      this.g.add(this.hpBg, this.hpFill);
    }
    this.g.position.copy(this.pos);
    b.scene.add(this.g);
    if (this.spec.dream) this.setAura('#ffd34f', 0.5);
  }
  applyTexture() {
    const ch = this.form.ch;
    const t = charTex(ch);
    this.tex = t;
    const set = () => {
      if (this.tex !== t) return;
      this.mat.map = this.face.x < -0.1 && t.isImg ? t.flip : t.tex;
      this.mat.needsUpdate = true;
      const w = this.h * t.aspect;
      this.sprite.scale.set(Math.min(w, this.h * 1.6), this.h, 1);
    };
    set();
    if (!t.isImg && imgPath(ch)) t.listeners.push(set);
    this.glow.material.color.set(typeColor(this.form.types[0]));
  }
  setAura(color, opacity) { this.auraColor = color; this.auraOp = opacity; this.glow.material.color.set(color); }
  stat(k) {
    let m = 1;
    for (const p of this.passives()) if (p.k === 'statUp' && p.stat === k) m += p.v;
    for (const bf of this.buffs) if (bf.k === 'stat' && bf.stat === k) m += bf.v;
    if (k === 'S' && (this.statuses.para || this.statuses.slow)) m *= 0.55;
    if (k === 'S') for (const p of this.passives()) if (p.k === 'untilHit' && p.stat === 'S' && this.hitsTaken < p.hits) m *= p.v;
    return this.form.stats[k] * m;
  }
  speed() { return clamp(4.6 + this.stat('S') / 45, 4, 10.5) * (this.windup ? 0.15 : 1); }
  atkInterval() { return clamp(0.46 - this.stat('S') / 1400, 0.26, 0.46) * (this.statuses.para ? 1.4 : 1); }
  dmgMult(type) {
    let m = 1;
    const hpR = this.hp / this.maxHp;
    for (const bf of this.buffs) if (bf.k === 'atk' || bf.k === 'field') m *= 1 + bf.v;
    for (const p of this.passives()) {
      if (p.k === 'lowHpDmg' && hpR <= 0.5) m *= p.v;
      if (p.k === 'highHpDmg' && hpR >= 0.5) m *= p.v;
      if (p.k === 'untilHit' && p.stat === 'dmg' && this.hitsTaken < p.hits) m *= p.v;
      if (p.k === 'typeBoost' && (!p.type || p.type === type)) m *= p.v;
    }
    const ex = this.spec.extra || {};
    if (ex.type && ex.type[type]) m *= 1 + ex.type[type];
    if (this.formKey === 'branch' && this.spec.branch.ex) m *= 1.15;
    if (this.spec.dream) m *= 1.05;
    return m;
  }
  takenMult() {
    let m = 1;
    for (const bf of this.buffs) { if (bf.k === 'shield') m *= 1 - bf.v; if (bf.k === 'defDown') m *= 1 + bf.v; }
    for (const p of this.passives()) {
      if (p.k === 'dmgCut' && (!p.cond || (p.cond === 'fullHp' && this.hp >= this.maxHp))) m *= 1 - p.v;
    }
    return m;
  }
  evadeChance() {
    let e = 0;
    for (const p of this.passives()) {
      if (p.k === 'evade') e += p.v;
      if (p.k === 'lowHpEvade' && this.hp / this.maxHp <= 0.5) e += p.v;
    }
    return Math.min(0.5, e);
  }
  addBuff(k, v, t, extra = {}) {
    const old = this.buffs.find((b) => b.k === k && b.stat === extra.stat);
    if (old) { old.t = Math.max(old.t, t); old.v = Math.max(old.v, v); return; }
    this.buffs.push({ k, v, t, ...extra });
  }
  setStatus(s) {
    const boss = this.role === 'boss';
    const dur = { burn: 5, poison: 6, curse: 8, para: 4, slow: 3, freeze: boss ? 0.6 : 1.6, flinch: boss ? 0.15 : 0.4 }[s] || 2;
    this.statuses[s] = Math.max(this.statuses[s] || 0, dur);
    if (s === 'freeze' || s === 'flinch') { this.stun = Math.max(this.stun, dur); this.cancelWindup(); }
  }
  cancelWindup() {
    if (this.windup && this.role !== 'boss') { this.b.removeTele(this.windup.tele); this.windup = null; }
  }
  get isLeader() { return this.b.leader === this; }
  // 世界線分岐
  canBranch() { return this.alive && this.spec.branch && this.branchT <= 0 && this.branchCd <= 0 && this.stun <= 0; }
  doBranch() {
    if (!this.canBranch()) return false;
    const br = this.spec.branch;
    const ratio = this.hp / this.maxHp;
    this.formKey = 'branch'; this.form = br.form;
    this.maxHp = this.form.maxHp; this.hp = Math.max(1, Math.round(this.maxHp * ratio));
    this.branchT = br.duration;
    this.applyTexture();
    this.setAura(typeColor(this.form.types[0]), 0.75);
    this.b.onBranch(this, true);
    if (br.ex) {
      this.b.areaDamage(this, this.pos, 7, { name: 'EXアクション', power: 150, cat: this.form.style === 'melee' ? '物理' : '特殊', type: this.form.types[0] });
      this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.2);
      this.inv = Math.max(this.inv, 2);
    }
    return true;
  }
  endBranch() {
    const ratio = this.hp / this.maxHp;
    this.formKey = 'base'; this.form = this.spec.base;
    this.maxHp = this.form.maxHp; this.hp = Math.max(1, Math.round(this.maxHp * ratio));
    this.branchCd = this.branchCdMax = this.spec.branch.cooldown;
    this.applyTexture();
    if (this.spec.dream) this.setAura('#ffd34f', 0.5); else this.setAura('#ffffff', 0);
    this.b.onBranch(this, false);
  }
  skills() {
    const cs = this.spec.cardSkills || [];
    return [this.form.innate, cs[0], cs[1]];
  }
  ultAct() {
    const a = { ...(this.spec.ultCard || this.form.ult) };
    a.power *= 1 + (this.spec.ultBoost || 0);
    if (this.spec.ultCard && (this.spec.ultCard.owners || []).includes(this.form.ch.id)) { a.power *= 1.3; a.owner = true; }
    return a;
  }
  dispose() { this.b.scene.remove(this.g); this.g.traverse((o) => { o.geometry?.dispose(); if (o.material && o.material !== this.mat) o.material.dispose?.(); }); }
}

// ---------- バトル本体 ----------
export class Battle {
  constructor(container, { party, stage, waves, onEnd, settings }) {
    this.el = container; this.stage = stage; this.wavesDef = waves.waves; this.hard = waves.hard; this.onEnd = onEnd;
    this.settings = settings || {};
    this.units = []; this.projs = []; this.fx = []; this.teles = []; this.timers = []; this.floats = [];
    this.wave = -1; this.time = 0; this.kills = 0; this.branchUses = 0; this.ultUses = 0; this.koAllies = 0;
    this.timeScale = 1; this.slowT = 0; this.freezeT = 0; this.shakeT = 0; this.shakeA = 0; this.over = false; this.paused = false;
    this.keys = {}; this.joy = new THREE.Vector2(); this.atkHeld = false;
    this.initThree();
    this.initHUD();
    const n = party.length;
    party.forEach((spec, i) => {
      const a = (i - (n - 1) / 2) * 2.2;
      this.units.push(new Unit(this, spec, 'ally', new THREE.Vector3(a, 0, 6)));
    });
    this.leader = this.allies()[0];
    this.buildPartyHUD();
    this.bindInput();
    this.banner(`${esc(stage.name)}`, this.hard ? '高難易度' : `推奨Lv ${waves.lv}`, 1600);
    this.later(1.2, () => this.nextWave());
    this.last = performance.now();
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
    window.__zkBattle = this; // デバッグ用
  }
  // ===== 初期化 =====
  initThree() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.el.appendChild(this.renderer.domElement);
    this.renderer.domElement.className = 'b-canvas';
    const theme = CHAPTER_THEME[`${this.stage.season}-${this.stage.chapter}`] || ['#3a4a6a', '#0c1020'];
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(theme[1]);
    this.scene.fog = new THREE.Fog(theme[1], 30, 70);
    this.camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 200);
    this.camOff = new THREE.Vector3(0, 15, 12);
    this.camPos = new THREE.Vector3(0, 15, 18);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.1));
    const dl = new THREE.DirectionalLight(0xffffff, 1.2); dl.position.set(8, 20, 10); this.scene.add(dl);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(ARENA_R + 1, 72), new THREE.MeshStandardMaterial({ map: gridTex(theme[0]), roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2; this.scene.add(floor);
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), new THREE.MeshStandardMaterial({ color: new THREE.Color(theme[1]).multiplyScalar(1.6), roughness: 1 }));
    outer.rotation.x = -Math.PI / 2; outer.position.y = -0.05; this.scene.add(outer);
    const edge = new THREE.Mesh(new THREE.TorusGeometry(ARENA_R + 0.6, 0.12, 8, 96), new THREE.MeshBasicMaterial({ color: 0x9fe8ff }));
    edge.rotation.x = Math.PI / 2; edge.position.y = 0.1; this.scene.add(edge);
    // 柱（軌跡の石柱）
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * Math.PI * 2;
      const hgt = 2 + (i % 3) * 1.4;
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.8, hgt, 8), new THREE.MeshStandardMaterial({ color: 0x6a7088, roughness: 0.7 }));
      p.position.set(Math.cos(a) * (ARENA_R + 3), hgt / 2, Math.sin(a) * (ARENA_R + 3));
      const top = new THREE.Mesh(new THREE.OctahedronGeometry(0.45), new THREE.MeshBasicMaterial({ color: new THREE.Color(theme[0]).offsetHSL(0, 0.3, 0.35) }));
      top.position.set(p.position.x, hgt + 0.7, p.position.z);
      top.userData.spin = 0.5 + Math.random();
      this.scene.add(p, top);
      (this.spinners ||= []).push(top);
    }
    this.onResize = () => {
      const W = this.el.clientWidth, H = this.el.clientHeight;
      this.renderer.setSize(W, H); this.camera.aspect = W / H; this.camera.updateProjectionMatrix();
      this.camOff.set(0, W / H < 1 ? 21 : 15, W / H < 1 ? 15 : 12);
    };
    window.addEventListener('resize', this.onResize);
    this.onResize();
  }
  initHUD() {
    const d = document.createElement('div');
    d.className = 'b-hud';
    d.innerHTML = `
      <div class="b-top"><div class="b-stage">${esc(this.stage.name)}${this.hard ? ' <span class="hardtag">HARD</span>' : ''}</div>
        <div class="b-wave">WAVE 1/3</div><div class="b-time">0:00</div><button class="b-auto">AUTO</button><button class="b-pause" aria-label="ポーズ">II</button></div>
      <div class="b-boss hidden"><div class="b-boss-name"></div><div class="b-boss-bar"><i></i><b></b></div></div>
      <div class="b-party"></div>
      <div class="b-joy"><div class="b-joy-base"><div class="b-joy-knob"></div></div></div>
      <div class="b-btns">
        <button class="bt bt-branch" data-act="branch"><span class="nm">分岐</span><span class="key">B</span><i class="cd"></i></button>
        <button class="bt bt-ult" data-act="ult"><span class="nm">必殺</span><span class="key">U</span><i class="cd"></i></button>
        <button class="bt bt-s2" data-act="s2"><span class="nm"></span><span class="key">I</span><i class="cd"></i></button>
        <button class="bt bt-s1" data-act="s1"><span class="nm"></span><span class="key">L</span><i class="cd"></i></button>
        <button class="bt bt-s0" data-act="s0"><span class="nm"></span><span class="key">K</span><i class="cd"></i></button>
        <button class="bt bt-dodge" data-act="dodge"><span class="nm">回避</span><span class="key">Space</span><i class="cd"></i></button>
        <button class="bt bt-atk" data-act="atk"><span class="nm">攻撃</span><span class="key">J</span></button>
      </div>
      <div class="b-hint">移動 WASD／攻撃 J・クリック／技 K L I／必殺 U／回避 Space／世界線分岐 B／操作切替 Q</div>
      <div class="b-float"></div>
      <div class="b-banner"></div>
      <div class="b-cutin"></div>
      <div class="b-flash"></div>
      <div class="b-pausemenu hidden"><div class="panel"><h2>ポーズ</h2><button data-pm="resume" class="btn primary">再開</button><button data-pm="retire" class="btn">リタイア</button></div></div>`;
    this.el.appendChild(d);
    this.hud = d;
    this.$ = (s) => d.querySelector(s);
    this.floatBox = this.$('.b-float');
    if (this.settings.hints === false) this.$('.b-hint').remove();
  }
  buildPartyHUD() {
    const box = this.$('.b-party');
    box.innerHTML = this.allies().map((u, i) => `
      <div class="pm" data-i="${i}">${portraitHTML(u.form.ch, 'pm-pt')}
        <div class="pm-info"><div class="pm-name">${esc(u.form.ch.name)}</div>
        <div class="pm-hp"><i></i></div><div class="pm-gauge"><i></i></div><div class="pm-br"></div></div></div>`).join('');
    box.querySelectorAll('.pm').forEach((el) => el.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      const u = this.allies()[Number(el.dataset.i)];
      if (u && u.alive) this.setLeader(u);
    }));
    this.partyEls = [...box.querySelectorAll('.pm')];
    this.updateSkillLabels();
  }
  refreshPartyPortrait(u) {
    const i = this.allies().indexOf(u);
    const el = this.partyEls?.[i];
    if (!el) return;
    el.querySelector('.pm-pt').outerHTML = portraitHTML(u.form.ch, 'pm-pt');
    el.querySelector('.pm-name').textContent = u.form.ch.name;
  }
  updateSkillLabels() {
    const u = this.leader;
    if (!u) return;
    const sk = u.skills();
    ['s0', 's1', 's2'].forEach((k, i) => {
      const b = this.$('.bt-' + k);
      b.querySelector('.nm').textContent = sk[i] ? sk[i].name : '―';
      b.classList.toggle('empty', !sk[i]);
      if (sk[i]) b.style.setProperty('--tc', typeColor(sk[i].type));
    });
    this.$('.bt-ult').querySelector('.nm').textContent = u.ultAct().name;
    this.$('.bt-branch').classList.toggle('empty', !u.spec.branch);
    this.$('.bt-branch .nm').textContent = u.spec.branch ? (u.formKey === 'branch' ? '分岐中' : '世界線分岐') : '分岐なし';
  }
  setLeader(u) {
    if (this.leader === u) return;
    this.leader = u;
    this.updateSkillLabels();
    this.float(u.pos, '操作切替', '#9fe8ff', 1.2);
  }
  allies() { return this.units.filter((u) => u.team === 'ally' && !u.summoned); }
  living(team) { return this.units.filter((u) => u.alive && u.team === team); }
  // ===== 入力 =====
  bindInput() {
    const map = { KeyJ: 'atk', KeyK: 's0', Digit1: 's0', KeyL: 's1', Digit2: 's1', KeyI: 's2', Digit3: 's2', KeyU: 'ult', Space: 'dodge', ShiftLeft: 'dodge', KeyB: 'branch', KeyQ: 'switch' };
    this.onKey = (e) => {
      if (this.over) return;
      const down = e.type === 'keydown';
      if (down && (e.code === 'Escape' || e.code === 'KeyP')) { this.togglePause(); return; }
      this.keys[e.code] = down;
      const act = map[e.code];
      if (act) {
        e.preventDefault();
        if (act === 'atk') this.atkHeld = down;
        else if (down && !e.repeat) this.act(act);
      }
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    };
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKey);
    const cv = this.renderer.domElement;
    this.onMouse = (e) => { if (e.pointerType === 'mouse' && e.button === 0) this.atkHeld = e.type === 'pointerdown'; };
    cv.addEventListener('pointerdown', this.onMouse);
    window.addEventListener('pointerup', this.onMouse);
    // ボタン
    this.hud.querySelectorAll('.bt').forEach((b) => {
      const act = b.dataset.act;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (act === 'atk') this.atkHeld = true; else this.act(act); });
      if (act === 'atk') ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => b.addEventListener(ev, () => (this.atkHeld = false)));
    });
    this.$('.b-pause').addEventListener('click', () => this.togglePause());
    this.$('.b-auto').addEventListener('click', () => { this.auto = !this.auto; this.$('.b-auto').classList.toggle('on', this.auto); });
    this.hud.querySelectorAll('[data-pm]').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.pm === 'resume') this.togglePause();
      else { this.togglePause(); this.finish(false, true); }
    }));
    // ジョイスティック
    const joy = this.$('.b-joy'), base = this.$('.b-joy-base'), knob = this.$('.b-joy-knob');
    let jid = null, ox = 0, oy = 0;
    joy.addEventListener('pointerdown', (e) => {
      jid = e.pointerId; joy.setPointerCapture(jid);
      const r = joy.getBoundingClientRect();
      ox = e.clientX; oy = e.clientY;
      base.style.left = (e.clientX - r.left) + 'px'; base.style.top = (e.clientY - r.top) + 'px';
      joy.classList.add('on');
    });
    joy.addEventListener('pointermove', (e) => {
      if (e.pointerId !== jid) return;
      let dx = e.clientX - ox, dy = e.clientY - oy;
      const l = Math.hypot(dx, dy), m = 50;
      if (l > m) { dx *= m / l; dy *= m / l; }
      knob.style.transform = `translate(${dx}px,${dy}px)`;
      this.joy.set(dx / m, dy / m);
    });
    const end = (e) => { if (e.pointerId !== jid) return; jid = null; this.joy.set(0, 0); knob.style.transform = ''; joy.classList.remove('on'); };
    joy.addEventListener('pointerup', end); joy.addEventListener('pointercancel', end);
  }
  togglePause() {
    if (this.over) return;
    this.paused = !this.paused;
    this.$('.b-pausemenu').classList.toggle('hidden', !this.paused);
  }
  act(a) {
    const u = this.leader;
    if (!u || !u.alive || this.paused) return;
    if (a === 'switch') {
      const al = this.allies().filter((x) => x.alive);
      if (al.length > 1) this.setLeader(al[(al.indexOf(u) + 1) % al.length]);
      return;
    }
    if (a === 'dodge') return this.dodge(u, this.inputDir());
    if (a === 'branch') {
      if (!u.spec.branch) { this.float(u.pos, '分岐カード未装備', '#aaa', 1); return; }
      if (u.doBranch()) this.updateSkillLabels();
      return;
    }
    if (a === 'ult') return this.useUlt(u);
    const i = { s0: 0, s1: 1, s2: 2 }[a];
    if (i != null) this.useSkill(u, i);
  }
  inputDir() {
    const k = this.keys;
    let x = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
    let z = (k.KeyS || k.ArrowDown ? 1 : 0) - (k.KeyW || k.ArrowUp ? 1 : 0);
    x += this.joy.x; z += this.joy.y;
    const v = new THREE.Vector3(x, 0, z);
    if (v.lengthSq() > 1) v.normalize();
    return v;
  }
  // ===== 時間 =====
  later(t, fn) { this.timers.push({ t, fn }); }
  slow(scale, t) { this.timeScale = scale; this.slowT = t; }
  shake(a, t) { this.shakeA = Math.max(this.shakeA, a); this.shakeT = Math.max(this.shakeT, t); }
  loop(now) {
    this.raf = requestAnimationFrame(this.loop);
    const real = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (this.paused) { this.renderer.render(this.scene, this.camera); return; }
    if (this.slowT > 0) { this.slowT -= real; if (this.slowT <= 0) this.timeScale = 1; }
    let dt = real * this.timeScale;
    if (this.freezeT > 0) { this.freezeT -= real; dt = 0; }
    this.update(dt, real);
    this.render(real);
  }
  update(dt, real) {
    if (!this.over) this.time += dt;
    for (const t of this.timers) t.t -= dt;
    const due = this.timers.filter((t) => t.t <= 0);
    this.timers = this.timers.filter((t) => t.t > 0);
    due.forEach((t) => t.fn());
    for (const u of this.units) if (u.alive) this.updateUnit(u, dt);
    this.separate();
    this.updateProjs(dt);
    this.updateTeles(dt);
    this.updateFx(dt, real);
    if (!this.over) this.checkEnd(dt);
  }
  updateUnit(u, dt) {
    for (const k in u.cds) if (u.cds[k] > 0) u.cds[k] -= dt;
    u.inv = Math.max(0, u.inv - dt); u.flash = Math.max(0, u.flash - dt); u.comboT -= dt;
    if (u.comboT <= 0) u.combo = 0;
    u.lifeT -= dt;
    if (u.lifeT <= 0) { this.kill(u, null, true); return; }
    // バフ・状態異常
    u.buffs.forEach((b) => (b.t -= dt));
    u.buffs = u.buffs.filter((b) => b.t > 0);
    for (const s in u.statuses) { u.statuses[s] -= dt; if (u.statuses[s] <= 0) delete u.statuses[s]; }
    u.dotT -= dt;
    if (u.dotT <= 0) {
      u.dotT = 0.5;
      const rate = (u.statuses.burn ? 0.015 : 0) + (u.statuses.poison ? 0.012 : 0) + (u.statuses.curse ? 0.01 : 0);
      if (rate > 0) {
        const d = Math.max(1, Math.round(u.maxHp * rate * (u.role === 'boss' ? 0.3 : 1)));
        u.hp -= d; this.float(u.pos, d, '#c58cff', 0.8, true);
        if (u.hp <= 0) { this.kill(u, null); return; }
      }
    }
    if (u.stun > 0) u.stun -= dt;
    // 世界線分岐タイマー
    if (u.branchT > 0) { u.branchT -= dt; if (u.branchT <= 0) { u.endBranch(); if (u.isLeader) this.updateSkillLabels(); } }
    else if (u.branchCd > 0) u.branchCd -= dt;
    // 召喚特性
    if (!u.summonedOnce && u.team === 'ally' && u.hp / u.maxHp <= 0.5 && u.passives().some((p) => p.k === 'summon')) { u.summonedOnce = true; this.summon(u); }
    // ダッシュ
    if (u.dashT > 0) {
      u.dashT -= dt;
      u.pos.addScaledVector(u.dashV, dt);
      if (u.dashAct) {
        for (const e of this.living(u.team === 'ally' ? 'enemy' : 'ally')) {
          if (!u.dashHit.has(e) && e.pos.distanceTo(u.pos) < e.radius + 1.5) { u.dashHit.add(e); this.damage(u, e, u.dashAct); }
        }
      }
      if (u.dashT <= 0) u.dashAct = null;
      this.fxTrail(u);
    } else if (u.stun <= 0) {
      if (u.team === 'ally') { if (u.isLeader && !this.auto) this.controlLeader(u, dt); else this.allyAI(u, dt); }
      else this.enemyAI(u, dt);
    } else u.vel.set(0, 0, 0);
    if (u.dashT <= 0) u.pos.addScaledVector(u.vel, dt);
    const r = Math.hypot(u.pos.x, u.pos.z);
    if (r > ARENA_R - u.radius) u.pos.multiplyScalar((ARENA_R - u.radius) / r);
    u.moving = u.vel.lengthSq() > 0.1;
  }
  separate() {
    const L = this.units.filter((u) => u.alive);
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const a = L[i], b = L[j];
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
      const d = Math.hypot(dx, dz) || 0.01, min = (a.radius + b.radius) * 0.85;
      if (d < min) {
        const push = (min - d) / 2, nx = dx / d, nz = dz / d;
        const wa = a.role === 'boss' ? 0.2 : 1, wb = b.role === 'boss' ? 0.2 : 1;
        a.pos.x -= nx * push * wa; a.pos.z -= nz * push * wa; b.pos.x += nx * push * wb; b.pos.z += nz * push * wb;
      }
    }
  }
  nearest(u, team, maxD = Infinity, from = u.pos) {
    let best = null, bd = maxD;
    for (const e of this.living(team)) { const d = e.pos.distanceTo(from) - e.radius; if (d < bd) { bd = d; best = e; } }
    return best;
  }
  faceTo(u, target) {
    if (!target) return;
    tmpV.subVectors(target.pos, u.pos); tmpV.y = 0;
    if (tmpV.lengthSq() > 0.001) u.face.copy(tmpV.normalize());
  }
  // ===== 操作キャラ =====
  controlLeader(u, dt) {
    const dir = this.inputDir();
    if (dir.lengthSq() > 0.01) { u.vel.copy(dir).multiplyScalar(u.speed()); u.face.copy(dir).normalize(); }
    else u.vel.set(0, 0, 0);
    if (this.atkHeld) this.normalAttack(u);
  }
  // ===== 味方AI =====
  allyAI(u, dt) {
    const foes = this.living('enemy');
    const boss = foes.find((e) => e.role === 'boss');
    let t = boss && boss.pos.distanceTo(u.pos) < 16 ? boss : this.nearest(u, 'enemy');
    // テレグラフ回避
    for (const tl of this.teles) {
      if (tl.owner.team === u.team || u.dodgedArea.has(tl)) continue;
      if (this.inArea(u.pos, tl, u.radius)) {
        u.dodgedArea.add(tl);
        if (u.cds.dodge <= 0 && Math.random() < 0.55) {
          const away = tmpV.subVectors(u.pos, tl.center).setY(0);
          if (away.lengthSq() < 0.01) away.set(Math.random() - 0.5, 0, Math.random() - 0.5);
          this.dodge(u, away.normalize().clone());
          return;
        }
      }
    }
    if (!t) {
      const L = this.leader;
      if (L && L !== u && L.alive && L.pos.distanceTo(u.pos) > 3.5) { tmpV.subVectors(L.pos, u.pos).setY(0).normalize(); u.vel.copy(tmpV).multiplyScalar(u.speed() * 0.9); u.face.copy(tmpV); }
      else u.vel.set(0, 0, 0);
      return;
    }
    const d = t.pos.distanceTo(u.pos) - t.radius;
    if (u.cds.ai <= 0) {
      u.cds.ai = 0.6 + Math.random() * 0.8;
      if (u.canBranch() && (boss || u.hp / u.maxHp < 0.6)) { u.doBranch(); return; }
      if (u.gauge >= 100 && (boss || foes.length >= 2)) { this.useUlt(u); return; }
      const sk = u.skills();
      for (let i = 0; i < 3; i++) {
        const a = sk[i];
        if (!a || u.cds['s' + i] > 0) continue;
        const rng = a.shape === 'bolt' ? 12 : a.shape === 'nova' ? 5 : a.shape === 'buff' ? 99 : 6;
        if (d < rng) { this.useSkill(u, i); return; }
      }
    }
    const want = u.form.style === 'melee' ? 1.4 : 7;
    if (d > want) { tmpV.subVectors(t.pos, u.pos).setY(0).normalize(); u.vel.copy(tmpV).multiplyScalar(u.speed()); u.face.copy(tmpV); }
    else if (u.form.style === 'ranged' && d < 3.5) { tmpV.subVectors(u.pos, t.pos).setY(0).normalize(); u.vel.copy(tmpV).multiplyScalar(u.speed() * 0.7); }
    else u.vel.set(0, 0, 0);
    if (d < (u.form.style === 'melee' ? 2.2 : 11)) this.normalAttack(u, t);
  }
  // ===== 敵AI =====
  enemyAI(u, dt) {
    if (u.windup) { u.vel.set(0, 0, 0); return; }
    const t = this.nearest(u, 'ally');
    if (!t) { u.vel.set(0, 0, 0); return; }
    const d = t.pos.distanceTo(u.pos) - t.radius - u.radius;
    const melee = u.form.style === 'melee';
    const enr = u.role === 'boss' && u.hp / u.maxHp < 0.5 ? 0.7 : 1;
    if (u.role === 'boss' && u.cds.ult <= 0 && d < 16) { this.enemyAttack(u, t, 'ult'); u.cds.ult = 16 * enr; return; }
    if (u.cds.s0 <= 0 && d < 9) {
      if (u.role === 'mob' && Math.random() < 0.5) u.cds.s0 = 4 + Math.random() * 4;
      else { this.enemyAttack(u, t, 'skill'); u.cds.s0 = (u.role === 'boss' ? 6 : 9) * enr + Math.random() * 3; return; }
    }
    const range = melee ? 1.4 : 8;
    if (d > range) { tmpV.subVectors(t.pos, u.pos).setY(0).normalize(); u.vel.copy(tmpV).multiplyScalar(u.speed() * 0.75); u.face.copy(tmpV); }
    else {
      u.vel.set(0, 0, 0);
      this.faceTo(u, t);
      if (u.cds.atk <= 0) { this.enemyAttack(u, t, 'normal'); u.cds.atk = (u.role === 'boss' ? 1.6 : 2.2) * enr + Math.random() * 0.8; }
    }
  }
  enemyAttack(u, t, kind) {
    this.faceTo(u, t);
    const melee = u.form.style === 'melee';
    const cat = melee ? '物理' : '特殊';
    const type = u.form.types[0];
    const boss = u.role === 'boss';
    if (kind === 'normal') {
      const act = { name: '攻撃', power: boss ? 55 : 42, cat, type };
      if (melee) this.tele(u, { shape: 'sector', r: boss ? 4 : 2.6, ang: Math.PI * 0.6, wind: boss ? 0.7 : 0.6, act });
      else this.tele(u, { shape: 'rect', len: 10, w: 1.2, wind: 0.6, act, proj: true });
      return;
    }
    if (kind === 'skill') {
      const a = u.form.innate;
      const act = { ...a, power: a.power * (boss ? 0.8 : 0.65) };
      if (a.shape === 'buff') { this.applyBuff(u, a); return; }
      if (a.shape === 'nova') this.tele(u, { shape: 'circle', r: boss ? 6 : 4.5, wind: 0.95, act, name: a.name });
      else if (a.shape === 'dash') this.tele(u, { shape: 'rect', len: 8, w: u.radius * 2 + 0.6, wind: 0.85, act, dash: true, name: a.name });
      else this.tele(u, { shape: 'rect', len: 13, w: 1.8, wind: 0.8, act, proj: true, name: a.name });
      return;
    }
    // ボス必殺
    const a = u.form.ult;
    const act = { ...a, power: a.power * 0.45 };
    this.announce(u, a.name);
    this.tele(u, { shape: 'circle', r: 7, wind: 1.5, act, at: t.pos.clone(), name: a.name, big: true });
    this.tele(u, { shape: 'circle', r: 4.5, wind: 1.5, act, name: '' });
  }
  // テレグラフ（予兆表示 → 発動）
  tele(owner, o) {
    const color = o.big ? 0xff2266 : 0xff4444;
    const center = (o.at || owner.pos).clone();
    const dir = owner.face.clone();
    let geo, fillGeo;
    if (o.shape === 'circle') { geo = new THREE.CircleGeometry(o.r, 48); }
    else if (o.shape === 'sector') { geo = new THREE.CircleGeometry(o.r, 32, -o.ang / 2, o.ang); }
    else { geo = new THREE.PlaneGeometry(o.w, o.len); geo.translate(0, o.len / 2, 0); }
    fillGeo = geo.clone();
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide });
    const fmat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });
    const m = new THREE.Mesh(geo, mat), f = new THREE.Mesh(fillGeo, fmat);
    const g = new THREE.Group(); g.add(m, f);
    m.rotation.x = f.rotation.x = -Math.PI / 2;
    g.position.set(center.x, 0.06, center.z);
    // 向き：ローカル+Y(平面)→ワールド向き
    const ang = Math.atan2(dir.x, -dir.z);
    if (o.shape === 'sector') g.rotation.y = -ang + Math.PI / 2;
    else if (o.shape === 'rect') g.rotation.y = -ang;
    f.scale.set(0.01, 0.01, 1);
    this.scene.add(g);
    const tl = { owner, ...o, center, dir, mesh: g, fill: f, t: 0 };
    this.teles.push(tl);
    if (!o.at) owner.windup = tl;
    return tl;
  }
  removeTele(tl) {
    if (!tl) return;
    this.scene.remove(tl.mesh);
    tl.mesh.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    this.teles = this.teles.filter((x) => x !== tl);
  }
  inArea(p, tl, rad = 0) {
    const dx = p.x - tl.center.x, dz = p.z - tl.center.z;
    const d = Math.hypot(dx, dz);
    if (tl.shape === 'circle') return d < tl.r + rad;
    if (tl.shape === 'sector') {
      if (d > tl.r + rad) return false;
      if (d < 0.8) return true;
      const dot = (dx * tl.dir.x + dz * tl.dir.z) / d;
      return dot > Math.cos(tl.ang / 2 + 0.15);
    }
    const along = dx * tl.dir.x + dz * tl.dir.z;
    const side = Math.abs(dx * tl.dir.z - dz * tl.dir.x);
    return along > -rad && along < tl.len + rad && side < tl.w / 2 + rad;
  }
  updateTeles(dt) {
    for (const tl of [...this.teles]) {
      if (!tl.owner.alive) { this.removeTele(tl); if (tl.owner.windup === tl) tl.owner.windup = null; continue; }
      tl.t += dt;
      const k = Math.min(1, tl.t / tl.wind);
      if (tl.shape === 'rect') tl.fill.scale.set(1, k, 1); else tl.fill.scale.set(k, k, 1);
      if (!tl.at) { tl.center.copy(tl.owner.pos); tl.mesh.position.set(tl.center.x, 0.06, tl.center.z); }
      if (tl.t >= tl.wind) {
        this.removeTele(tl);
        if (tl.owner.windup === tl) tl.owner.windup = null;
        this.resolveTele(tl);
      }
    }
  }
  resolveTele(tl) {
    const u = tl.owner;
    const col = typeColor(tl.act.type);
    if (tl.proj) {
      this.shoot(u, tl.dir.clone(), tl.act, { speed: 16, r: tl.name ? 0.6 : 0.35, color: col, life: tl.len / 16 + 0.1 });
      return;
    }
    if (tl.dash) { u.dashT = 0.3; u.dashV.copy(tl.dir).multiplyScalar(tl.len / 0.3); }
    for (const e of this.living('ally')) {
      if (this.inArea(e.pos, tl, e.radius * 0.6)) {
        if (e.inv > 0) { this.justDodge(e); continue; }
        this.damage(u, e, tl.act);
      }
    }
    if (tl.shape === 'circle') { this.fxRing(tl.center, col, 0.5, tl.r, 0.4); this.fxBurst(tl.center, col, tl.big ? 40 : 16, tl.r * 1.2, 0.6); if (tl.big) this.shake(0.5, 0.4); }
    else if (tl.shape === 'sector') this.fxSlash(u.pos, tl.dir, col, tl.r, tl.ang);
  }
  justDodge(u) {
    if (u.jdT && this.time - u.jdT < 0.5) return;
    u.jdT = this.time;
    u.gauge = Math.min(100, u.gauge + 15);
    this.float(u.pos, 'JUST回避！', '#7dfcff', 1.4);
    if (u.isLeader) { this.slow(0.3, 0.7); this.flash('rgba(120,240,255,0.25)'); }
  }
  // ===== 行動 =====
  dodge(u, dir) {
    if (u.cds.dodge > 0 || u.stun > 0 || !u.alive) return;
    if (!dir || dir.lengthSq() < 0.01) dir = u.face.clone().negate();
    u.dashT = 0.2; u.dashV.copy(dir).normalize().multiplyScalar(22); u.dashAct = null;
    u.inv = Math.max(u.inv, 0.35);
    u.cds.dodge = 0.9 * (1 - (u.spec.extra?.dodge || 0));
    u.cancelWindup();
  }
  cdMul(u) { return (1 - (u.spec.extra?.cdr || 0)) * (1 - Math.min(0.25, u.stat('S') / 1200)); }
  normalAttack(u, target) {
    if (u.cds.atk > 0 || u.windup) return;
    const melee = u.form.style === 'melee';
    const t = target || this.nearest(u, u.team === 'ally' ? 'enemy' : 'ally', melee ? 5 : 14);
    if (t) this.faceTo(u, t);
    const step = u.combo;
    const power = [30, 30, 46][step];
    const act = { name: '通常攻撃', power, cat: melee ? '物理' : '特殊', type: u.form.types[0], normal: true };
    const col = typeColor(act.type);
    if (melee) {
      const reach = 2.3 + u.radius * 0.4;
      for (const e of this.living(u.team === 'ally' ? 'enemy' : 'ally')) {
        tmpV.subVectors(e.pos, u.pos).setY(0);
        const d = tmpV.length() - e.radius;
        if (d > reach) continue;
        if (d > 0.4 && tmpV.normalize().dot(u.face) < 0.35) continue;
        this.damage(u, e, act);
      }
      this.fxSlash(u.pos, u.face, col, reach + 0.3, step === 2 ? Math.PI * 1.1 : Math.PI * 0.75);
      if (step === 2) u.pos.addScaledVector(u.face, 0.4);
    } else {
      this.shoot(u, u.face.clone(), act, { speed: 22, r: step === 2 ? 0.42 : 0.3, color: col, life: 0.75 });
    }
    u.combo = (step + 1) % 3; u.comboT = 0.9;
    u.cds.atk = u.atkInterval() + (step === 2 ? 0.18 : 0);
    // 列車ダメージ系の特性
    u.hitCount++;
    const train = u.passives().find((p) => p.k === 'trainHit');
    if (train && u.hitCount % 4 === 0) {
      for (const e of this.living('enemy')) if (e.pos.distanceTo(u.pos) < 12) this.fixedDamage(u, e, Math.round(train.v * u.form.L / 40));
      this.fxRing(u.pos, '#ffe27a', 1, 12, 0.5);
    }
  }
  useSkill(u, i) {
    const a = u.skills()[i];
    const key = 's' + i;
    if (!a || u.cds[key] > 0 || u.stun > 0 || u.windup) return;
    u.cds[key] = a.cd * this.cdMul(u);
    if (u.isLeader) this.skillName(u, a);
    this.execAct(u, a);
  }
  execAct(u, a) {
    const foeTeam = u.team === 'ally' ? 'enemy' : 'ally';
    const t = this.nearest(u, foeTeam, 16);
    if (t) this.faceTo(u, t);
    const col = typeColor(a.type);
    if (a.shape === 'buff') return this.applyBuff(u, a);
    if (a.shape === 'dash') {
      u.dashT = 0.24; u.dashV.copy(u.face).multiplyScalar(26); u.dashHit = new Set(); u.dashAct = a; u.inv = Math.max(u.inv, 0.24);
      for (let h = 1; h < a.hits; h++) this.later(0.25 + h * 0.12, () => { const e = this.nearest(u, foeTeam, 3); if (e) this.damage(u, e, a); });
      return;
    }
    if (a.shape === 'bolt') {
      for (let h = 0; h < a.hits; h++) this.later(h * 0.1, () => this.shoot(u, u.face.clone(), a, { speed: 24, r: 0.6, color: col, life: 0.8, splash: 1.8 }));
      return;
    }
    if (a.shape === 'nova') {
      for (let h = 0; h < a.hits; h++) this.later(h * 0.15, () => this.areaDamage(u, u.pos, 5.5, a));
    }
  }
  applyBuff(u, a) {
    const b = a.buff;
    const col = typeColor(a.type);
    const team = this.living(u.team);
    if (b.kind === 'heal') {
      for (const x of b.party ? team : [u]) { const h = Math.round(x.maxHp * b.v); x.hp = Math.min(x.maxHp, x.hp + h); this.float(x.pos, '+' + h, '#6dff9a', 1); }
    } else if (b.kind === 'shield') u.addBuff('shield', b.v, b.t);
    else if (b.kind === 'atk') u.addBuff('atk', b.v, b.t);
    else if (b.kind === 'field') for (const x of team) x.addBuff('field', b.v, b.t);
    else if (b.kind === 'debuff') for (const e of this.living(u.team === 'ally' ? 'enemy' : 'ally')) if (e.pos.distanceTo(u.pos) < 9) e.addBuff('defDown', b.v, b.t);
    this.fxPillar(u.pos, col, 1.2, 4, 0.7);
    this.fxBurst(u.pos, col, 24, 3, 0.8);
    this.float(u.pos, a.name, col, 1.2);
  }
  useUlt(u) {
    if (u.gauge < 100 || u.stun > 0 || !u.alive) return;
    u.gauge = 0;
    const a = u.ultAct();
    if (u.team === 'ally') this.ultUses++;
    const run = () => {
      if (!u.alive) return;
      const foe = u.team === 'ally' ? 'enemy' : 'ally';
      const t = this.nearest(u, foe, 30);
      const at = t ? t.pos.clone() : u.pos.clone().addScaledVector(u.face, 4);
      if (t) this.faceTo(u, t);
      const col = typeColor(a.type);
      u.inv = Math.max(u.inv, 1.2);
      if (a.shape === 'rush') {
        for (let i = 0; i < 6; i++) this.later(i * 0.1, () => {
          const tt = this.nearest(u, foe, 30);
          const c = tt ? tt.pos : at;
          const ang = Math.random() * Math.PI * 2;
          u.pos.set(c.x + Math.cos(ang) * 1.6, 0, c.z + Math.sin(ang) * 1.6);
          this.fxSlash(c, new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang)), col, 3, Math.PI);
          this.areaDamage(u, c, 4, { ...a, power: a.power / 8 }, true);
        });
        this.later(0.7, () => { this.areaDamage(u, at, 8, { ...a, power: a.power / 4 }); this.fxPillar(at, col, 3, 14, 0.9); this.shake(0.8, 0.5); });
      } else {
        this.fxPillar(at, col, 2.5, 18, 1.1);
        this.later(0.35, () => {
          for (let h = 0; h < Math.max(1, a.hits); h++) this.later(h * 0.15, () => this.areaDamage(u, at, 8, { ...a, power: a.power / Math.max(1, a.hits) }));
          this.fxBurst(at, col, 80, 10, 1.2); this.fxRing(at, col, 1, 10, 0.6); this.shake(0.9, 0.6);
        });
      }
      if (a.drain) this.later(0.8, () => (u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.15)));
    };
    if (u.isLeader) { this.cutin(u, a.name, a.owner ? '専用必殺技' : '必殺技', typeColor(a.type)); this.freezeT = 1.1; this.later(0.01, run); }
    else { this.float(u.pos, a.name, typeColor(a.type), 1.6, false, true); run(); }
  }
  shoot(u, dir, act, o) {
    const geo = new THREE.SphereGeometry(o.r, 12, 10);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: o.color }));
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: getDotTex(), color: o.color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    glow.scale.set(o.r * 5, o.r * 5, 1);
    m.add(glow);
    m.position.set(u.pos.x, 1.1, u.pos.z).addScaledVector(dir, u.radius + 0.3);
    this.scene.add(m);
    this.projs.push({ m, owner: u, team: u.team, dir: dir.normalize(), act, speed: o.speed, r: o.r, life: o.life, splash: o.splash || 0, color: o.color });
  }
  updateProjs(dt) {
    for (const p of [...this.projs]) {
      p.life -= dt;
      p.m.position.addScaledVector(p.dir, p.speed * dt);
      let hit = null;
      for (const e of this.living(p.team === 'ally' ? 'enemy' : 'ally')) {
        const dx = e.pos.x - p.m.position.x, dz = e.pos.z - p.m.position.z;
        if (Math.hypot(dx, dz) < e.radius + p.r) { hit = e; break; }
      }
      if (hit || p.life <= 0) {
        if (hit) {
          if (hit.inv > 0 && p.team === 'enemy') this.justDodge(hit);
          else if (p.splash) this.areaDamage(p.owner, p.m.position, p.splash, p.act);
          else this.damage(p.owner, hit, p.act);
          this.fxBurst(p.m.position, p.color, 10, 3, 0.35);
        }
        this.scene.remove(p.m); p.m.geometry.dispose();
        this.projs = this.projs.filter((x) => x !== p);
      }
    }
  }
  areaDamage(u, center, r, act, quiet) {
    const foe = u.team === 'ally' ? 'enemy' : 'ally';
    for (const e of this.living(foe)) if (e.pos.distanceTo(center) < r + e.radius) this.damage(u, e, act);
    if (!quiet) { this.fxRing(center, typeColor(act.type), 0.5, r, 0.45); this.fxBurst(center, typeColor(act.type), 30, r, 0.6); }
  }
  // ===== ダメージ =====
  damage(src, tgt, act) {
    if (!tgt.alive || !src) return 0;
    if (tgt.inv > 0) return 0;
    if (Math.random() < tgt.evadeChance()) { this.float(tgt.pos, 'MISS', '#ddd', 0.8); return 0; }
    const L = src.form.L;
    let atk, def;
    if (act.cat === '物理') { atk = src.stat('A'); def = tgt.stat('B'); }
    else if (act.cat === '特殊') { atk = src.stat('C'); def = tgt.stat('D'); }
    else { atk = Math.max(src.stat('A'), src.stat('C')); def = act.cat === '反質' ? Math.min(tgt.stat('B'), tgt.stat('D')) : (tgt.stat('B') + tgt.stat('D')) / 2; }
    const base = ((2 * L / 5 + 2) * act.power * atk / Math.max(1, def)) / 50 + 2;
    let eff = typeMult(act.type, tgt.form.types);
    if (eff === 0) eff = BAL.IMMUNE_FLOOR;
    const stab = src.form.types.includes(act.type) ? 1.5 : 1;
    let critR = 0.05 + (src.spec.extra?.crit || 0);
    for (const p of src.passives()) if (p.k === 'crit') critR += p.v;
    const crit = Math.random() < critR;
    let dmg = base * stab * eff * (crit ? 1.5 : 1) * (0.9 + Math.random() * 0.15) * src.dmgMult(act.type) * tgt.takenMult();
    dmg *= src.team === 'enemy' ? BAL.DMG_ENEMY : BAL.DMG_PLAYER;
    dmg = Math.max(1, Math.round(dmg));
    tgt.hp -= dmg; tgt.flash = 0.1; tgt.hitsTaken++;
    // ノックバック・のけぞり
    if (tgt.role !== 'boss') {
      tmpV.subVectors(tgt.pos, src.pos).setY(0);
      if (tmpV.lengthSq() > 0.001) tgt.pos.addScaledVector(tmpV.normalize(), act.normal ? 0.15 : 0.5);
      if (!act.normal && tgt.role === 'mob') tgt.cancelWindup();
    }
    const col = tgt.team === 'ally' ? '#ff6b6b' : crit ? '#ffd34f' : '#ffffff';
    this.float(tgt.pos, dmg, col, crit ? 1.35 : 1, true);
    if (eff >= 2) this.float(tgt.pos, '弱点！', '#ffb347', 0.9);
    else if (eff < 1) this.float(tgt.pos, eff <= BAL.IMMUNE_FLOOR ? 'ほぼ無効' : 'いまひとつ', '#9aa', 0.8);
    // ゲージ
    const gb = 1 + (src.spec.extra?.gauge || 0);
    if (!act.ult) src.gauge = Math.min(100, src.gauge + (act.normal ? 2.2 : 4) * gb);
    tgt.gauge = Math.min(100, tgt.gauge + 2.5);
    // 状態異常
    if (act.status && Math.random() < act.status.chance * (act.ult ? 1 : 0.6)) tgt.setStatus(act.status.s);
    for (const p of src.passives()) if (p.k === 'onHit' && Math.random() < p.chance) tgt.setStatus(p.s);
    // 吸収・反動
    let drain = (act.drain || 0) + (src.spec.extra?.drain || 0);
    for (const p of src.passives()) if (p.k === 'drain') drain += p.v;
    if (drain > 0) src.hp = Math.min(src.maxHp, src.hp + dmg * drain);
    if (act.recoil && !act.normal) src.hp = Math.max(1, src.hp - dmg * act.recoil);
    if (act.normal) this.freezeT = Math.max(this.freezeT, 0.025);
    if (tgt.hp <= 0) this.kill(tgt, src);
    return dmg;
  }
  fixedDamage(src, tgt, v) {
    if (!tgt.alive) return;
    tgt.hp -= v; tgt.flash = 0.08;
    this.float(tgt.pos, v, '#ffe27a', 0.9, true);
    if (tgt.hp <= 0) this.kill(tgt, src);
  }
  kill(u, src, silent) {
    if (!u.alive) return;
    u.alive = false; u.hp = 0;
    if (u.windup) this.removeTele(u.windup);
    if (!silent) { this.fxBurst(u.pos, typeColor(u.form.types[0]), 30, 4, 0.8); this.fxRing(u.pos, '#ffffff', 0.3, 3, 0.4); }
    const g = u.g;
    let t = 0;
    this.fx.push({ life: 0.5, update: (f, dt) => { t += dt; g.scale.setScalar(Math.max(0.01, 1 - t * 2)); g.position.y = t * 2; }, end: () => u.dispose() });
    if (u.team === 'enemy') {
      this.kills++;
      if (u.role === 'boss') { this.slow(0.2, 1.2); this.shake(1, 0.6); }
    } else if (!u.summoned) {
      this.koAllies++;
      this.float(u.pos, '戦闘不能', '#ff6b6b', 1.4);
      if (this.leader === u) { const nx = this.allies().find((x) => x.alive); if (nx) this.setLeader(nx); }
    }
  }
  summon(u) {
    const tribe = u.form.ch.tribe;
    const cands = Object.values(CHARS).filter((c) => c.tribe && c.tribe === tribe && c.id !== u.form.ch.id && c.no != null);
    if (!cands.length) return;
    const c = cands[Math.floor(Math.random() * cands.length)];
    const spec = buildEnemySpec(c.id, Math.max(1, Math.floor(u.form.L / 2)), 'mob');
    const s = new Unit(this, spec, 'ally', u.pos.clone().add(new THREE.Vector3(1.5, 0, 1)));
    s.summoned = true; s.lifeT = 20; s.role = 'mob';
    this.units.push(s);
    this.fxPillar(s.pos, '#ffffff', 1.2, 6, 0.6);
    this.float(s.pos, `${c.name} 召喚！`, '#9fe8ff', 1.2);
  }
  // ===== ウェーブ =====
  nextWave() {
    this.wave++;
    const list = this.wavesDef[this.wave];
    this.$('.b-wave').textContent = `WAVE ${this.wave + 1}/${this.wavesDef.length}`;
    if (this.wave > 0) this.banner(`WAVE ${this.wave + 1}`, this.wave === this.wavesDef.length - 1 ? '― BOSS ―' : '', 1200);
    const lead = this.leader?.pos || new THREE.Vector3();
    const startStat = this.allies().flatMap((u) => u.passives().filter((p) => p.k === 'startEnemyStatus'));
    list.forEach((e, i) => {
      const ang = (i / list.length) * Math.PI * 2 + Math.random() * 0.5;
      const r = e.role === 'boss' ? 9 : 10 + Math.random() * 4;
      const p = new THREE.Vector3(lead.x + Math.cos(ang) * r, 0, lead.z + Math.sin(ang) * r);
      const R = Math.hypot(p.x, p.z);
      if (R > ARENA_R - 2) p.multiplyScalar((ARENA_R - 2) / R);
      this.later(0.15 * i, () => {
        const spec = buildEnemySpec(e.id, e.L, e.role);
        const u = new Unit(this, spec, 'enemy', p);
        u.cds.atk = 1 + Math.random(); u.cds.s0 = 3 + Math.random() * 3; u.cds.ult = 8;
        this.units.push(u);
        startStat.forEach((s) => u.setStatus(s.s));
        this.fxPillar(p, '#ff3366', 1, 8, 0.6);
        if (e.role === 'boss') { this.boss = u; this.$('.b-boss').classList.remove('hidden'); this.$('.b-boss-name').innerHTML = `${esc(u.form.ch.name)} <small>Lv${e.L}・${u.form.types.join('／')}</small>`; this.announce(u, `BOSS ${u.form.ch.name}`); }
      });
    });
    this.spawning = 0.15 * list.length + 0.2;
  }
  checkEnd(dt) {
    if (this.spawning > 0) { this.spawning -= dt; return; }
    if (!this.living('ally').some((u) => !u.summoned)) { this.finish(false); return; }
    if (this.wave >= 0 && this.living('enemy').length === 0 && !this.waitingWave) {
      if (this.wave >= this.wavesDef.length - 1) { this.finish(true); return; }
      this.waitingWave = true;
      this.later(1.2, () => { this.waitingWave = false; this.nextWave(); });
    }
  }
  finish(win, retire) {
    if (this.over) return;
    this.over = true;
    const stars = win ? 1 + (this.koAllies === 0 ? 1 : 0) + (this.time < 150 ? 1 : 0) : 0;
    this.banner(win ? 'STAGE CLEAR' : retire ? 'RETIRE' : 'DEFEAT', win ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '', 2000, win ? 'win' : 'lose');
    if (win) this.slow(0.3, 1.2);
    setTimeout(() => this.onEnd({ win, stars, time: this.time, kills: this.kills, branch: this.branchUses, ult: this.ultUses }), 2200);
  }
  onBranch(u, on) {
    const col = typeColor(u.form.types[0]);
    if (on) {
      if (u.team === 'ally') this.branchUses++;
      this.fxPillar(u.pos, col, 2, 20, 1.2);
      this.fxBurst(u.pos, col, 70, 6, 1.2);
      this.fxRing(u.pos, '#ffffff', 0.5, 8, 0.7);
      this.shake(0.5, 0.4);
      if (u.isLeader) { this.cutin(u, u.form.ch.name, '世界線分岐', col, true); this.freezeT = 1.2; }
      else this.float(u.pos, `世界線分岐：${u.form.ch.name}`, col, 1.6, false, true);
    } else {
      this.fxBurst(u.pos, '#ffffff', 30, 3, 0.6);
      this.float(u.pos, '分岐解除', '#cccccc', 1);
    }
    this.refreshPartyPortrait(u);
  }
  // ===== 演出 =====
  fxAdd(obj, life, update) { this.scene.add(obj); this.fx.push({ obj, life, t: 0, update }); }
  fxRing(c, color, r0, r1, life) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48), new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    m.rotation.x = -Math.PI / 2; m.position.set(c.x, 0.12, c.z);
    this.fxAdd(m, life, (f) => { const k = f.t / life; const r = r0 + (r1 - r0) * Math.sqrt(k); m.scale.set(r, r, 1); m.material.opacity = 1 - k; });
  }
  fxSlash(c, dir, color, r, ang) {
    const g = new THREE.RingGeometry(r * 0.55, r, 32, 1, -ang / 2, ang);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    m.rotation.x = -Math.PI / 2;
    const holder = new THREE.Group(); holder.add(m);
    holder.position.set(c.x, 0.9, c.z);
    holder.rotation.y = -Math.atan2(dir.x, -dir.z) + Math.PI / 2;
    this.fxAdd(holder, 0.18, (f) => { m.material.opacity = 1 - f.t / 0.18; holder.scale.setScalar(0.8 + f.t * 2); });
  }
  fxPillar(c, color, r, h, life) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.3, h, 24, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    m.position.set(c.x, h / 2, c.z);
    this.fxAdd(m, life, (f) => { const k = f.t / life; m.material.opacity = 0.8 * (1 - k); m.scale.set(1 - k * 0.6, 1, 1 - k * 0.6); });
  }
  fxBurst(c, color, n, spd, life) {
    const pos = new Float32Array(n * 3), vel = [];
    for (let i = 0; i < n; i++) {
      pos[i * 3] = c.x; pos[i * 3 + 1] = 1; pos[i * 3 + 2] = c.z;
      const a = Math.random() * Math.PI * 2, s = spd * (0.4 + Math.random());
      vel.push(Math.cos(a) * s, 1 + Math.random() * spd * 0.8, Math.sin(a) * s);
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color, size: 0.45, map: getDotTex(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.fxAdd(pts, life, (f, dt) => {
      const p = geo.attributes.position.array;
      for (let i = 0; i < n; i++) { p[i * 3] += vel[i * 3] * dt; p[i * 3 + 1] += vel[i * 3 + 1] * dt; p[i * 3 + 2] += vel[i * 3 + 2] * dt; vel[i * 3 + 1] -= 9 * dt; }
      geo.attributes.position.needsUpdate = true;
      pts.material.opacity = 1 - f.t / life;
    });
  }
  fxTrail(u) {
    if (Math.random() < 0.5) return;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: u.mat.map, transparent: true, opacity: 0.4, depthWrite: false, color: typeColor(u.form.types[0]) }));
    s.center.set(0.5, 0); s.scale.copy(u.sprite.scale); s.position.copy(u.pos);
    this.fxAdd(s, 0.2, (f) => (s.material.opacity = 0.4 * (1 - f.t / 0.2)));
  }
  updateFx(dt, real) {
    for (const f of [...this.fx]) {
      f.t = (f.t || 0) + dt;
      f.update?.(f, dt);
      if (f.t >= f.life) {
        if (f.obj) { this.scene.remove(f.obj); f.obj.traverse?.((o) => { o.geometry?.dispose(); if (o.material && !o.material.map?.isCanvasTexture) o.material.dispose(); }); }
        f.end?.();
        this.fx = this.fx.filter((x) => x !== f);
      }
    }
    for (const s of this.spinners) s.rotation.y += s.userData.spin * real;
  }
  float(pos, text, color, scale = 1, isNum = false, big = false) {
    if (this.floats.length > 70) this.floats.shift().el.remove();
    const el = document.createElement('div');
    el.className = 'fl' + (isNum ? ' num' : '') + (big ? ' big' : '');
    el.textContent = text; el.style.color = color; el.style.setProperty('--s', scale);
    this.floatBox.appendChild(el);
    this.floats.push({ el, p: new THREE.Vector3(pos.x + (Math.random() - 0.5) * 0.8, 2.6, pos.z), t: 0, life: big ? 1.6 : 0.9 });
  }
  banner(title, sub, ms, cls = '') {
    const b = this.$('.b-banner');
    b.className = 'b-banner show ' + cls;
    b.innerHTML = `<div class="t">${title}</div>${sub ? `<div class="s">${sub}</div>` : ''}`;
    clearTimeout(this.bannerTO);
    this.bannerTO = setTimeout(() => b.classList.remove('show'), ms);
  }
  announce(u, text) { this.float(u.pos, text, '#ff6b9a', 1.5, false, true); }
  skillName(u, a) { this.float(u.pos, a.name, typeColor(a.type), 1.05); }
  flash(color) {
    const f = this.$('.b-flash');
    f.style.background = color; f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
  }
  cutin(u, name, label, color, isBranch) {
    const c = this.$('.b-cutin');
    const [c1] = charColors(u.form.ch);
    c.innerHTML = `<div class="ci-band" style="--tc:${color};--cc:${c1}">
        <div class="ci-pt">${portraitHTML(u.form.ch, 'ci-portrait')}</div>
        <div class="ci-txt"><div class="ci-label">${esc(label)}</div><div class="ci-name">${esc(name)}</div>
        ${isBranch ? `<div class="ci-sub">${esc(this.spec0name(u))} → ${esc(u.form.ch.name)}</div>` : ''}</div></div>`;
    c.className = 'b-cutin show' + (isBranch ? ' branch' : '');
    this.flash(isBranch ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.35)');
    clearTimeout(this.cutTO);
    this.cutTO = setTimeout(() => (c.className = 'b-cutin'), 1300);
  }
  spec0name(u) { return u.spec.base.ch.name; }
  render(real) {
    const L = this.leader && this.leader.alive ? this.leader : this.allies().find((u) => u.alive) || this.leader;
    if (L) {
      const target = tmpV.copy(L.pos).add(this.camOff);
      this.camPos.lerp(target, Math.min(1, real * 6));
      this.camera.position.copy(this.camPos);
      if (this.shakeT > 0) { this.shakeT -= real; const a = this.shakeA * (this.shakeT > 0 ? 1 : 0); this.camera.position.x += (Math.random() - 0.5) * a; this.camera.position.y += (Math.random() - 0.5) * a; }
      else this.shakeA = 0;
      this.camera.lookAt(this.camPos.x - this.camOff.x, 1, this.camPos.z - this.camOff.z);
    }
    const now = performance.now() / 1000;
    for (const u of this.units) {
      if (!u.alive) continue;
      u.g.position.set(u.pos.x, 0, u.pos.z);
      const bob = u.moving ? Math.abs(Math.sin(now * 12)) * 0.12 : Math.sin(now * 2 + u.pos.x) * 0.03;
      u.sprite.position.y = bob + (u.dashT > 0 ? 0.2 : 0);
      if (u.tex.isImg) { const want = u.face.x < -0.1 ? u.tex.flip : u.face.x > 0.1 ? u.tex.tex : u.mat.map; if (want !== u.mat.map) { u.mat.map = want; u.mat.needsUpdate = true; } }
      const st = u.statuses;
      if (u.flash > 0) u.mat.color.setRGB(1, 0.45, 0.45);
      else if (u.inv > 0 && u.team === 'ally') u.mat.color.setRGB(0.75, 0.95, 1);
      else if (st.freeze) u.mat.color.set('#9fe8ff');
      else if (st.burn) u.mat.color.set('#ffb08a');
      else if (st.poison || st.curse) u.mat.color.set('#d6a6ff');
      else if (st.para) u.mat.color.set('#fff19a');
      else u.mat.color.setRGB(1, 1, 1);
      u.glow.material.opacity = (u.auraOp || 0) * (0.75 + Math.sin(now * 5) * 0.25);
      u.ring.material.color.set(u.team === 'ally' ? (u.isLeader ? 0xffd34f : u.summoned ? 0xaaffcc : 0x4fc3ff) : u.role === 'boss' ? 0xff2a6a : 0xff5a4f);
      u.ring.rotation.z += real * (u.formKey === 'branch' ? 3 : 0.5);
      if (u.hpFill) { const k = Math.max(0, u.hp / u.maxHp); u.hpFill.scale.x = u.hpW * k; }
    }
    // 数字
    const W = this.el.clientWidth, H = this.el.clientHeight;
    for (const f of [...this.floats]) {
      f.t += real;
      if (f.t > f.life) { f.el.remove(); this.floats = this.floats.filter((x) => x !== f); continue; }
      tmpV.copy(f.p); tmpV.y += f.t * 1.6; tmpV.project(this.camera);
      f.el.style.transform = `translate(${(tmpV.x * 0.5 + 0.5) * W}px,${(-tmpV.y * 0.5 + 0.5) * H}px) translate(-50%,-50%) scale(var(--s))`;
      f.el.style.opacity = String(1 - Math.max(0, (f.t - f.life * 0.6) / (f.life * 0.4)));
    }
    this.renderer.render(this.scene, this.camera);
    this.updateHUD();
  }
  updateHUD() {
    const t = Math.floor(this.time);
    this.$('.b-time').textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    if (this.boss) {
      const k = Math.max(0, this.boss.hp / this.boss.maxHp);
      this.$('.b-boss-bar i').style.width = (k * 100) + '%';
      this.$('.b-boss-bar b').textContent = `${Math.max(0, Math.ceil(this.boss.hp)).toLocaleString()} / ${this.boss.maxHp.toLocaleString()}`;
      if (!this.boss.alive) this.$('.b-boss').classList.add('hidden');
    }
    this.allies().forEach((u, i) => {
      const el = this.partyEls[i];
      if (!el) return;
      el.querySelector('.pm-hp i').style.width = (Math.max(0, u.hp / u.maxHp) * 100) + '%';
      el.querySelector('.pm-gauge i').style.width = u.gauge + '%';
      el.classList.toggle('leader', u === this.leader);
      el.classList.toggle('dead', !u.alive);
      el.classList.toggle('full', u.gauge >= 100);
      const br = el.querySelector('.pm-br');
      br.textContent = !u.spec.branch ? '' : u.branchT > 0 ? `分岐中 ${Math.ceil(u.branchT)}s` : u.branchCd > 0 ? `分岐CT ${Math.ceil(u.branchCd)}s` : '分岐OK';
      br.className = 'pm-br' + (u.branchT > 0 ? ' on' : u.branchCd <= 0 && u.spec.branch ? ' ready' : '');
    });
    const u = this.leader;
    if (!u) return;
    const sk = u.skills();
    ['s0', 's1', 's2'].forEach((k, i) => {
      const b = this.$('.bt-' + k);
      const a = sk[i];
      const p = a ? Math.max(0, u.cds[k]) / (a.cd * this.cdMul(u)) : 0;
      b.style.setProperty('--p', p);
      b.querySelector('.cd').textContent = a && u.cds[k] > 0 ? Math.ceil(u.cds[k]) : '';
    });
    const ub = this.$('.bt-ult');
    ub.style.setProperty('--p', 1 - u.gauge / 100);
    ub.classList.toggle('ready', u.gauge >= 100);
    ub.querySelector('.cd').textContent = u.gauge >= 100 ? '' : Math.floor(u.gauge) + '%';
    const db = this.$('.bt-dodge');
    db.style.setProperty('--p', Math.max(0, u.cds.dodge) / 0.9);
    const bb = this.$('.bt-branch');
    if (u.spec.branch) {
      const br = u.spec.branch;
      if (u.branchT > 0) { bb.style.setProperty('--p', 1 - u.branchT / br.duration); bb.querySelector('.cd').textContent = Math.ceil(u.branchT) + 's'; bb.classList.add('active'); bb.classList.remove('ready'); }
      else {
        bb.classList.remove('active');
        bb.style.setProperty('--p', Math.max(0, u.branchCd) / Math.max(1, u.branchCdMax));
        bb.querySelector('.cd').textContent = u.branchCd > 0 ? Math.ceil(u.branchCd) : '';
        bb.classList.toggle('ready', u.branchCd <= 0);
        if (bb.querySelector('.nm').textContent === '分岐中') this.updateSkillLabels();
      }
    }
  }
  destroy() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKey);
    window.removeEventListener('pointerup', this.onMouse);
    clearTimeout(this.bannerTO); clearTimeout(this.cutTO);
    this.renderer.dispose();
    this.renderer.forceContextLoss?.();
    this.el.innerHTML = '';
  }
}
