// 3Dアクションバトル（Three.js）
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { CHARS, typeMult, BAL, buildEnemySpec } from './game.js';
import { kanjiCanvas, whenSerifReady, kanjiOf, imgPath, typeColor, clamp, portraitHTML, esc, charColors } from './util.js';
import { navIcon } from './icons.js';
import { arenaFloor, arenaRim } from './arena.js';
import { obstacleLayout, buildObstacles } from './obstacles.js';
import * as SFX from './sfx.js';
import * as BGM from './bgm.js';

const ARENA_R = 23;
// 協力プレイ：状態を送る間隔(ms)の既定値（P2P中は50ms、中継があるときは100ms：ui.js の net.rate）
const NET_INTERVAL = 80;
// ホストからゲストへ再生させる演出の関数
const NET_FX = ['fxRing', 'fxSlash', 'fxHit', 'fxCircle', 'fxPillar', 'fxBurst', 'float', 'banner', 'shake', 'myShake', 'skillName', 'fxUlt', 'fxBranch', 'fxJust',
  'fxRevive', 'sfx', 'killFx', 'teleFx', 'teleEnd', 'projFx', 'projEnd', 'spawnFx', 'bossAppear', 'waveLabel', 'addCombo'];
const r3 = (v) => Math.round(v * 100) / 100;
function netSer(v) {
  if (v instanceof Unit) return { $u: v.id };
  if (v && v.isVector3) return { $v: [r3(v.x), r3(v.y), r3(v.z)] };
  if (v && typeof v === 'object' && !Array.isArray(v)) { const o = {}; for (const k in v) if (typeof v[k] !== 'object' || v[k] === null || Array.isArray(v[k])) o[k] = v[k]; return o; }
  return v ?? null;
}
function netDe(v, b) {
  if (v && typeof v === 'object') {
    if ('$u' in v) return b.unitById.get(v.$u);
    if ('$v' in v) return new THREE.Vector3(...v.$v);
  }
  return v;
}
const tmpV = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const screenUp = new THREE.Vector3();
// 1を超える色はブルーム（発光）の対象になる
const hdr = (c, k = 2) => new THREE.Color(c).multiplyScalar(k);
const easeOutBack = (x) => 1 + 2.7 * Math.pow(x - 1, 3) + 1.7 * Math.pow(x - 1, 2);
// 仕上げの色調：周辺減光・コントラスト・彩度・画面端の色収差（大技の瞬間だけ強まる）
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uAb: { value: 0 }, uTint: { value: new THREE.Color(0x2a4a8a) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uAb; uniform vec3 uTint; varying vec2 vUv;
    void main(){
      vec2 d = vUv - 0.5; float r2 = dot(d, d);
      vec2 off = d * (0.0025 + uAb) * r2 * 4.0;
      vec3 c = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, 1.1);
      c = (c - 0.5) * 1.06 + 0.5;
      c += (1.0 - l) * uTint * 0.06 + l * vec3(0.025, 0.012, -0.012);
      c *= 1.0 - smoothstep(0.12, 0.5, r2) * 0.32;
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};

// ---------- テクスチャ ----------
const texCache = new Map();
const loader = new THREE.TextureLoader();
function charTex(ch) {
  if (texCache.has(ch.id)) return texCache.get(ch.id);
  const kc = kanjiCanvas(ch, 256);
  const kt = new THREE.CanvasTexture(kc);
  kt.colorSpace = THREE.SRGBColorSpace;
  whenSerifReady(kanjiOf(ch), () => { kanjiCanvas(ch, 256, kc); kt.needsUpdate = true; });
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
function canvasTex(S, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = c.height = S;
  draw(c.getContext('2d'), S);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// 魔法陣（床・分岐・ボス必殺の予兆で共用）
let runeT = null;
function getRuneTex() {
  if (runeT) return runeT;
  runeT = canvasTex(1024, (g, S) => {
    g.translate(S / 2, S / 2); g.strokeStyle = '#fff'; g.fillStyle = '#fff';
    const circ = (r, w) => { g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke(); };
    circ(500, 7); circ(472, 2); circ(384, 5); circ(362, 1.5); circ(210, 3); circ(196, 1.5); circ(92, 3);
    for (let i = 0; i < 120; i++) {
      const a = i / 120 * Math.PI * 2, l = i % 10 === 0 ? 34 : 12;
      g.lineWidth = i % 10 === 0 ? 4 : 2; g.beginPath();
      g.moveTo(Math.cos(a) * 472, Math.sin(a) * 472); g.lineTo(Math.cos(a) * (472 - l), Math.sin(a) * (472 - l)); g.stroke();
    }
    const glyphs = '全界軌跡世線分岐星環時空律因果夢幻光闇炎氷雷風';
    g.font = 'bold 44px serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i < 36; i++) { g.save(); g.rotate(i / 36 * Math.PI * 2); g.translate(0, -420); g.fillText(glyphs[i % glyphs.length], 0, 0); g.restore(); }
    g.lineWidth = 4;
    for (let k = 0; k < 2; k++) {
      g.beginPath();
      for (let i = 0; i <= 3; i++) { const a = i / 3 * Math.PI * 2 + k * Math.PI / 3 - Math.PI / 2; const x = Math.cos(a) * 362, y = Math.sin(a) * 362; i ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
    }
    g.lineWidth = 3;
    for (let k = 0; k < 2; k++) { g.save(); g.rotate(k * Math.PI / 4); g.strokeRect(-138, -138, 276, 276); g.restore(); }
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 - Math.PI / 2; g.beginPath(); g.arc(Math.cos(a) * 285, Math.sin(a) * 285, 26, 0, Math.PI * 2); g.lineWidth = 3; g.stroke(); }
  });
  runeT.anisotropy = 4;
  return runeT;
}
let fadeT = null; // 縦グラデ（光の壁）
function getFadeTex() {
  return fadeT ||= canvasTex(128, (g, S) => {
    const gr = g.createLinearGradient(0, S, 0, 0);
    gr.addColorStop(0, '#fff'); gr.addColorStop(0.35, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
  });
}
let starT = null; // ヒット時の閃光
function getStarTex() {
  return starT ||= canvasTex(128, (g, S) => {
    const h = S / 2;
    const gr = g.createRadialGradient(h, h, 0, h, h, h);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,0.8)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    g.fillStyle = '#fff';
    for (const [w, l] of [[5, h], [3, h * 0.6]]) {
      g.save(); g.translate(h, h); if (l < h) g.rotate(Math.PI / 4);
      for (let i = 0; i < 4; i++) { g.rotate(Math.PI / 2); g.beginPath(); g.moveTo(-w, 0); g.lineTo(0, -l); g.lineTo(w, 0); g.fill(); }
      g.restore();
    }
  });
}

// ---------- ユニット ----------
class Unit {
  constructor(b, spec, team, pos, id) {
    this.b = b; this.spec = spec; this.team = team; this.role = spec.role || 'player';
    // 協力プレイ：ホストとゲストで同じ番号を使う。owner は操作しているプレイヤー（null ならAI）
    this.id = id ?? ++b.uidSeq; b.unitById.set(this.id, this); this.owner = null;
    this.form = spec.base; this.formKey = 'base';
    this.maxHp = this.form.maxHp; this.hp = this.maxHp;
    this.pos = pos.clone(); this.vel = new THREE.Vector3(); this.face = new THREE.Vector3(0, 0, team === 'ally' ? -1 : 1);
    this.radius = this.role === 'boss' ? 1.4 : this.role === 'elite' ? 0.95 : 0.75;
    this.cds = { atk: 0, s0: 2, s1: 3, s2: 4, dodge: 0, ai: 0, ult: 10 };
    this.combo = 0; this.comboT = 0; this.gauge = 0;
    this.branchCd = BAL.BRANCH_FIRST_READY; this.branchCdMax = BAL.BRANCH_FIRST_READY; this.branchT = 0; this.brStep = -1; this.evo = 0;
    this.inv = 0; this.dashT = 0; this.dashV = new THREE.Vector3(); this.dashHit = null; this.dashAct = null;
    this.stun = 0; this.statuses = {}; this.dotT = 0; this.buffs = []; this.hitsTaken = 0;
    this.alive = true; this.summoned = false; this.flash = 0; this.windup = null; this.moving = false;
    this.lifeT = Infinity; this.hitCount = 0; this.dodgedArea = new Set();
    this.build();
    // 登場時特性
    for (const p of this.passives()) {
      if (p.k === 'startShield') this.addBuff('shield', p.v, 10);
    }
    this.gauge = this.spec.extra?.startGauge || 0; // 1凸：必殺技ゲージを持って戦闘開始
  }
  passives() {
    const p = this.spec.passives || [];
    return this.formKey === 'branch' ? [...p, ...(this.brStage()?.passives || [])] : p;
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
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(this.radius * 3.7, this.radius * 3.2), new THREE.MeshBasicMaterial({ map: getDotTex(), color: 0x000000, transparent: true, opacity: 0.6, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.02;
    this.g.add(shadow);
    const ringColor = this.team === 'ally' ? 0x4fc3ff : this.role === 'boss' ? 0xff2a6a : 0xff5a4f;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(this.radius * 0.95, this.radius * 1.15, 40, 1, 0, Math.PI * 1.7), new THREE.MeshBasicMaterial({ color: ringColor, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
    this.squash = 0; this.spawnT = 0.45;
    if (this.role === 'elite') this.setAura('#ff5a4f', 0.45);
    if (this.role === 'boss') this.setAura('#ff2a6a', 0.6);
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.04;
    this.g.add(this.ring);
    if (this.role !== 'boss') {
      const w = 1.5;
      this.hpBg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x091429, transparent: true, opacity: 0.85, depthTest: false }));
      this.hpBg.center.set(0, 0.5); this.hpBg.scale.set(w, 0.13, 1); this.hpBg.position.set(-w / 2, h + 0.35, 0);
      this.hpFill = new THREE.Sprite(new THREE.SpriteMaterial({ color: this.team === 'ally' ? 0x5dffbc : 0xff645e, transparent: true, depthTest: false }));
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
      this.sw = Math.min(w, this.h * 1.6); this.sh = this.h;
      this.sprite.scale.set(this.sw, this.sh, 1);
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
    if (ex.dmgUp) m *= 1 + ex.dmgUp;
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
    if (this.spec.extra?.cut) m *= 1 - this.spec.extra.cut;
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
    // ひるむと、構えていた攻撃（扇状に撃つ分もまとめて）が中断される
    if (this.windup && this.role !== 'boss') { for (const tl of this.b.teles.filter((x) => x.owner === this && !x.at)) this.b.removeTele(tl); this.windup = null; }
  }
  get isLeader() { return this.b.leader === this; }
  // 世界線分岐
  canBranch() { return this.alive && this.spec.branch && this.branchT <= 0 && this.branchCd <= 0 && this.stun <= 0; }
  // 段階進化：分岐中に進化ゲージがたまると、道筋の次の段階へ進める
  brPath() { return this.spec.branch?.path || (this.spec.branch ? [{ form: this.spec.branch.form, passives: this.spec.branch.passives, stage: 1 }] : []); }
  brStage() { return this.brPath()[this.brStep]; }
  hasNextStage() { return this.formKey === 'branch' && this.brStep < this.brPath().length - 1; }
  canEvolve() { return this.alive && this.hasNextStage() && this.evo >= 100 && this.stun <= 0; }
  addEvo(v) { if (this.hasNextStage()) this.evo = Math.min(100, (this.evo || 0) + v); }
  setBranchForm(st) {
    const ratio = this.hp / this.maxHp;
    this.formKey = 'branch'; this.form = st.form;
    this.maxHp = this.form.maxHp; this.hp = Math.max(1, Math.round(this.maxHp * ratio));
    this.applyTexture();
    this.squash = 0.5;
    this.setAura(typeColor(this.form.types[0]), 0.75);
  }
  doBranch() {
    if (!this.canBranch()) return false;
    const br = this.spec.branch;
    this.prevName = this.form.ch.name;
    this.brStep = 0; this.evo = 0;
    this.setBranchForm(this.brStage());
    this.branchT = this.branchTMax = br.duration;
    this.b.onBranch(this, true);
    if (br.ex) {
      this.b.areaDamage(this, this.pos, 7, { name: 'EXアクション', power: 150, cat: this.form.style === 'melee' ? '物理' : '特殊', type: this.form.types[0] });
      this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.2);
      this.inv = Math.max(this.inv, 2);
    }
    return true;
  }
  evolveBranch() {
    if (!this.canEvolve()) return false;
    this.prevName = this.form.ch.name;
    this.brStep++; this.evo = 0;
    this.setBranchForm(this.brStage());
    // 進化すると残り時間が延びる（最大で分岐の持続時間まで回復）
    this.branchT = Math.min(this.branchTMax, this.branchT + BAL.BRANCH_EVO_TIME);
    this.inv = Math.max(this.inv, 1);
    this.b.onBranch(this, true, true);
    this.b.areaDamage(this, this.pos, 5 + this.brStep, { name: '段階進化', power: 60 + 30 * this.brStep, cat: this.form.style === 'melee' ? '物理' : '特殊', type: this.form.types[0] });
    return true;
  }
  endBranch() {
    const ratio = this.hp / this.maxHp;
    this.formKey = 'base'; this.form = this.spec.base;
    this.maxHp = this.form.maxHp; this.hp = Math.max(1, Math.round(this.maxHp * ratio));
    // 深い段階まで進むほど、解除後のクールタイムが長い
    this.branchCd = this.branchCdMax = this.spec.branch.cooldown + BAL.BRANCH_EVO_CD * Math.max(0, this.brStep);
    this.brStep = -1; this.evo = 0;
    this.applyTexture();
    if (this.spec.dream) this.setAura('#ffd34f', 0.5); else this.setAura('#ffffff', 0);
    this.squash = 0.4;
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
  constructor(container, { party, stage, waves, onEnd, settings, net }) {
    this.el = container; this.stage = stage; this.wavesDef = waves.waves; this.hard = waves.hard; this.onEnd = onEnd;
    // 協力プレイ：net = { role: 'host'|'guest', me, owners[], names[], send(msg) }
    this.net = net || null; this.isHost = net?.role === 'host'; this.isGuest = net?.role === 'guest';
    this.uidSeq = 0; this.unitById = new Map(); this.evq = []; this.emitDepth = 0;
    // 難しさ：序盤はほぼ0、第一界の最後で約0.7、第二界の最後で約1.2（HARDは+0.15）
    this.diff = clamp(clamp((waves.lv || 1) / 100, 0, 1) * 0.7 + Math.min(1, (waves.boost || 0) / 1.8) * 0.5 + (waves.hard ? 0.15 : 0), 0, 1.3);
    this.timeLimit = BAL.TIME_LIMIT;
    this.settings = settings || {};
    this.units = []; this.projs = []; this.fx = []; this.teles = []; this.timers = []; this.floats = [];
    this.wave = -1; this.time = 0; this.kills = 0; this.branchUses = 0; this.ultUses = 0; this.koAllies = 0;
    this.timeScale = 1; this.slowT = 0; this.freezeT = 0; this.shakeT = 0; this.shakeA = 0; this.over = false; this.paused = false;
    this.keys = {}; this.joy = new THREE.Vector2(); this.atkHeld = false;
    this.obstacles = obstacleLayout(stage, ARENA_R);
    this.initThree();
    this.initHUD();
    const n = party.length;
    party.forEach((spec, i) => {
      const a = (i - (n - 1) / 2) * 2.2;
      const u = new Unit(this, spec, 'ally', new THREE.Vector3(a, 0, 6));
      u.owner = net?.owners?.[i] ?? null; u.pname = net?.names?.[i] || '';
      this.units.push(u);
    });
    this.leader = (net && this.allies().find((u) => u.owner === net.me)) || this.allies()[0];
    this.buildPartyHUD();
    this.bindInput();
    const tl = `${Math.floor(this.timeLimit / 60)}:${String(this.timeLimit % 60).padStart(2, '0')}`;
    this.startInfo = [`${esc(stage.name)}`, `${this.hard ? '高難易度' : `推奨Lv ${waves.lv}`} ・ 制限時間 ${tl}`];
    if (this.isHost) {
      this.wrapForNet();
      this.waitReady = new Set(net.owners.filter((p) => p && p !== net.me));
      this.waitUntil = performance.now() + 6000;
      this.banner('協力プレイ', '仲間の準備を待っています…', 60000);
    } else if (this.isGuest) {
      this.banner('協力プレイ', 'ホストに接続しています…', 60000);
      this.netSeq = 0; this.inHist = []; this.lastIn = ''; this.lastInAt = 0; this.snapT = null;
      this.net.send({ t: 'ready', pid: net.me });
    } else this.beginBattle();
    this.last = performance.now();
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
    window.__zkBattle = this; // デバッグ用
  }
  beginBattle() {
    this.waitReady = null;
    this.rt0 ??= performance.now();
    this.banner(...this.startInfo, 1600);
    this.later(1.2, () => this.nextWave());
  }
  // ================= 協力プレイ（通信） =================
  // ホストは演出の関数呼び出しを記録してゲストに送り、ゲストは同じ関数を呼び直して再現する
  wrapForNet() {
    for (const n of NET_FX) {
      const orig = this[n].bind(this);
      this[n] = (...args) => {
        if (this.emitDepth === 0) this.evq.push([n, args.map(netSer)]);
        this.emitDepth++;
        try { return orig(...args); } finally { this.emitDepth--; }
      };
    }
  }
  netFlush() {
    if (!this.isHost) return;
    const r2 = (v) => Math.round(v * 100) / 100, r1 = (v) => Math.round(v * 10) / 10;
    const us = [];
    for (const u of this.units) {
      if (!u.alive && (u.team === 'enemy' || u.summoned)) continue;
      const st = u.statuses;
      const fl = (u.moving ? 1 : 0) | (u.dashT > 0 ? 2 : 0) | (u.inv > 0 ? 4 : 0) | (u.flash > 0 ? 8 : 0) | (st.freeze ? 16 : 0) | (st.burn ? 32 : 0)
        | (st.poison || st.curse ? 64 : 0) | (st.para ? 128 : 0) | (u.alive ? 256 : 0) | (st.slow ? 512 : 0) | (u.stun > 0 ? 1024 : 0);
      const row = [u.id, r2(u.pos.x), r2(u.pos.z), r2(u.face.x), r2(u.face.z), Math.ceil(Math.max(0, u.hp)), u.maxHp, fl, Math.floor(u.gauge), u.brStep, r1(u.branchT), r1(u.branchCd), Math.floor(u.evo || 0), r2(u.squash || 0), r1(u.vel.x)];
      if (u.team === 'ally' && !u.summoned) row.push(r1(u.cds.s0), r1(u.cds.s1), r1(u.cds.s2), r1(u.cds.dodge), r1(u.branchCdMax), r1(u.branchTMax || 0), u.ack || 0);
      us.push(row);
    }
    this.net.send({ t: 's', rt: Math.round(performance.now() - (this.rt0 || performance.now())), time: r1(this.time), u: us, e: this.evq.splice(0) });
  }
  // 通信の受信（coop.js から呼ばれる）
  onNet(m) {
    if (this.isHost) {
      const u = m.pid && this.allies().find((x) => x.owner === m.pid);
      if (m.t === 'ready') this.waitReady?.delete(m.pid);
      else if (m.t === 'in' && u) { u.ctl = { dx: m.dx, dz: m.dz, atk: m.atk, auto: m.auto }; u.ack = m.seq; }
      else if (m.t === 'act' && u) this.actFor(u, m.a, m.d);
      return;
    }
    if (m.t === 's') this.applySnap(m);
    else if (m.t === 'end') this.guestEnd(m.r);
  }
  // 仲間が抜けたら、そのキャラはAIが動かす
  netLeft(pid) {
    for (const u of this.allies()) if (u.owner === pid) { u.owner = null; u.ctl = null; u.pname = ''; }
    this.waitReady?.delete(pid);
    this.buildPartyHUD();
  }
  leaveNet() {
    if (this.over) return;
    this.over = true;
    this.onEnd({ win: false, stars: 0, time: this.time, kills: 0, branch: 0, ult: 0, combo: 0, retire: true, left: true });
  }
  guestEnd(r) {
    if (this.over) return;
    this.over = true;
    SFX.play(r.win ? 'win' : 'lose');
    BGM.stop(0.6);
    setTimeout(() => this.onEnd(r), 2200);
  }
  applySnap(m) {
    if (this.snapT == null) { this.$('.b-banner').classList.remove('show'); }
    for (const [n, args] of m.e || []) {
      const a = args.map((v) => netDe(v, this));
      if (a.includes(undefined)) continue; // もういないキャラへの演出
      try { Battle.prototype[n].apply(this, a); } catch (e) { console.warn('[協力] 演出の再生に失敗', n, e); }
    }
    const now = performance.now();
    // 届く間隔をならして、表示の遅れ（補間の待ち）を決める
    if (this.snapT != null) { const g = now - this.snapT; this.snapGap = this.snapGap ? this.snapGap * 0.9 + g * 0.1 : g; }
    this.snapT = now; this.time = m.time;
    // 受信した時刻とホストの時刻の対応（揺れをならす）
    const off = now - m.rt;
    this.rtOff = this.rtOff == null || Math.abs(off - this.rtOff) > 400 ? off : this.rtOff + (off - this.rtOff) * 0.1;
    const seen = new Set();
    for (const r of m.u) {
      const u = this.unitById.get(r[0]);
      if (!u) continue;
      seen.add(u);
      const fl = r[7];
      (u.samples ||= []).push({ rt: m.rt, x: r[1], z: r[2] });
      if (u.samples.length > 12) u.samples.shift();
      if (!(u === this.leader && !this.auto && u.moving)) u.face.set(r[3], 0, r[4]);
      u.hp = r[5]; u.maxHp = r[6];
      u.moving = !!(fl & 1); u.dashT = fl & 2 ? 0.05 : 0; u.inv = fl & 4 ? 0.2 : 0; u.flash = fl & 8 ? 0.1 : 0;
      u.statuses = {}; if (fl & 16) u.statuses.freeze = 1; if (fl & 32) u.statuses.burn = 1; if (fl & 64) u.statuses.poison = 1; if (fl & 128) u.statuses.para = 1; if (fl & 512) u.statuses.slow = 1;
      u.stun = fl & 1024 ? 0.1 : 0;
      if (!(fl & 256) && u.alive && u.team === 'ally') this.killFx(u, false);
      u.gauge = r[8]; u.branchT = r[10]; u.branchCd = r[11]; u.evo = r[12];
      if (r[13] > (u.lastSq || 0) + 0.05) u.squash = r[13];
      u.lastSq = r[13]; u.vel.x = r[14];
      if (r.length > 15) {
        u.cds.s0 = r[15]; u.cds.s1 = r[16]; u.cds.s2 = r[17]; u.cds.dodge = r[18]; u.branchCdMax = r[19]; u.branchTMax = r[20];
        if (u === this.leader) this.reconcile(r[1], r[2], r[21]);
      }
    }
    // 届かなくなった敵は消す（取りこぼし対策）
    for (const u of this.units) if (u.alive && u.team === 'enemy' && !seen.has(u)) { u.missT = (u.missT || 0) + 1; if (u.missT > 6) this.killFx(u, true); } else u.missT = 0;
  }
  // 自分のキャラ：入力をすぐ反映し（予測）、ホストの位置との差を少しずつ詰める
  reconcile(x, z, ack) {
    const u = this.leader;
    this.inHist = this.inHist.filter((h) => h.seq > ack);
    if (this.auto || !u.alive) return;
    const p = new THREE.Vector3(x, 0, z);
    const sp = u.speed();
    const ghost = { pos: p, vel: new THREE.Vector3(), radius: u.radius, id: u.id };
    for (const h of this.inHist) {
      if (!h.dt) continue;
      ghost.vel.set(h.dx * sp, 0, h.dz * sp); this.steer(ghost);
      p.addScaledVector(ghost.vel, h.dt); this.confine(p, u.radius);
    }
    this.confine(p, u.radius);
    u.netErr = p.sub(u.pos);
  }
  guestAct(u, a) {
    if (a === 'switch') return;
    if (a === 'branch' && !u.spec.branch) { this.float(u.pos, '分岐カード未装備', '#aaa', 1); return; }
    const d = this.inputDir();
    if (a === 'dodge') {
      if (u.cds.dodge > 0 || u.stun > 0) return;
      // 回避は手元ですぐ動かす
      const dir = d.lengthSq() > 0.01 ? d.clone() : u.face.clone().negate();
      u.predDash = 0.2; u.dashV.copy(dir).normalize().multiplyScalar(22); u.cds.dodge = 0.9;
      SFX.play('dodge');
      this.net.send({ t: 'act', pid: this.net.me, a, d: [Math.round(dir.x * 100) / 100, Math.round(dir.z * 100) / 100] });
      return;
    }
    this.net.send({ t: 'act', pid: this.net.me, a });
  }
  guestUpdate(real, now) {
    // 演出用のタイマー（立ち上る光など）
    for (const t of this.timers) t.t -= real;
    const due = this.timers.filter((t) => t.t <= 0);
    this.timers = this.timers.filter((t) => t.t > 0);
    due.forEach((t) => t.fn());
    // 入力をホストへ（変化したとき＋定期的に）
    const u = this.leader;
    const d = this.inputDir();
    const q = (v) => Math.round(v * 20) / 20;
    const key = `${q(d.x)},${q(d.z)},${this.atkHeld ? 1 : 0},${this.auto ? 1 : 0}`;
    if (key !== this.lastIn && now - this.lastInAt > NET_INTERVAL * 0.6 || now - this.lastInAt > 250) {
      this.netSeq++;
      this.lastIn = key; this.lastInAt = now;
      this.net.send({ t: 'in', pid: this.net.me, seq: this.netSeq, dx: q(d.x), dz: q(d.z), atk: this.atkHeld, auto: !!this.auto });
    }
    // 自分のキャラの予測移動（ホストに送ったのと同じ入力で動かす）
    if (u && u.alive && !this.auto && this.snapT != null) {
      const sp = u.stun > 0 ? 0 : u.speed();
      const qd = this.lastIn.split(',');
      const md = new THREE.Vector3(Number(qd[0]), 0, Number(qd[1]));
      if (md.lengthSq() > 1) md.normalize();
      if (u.predDash > 0) { u.predDash -= real; u.pos.addScaledVector(u.dashV, real); this.fxTrail(u); }
      else if (sp > 0) {
        u.vel.copy(md).multiplyScalar(sp); this.steer(u);
        u.pos.addScaledVector(u.vel, real); this.confine(u.pos, u.radius);
        if (md.lengthSq() > 0.01) u.face.copy(md).normalize(); else u.vel.set(0, 0, 0);
      }
      this.inHist.push({ seq: this.netSeq, dx: md.x, dz: md.z, dt: sp > 0 && !(u.predDash > 0) ? real : 0 });
      if (this.inHist.length > 400) this.inHist.shift();
      if (u.netErr) {
        const e = u.netErr, len = e.length();
        if (len > 4) u.pos.add(e); else u.pos.addScaledVector(e, Math.min(1, real * 6));
        e.multiplyScalar(len > 4 ? 0 : 1 - Math.min(1, real * 6));
      }
      this.confine(u.pos, u.radius);
      u.moving = md.lengthSq() > 0.01;
    }
    // ほかのキャラ：少し前の時刻の位置を補間して表示
    if (this.rtOff != null) {
      const rt = now - this.rtOff - clamp((this.snapGap || NET_INTERVAL) * 2 + 20, 70, 300);
      for (const x of this.units) {
        if (!x.alive || !x.samples?.length || (x === u && !this.auto && x.alive)) continue;
        const S = x.samples;
        let a = S[0], b = S[S.length - 1];
        for (let i = S.length - 1; i > 0; i--) if (S[i - 1].rt <= rt) { a = S[i - 1]; b = S[i]; break; }
        const k = b.rt > a.rt ? clamp((rt - a.rt) / (b.rt - a.rt), 0, 1) : 1;
        x.pos.set(a.x + (b.x - a.x) * k, 0, a.z + (b.z - a.z) * k);
        if (x.dashT > 0) this.fxTrail(x);
      }
    }
    this.updateProjs(real);
    this.updateTeles(real);
    this.updateFx(real, real);
    for (const x of this.units) { x.flash = Math.max(0, x.flash - real); for (const k in x.cds) if (x.cds[k] > 0 && x === u) x.cds[k] -= real; }
  }
  // ===== 初期化 =====
  initThree() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    this.hi = this.settings.quality !== 'low';
    this.renderer = new THREE.WebGLRenderer({ antialias: !this.hi, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.hi ? 1.75 : 1));
    this.renderer.setSize(w, h);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.el.appendChild(this.renderer.domElement);
    this.renderer.domElement.className = 'b-canvas';
    const theme = this.stage.theme || ['#3a4a6a', '#0c1020'];
    this.theme = theme;
    const accent = new THREE.Color(theme[0]).offsetHSL(0, 0.25, 0.3);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(theme[0]).lerp(new THREE.Color('#86bde2'), 0.32);
    this.scene.fog = new THREE.Fog(this.scene.background, 32, 56);
    this.camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 200);
    this.camOff = new THREE.Vector3(0, 15, 12);
    this.camPos = new THREE.Vector3(0, 15, 18);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.1));
    const dl = new THREE.DirectionalLight(0xffffff, 1.2); dl.position.set(8, 20, 10); this.scene.add(dl);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(ARENA_R + 1, 72), new THREE.MeshBasicMaterial({ map: arenaFloor(theme[0], this.hi) }));
    floor.rotation.x = -Math.PI / 2; this.scene.add(floor);
    // 床の魔法陣（ゆっくり回転・発光）
    this.rune = new THREE.Mesh(new THREE.PlaneGeometry(ARENA_R * 1.7, ARENA_R * 1.7), new THREE.MeshBasicMaterial({ map: getRuneTex(), color: accent.clone().multiplyScalar(0.55), transparent: true, opacity: 0.095, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.rune.rotation.x = -Math.PI / 2; this.rune.position.y = 0.03; this.scene.add(this.rune);
    arenaRim(this.scene, ARENA_R, theme, this.hi);
    this.obsView = buildObstacles(this.scene, this.stage, this.obstacles, theme, getDotTex());
    const foundation = new THREE.Mesh(new THREE.CylinderGeometry(ARENA_R + 1, ARENA_R - 1, 5, 72, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x536380, flatShading: true }));
    foundation.position.y = -2.5; this.scene.add(foundation);
    const edge = new THREE.Mesh(new THREE.TorusGeometry(ARENA_R + 0.6, 0.12, 8, 128), new THREE.MeshBasicMaterial({ color: hdr(0xffd494, 1.15) }));
    edge.rotation.x = Math.PI / 2; edge.position.y = 0.1; this.scene.add(edge);
    // 光の結界
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(ARENA_R + 0.6, ARENA_R + 0.6, 2.2, 128, 1, true), new THREE.MeshBasicMaterial({ map: getFadeTex(), color: accent.clone().lerp(new THREE.Color(0x9fe8ff), 0.5).multiplyScalar(0.55), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    wall.position.y = 1.1; this.scene.add(wall);
    // 柱（軌跡の石柱）と浮遊クリスタル
    this.spinners = [];
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * Math.PI * 2;
      const hgt = 2 + (i % 3) * 1.4;
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.85, hgt, 8), new THREE.MeshStandardMaterial({ flatShading: true, color: 0x405273, roughness: 0.6, metalness: 0.2 }));
      p.position.set(Math.cos(a) * (ARENA_R + 3), hgt / 2, Math.sin(a) * (ARENA_R + 3));
      const top = new THREE.Mesh(new THREE.OctahedronGeometry(0.5), new THREE.MeshStandardMaterial({ color: accent, emissive: accent.clone().multiplyScalar(0.56), flatShading: true }));
      top.scale.y = 1.6;
      top.position.set(p.position.x, hgt + 0.9, p.position.z);
      top.userData.spin = 0.5 + Math.random(); top.userData.y0 = top.position.y; top.userData.ph = Math.random() * 6;
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: getDotTex(), color: accent, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.6 }));
      halo.scale.set(3, 3, 1); top.add(halo);
      this.scene.add(p, top);
      this.spinners.push(top);
    }
    // 漂う光の粒
    const N = this.hi ? 160 : 60;
    const ap = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { const r = Math.sqrt(Math.random()) * (ARENA_R + 6), a = Math.random() * Math.PI * 2; ap[i * 3] = Math.cos(a) * r; ap[i * 3 + 1] = Math.random() * 9; ap[i * 3 + 2] = Math.sin(a) * r; }
    const ag = new THREE.BufferGeometry(); ag.setAttribute('position', new THREE.BufferAttribute(ap, 3));
    this.ambient = new THREE.Points(ag, new THREE.PointsMaterial({ color: accent.clone().lerp(new THREE.Color(0xffffff), 0.4).multiplyScalar(1.3), size: 0.22, map: getDotTex(), transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.scene.add(this.ambient);
    // 操作キャラの目印
    this.marker = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.5, 4), new THREE.MeshBasicMaterial({ color: hdr(0xffd34f, 1.6) }));
    this.marker.rotation.x = Math.PI; this.scene.add(this.marker);
    // ポストエフェクト（ブルーム）
    if (this.hi) {
      // MSAA付きの描画先（ポストエフェクト使用時はキャンバスのアンチエイリアスが効かないため）
      const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.renderer.capabilities.isWebGL2 ? 4 : 0 });
      this.composer = new EffectComposer(this.renderer, rt);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.46, 0.3, 1.02);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
      this.grade = new ShaderPass(GradeShader);
      this.grade.uniforms.uTint.value = new THREE.Color(theme[0]).lerp(new THREE.Color(0x1d3f8f), 0.5);
      this.composer.addPass(this.grade);
    }
    this.onResize = () => {
      const W = this.el.clientWidth, H = this.el.clientHeight;
      this.renderer.setSize(W, H); this.camera.aspect = W / H; this.camera.updateProjectionMatrix();
      this.composer?.setSize(W, H);
      this.camOff.set(0, W / H < 1 ? 21 : 15, W / H < 1 ? 15 : 12);
    };
    window.addEventListener('resize', this.onResize);
    this.onResize();
  }
  initHUD() {
    const d = document.createElement('div');
    d.className = 'b-hud';
    d.innerHTML = `<div class="b-vignette"></div>
      <div class="b-combo"><b>0</b><span>HIT</span></div>
      <div class="b-top"><div class="b-stage">${esc(this.stage.name)}${this.hard ? ' <span class="hardtag">HARD</span>' : ''}</div>
        <div class="b-wave">WAVE 1/3</div><div class="b-time">0:00</div><button class="b-auto">AUTO</button><button class="b-pause" aria-label="ポーズ">II</button></div>
      <div class="b-boss hidden"><div class="b-boss-name"></div><div class="b-boss-bar"><s></s><i></i><b></b></div></div>
      <div class="b-party"></div>
      <div class="b-joy"><div class="b-joy-base"><div class="b-joy-knob"></div></div></div>
      <div class="b-btns">
        <button class="bt bt-branch" data-act="branch"><span class="nm">分岐</span><span class="key">B</span><i class="cd"></i></button>
        <button class="bt bt-ult" data-act="ult"><span class="nm">必殺</span><span class="key">U</span><i class="cd"></i></button>
        <button class="bt bt-s2" data-act="s2"><span class="nm"></span><span class="key">I</span><i class="cd"></i></button>
        <button class="bt bt-s1" data-act="s1"><span class="nm"></span><span class="key">L</span><i class="cd"></i></button>
        <button class="bt bt-s0" data-act="s0"><span class="nm"></span><span class="key">K</span><i class="cd"></i></button>
        <button class="bt bt-dodge" data-act="dodge"><span class="nm">回避</span><span class="key">Space</span><i class="cd"></i></button>
        <button class="bt bt-atk" data-act="atk"><span class="nm">${navIcon('sortie')}攻撃</span><span class="key">J</span></button>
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
        <div class="pm-info"><div class="pm-name">${esc(u.form.ch.name)}</div>${this.net ? `<div class="pm-player">${u.owner ? esc(u.pname || 'プレイヤー') : 'AI'}</div>` : ''}
        <div class="pm-hp"><i></i></div><div class="pm-gauge"><i></i></div><div class="pm-br"></div></div></div>`).join('');
    box.querySelectorAll('.pm').forEach((el) => el.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (this.net) return;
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
    this.$('.bt-branch .nm').textContent = !u.spec.branch ? '分岐なし' : u.formKey !== 'branch' ? '世界線分岐' : u.hasNextStage() ? '段階進化' : '最終段階';
  }
  setLeader(u) {
    if (this.leader === u) return;
    this.leader = u;
    this.updateSkillLabels();
    SFX.play('tab');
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
      else if (this.isGuest) { this.togglePause(); this.leaveNet(); }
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
    if (this.net) { this.menuOpen = !this.menuOpen; this.$('.b-pausemenu').classList.toggle('hidden', !this.menuOpen); return; } // 協力中は止めない
    this.paused = !this.paused;
    BGM.setDuck(this.paused);
    this.$('.b-pausemenu').classList.toggle('hidden', !this.paused);
  }
  act(a) {
    const u = this.leader;
    if (!u || !u.alive || this.paused || this.waitReady) return;
    if (this.isGuest) return this.guestAct(u, a);
    if (a === 'switch' && this.net) return;
    if (a === 'switch') {
      const al = this.allies().filter((x) => x.alive);
      if (al.length > 1) this.setLeader(al[(al.indexOf(u) + 1) % al.length]);
      return;
    }
    if (a === 'dodge') return this.dodge(u, this.inputDir());
    if (a === 'branch') {
      if (!u.spec.branch) { this.float(u.pos, '分岐カード未装備', '#aaa', 1); return; }
      if (u.formKey === 'branch') {
        if (u.evolveBranch()) this.updateSkillLabels();
        else this.float(u.pos, u.hasNextStage() ? `進化ゲージ ${Math.floor(u.evo)}%` : '最終段階', '#ffb0f0', 0.9);
        return;
      }
      if (u.doBranch()) this.updateSkillLabels();
      return;
    }
    if (a === 'ult') return this.useUlt(u);
    const i = { s0: 0, s1: 1, s2: 2 }[a];
    if (i != null) this.useSkill(u, i);
  }
  // 協力プレイ：ほかのプレイヤーの操作をホストで実行する
  actFor(u, a, d) {
    if (!u || !u.alive || this.over) return;
    if (a === 'dodge') return this.dodge(u, d ? new THREE.Vector3(d[0], 0, d[1]) : null);
    if (a === 'branch') { if (!u.spec.branch) return; if (u.formKey === 'branch') u.evolveBranch(); else u.doBranch(); return; }
    if (a === 'ult') return this.useUlt(u);
    const i = { s0: 0, s1: 1, s2: 2 }[a];
    if (i != null) this.useSkill(u, i);
  }
  controlRemote(u) {
    const c = u.ctl || {};
    const dir = tmpV.set(c.dx || 0, 0, c.dz || 0);
    if (dir.lengthSq() > 1) dir.normalize();
    if (dir.lengthSq() > 0.01) { u.vel.copy(dir).multiplyScalar(u.speed()); u.face.copy(dir).normalize(); }
    else u.vel.set(0, 0, 0);
    if (c.atk) this.normalAttack(u);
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
  shake(a, t) { this.shakeA = Math.max(this.shakeA, a); this.shakeT = Math.max(this.shakeT, t); this.abKick = Math.max(this.abKick || 0, a * 0.014); }
  loop(now) {
    this.raf = requestAnimationFrame(this.loop);
    const real = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (this.isGuest) { this.guestUpdate(real, now); this.render(real); return; }
    if (this.waitReady) {
      // ホスト：全員の準備ができる（または時間切れ）まで始めない
      if (!this.waitReady.size || now > this.waitUntil) { this.rt0 = now; this.beginBattle(); }
      this.render(real); return;
    }
    if (this.isHost && now - (this.lastSnap || 0) > (this.net.rate?.() || NET_INTERVAL)) { this.lastSnap = now; this.netFlush(); }
    if (this.paused) { if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera); return; }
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
    if (u.branchT > 0) {
      u.addEvo(dt * 100 / 9);
      u.branchT -= dt; if (u.branchT <= 0) u.endBranch();
    }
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
      if (u.team === 'ally') {
        if (u.isLeader && !this.auto) this.controlLeader(u, dt);
        else if (this.isHost && u.owner && u.owner !== this.net.me && !u.ctl?.auto) this.controlRemote(u);
        else this.allyAI(u, dt);
      }
      else this.enemyAI(u, dt);
    } else u.vel.set(0, 0, 0);
    if (u.dashT <= 0) { this.steer(u); u.pos.addScaledVector(u.vel, dt); }
    this.confine(u.pos, u.radius);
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
    for (const u of L) this.confine(u.pos, u.radius);
  }
  // 障害物と外周から押し出す
  confine(p, rad) {
    for (const o of this.obstacles) {
      const dx = p.x - o.x, dz = p.z - o.z, min = o.r + rad;
      const d2 = dx * dx + dz * dz;
      if (d2 < min * min) { const d = Math.sqrt(d2) || 0.001; p.x = o.x + dx / d * min; p.z = o.z + dz / d * min; }
    }
    const r = Math.hypot(p.x, p.z);
    if (r > ARENA_R - rad) p.multiplyScalar((ARENA_R - rad) / r);
    return p;
  }
  // 障害物に向かう動きを、回り込む向きに曲げる（引っかからずに滑るように）
  steer(u) {
    const v = u.vel, sp2 = v.x * v.x + v.z * v.z;
    if (sp2 < 0.01) return;
    for (const o of this.obstacles) {
      const dx = o.x - u.pos.x, dz = o.z - u.pos.z;
      const d = Math.hypot(dx, dz) || 0.001, gap = d - o.r - u.radius;
      if (gap > 1.4) continue;
      const nx = dx / d, nz = dz / d, into = v.x * nx + v.z * nz;
      if (into <= 0) continue;
      const tx = -nz, tz = nx;
      let side = v.x * tx + v.z * tz;
      if (Math.abs(side) < 0.08 * Math.sqrt(sp2)) side = u.id % 2 ? 1 : -1;
      const k = into * clamp(1 - gap / 1.4, 0, 1), sg = Math.sign(side);
      v.x += (tx * sg - nx) * k; v.z += (tz * sg - nz) * k;
    }
  }
  // 障害物にさえぎられているか（線分と円の交差）
  blocked(ax, az, bx, bz) {
    const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1e-6;
    for (const o of this.obstacles) {
      const t = clamp(((o.x - ax) * vx + (o.z - az) * vz) / L2, 0, 1);
      if (Math.hypot(ax + vx * t - o.x, az + vz * t - o.z) < o.r * 0.85) return true;
    }
    return false;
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
        if (u.cds.dodge <= 0 && Math.random() < 0.55 + 0.2 * Math.min(1, this.diff)) {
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
      if (u.canEvolve()) { u.evolveBranch(); return; }
      if (u.gauge >= 100 && (boss || foes.length >= 2)) { this.useUlt(u); return; }
      const sk = u.skills();
      for (let i = 0; i < 3; i++) {
        const a = sk[i];
        if (!a || u.cds['s' + i] > 0) continue;
        const rng = a.shape === 'bolt' ? 12 : a.shape === 'nova' ? 5 : a.shape === 'buff' ? 99 : 6;
        if (d < rng) { this.useSkill(u, i); return; }
      }
    }
    const los = u.form.style === 'melee' || !this.blocked(u.pos.x, u.pos.z, t.pos.x, t.pos.z);
    const want = u.form.style === 'melee' || !los ? 1.4 : 7;
    if (d > want) { tmpV.subVectors(t.pos, u.pos).setY(0).normalize(); u.vel.copy(tmpV).multiplyScalar(u.speed()); u.face.copy(tmpV); }
    else if (u.form.style === 'ranged' && d < 3.5) { tmpV.subVectors(u.pos, t.pos).setY(0).normalize(); u.vel.copy(tmpV).multiplyScalar(u.speed() * 0.7); }
    else u.vel.set(0, 0, 0);
    if (los && d < (u.form.style === 'melee' ? 2.2 : 11)) this.normalAttack(u, t);
  }
  // ===== 敵AI =====
  enemyAI(u, dt) {
    if (u.windup) { u.vel.set(0, 0, 0); return; }
    const t = this.nearest(u, 'ally');
    if (!t) { u.vel.set(0, 0, 0); return; }
    const d = t.pos.distanceTo(u.pos) - t.radius - u.radius;
    const melee = u.form.style === 'melee';
    const D = Math.min(1, this.diff);
    // 体力が減った強敵は攻撃の間隔が短くなる（難しいステージほど早くから）
    const enr = (u.role !== 'mob' && u.hp / u.maxHp < 0.5 + 0.15 * D ? 0.7 : 1) * (1 - BAL.ENEMY_CD_CUT * D);
    if (u.role === 'boss' && u.cds.ult <= 0 && d < 16) { this.enemyAttack(u, t, 'ult'); u.cds.ult = 16 * enr; return; }
    if (u.cds.s0 <= 0 && d < 9) {
      if (u.role === 'mob' && Math.random() < 0.5 - 0.3 * D) u.cds.s0 = 4 + Math.random() * 4;
      else { this.enemyAttack(u, t, 'skill'); u.cds.s0 = (u.role === 'boss' ? 6 : 9) * enr + Math.random() * 3; return; }
    }
    // 障害物で射線が通らないときは、回り込んで近づく
    const range = melee ? 1.4 : this.blocked(u.pos.x, u.pos.z, t.pos.x, t.pos.z) ? 1.4 : 8;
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
    const boss = u.role === 'boss', strong = u.role !== 'mob';
    const D = Math.min(1, this.diff);
    const wf = 1 - BAL.ENEMY_WIND_CUT * D; // 予兆の時間（難しいほど短い）
    // 難しいステージでは、相手の動きを先読みした位置を狙う
    const lead = (tgt, w) => tgt.pos.clone().addScaledVector(tgt.vel, D >= 0.55 ? w * 0.6 : 0).setY(0);
    const fan = (n, spread, o) => { for (let i = 0; i < n; i++) { const ang = (i - (n - 1) / 2) * spread; this.tele(u, { ...o, dir: u.face.clone().applyAxisAngle(UP, ang) }); } };
    const alive = () => u.alive && u.stun <= 0;
    if (kind === 'normal') {
      const act = { name: '攻撃', power: boss ? 55 : 42, cat, type };
      if (melee) {
        this.tele(u, { shape: 'sector', r: boss ? 4 : 2.6, ang: Math.PI * 0.6, wind: (boss ? 0.7 : 0.6) * wf, act });
        // 強敵の追撃：振り抜いたあと、より広い範囲をもう一度
        if (strong && D >= 0.45) this.later((boss ? 0.7 : 0.6) * wf + 0.22, () => { if (alive()) { this.faceTo(u, t); this.tele(u, { shape: 'sector', r: (boss ? 4 : 2.6) * 1.25, ang: Math.PI * 0.95, wind: 0.5 * wf, act: { ...act, power: act.power * 1.2 } }); } });
      } else {
        const o = { shape: 'rect', len: 10, w: 1.2, wind: 0.6 * wf, act, proj: true };
        if (D >= 0.3) fan(D >= 0.75 || boss ? 5 : 3, 0.32, o); else this.tele(u, o);
      }
      return;
    }
    if (kind === 'skill') {
      const a = u.form.innate;
      const act = { ...a, power: a.power * (boss ? 0.8 : 0.65) };
      if (a.shape === 'buff') { this.applyBuff(u, a); if (D < 0.5) return; }
      if (a.shape === 'nova' || (a.shape === 'buff' && D >= 0.5)) {
        const r = boss ? 6 : 4.5;
        this.tele(u, { shape: 'circle', r, wind: 0.95 * wf, act, name: a.name });
        // 二段目：外側の輪。内側に入り直すか、もっと外へ逃げる
        if (D >= 0.5) this.later(0.95 * wf + 0.15, () => { if (alive()) this.tele(u, { shape: 'ring', r0: r, r: r * 2, wind: 0.6 * wf, act, name: '' }); });
      } else if (a.shape === 'dash') {
        this.tele(u, { shape: 'rect', len: 8, w: u.radius * 2 + 0.6, wind: 0.85 * wf, act, dash: true, name: a.name });
        // 折り返しの二度目の突進
        if (D >= 0.6) this.later(0.85 * wf + 0.45, () => { if (alive()) { const tt = this.nearest(u, 'ally'); if (tt) this.faceTo(u, tt); this.tele(u, { shape: 'rect', len: 9, w: u.radius * 2 + 0.6, wind: 0.55 * wf, act, dash: true, name: '' }); } });
      } else {
        const o = { shape: 'rect', len: 13, w: 1.8, wind: 0.8 * wf, act, proj: true, name: a.name };
        if (D >= 0.4) fan(3, 0.28, o); else this.tele(u, o);
      }
      // 強敵：相手の足元にも落とす
      if (strong && D >= 0.4) this.tele(u, { shape: 'circle', r: 2.4, wind: 1.0 * wf, act: { ...act, power: act.power * 0.7 }, at: lead(t, 1.0 * wf), name: '' });
      return;
    }
    // ボス必殺
    const a = u.form.ult;
    const act = { ...a, power: a.power * 0.45 };
    this.announce(u, a.name);
    const pat = D < 0.7 ? 0 : Math.floor(Math.random() * 3);
    if (pat === 1) {
      // 十字：ボスを中心に4方向へ長い帯
      for (let i = 0; i < 4; i++) this.tele(u, { shape: 'rect', len: 24, w: 3.2, wind: 1.3 * wf, act, dir: u.face.clone().applyAxisAngle(UP, i * Math.PI / 2 + Math.PI / 4), name: i ? '' : a.name, big: i === 0 });
    } else if (pat === 2) {
      // 輪：ボスのすぐそば（内側）だけが安全
      this.tele(u, { shape: 'ring', r0: 3.2, r: 13, wind: 1.5 * wf, act, name: a.name, big: true });
    } else {
      this.tele(u, { shape: 'circle', r: 7, wind: 1.5 * wf, act, at: lead(t, 1.5 * wf), name: a.name, big: true });
      this.tele(u, { shape: 'circle', r: 4.5, wind: 1.5 * wf, act, name: '' });
    }
    // 連続の着弾：全員の足元を順に狙う
    if (D >= 0.35) {
      const n = 3 + Math.round(D * 4);
      for (let i = 0; i < n; i++) this.later(0.5 + i * 0.28, () => {
        if (!u.alive) return;
        const al = this.living('ally');
        if (!al.length) return;
        const tt = al[i % al.length];
        this.tele(u, { shape: 'circle', r: 2.6, wind: 0.9 * wf, act: { ...act, power: act.power * 0.5 }, at: lead(tt, 0.9 * wf), name: '' });
      });
    }
  }
  // テレグラフ（予兆表示 → 発動）
  tele(owner, o) {
    const center = (o.at || owner.pos).clone();
    const dir = (o.dir || owner.face).clone();
    const id = ++this.uidSeq;
    const vis = { shape: o.shape, r: o.r, r0: o.r0, ang: o.ang, len: o.len, w: o.w, wind: o.wind, big: !!o.big, at: !!o.at };
    const { g, f } = this.teleFx(id, owner, vis, center, dir);
    const tl = { id, owner, ...o, center, dir, mesh: g, fill: f, t: 0 };
    this.teles.push(tl);
    if (!o.at) owner.windup = tl;
    return tl;
  }
  // 予兆の見た目（ホスト・ゲスト共通）。ゲストではここで一覧にも登録する
  teleFx(id, owner, o, center, dir) {
    const color = o.big ? 0xff2266 : 0xff4444;
    let geo, fillGeo;
    if (o.shape === 'circle') { geo = new THREE.CircleGeometry(o.r, 48); }
    else if (o.shape === 'ring') { geo = new THREE.RingGeometry(o.r0, o.r, 64); }
    else if (o.shape === 'sector') { geo = new THREE.CircleGeometry(o.r, 32, -o.ang / 2, o.ang); }
    else { geo = new THREE.PlaneGeometry(o.w, o.len); geo.translate(0, o.len / 2, 0); }
    fillGeo = geo.clone();
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide });
    const fmat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });
    const m = new THREE.Mesh(geo, mat), f = new THREE.Mesh(fillGeo, fmat);
    const g = new THREE.Group(); g.add(m, f);
    m.rotation.x = f.rotation.x = -Math.PI / 2;
    // 縁取り（発光）
    let edgeGeo = null;
    if (o.shape === 'circle') edgeGeo = new THREE.RingGeometry(o.r - 0.14, o.r, 64);
    else if (o.shape === 'ring') edgeGeo = new THREE.RingGeometry(o.r0, o.r0 + 0.14, 64);
    else if (o.shape === 'sector') edgeGeo = new THREE.RingGeometry(o.r - 0.14, o.r, 32, 1, -o.ang / 2, o.ang);
    else { edgeGeo = new THREE.PlaneGeometry(o.w, 0.14); edgeGeo.translate(0, o.len, 0); }
    const edge = new THREE.Mesh(edgeGeo, new THREE.MeshBasicMaterial({ color: hdr(color, 1.6), transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    edge.rotation.x = -Math.PI / 2; g.add(edge);
    if (o.big && o.r) {
      const rc = new THREE.Mesh(new THREE.PlaneGeometry(o.r * 2.1, o.r * 2.1), new THREE.MeshBasicMaterial({ map: getRuneTex(), color: hdr(color, 1.3), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      rc.rotation.x = -Math.PI / 2; rc.position.y = 0.02; g.add(rc); g.userData.rune = rc;
    }
    if (o.big) SFX.play('warn');
    g.position.set(center.x, 0.06, center.z);
    // 向き：ローカル+Y(平面)→ワールド向き
    const ang = Math.atan2(dir.x, -dir.z);
    if (o.shape === 'sector') g.rotation.y = -ang + Math.PI / 2;
    else if (o.shape === 'rect') g.rotation.y = -ang;
    f.scale.set(0.01, 0.01, 1);
    this.scene.add(g);
    if (this.isGuest) this.teles.push({ id, owner, ...o, center, dir, mesh: g, fill: f, t: 0 });
    return { g, f };
  }
  removeTele(tl) { if (tl) this.teleEnd(tl.id); }
  teleEnd(id) {
    const tl = this.teles.find((x) => x.id === id);
    if (!tl) return;
    this.scene.remove(tl.mesh);
    tl.mesh.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    this.teles = this.teles.filter((x) => x !== tl);
  }
  inArea(p, tl, rad = 0) {
    const dx = p.x - tl.center.x, dz = p.z - tl.center.z;
    const d = Math.hypot(dx, dz);
    if (tl.shape === 'circle') return d < tl.r + rad;
    if (tl.shape === 'ring') return d > tl.r0 - rad && d < tl.r + rad;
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
      tl.fill.material.opacity = 0.3 + 0.15 * Math.sin(tl.t * 22);
      if (tl.mesh.userData.rune) tl.mesh.userData.rune.rotation.z += dt * 2;
      if (!tl.at) { tl.center.copy(tl.owner.pos); tl.mesh.position.set(tl.center.x, 0.06, tl.center.z); }
      if (this.isGuest) { if (tl.t >= tl.wind + 0.6) this.teleEnd(tl.id); continue; } // 発動はホストが行う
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
      const sp = 16 * (1 + 0.5 * Math.min(1, this.diff));
      this.shoot(u, tl.dir.clone(), tl.act, { speed: sp, r: tl.name ? 0.6 : 0.35, color: col, life: tl.len / sp + 0.1 });
      return;
    }
    if (tl.dash) { u.dashT = 0.3; u.dashV.copy(tl.dir).multiplyScalar(tl.len / 0.3); }
    for (const e of this.living('ally')) {
      if (this.inArea(e.pos, tl, e.radius * 0.6)) {
        if (e.inv > 0) { this.justDodge(e); continue; }
        this.damage(u, e, tl.act);
      }
    }
    if (tl.shape === 'circle') { this.fxRing(tl.center, col, 0.5, tl.r, 0.4); this.fxBurst(tl.center, col, tl.big ? 40 : 16, tl.r * 1.2, 0.6); if (tl.big) { this.shake(0.5, 0.4); this.fxPillar(tl.center, col, tl.r * 0.6, 10, 0.6); this.sfx('boom'); } }
    else if (tl.shape === 'sector') this.fxSlash(u.pos, tl.dir, col, tl.r, tl.ang);
    else if (tl.shape === 'ring') { this.fxRing(tl.center, col, tl.r0, tl.r, 0.45); this.fxBurst(tl.center, col, tl.big ? 50 : 24, tl.r, 0.6); if (tl.big) { this.shake(0.5, 0.4); this.sfx('boom'); } }
  }
  justDodge(u) {
    if (u.jdT && this.time - u.jdT < 0.5) return;
    u.jdT = this.time;
    u.gauge = Math.min(100, u.gauge + 15);
    this.fxJust(u);
  }
  fxJust(u) {
    this.float(u.pos, 'JUST回避！', '#7dfcff', 1.4);
    SFX.play('just', 0.3);
    this.fxRing(u.pos, '#7dfcff', 0.5, 4, 0.5);
    if (u.isLeader) { if (!this.net) this.slow(0.3, 0.7); this.flash('rgba(120,240,255,0.25)'); }
  }
  // 効果音。u を渡すと、そのキャラを操作している人にだけ鳴らす
  sfx(name, gap = 0.03, u = null) { if (u && !u.isLeader) return; SFX.play(name, gap); }
  myShake(u, a, t) { if (u.isLeader) this.shake(a, t); }
  // ===== 行動 =====
  dodge(u, dir) {
    if (u.cds.dodge > 0 || u.stun > 0 || !u.alive) return;
    if (!dir || dir.lengthSq() < 0.01) dir = u.face.clone().negate();
    u.dashT = 0.2; u.dashV.copy(dir).normalize().multiplyScalar(22); u.dashAct = null;
    u.inv = Math.max(u.inv, 0.35);
    u.cds.dodge = 0.9 * (1 - (u.spec.extra?.dodge || 0));
    this.sfx('dodge', 0.03, u);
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
    u.squash = step === 2 ? 0.35 : 0.2;
    if (u.team === 'ally') this.sfx(melee ? 'slash' : 'shoot', 0.07);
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
    this.skillName(u, a);
    u.squash = 0.35;
    if (u.team === 'ally') this.sfx('skill', 0.08);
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
      for (const x of b.party ? team : [u]) { const h = Math.round(x.maxHp * b.v); x.hp = Math.min(x.maxHp, x.hp + h); this.float(x.pos, '+' + h, '#6dff9a', 1, true, false, 'heal'); }
      this.sfx('heal', 0.2);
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
    u.squash = 0.5;
    this.fxUlt(u, { name: a.name, type: a.type, owner: !!a.owner });
    if (u.isLeader && !this.net) this.later(0.01, run); else run();
  }
  fxUlt(u, a) {
    SFX.play('ult', 0.2);
    if (u.isLeader) {
      this.cutin(u, a.name, a.owner ? '専用必殺技' : '必殺技', typeColor(a.type)); if (!this.net) this.freezeT = 1.1;
      const v = this.$('.b-vignette'); v.classList.add('ult'); clearTimeout(this.vigTO); this.vigTO = setTimeout(() => v.classList.remove('ult'), 1800);
    } else this.float(u.pos, a.name, typeColor(a.type), 1.6, false, true);
  }
  shoot(u, dir, act, o) {
    const id = ++this.uidSeq;
    const at = new THREE.Vector3(u.pos.x, 1.1, u.pos.z).addScaledVector(dir, u.radius + 0.3);
    const m = this.projFx(id, at, dir, { speed: o.speed, r: o.r, color: o.color, life: o.life });
    this.projs.push({ id, m, owner: u, team: u.team, dir: dir.normalize(), act, speed: o.speed, r: o.r, life: o.life, splash: o.splash || 0, color: o.color });
  }
  // 弾の見た目（ホスト・ゲスト共通）。ゲストは見た目だけ飛ばし、当たり判定はホストが行う
  projFx(id, at, dir, o) {
    const geo = new THREE.SphereGeometry(o.r, 12, 10);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: hdr(new THREE.Color(o.color).lerp(new THREE.Color(0xffffff), 0.5), 2.2) }));
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: getDotTex(), color: hdr(o.color, 1.3), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    glow.scale.set(o.r * 5, o.r * 5, 1);
    m.add(glow);
    m.position.copy(at);
    this.scene.add(m);
    if (this.isGuest) this.projs.push({ id, m, dir: dir.clone().normalize(), speed: o.speed, r: o.r, life: o.life, color: o.color });
    return m;
  }
  projEnd(id) {
    const p = this.projs.find((x) => x.id === id);
    if (!p) return;
    this.scene.remove(p.m); p.m.geometry.dispose();
    this.projs = this.projs.filter((x) => x !== p);
  }
  updateProjs(dt) {
    for (const p of [...this.projs]) {
      p.life -= dt;
      p.m.position.addScaledVector(p.dir, p.speed * dt);
      p.trailT = (p.trailT || 0) - dt;
      if (p.trailT <= 0) { p.trailT = this.hi ? 0.025 : 0.06; this.fxDot(p.m.position, p.color, p.r * 3.2, 0.22); }
      const wall = this.obstacles.find((o) => Math.hypot(p.m.position.x - o.x, p.m.position.z - o.z) < o.r + p.r * 0.5);
      if (wall) {
        if (!this.isGuest && p.splash) this.areaDamage(p.owner, p.m.position, p.splash, p.act);
        this.fxBurst(p.m.position, p.color, 8, 2, 0.3);
        this.projEnd(p.id);
        continue;
      }
      if (this.isGuest) { if (p.life <= 0) this.projEnd(p.id); continue; }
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
        this.projEnd(p.id);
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
    if (act.ult && src.spec.extra?.ultMul) dmg *= 1 + src.spec.extra.ultMul;
    dmg *= src.team === 'enemy' ? BAL.DMG_ENEMY * (1 + BAL.ENEMY_DMG_UP * this.diff) : BAL.DMG_PLAYER;
    dmg = Math.max(1, Math.round(dmg));
    tgt.hp -= dmg; tgt.flash = 0.1; tgt.hitsTaken++;
    // ノックバック・のけぞり
    if (tgt.role !== 'boss') {
      tmpV.subVectors(tgt.pos, src.pos).setY(0);
      if (tmpV.lengthSq() > 0.001) tgt.pos.addScaledVector(tmpV.normalize(), act.normal ? 0.15 : 0.5);
      if (!act.normal && tgt.role === 'mob') tgt.cancelWindup();
    }
    const col = tgt.team === 'ally' ? '#ff6b6b' : crit ? '#ffd34f' : eff >= 2 ? '#ffcf7a' : '#ffffff';
    const fcls = (crit ? ' crit' : '') + (eff >= 2 ? ' weak' : '') + (eff < 1 ? ' resist' : '');
    this.float(tgt.pos, dmg, col, crit ? 1.2 : 1, true, false, fcls);
    if (eff < 1 && eff <= BAL.IMMUNE_FLOOR && tgt.team === 'enemy') this.float(tgt.pos, 'ほぼ無効', '#9aa', 0.8);
    this.fxHit(tgt, src.team === 'ally' ? typeColor(act.type) : '#ff6b6b', crit || !act.normal);
    this.sfx(crit ? 'crit' : 'hit', crit ? 0.06 : 0.045, src.team === 'ally' ? null : tgt);
    if (src.team === 'ally' && !src.summoned) this.addCombo();
    if (crit) this.myShake(src, 0.15, 0.1);
    // ゲージ
    const gb = 1 + (src.spec.extra?.gauge || 0);
    if (!act.ult) src.gauge = Math.min(100, src.gauge + (act.normal ? 2.2 : 4) * gb);
    tgt.gauge = Math.min(100, tgt.gauge + 2.5);
    src.addEvo?.(act.normal ? 2 : 5); tgt.addEvo?.(2);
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
    // 完凸：1度だけ復活
    if (u.team === 'ally' && !u.summoned && u.spec.extra?.revive && !u.revived) {
      u.revived = true; u.hp = Math.round(u.maxHp * 0.5); u.inv = Math.max(u.inv, 2.5); u.stun = 0;
      this.fxRevive(u);
      return;
    }
    if (u.windup) this.removeTele(u.windup);
    this.killFx(u, !!silent);
    u.alive = false; u.hp = 0;
    if (u.team === 'enemy') {
      this.kills++;
      if (u.role === 'boss') { this.slow(0.2, 1.2); this.shake(1, 0.6); }
    } else if (!u.summoned) {
      this.koAllies++;
      this.float(u.pos, '戦闘不能', '#ff6b6b', 1.4);
      if (this.leader === u && !this.net) { const nx = this.allies().find((x) => x.alive); if (nx) this.setLeader(nx); }
    }
  }
  fxRevive(u) {
    this.fxBurst(u.pos, '#ffe27a', 40, 5, 0.9); this.fxRing(u.pos, '#ffe27a', 0.4, 6, 0.7);
    this.float(u.pos, '真覚醒：復活！', '#ffe27a', 1.6, false, true);
    SFX.play('heal'); if (!this.net) this.slow(0.3, 0.6);
  }
  // 倒れる演出（ホスト・ゲスト共通）
  killFx(u, silent) {
    if (!u.g.parent) return;
    u.alive = false; u.hp = 0;
    if (!silent) { this.fxBurst(u.pos, typeColor(u.form.types[0]), 30, 4, 0.8); this.fxRing(u.pos, '#ffffff', 0.3, 3, 0.4); this.fxDot(new THREE.Vector3(u.pos.x, u.h * 0.5, u.pos.z), '#ffffff', u.h * 2.2, 0.35); }
    if (u.team === 'enemy') SFX.play('kill', 0.05);
    const g = u.g;
    let t = 0;
    u.mat.color.setRGB(3, 3, 3);
    this.fx.push({ life: 0.55, update: (f, dt) => { t += dt; g.scale.set(Math.max(0.01, 1 - t * 1.4), 1 + t * 1.5, Math.max(0.01, 1 - t * 1.4)); g.position.y = t * 1.5; u.mat.opacity = Math.max(0, 1 - t * 1.9); }, end: () => u.dispose() });
  }
  // 敵・召喚キャラの登場（ゲストはここでキャラを作る）
  spawnFx(id, kind, d, p) {
    if (this.isGuest) {
      if (this.unitById.has(id)) return;
      const u = new Unit(this, buildEnemySpec(d.charId, d.L, kind === 'summon' ? 'mob' : d.role, d.boost || 0), kind === 'summon' ? 'ally' : 'enemy', p, id);
      if (kind === 'summon') { u.summoned = true; u.role = 'mob'; }
      this.units.push(u);
    }
    if (kind === 'summon') { this.fxPillar(p, '#ffffff', 1.2, 6, 0.6); this.float(p, `${CHARS[d.charId].name} 召喚！`, '#9fe8ff', 1.2); }
    else { this.fxPillar(p, '#ff3366', 1, 8, 0.6); this.fxRing(p, '#ff3366', 0.3, 2.5, 0.5); }
  }
  bossAppear(u, L) {
    this.boss = u; this.$('.b-boss').classList.remove('hidden'); this.$('.b-boss-name').innerHTML = `${esc(u.form.ch.name)} <small>Lv${L}・${u.form.types.join('／')}</small>`;
    this.banner('WARNING', `BOSS ${esc(u.form.ch.name)} 出現`, 1800, 'boss');
    SFX.play('bossWarn'); this.shake(0.6, 0.6);
    BGM.play('boss', 0.5);
    this.fxPillar(u.pos, '#ff2a6a', 2.4, 22, 1.2); this.fxRing(u.pos, '#ff2a6a', 1, 10, 0.8);
  }
  waveLabel(wave, total) {
    this.$('.b-wave').textContent = `WAVE ${wave + 1}/${total}`;
    if (wave > 0) this.banner(`WAVE ${wave + 1}`, wave === total - 1 ? '― BOSS ―' : '', 1200);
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
    this.spawnFx(s.id, 'summon', { charId: c.id, L: spec.L }, s.pos.clone());
  }
  // ===== ウェーブ =====
  nextWave() {
    this.wave++;
    const list = this.wavesDef[this.wave];
    this.waveLabel(this.wave, this.wavesDef.length);
    const lead = this.leader?.pos || new THREE.Vector3();
    const startStat = this.allies().flatMap((u) => u.passives().filter((p) => p.k === 'startEnemyStatus'));
    list.forEach((e, i) => {
      const ang = (i / list.length) * Math.PI * 2 + Math.random() * 0.5;
      const r = e.role === 'boss' ? 9 : 10 + Math.random() * 4;
      const p = new THREE.Vector3(lead.x + Math.cos(ang) * r, 0, lead.z + Math.sin(ang) * r);
      const R = Math.hypot(p.x, p.z);
      if (R > ARENA_R - 2) p.multiplyScalar((ARENA_R - 2) / R);
      this.confine(p, 1.6);
      this.later(0.15 * i, () => {
        const spec = buildEnemySpec(e.id, e.L, e.role, e.boost || 0);
        const u = new Unit(this, spec, 'enemy', p);
        u.cds.atk = 1 + Math.random(); u.cds.s0 = 3 + Math.random() * 3; u.cds.ult = 8;
        this.units.push(u);
        startStat.forEach((s) => u.setStatus(s.s));
        this.spawnFx(u.id, 'enemy', { charId: e.id, L: e.L, role: e.role, boost: e.boost || 0 }, p.clone());
        if (e.role === 'boss') this.bossAppear(u, e.L);
      });
    });
    this.spawning = 0.15 * list.length + 0.2;
  }
  checkEnd(dt) {
    if (this.spawning > 0) { this.spawning -= dt; return; }
    if (!this.living('ally').some((u) => !u.summoned)) { this.finish(false); return; }
    if (this.time >= this.timeLimit) { this.finish(false, false, true); return; }
    if (this.wave >= 0 && this.living('enemy').length === 0 && !this.waitingWave) {
      if (this.wave >= this.wavesDef.length - 1) { this.finish(true); return; }
      this.waitingWave = true;
      this.later(1.2, () => { this.waitingWave = false; this.nextWave(); });
    }
  }
  finish(win, retire, timeup) {
    if (this.over) return;
    this.over = true;
    const stars = win ? 1 + (this.koAllies === 0 ? 1 : 0) + (this.time < 150 ? 1 : 0) : 0;
    this.banner(win ? 'STAGE CLEAR' : retire ? 'RETIRE' : timeup ? 'TIME UP' : 'DEFEAT', win ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '', 2000, win ? 'win' : 'lose');
    if (win) this.slow(0.3, 1.2);
    SFX.play(win ? 'win' : 'lose');
    BGM.stop(0.6);
    const r = { win, stars, time: this.time, kills: this.kills, branch: this.branchUses, ult: this.ultUses, combo: this.maxCombo || 0, retire: !!retire, timeup: !!timeup };
    if (this.isHost) { this.netFlush(); this.net.send({ t: 'end', r }); }
    setTimeout(() => this.onEnd(r), 2200);
  }
  onBranch(u, on, evolved) {
    if (on && u.team === 'ally' && !evolved) this.branchUses++;
    if (on && u.team === 'ally' && evolved) this.evoUses = (this.evoUses || 0) + 1;
    this.fxBranch(u, on, !!evolved, u.brStep, u.prevName || '');
  }
  fxBranch(u, on, evolved, step, prevName) {
    if (this.isGuest) {
      // ゲスト：姿をホストに合わせて切り替える
      u.prevName = prevName;
      if (on) { u.brStep = step; u.setBranchForm(u.brStage()); }
      else { u.formKey = 'base'; u.form = u.spec.base; u.brStep = -1; u.applyTexture(); if (u.spec.dream) u.setAura('#ffd34f', 0.5); else u.setAura('#ffffff', 0); u.squash = 0.4; }
    }
    const col = typeColor(u.form.types[0]);
    if (on) {
      this.fxPillar(u.pos, col, 2, 20, 1.2);
      this.fxBurst(u.pos, col, 70, 6, 1.2);
      this.fxRing(u.pos, '#ffffff', 0.5, 8, 0.7);
      this.shake(0.5, 0.4);
      this.fxCircle(u, col);
      SFX.play('branch', 0.3);
      const total = u.brPath().length;
      const label = evolved ? `段階進化 ${u.brStep + 1}/${total}` : total > 1 ? `世界線分岐 1/${total}` : '世界線分岐';
      if (u.isLeader) { this.cutin(u, u.form.ch.name, label, col, true); if (!this.net) this.freezeT = evolved ? 0.9 : 1.2; }
      else this.float(u.pos, `${evolved ? '段階進化' : '世界線分岐'}：${u.form.ch.name}`, col, 1.6, false, true);
    } else {
      this.fxBurst(u.pos, '#ffffff', 30, 3, 0.6);
      this.float(u.pos, '分岐解除', '#cccccc', 1);
    }
    this.refreshPartyPortrait(u);
    if (u.isLeader) this.updateSkillLabels();
  }
  // ===== 演出 =====
  fxAdd(obj, life, update) { this.scene.add(obj); this.fx.push({ obj, life, t: 0, update }); }
  fxRing(c, color, r0, r1, life) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48), new THREE.MeshBasicMaterial({ color: hdr(color, 1.8), transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    m.rotation.x = -Math.PI / 2; m.position.set(c.x, 0.12, c.z);
    this.fxAdd(m, life, (f) => { const k = f.t / life; const r = r0 + (r1 - r0) * Math.sqrt(k); m.scale.set(r, r, 1); m.material.opacity = 1 - k; });
  }
  fxSlash(c, dir, color, r, ang) {
    const m = new THREE.Mesh(new THREE.RingGeometry(r * 0.5, r, 32, 1, -ang / 2, ang), new THREE.MeshBasicMaterial({ color: hdr(color, 1.5), transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    const core = new THREE.Mesh(new THREE.RingGeometry(r * 0.86, r, 32, 1, -ang / 2, ang), new THREE.MeshBasicMaterial({ color: hdr(0xffffff, 2.2), transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    m.rotation.x = core.rotation.x = -Math.PI / 2; core.position.y = 0.02;
    const holder = new THREE.Group(); holder.add(m, core);
    holder.position.set(c.x, 0.9, c.z);
    holder.rotation.y = -Math.atan2(dir.x, -dir.z) + Math.PI / 2;
    holder.rotation.z = (Math.random() - 0.5) * 0.5;
    const L = 0.22;
    this.fxAdd(holder, L, (f) => { const k = f.t / L; m.material.opacity = 0.9 * (1 - k); core.material.opacity = 1 - k * 1.3; holder.scale.setScalar(0.75 + k * 0.5); holder.rotation.y += 0.02; });
  }
  fxDot(c, color, size, life) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: getDotTex(), color: hdr(color, 1.6), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    s.position.copy(c); s.scale.set(size, size, 1);
    this.fxAdd(s, life, (f) => { const k = f.t / life; s.material.opacity = 1 - k; s.scale.setScalar(size * (1 - k * 0.6)); });
  }
  fxHit(tgt, color, strong) {
    if (this.fx.length > 220) return;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: getStarTex(), color: hdr(new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.5), strong ? 2.6 : 1.8), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    s.material.rotation = Math.random() * Math.PI;
    s.position.set(tgt.pos.x + (Math.random() - 0.5) * 0.5, tgt.h * (0.35 + Math.random() * 0.3), tgt.pos.z + 0.3);
    const sz = (strong ? 2.6 : 1.6) * (tgt.role === 'boss' ? 1.4 : 1);
    const L = 0.16;
    this.fxAdd(s, L, (f) => { const k = f.t / L; s.scale.setScalar(sz * (0.4 + k * 0.8)); s.material.opacity = 1 - k; });
    if (strong) this.fxBurst(tgt.pos, color, 8, 3, 0.35);
  }
  fxCircle(u, color) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshBasicMaterial({ map: getRuneTex(), color: hdr(color, 2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.rotation.x = -Math.PI / 2; m.position.set(u.pos.x, 0.08, u.pos.z);
    const L = 1.6;
    this.fxAdd(m, L, (f, dt) => { const k = f.t / L; m.position.set(u.pos.x, 0.08, u.pos.z); m.rotation.z += dt * 3; m.scale.setScalar(Math.min(1, k * 5) * (1 + k * 0.3)); m.material.opacity = k < 0.7 ? 1 : (1 - k) / 0.3; });
    // 立ち上る光
    const n = this.hi ? 40 : 16;
    for (let i = 0; i < n; i++) this.later(i * 0.02, () => { const a = Math.random() * Math.PI * 2, r = Math.random() * 2.6; this.fxRise(new THREE.Vector3(u.pos.x + Math.cos(a) * r, 0.2, u.pos.z + Math.sin(a) * r), color); });
  }
  fxRise(p, color) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: getDotTex(), color: hdr(color, 2), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    s.position.copy(p); s.scale.set(0.35, 0.9, 1);
    const L = 0.8 + Math.random() * 0.4, v = 4 + Math.random() * 4;
    this.fxAdd(s, L, (f, dt) => { s.position.y += v * dt; s.material.opacity = 1 - f.t / L; });
  }
  addCombo() {
    this.comboN = (this.comboT > 0 ? this.comboN : 0) + 1;
    this.comboT = 2.2;
    this.maxCombo = Math.max(this.maxCombo || 0, this.comboN);
    if (this.comboN >= 3) {
      const c = this.$('.b-combo');
      c.querySelector('b').textContent = this.comboN;
      c.classList.add('on'); c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop');
    }
  }
  fxPillar(c, color, r, h, life) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.3, h, 24, 1, true), new THREE.MeshBasicMaterial({ map: getFadeTex(), color: hdr(color, 1.8), transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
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
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: hdr(color, 1.8), size: 0.45, map: getDotTex(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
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
    const now = performance.now() / 1000;
    for (const s of this.spinners) { s.rotation.y += s.userData.spin * real; s.position.y = s.userData.y0 + Math.sin(now * 1.5 + s.userData.ph) * 0.25; }
    // 障害物：動く飾り。操作キャラを手前で隠しているものは透かす
    if (this.obsView) {
      this.obsView.tick(now, real);
      const L = this.leader;
      this.obstacles.forEach((o, i) => {
        const dz = o.z - (L?.pos.z ?? 0), dx = Math.abs(o.x - (L?.pos.x ?? 0));
        const hide = L && L.alive && dz > -0.5 && dz < o.r * 3 + 1.5 && dx < o.r + 1.2;
        this.obsView.fade(i, hide ? 0.3 : 1, real);
      });
    }
    this.rune.rotation.z += real * 0.014;
    const ap = this.ambient.geometry.attributes.position.array;
    for (let i = 1; i < ap.length; i += 3) { ap[i] += real * 0.6; if (ap[i] > 9) ap[i] = 0; }
    this.ambient.geometry.attributes.position.needsUpdate = true;
  }
  float(pos, text, color, scale = 1, isNum = false, big = false, cls = '') {
    if (this.floats.length > 70) this.floats.shift().el.remove();
    const el = document.createElement('div');
    el.className = 'fl' + (isNum ? ' num' : '') + (big ? ' big' : '') + (cls ? ' ' + cls.trim() : '');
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
  skillName(u, a) { if (u.isLeader) this.float(u.pos, a.name, typeColor(a.type), 1.05); }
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
        ${isBranch ? `<div class="ci-sub">${esc(u.prevName || this.spec0name(u))} → ${esc(u.form.ch.name)}</div>` : ''}</div></div>`;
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
      if (this.grade) { this.abKick = Math.max(0, (this.abKick || 0) - real * 0.05); this.grade.uniforms.uAb.value = this.abKick; }
      this.camera.lookAt(this.camPos.x - this.camOff.x, 1, this.camPos.z - this.camOff.z);
    }
    // スプライトと同じ、画面に平行な面にHPと目印を置く。
    screenUp.set(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const now = performance.now() / 1000;
    for (const u of this.units) {
      if (!u.alive) continue;
      u.g.position.set(u.pos.x, 0, u.pos.z);
      const bob = u.moving ? Math.abs(Math.sin(now * 12)) * 0.12 : Math.sin(now * 2 + u.pos.x) * 0.03;
      u.sprite.position.y = bob + (u.dashT > 0 ? 0.2 : 0);
      // 伸び縮み・登場・傾き
      u.squash = Math.max(0, (u.squash || 0) - real * 2.2);
      const sq = Math.sin(Math.min(1, u.squash * 3) * Math.PI) * u.squash;
      let sp = 1;
      if (u.spawnT > 0) { u.spawnT -= real; sp = Math.max(0.01, easeOutBack(clamp(1 - u.spawnT / 0.45, 0, 1))); }
      const breathe = u.moving ? 0 : Math.sin(now * 3 + u.pos.z) * 0.015;
      u.sprite.scale.set((u.sw || u.h) * (1 + sq * 0.25 - breathe) * sp, (u.sh || u.h) * (1 - sq * 0.18 + breathe) * sp, 1);
      const lean = clamp(-u.vel.x * 0.018, -0.12, 0.12);
      u.mat.rotation += (lean - u.mat.rotation) * Math.min(1, real * 10);
      if (u.tex.isImg) { const want = u.face.x < -0.1 ? u.tex.flip : u.face.x > 0.1 ? u.tex.tex : u.mat.map; if (want !== u.mat.map) { u.mat.map = want; u.mat.needsUpdate = true; } }
      const st = u.statuses;
      if (u.flash > 0) u.mat.color.setRGB(1, 0.45, 0.45);
      else if (u.inv > 0 && u.team === 'ally') u.mat.color.setRGB(0.75, 0.95, 1);
      else if (st.freeze) u.mat.color.set('#9fe8ff');
      else if (st.burn) u.mat.color.set('#ffb08a');
      else if (st.poison || st.curse) u.mat.color.set('#d6a6ff');
      else if (st.para) u.mat.color.set('#fff19a');
      else if (u.formKey === 'branch') { const k = 1 + Math.max(0, Math.sin(now * 6)) * 0.12; u.mat.color.setRGB(k, k, k); }
      else u.mat.color.setRGB(1, 1, 1);
      u.glow.material.opacity = (u.auraOp || 0) * (0.75 + Math.sin(now * 5) * 0.25);
      u.ring.material.color.set(u.team === 'ally' ? (u.isLeader ? 0xffd34f : u.owner ? 0xff8ae0 : u.summoned ? 0xaaffcc : 0x4fc3ff) : u.role === 'boss' ? 0xff2a6a : 0xff5a4f).multiplyScalar(u.isLeader || u.role === 'boss' ? 1.6 : 1.2);
      u.ring.rotation.z += real * (u.formKey === 'branch' ? 3 : 0.5);
      if (u.hpFill) {
        u.hpBg.position.copy(u.sprite.position).addScaledVector(screenUp, u.sprite.scale.y + 0.18);
        u.hpBg.position.x -= u.hpW / 2;
        u.hpFill.position.copy(u.hpBg.position);
        u.hpFill.scale.x = u.hpW * Math.max(0, u.hp / u.maxHp);
      }
    }
    // 操作キャラの目印
    const LD = this.leader;
    this.marker.visible = !!(LD && LD.alive && !this.over);
    if (this.marker.visible) { this.marker.position.copy(LD.pos).add(LD.sprite.position).addScaledVector(screenUp, LD.sprite.scale.y + 0.7 + Math.sin(now * 5) * 0.1); this.marker.rotation.y += real * 3; }
    // コンボ
    if (this.comboT > 0) { this.comboT -= real; if (this.comboT <= 0) this.$('.b-combo').classList.remove('on'); }
    // 数字
    const W = this.el.clientWidth, H = this.el.clientHeight;
    for (const f of [...this.floats]) {
      f.t += real;
      if (f.t > f.life) { f.el.remove(); this.floats = this.floats.filter((x) => x !== f); continue; }
      tmpV.copy(f.p); tmpV.y += f.t * 1.6; tmpV.project(this.camera);
      f.el.style.transform = `translate(${(tmpV.x * 0.5 + 0.5) * W}px,${(-tmpV.y * 0.5 + 0.5) * H}px) translate(-50%,-50%) scale(var(--s))`;
      f.el.style.opacity = String(1 - Math.max(0, (f.t - f.life * 0.6) / (f.life * 0.4)));
    }
    if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
    this.updateHUD();
  }
  updateHUD() {
    const t = Math.floor(this.time);
    // 制限時間の残り（30秒を切ると赤く点滅）
    const rem = Math.max(0, Math.ceil(this.timeLimit - this.time));
    const tm = this.$('.b-time');
    tm.textContent = `${Math.floor(rem / 60)}:${String(rem % 60).padStart(2, '0')}`;
    tm.classList.toggle('low', rem <= 30 && !this.over);
    if (this.boss) {
      const k = Math.max(0, this.boss.hp / this.boss.maxHp);
      this.$('.b-boss-bar i').style.width = (k * 100) + '%';
      this.$('.b-boss-bar s').style.width = (k * 100) + '%';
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
      const n = u.brPath().length;
      br.textContent = !u.spec.branch ? '' : u.branchT > 0 ? `${n > 1 ? `第${u.brStep + 1}段階` : '分岐中'} ${Math.ceil(u.branchT)}s${u.hasNextStage() ? (u.evo >= 100 ? ' 進化OK' : ` 進化${Math.floor(u.evo)}%`) : n > 1 ? ' 最終' : ''}` : u.branchCd > 0 ? `分岐CT ${Math.ceil(u.branchCd)}s` : '分岐OK';
      br.className = 'pm-br' + (u.branchT > 0 ? ' on' : u.branchCd <= 0 && u.spec.branch ? ' ready' : '');
    });
    const u = this.leader;
    if (!u) return;
    this.$('.b-vignette').classList.toggle('danger', u.alive && u.hp / u.maxHp < 0.3 && !this.over);
    const sk = u.skills();
    ['s0', 's1', 's2'].forEach((k, i) => {
      const b = this.$('.bt-' + k);
      const a = sk[i];
      const p = a ? Math.max(0, u.cds[k]) / (a.cd * this.cdMul(u)) : 0;
      b.style.setProperty('--p', p);
      b.querySelector('.cd').textContent = a && u.cds[k] > 0 ? Math.ceil(u.cds[k]) : '';
      const ready = !(a && u.cds[k] > 0);
      if (ready && b.dataset.cd === '1' && a) { b.classList.remove('flashready'); void b.offsetWidth; b.classList.add('flashready'); }
      b.dataset.cd = ready ? '0' : '1';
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
      const want = u.formKey !== 'branch' ? '世界線分岐' : u.hasNextStage() ? '段階進化' : '最終段階';
      if (bb.querySelector('.nm').textContent !== want) this.updateSkillLabels();
      if (u.branchT > 0 && u.hasNextStage()) {
        // 段階進化：ゲージがたまるとボタンが光る
        const full = u.evo >= 100;
        bb.style.setProperty('--p', 1 - u.evo / 100);
        bb.querySelector('.cd').textContent = full ? Math.ceil(u.branchT) + 's' : Math.floor(u.evo) + '%';
        bb.classList.toggle('active', !full); bb.classList.toggle('ready', full);
        if (full && !bb.dataset.evo) { bb.dataset.evo = '1'; bb.classList.remove('flashready'); void bb.offsetWidth; bb.classList.add('flashready'); }
        if (!full) delete bb.dataset.evo;
      } else if (u.branchT > 0) {
        bb.style.setProperty('--p', 1 - u.branchT / (u.branchTMax || br.duration)); bb.querySelector('.cd').textContent = Math.ceil(u.branchT) + 's'; bb.classList.add('active'); bb.classList.remove('ready');
      } else {
        bb.classList.remove('active');
        bb.style.setProperty('--p', Math.max(0, u.branchCd) / Math.max(1, u.branchCdMax));
        bb.querySelector('.cd').textContent = u.branchCd > 0 ? Math.ceil(u.branchCd) : '';
        bb.classList.toggle('ready', u.branchCd <= 0);
      }
    }
  }
  destroy() {
    BGM.setDuck(false);
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKey);
    window.removeEventListener('pointerup', this.onMouse);
    clearTimeout(this.bannerTO); clearTimeout(this.cutTO); clearTimeout(this.vigTO);
    this.composer?.passes.forEach((pass) => pass.dispose?.());
    this.composer?.dispose?.();
    this.renderer.dispose();
    this.renderer.forceContextLoss?.();
    this.el.innerHTML = '';
  }
}
