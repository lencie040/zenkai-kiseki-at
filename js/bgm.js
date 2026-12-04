// BGM：Web Audio でその場で演奏する（音声ファイル不要・すべてオリジナル曲）
// 曲は「コード進行・メロディ・リズム」のデータで、先読みスケジューラが少し先の音を予約していく。
import { audio, onUnlock } from './sfx.js';

let bus = null, verb = null, echo = null, noiseBuf = null;
let volume = 0.5, duck = 1;
let want = null;          // 鳴らしたい曲
let cur = null;           // 今の演奏 { name, gain, timer, ... }

const mtof = (m) => 440 * 2 ** ((m - 69) / 12);
const SCALE = 0.42;       // 効果音と並べたときの基準音量

// ---------- 曲データ ----------
// bars: [コード(3音), ベースの根音, メロディ[[開始ステップ, 音, 長さ], ...]]
const TRACKS = {
  // ホーム「軌跡の街」：F長調、ゆったり
  home: {
    bpm: 92, steps: 8, swing: 0.08,
    pad: { type: 'sawtooth', cut: 1100, gain: 0.022 },
    lead: { type: 'triangle', gain: 0.075, cut: 3200, verb: 0.45, vib: 4 },
    arp: { gain: 0.032, every: 1, pat: [0, 1, 2, 3, 2, 1, 2, 1], oct: 12 },
    bass: { type: 'triangle', gain: 0.14, pat: [0, null, null, 0, null, null, 7, null] },
    drums: { kick: [0, 3], snare: [4], hat: [1, 3, 5, 7], hatGain: 0.03, kickGain: 0.32, snareGain: 0.07 },
    bars: [
      [[53, 57, 60], 41, [[0, 69, 2], [2, 72, 2], [4, 77, 4]]],
      [[52, 55, 60], 40, [[0, 76, 3], [3, 74, 1], [4, 72, 4]]],
      [[50, 53, 57], 38, [[0, 74, 2], [2, 77, 2], [4, 81, 2], [6, 79, 2]]],
      [[50, 53, 58], 46, [[0, 77, 6], [6, 74, 2]]],
      [[53, 57, 60], 41, [[0, 72, 2], [2, 69, 1], [3, 72, 1], [4, 77, 2], [6, 79, 2]]],
      [[52, 55, 60], 48, [[0, 81, 3], [3, 79, 1], [4, 76, 4]]],
      [[50, 53, 58], 46, [[0, 74, 2], [2, 77, 2], [4, 82, 2], [6, 81, 2]]],
      [[52, 55, 60], 48, [[0, 79, 8]]],
      [[50, 53, 57], 38, [[2, 69, 1], [3, 72, 1], [4, 74, 2], [6, 77, 2]]],
      [[50, 53, 58], 46, [[0, 77, 2], [2, 76, 1], [3, 74, 1], [4, 70, 4]]],
      [[53, 57, 60], 41, [[0, 69, 2], [2, 72, 2], [4, 77, 2], [6, 81, 2]]],
      [[52, 55, 60], 48, [[0, 79, 4], [4, 76, 2], [6, 72, 2]]],
      [[50, 55, 58], 43, [[0, 70, 2], [2, 74, 2], [4, 79, 2], [6, 77, 2]]],
      [[50, 53, 58], 46, [[0, 74, 4], [4, 77, 4]]],
      [[53, 55, 60], 48, [[0, 79, 4], [4, 77, 4]]],
      [[52, 55, 60], 48, [[0, 76, 6]]],
    ],
  },
  // 戦闘「交差する世界線」：イ短調、疾走感
  battle: {
    bpm: 144, steps: 16,
    pad: { type: 'sawtooth', cut: 1500, gain: 0.018 },
    lead: { type: 'sawtooth', gain: 0.05, cut: 2600, verb: 0.3, vib: 5.5 },
    arp: { gain: 0.03, every: 1, pat: [0, 1, 2, 3, 2, 1, 0, 1, 2, 3, 2, 1, 0, 1, 2, 1], oct: 12 },
    bass: { type: 'sawtooth', gain: 0.11, cut: 700, pat: [0, null, 12, null, 0, null, 12, null, 0, null, 12, null, 0, null, 12, 0] },
    drums: { kick: [0, 7, 8, 10], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12], open: [14], hatGain: 0.045, kickGain: 0.45, snareGain: 0.15 },
    bars: [
      [[57, 60, 64], 45, [[0, 76, 4], [4, 81, 4], [8, 79, 2], [10, 76, 2], [12, 74, 2], [14, 76, 2]]],
      [[57, 60, 65], 41, [[0, 72, 6], [6, 74, 2], [8, 76, 4], [12, 77, 4]]],
      [[59, 62, 67], 43, [[0, 79, 6], [6, 77, 2], [8, 76, 4], [12, 74, 4]]],
      [[59, 64, 67], 40, [[0, 76, 12], [12, 71, 4]]],
      [[57, 60, 64], 45, [[0, 69, 2], [2, 72, 2], [4, 76, 4], [8, 81, 4], [12, 83, 4]]],
      [[57, 60, 65], 41, [[0, 84, 6], [6, 83, 2], [8, 81, 4], [12, 77, 4]]],
      [[59, 62, 67], 43, [[0, 79, 4], [4, 81, 2], [6, 83, 2], [8, 86, 4], [12, 83, 4]]],
      [[59, 64, 68], 40, [[0, 80, 8], [8, 83, 4], [12, 80, 4]]],
      [[57, 60, 65], 41, [[0, 81, 8], [8, 84, 4], [12, 81, 4]]],
      [[59, 62, 67], 43, [[0, 83, 8], [8, 86, 4], [12, 83, 4]]],
      [[57, 60, 64], 45, [[0, 84, 6], [6, 83, 2], [8, 81, 4], [12, 76, 4]]],
      [[57, 60, 64], 45, [[0, 81, 12]]],
      [[57, 60, 65], 41, [[0, 77, 4], [4, 81, 4], [8, 84, 4], [12, 89, 4]]],
      [[59, 62, 67], 43, [[0, 88, 6], [6, 86, 2], [8, 83, 4], [12, 79, 4]]],
      [[59, 64, 68], 40, [[0, 80, 4], [4, 83, 4], [8, 88, 8]]],
      [[59, 64, 68], 40, [], { fill: true }],
    ],
  },
  // ボス「虚ろの主」：ニ短調、重く速い
  boss: {
    bpm: 156, steps: 16,
    pad: { type: 'sawtooth', cut: 900, gain: 0.026 },
    lead: { type: 'square', gain: 0.04, cut: 2200, verb: 0.35, vib: 6 },
    arp: null,
    bass: { type: 'sawtooth', gain: 0.12, cut: 520, pat: [0, null, 0, 0, 0, null, 0, 0, 0, null, 0, 0, 0, null, 12, 0] },
    drums: { kick: [0, 3, 6, 8, 10, 11, 14], snare: [4, 12], hat: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], hatGain: 0.026, kickGain: 0.42, snareGain: 0.17 },
    stab: true,
    bars: [
      [[50, 53, 57], 38, [[0, 74, 4], [4, 81, 4], [8, 77, 4], [12, 76, 4]]],
      [[51, 55, 58], 39, [[0, 75, 8], [8, 79, 4], [12, 82, 4]]],
      [[50, 53, 57], 38, [[0, 81, 6], [6, 77, 2], [8, 74, 4], [12, 77, 4]]],
      [[51, 55, 58], 39, [[0, 79, 12], [12, 75, 4]]],
      [[50, 53, 58], 34, [[0, 77, 4], [4, 82, 4], [8, 86, 4], [12, 84, 4]]],
      [[52, 55, 60], 36, [[0, 84, 6], [6, 82, 2], [8, 79, 4], [12, 76, 4]]],
      [[49, 52, 57], 33, [[0, 81, 4], [4, 85, 4], [8, 88, 8]]],
      [[49, 52, 57], 33, [[0, 85, 4], [4, 81, 4], [8, 76, 4], [12, 73, 4]], { fill: true }],
    ],
  },
  // 勝利「凱旋」：ハ長調、晴れやか
  victory: {
    bpm: 100, steps: 8,
    pad: { type: 'sawtooth', cut: 1400, gain: 0.02 },
    lead: { type: 'triangle', gain: 0.08, cut: 3600, verb: 0.5, vib: 4.5 },
    arp: { gain: 0.03, every: 1, pat: [0, 1, 2, 3, 2, 3, 2, 1], oct: 12 },
    bass: { type: 'triangle', gain: 0.14, pat: [0, null, 7, null, 0, null, 7, null] },
    drums: { kick: [0, 4], snare: [2, 6], hat: [1, 3, 5, 7], hatGain: 0.025, kickGain: 0.3, snareGain: 0.06 },
    bars: [
      [[60, 64, 67], 48, [[0, 72, 2], [2, 76, 2], [4, 79, 4]]],
      [[59, 62, 67], 47, [[0, 79, 3], [3, 77, 1], [4, 74, 4]]],
      [[57, 60, 64], 45, [[0, 76, 2], [2, 72, 2], [4, 81, 4]]],
      [[57, 60, 65], 41, [[0, 77, 6], [6, 76, 1], [7, 74, 1]]],
      [[60, 64, 67], 48, [[0, 72, 2], [2, 79, 2], [4, 84, 4]]],
      [[59, 62, 67], 43, [[0, 83, 3], [3, 81, 1], [4, 79, 4]]],
      [[57, 60, 65], 41, [[0, 77, 2], [2, 81, 2], [4, 79, 2], [6, 74, 2]]],
      [[60, 64, 67], 48, [[0, 72, 8]]],
    ],
  },
};

// ---------- ミキサー ----------
function setup() {
  const a = audio();
  if (!a) return null;
  if (bus) return a;
  const { ctx, out } = a;
  bus = ctx.createGain(); bus.gain.value = volume * duck * SCALE; bus.connect(out);
  // 残響（ノイズを減衰させたインパルス応答）
  verb = ctx.createConvolver();
  const len = ctx.sampleRate * 2.2, ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3; }
  verb.buffer = ir;
  const vg = ctx.createGain(); vg.gain.value = 0.55; verb.connect(vg); vg.connect(bus);
  // アルペジオ用のこだま
  echo = ctx.createDelay(1); const fb = ctx.createGain(), eg = ctx.createGain();
  fb.gain.value = 0.32; eg.gain.value = 0.5;
  echo.connect(fb); fb.connect(echo); echo.connect(eg); eg.connect(bus);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const nd = noiseBuf.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) ctx.suspend(); else if (want) ctx.resume();
  });
  return a;
}
function applyGain() {
  const a = audio();
  if (bus && a) bus.gain.setTargetAtTime(volume * duck * SCALE, a.ctx.currentTime, 0.15);
}

// ---------- 音色 ----------
function voice(ctx, dest, { type, freq, t, len, gain, a = 0.01, r = 0.12, cut, q = 0.7, detune = 0, vib = 0, send, sendGain = 0.3 }) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = freq; o.detune.value = detune;
  let node = o;
  if (cut) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; f.Q.value = q; o.connect(f); node = f; }
  node.connect(g); g.connect(dest);
  if (send) { const s = ctx.createGain(); s.gain.value = sendGain; g.connect(s); s.connect(send); }
  if (vib && len > 0.3) {
    const l = ctx.createOscillator(), lg = ctx.createGain();
    l.frequency.value = vib; lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(freq * 0.006, t + Math.min(0.4, len));
    l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + len + r + 0.05);
  }
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + a);
  g.gain.setValueAtTime(gain, t + Math.max(a, len - 0.02));
  g.gain.exponentialRampToValueAtTime(0.0001, t + len + r);
  o.start(t); o.stop(t + len + r + 0.05);
}
function pluck(ctx, dest, freq, t, gain, send) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'triangle'; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
  o.connect(g); g.connect(dest);
  if (send) { const s = ctx.createGain(); s.gain.value = 0.5; g.connect(s); s.connect(send); }
  o.start(t); o.stop(t + 0.32);
}
function hit(ctx, dest, kind, t, gain) {
  if (kind === 'kick') {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.13);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.25);
    return;
  }
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(), g = ctx.createGain();
  const dur = kind === 'snare' ? 0.16 : kind === 'open' ? 0.22 : 0.035;
  if (kind === 'snare') { f.type = 'bandpass'; f.frequency.value = 1900; f.Q.value = 0.7; } else { f.type = 'highpass'; f.frequency.value = 7200; }
  g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(dest); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  if (kind === 'snare') {
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(210, t); o.frequency.exponentialRampToValueAtTime(120, t + 0.08);
    og.gain.setValueAtTime(gain * 0.8, t); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
    o.connect(og); og.connect(dest); o.start(t); o.stop(t + 0.12);
  }
}

// ---------- 演奏 ----------
function startTrack(name) {
  const a = setup();
  if (!a) return null;
  const { ctx } = a;
  const T = TRACKS[name];
  const gain = ctx.createGain(); gain.connect(bus);
  gain.gain.setValueAtTime(0.0001, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(1, ctx.currentTime + 1.2);
  const step = 60 / T.bpm / (T.steps / 4);   // 1ステップの秒数
  echo.delayTime.setValueAtTime(step * 3, ctx.currentTime);
  const p = { name, gain, step: 0, next: ctx.currentTime + 0.1 };
  const sched = (i, t) => {
    const bar = Math.floor(i / T.steps) % T.bars.length, s = i % T.steps;
    const [chord, root, mel, opt] = T.bars[bar];
    const swingT = T.swing && s % 2 ? step * T.swing : 0;
    const tt = t + swingT;
    const barLen = step * T.steps;
    if (s === 0) chord.forEach((n) => [-7, 7].forEach((dt) => voice(ctx, gain, { type: T.pad.type, freq: mtof(n), t, len: barLen, gain: T.pad.gain, a: 0.35, r: 0.5, cut: T.pad.cut, detune: dt, send: verb, sendGain: 0.4 })));
    if (T.stab && (s === 0 || s === 6 || s === 12)) chord.forEach((n) => voice(ctx, gain, { type: 'sawtooth', freq: mtof(n + 12), t, len: step * 0.9, gain: 0.035, a: 0.005, r: 0.08, cut: 2400 }));
    if (T.bass) { const off = T.bass.pat[s]; if (off != null) voice(ctx, gain, { type: T.bass.type, freq: mtof(root + off), t: tt, len: step * 0.85, gain: T.bass.gain, a: 0.006, r: 0.06, cut: T.bass.cut || 900, q: 2 }); }
    if (T.arp && s % T.arp.every === 0) { const k = T.arp.pat[s % T.arp.pat.length]; const n = k === 3 ? chord[0] + 12 : chord[k]; pluck(ctx, gain, mtof(n + T.arp.oct), tt, T.arp.gain, echo); }
    for (const [st, n, l] of mel) if (st === s) voice(ctx, gain, { type: T.lead.type, freq: mtof(n), t: tt, len: step * l * 0.95, gain: T.lead.gain, a: 0.02, r: 0.18, cut: T.lead.cut, vib: T.lead.vib, send: verb, sendGain: T.lead.verb });
    const D = T.drums;
    if (D) {
      if (opt?.fill && s >= T.steps / 2) { hit(ctx, gain, 'snare', tt, D.snareGain * (0.5 + (s - T.steps / 2) / T.steps)); if (s === T.steps / 2) hit(ctx, gain, 'kick', tt, D.kickGain); return; }
      if (D.kick.includes(s)) hit(ctx, gain, 'kick', tt, D.kickGain);
      if (D.snare.includes(s)) hit(ctx, gain, 'snare', tt, D.snareGain);
      if (D.hat.includes(s)) hit(ctx, gain, 'hat', tt, D.hatGain * (s % 4 ? 0.7 : 1));
      if (D.open?.includes(s)) hit(ctx, gain, 'open', tt, D.hatGain);
    }
  };
  p.timer = setInterval(() => {
    while (p.next < ctx.currentTime + 0.15) { try { sched(p.step, p.next); } catch (e) { /* 音が鳴らなくてもゲームは続ける */ } p.next += step; p.step++; }
  }, 30);
  return p;
}
function stopTrack(p, fade = 1) {
  if (!p) return;
  const a = audio();
  clearInterval(p.timer);
  if (!a) return;
  const t = a.ctx.currentTime;
  p.gain.gain.cancelScheduledValues(t);
  p.gain.gain.setValueAtTime(Math.max(0.0001, p.gain.gain.value), t);
  p.gain.gain.exponentialRampToValueAtTime(0.0001, t + fade);
  setTimeout(() => p.gain.disconnect(), fade * 1000 + 600);
}

// ---------- 公開API ----------
// 曲を切り替える（同じ曲なら何もしない）。null で止める。ユーザー操作前なら操作後に始まる。
export function play(name, fade = 1) {
  want = name;
  if (cur?.name === name) return;
  if (!audio()) { onUnlock(() => { if (want && !cur) play(want); }); return; }
  stopTrack(cur, fade); cur = null;
  if (name && volume > 0 && TRACKS[name]) cur = startTrack(name);
}
export const stop = (fade = 0.8) => play(null, fade);
export function setVolume(v) {
  volume = v;
  if (v <= 0) { stopTrack(cur, 0.3); cur = null; return; }
  applyGain();
  if (want && !cur && audio()) play(want);
}
// ポーズ中や召喚演出中は小さくする
export function setDuck(on) { duck = on ? 0.35 : 1; applyGain(); }
