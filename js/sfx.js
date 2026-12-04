// 効果音：Web Audio でその場で合成（音声ファイル不要）
let ctx = null, master = null, comp = null, noiseBuf = null;
let volume = 0.6;
const lastPlay = {};

function init() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = volume;
  comp = ctx.createDynamicsCompressor();
  master.connect(comp); comp.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return ctx;
}
export function setVolume(v) { volume = v; if (master) master.gain.value = v; }
const unlockFns = [];
export function unlock() { const c = init(); if (c && c.state === 'suspended') c.resume(); unlockFns.splice(0).forEach((fn) => fn()); }
// BGMと共用：AudioContextと最終段（コンプレッサー）。ユーザー操作前は null
export function audio() { return ctx ? { ctx, out: comp } : null; }
export function onUnlock(fn) { if (ctx) fn(); else unlockFns.push(fn); }

function env(g, t, a, d, peak = 1) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}
function tone(type, f0, f1, dur, peak = 0.3, delay = 0) {
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t);
  if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, 0.005, dur, peak);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}
function noise(dur, f0, f1, peak = 0.3, q = 1, type = 'bandpass', delay = 0) {
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain(); env(g, t, 0.004, dur, peak);
  s.connect(f); f.connect(g); g.connect(master); s.start(t); s.stop(t + dur + 0.05);
}

const SOUNDS = {
  click: () => tone('triangle', 880, 1320, 0.06, 0.12),
  tab: () => tone('sine', 660, 880, 0.05, 0.08),
  hit: () => { noise(0.08, 2400, 600, 0.35, 0.8); tone('sine', 160, 60, 0.1, 0.35); },
  crit: () => { noise(0.12, 4000, 800, 0.45, 0.7); tone('square', 320, 90, 0.14, 0.2); tone('triangle', 1600, 2400, 0.1, 0.12, 0.02); },
  slash: () => noise(0.12, 900, 5000, 0.22, 1.5),
  shoot: () => tone('square', 900, 300, 0.09, 0.08),
  skill: () => { tone('triangle', 520, 1040, 0.15, 0.18); tone('sine', 780, 1560, 0.18, 0.12, 0.05); noise(0.2, 1200, 6000, 0.12, 2); },
  boom: () => { noise(0.5, 800, 60, 0.6, 0.6, 'lowpass'); tone('sine', 90, 30, 0.5, 0.5); },
  ult: () => { noise(0.9, 200, 4000, 0.25, 1.2); [0, 4, 7, 12].forEach((s, i) => tone('sawtooth', 220 * 2 ** (s / 12), 0, 0.25, 0.08, i * 0.08)); },
  branch: () => { [0, 4, 7, 11, 14, 19].forEach((s, i) => tone('triangle', 440 * 2 ** (s / 12), 0, 0.5, 0.14, i * 0.06)); noise(1.2, 300, 8000, 0.2, 2, 'bandpass', 0.1); tone('sine', 110, 55, 0.8, 0.35, 0.35); },
  dodge: () => noise(0.15, 600, 3000, 0.18, 1, 'highpass'),
  just: () => { tone('sine', 1760, 0, 0.5, 0.2); tone('sine', 2637, 0, 0.6, 0.12, 0.05); },
  warn: () => tone('square', 220, 220, 0.1, 0.06),
  bossWarn: () => { [0, 0.25, 0.5].forEach((d) => tone('sawtooth', 180, 170, 0.18, 0.12, d)); },
  kill: () => { tone('triangle', 600, 1200, 0.1, 0.1); noise(0.2, 3000, 500, 0.15, 1); },
  heal: () => [0, 7, 12].forEach((s, i) => tone('sine', 660 * 2 ** (s / 12), 0, 0.25, 0.1, i * 0.06)),
  win: () => [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => tone('triangle', 392 * 2 ** (s / 12), 0, i === 6 ? 0.8 : 0.18, 0.16, i * 0.09)),
  lose: () => [0, -3, -7, -12].forEach((s, i) => tone('sine', 330 * 2 ** (s / 12), 0, 0.35, 0.16, i * 0.18)),
  levelup: () => [0, 4, 7, 12].forEach((s, i) => tone('square', 523 * 2 ** (s / 12), 0, 0.12, 0.07, i * 0.07)),
  reveal: () => { tone('triangle', 880, 1760, 0.12, 0.1); noise(0.15, 4000, 9000, 0.08, 2); },
  rare: () => { [0, 4, 7, 12, 16].forEach((s, i) => tone('triangle', 660 * 2 ** (s / 12), 0, 0.4, 0.12, i * 0.05)); noise(0.6, 2000, 10000, 0.12, 1.5); },
  summon: () => { noise(1.6, 100, 3000, 0.22, 1); tone('sine', 55, 110, 1.6, 0.3); },
  unlock: () => { tone('triangle', 523, 0, 0.12, 0.12); tone('triangle', 784, 0, 0.12, 0.12, 0.08); tone('triangle', 1046, 0, 0.3, 0.14, 0.16); },
};

export function play(name, minGap = 0.03) {
  if (volume <= 0) return;
  if (!init()) return;
  if (ctx.state === 'suspended') ctx.resume();
  const now = ctx.currentTime;
  if (lastPlay[name] && now - lastPlay[name] < minGap) return;
  lastPlay[name] = now;
  try { SOUNDS[name]?.(); } catch (e) { /* 音が鳴らなくてもゲームは続ける */ }
}
