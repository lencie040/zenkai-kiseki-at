import * as THREE from 'three';

// ===== 障害物 =====
// 配置はステージIDから決まるので、協力プレイでも全員が同じ配置になる（通信不要）。
// 当たり判定はすべて円（x, z, r）。見た目はエリアごとに変える。

function rng(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19; }
  let a = h >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

export function obstacleLayout(stage, arenaR) {
  const R = rng('obs:' + (stage.id || stage.name || ''));
  const list = [];
  const want = 6 + Math.floor(R() * 3);
  for (let tries = 0; list.length < want && tries < 400; tries++) {
    const r = 1.1 + R() * 0.7;
    const a = R() * Math.PI * 2, d = 6.5 + Math.sqrt(R()) * (arenaR - 9.5);
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (d + r > arenaR - 2.6) continue;            // 外周との間は通れるように
    if (Math.hypot(x, z - 6) < r + 4.2) continue;  // 味方の開始位置
    if (list.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + r + 3.4)) continue; // ボスも通れる隙間
    list.push({ x, z, r, rot: R() * Math.PI * 2, v: R(), s: R() });
  }
  return list;
}

// ---- 見た目 ----
const STYLE = {
  A1: 'tree', A2: 'seaRock', A3: 'lava', A4: 'ice', A5: 'mushroom', A6: 'runePillar', A7: 'obelisk',
  A8: 'coral', A9: 'crates', A10: 'rod', A11: 'obsidian', A12: 'frozenPillar', A13: 'candy', A14: 'glowTree',
  A15: 'pine', A16: 'books', A17: 'island', A18: 'marble', A19: 'grave', A20: 'shard', EV: 'lantern',
};
export const obstacleStyle = (stage) => STYLE[stage.chapterKey] || 'runePillar';

const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.78, ...o });
const glow = (color, k = 1.6, o = {}) => mat(color, { emissive: color, emissiveIntensity: k, ...o });
function put(g, geo, m, x = 0, y = 0, z = 0, sx = 1, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) {
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz); mesh.rotation.set(rx, ry, rz);
  g.add(mesh); return mesh;
}
const G = {
  ico: (d = 0) => new THREE.IcosahedronGeometry(1, d),
  dod: () => new THREE.DodecahedronGeometry(1, 0),
  oct: () => new THREE.OctahedronGeometry(1, 0),
  cyl: (t, b, h, s = 7) => new THREE.CylinderGeometry(t, b, h, s),
  cone: (r, h, s = 7) => new THREE.ConeGeometry(r, h, s),
  box: (w, h, d) => new THREE.BoxGeometry(w, h, d),
  sph: (s = 10) => new THREE.SphereGeometry(1, s, Math.max(4, s * 0.6 | 0)),
  dome: () => new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
  torus: (r, t, arc = Math.PI * 2) => new THREE.TorusGeometry(r, t, 6, 20, arc),
};
const bob = (m, amp, sp, ph) => { const y0 = m.position.y; return (t) => { m.position.y = y0 + Math.sin(t * sp + ph) * amp; }; };
const spin = (m, sp) => (t, dt) => { m.rotation.y += sp * dt; };

// 各スタイルは半径1の円に収まるように作る（グループごと半径倍に拡大する）
const BUILD = {
  tree(g, o, ticks) {
    if (o.v < 0.3) {
      put(g, G.dod(), mat(0x6f7d68), 0, 0.45, 0, 1, 0.72, 0.9, 0, o.rot);
      put(g, G.dome(), mat(0x4f8f3f), 0.1, 0.78, 0, 0.7, 0.32, 0.6);
      return;
    }
    put(g, G.cyl(0.2, 0.3, 1.5, 6), mat(0x6b4a2e), 0, 0.75, 0);
    put(g, G.ico(), mat(0x3f9a4a), 0, 1.95, 0, 1.15, 0.85, 1.1);
    put(g, G.ico(), mat(0x5cb85a), 0.15, 2.6, 0.05, 0.75, 0.65, 0.75);
    put(g, G.ico(), mat(0x4a8a3a), 0.6, 0.3, 0.3, 0.38, 0.3, 0.38);
  },
  seaRock(g, o, ticks) {
    put(g, G.dod(), mat(0x5f8296), 0, 0.6, 0, 1, 0.95, 0.95, 0, o.rot);
    put(g, G.dod(), mat(0x739aac), 0.55, 0.3, 0.45, 0.5);
    const c = o.v < 0.5 ? 0xff7a8a : 0xffa860;
    for (let i = 0; i < 4; i++) {
      const a = i * 1.7 + o.rot;
      const b = put(g, G.cyl(0.05, 0.08, 0.8, 5), mat(c), Math.cos(a) * 0.35, 1.45, Math.sin(a) * 0.35, 1, 1, 1, Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5);
      put(g, G.ico(), mat(c), b.position.x * 1.6, 1.82, b.position.z * 1.6, 0.11);
    }
    for (let i = 0; i < 2; i++) {
      const k = put(g, G.cone(0.12, 1.8, 5), mat(0x2f8f6f), -0.7 + i * 0.25, 0.9, -0.4, 1);
      ticks.push((t) => { k.rotation.z = Math.sin(t * 1.3 + i + o.s * 6) * 0.15; });
    }
    const pearl = put(g, G.sph(8), glow(0x9ff4ff, 1.3), -0.2, 1.2, 0.75, 0.13);
    ticks.push(bob(pearl, 0.04, 2, o.s * 6));
  },
  lava(g, o, ticks) {
    put(g, G.dod(), mat(0x3a2620, { roughness: 0.9 }), 0, 0.7, 0, 0.95, 1.15, 0.85, 0.2, o.rot);
    put(g, G.dod(), mat(0x2c1c18), 0.6, 0.35, -0.3, 0.5, 0.55, 0.5, 0, o.rot * 2);
    const ring = put(g, G.torus(0.98, 0.07), glow(0xff5a1a, 2.2), 0, 0.05, 0, 1, 1, 1, Math.PI / 2);
    ticks.push((t) => { ring.material.emissiveIntensity = 1.8 + Math.sin(t * 3 + o.s * 9) * 0.6; });
    for (let i = 0; i < 3; i++) { const a = o.rot + i * 2.1; put(g, G.ico(), glow(0xff7a22, 2), Math.cos(a) * 0.8, 0.12, Math.sin(a) * 0.8, 0.14); }
  },
  ice(g, o, ticks) {
    put(g, G.sph(10), mat(0xf2f8ff), 0, 0, 0, 1, 0.3, 1);
    const m = mat(0xbfe9ff, { transparent: true, opacity: 0.82, emissive: 0x3a8fc0, emissiveIntensity: 0.45, roughness: 0.15, metalness: 0.1 });
    const n = 4 + Math.floor(o.v * 2);
    for (let i = 0; i < n; i++) {
      const a = o.rot + i * (Math.PI * 2 / n), d = i === 0 ? 0 : 0.5;
      const h = i === 0 ? 2.3 : 1.1 + ((i * 37 + o.s * 10) % 1) * 0.8;
      put(g, G.oct(), m, Math.cos(a) * d, h * 0.45, Math.sin(a) * d, 0.32, h, 0.32, Math.sin(a) * 0.35 * (d ? 1 : 0), a, Math.cos(a) * 0.35 * (d ? 1 : 0));
    }
  },
  mushroom(g, o, ticks) {
    const cap = [0xd8406a, 0x9d5cd8, 0xe0803a][Math.floor(o.v * 3)];
    const one = (x, z, s) => {
      put(g, G.cyl(0.26, 0.34, 1.3, 8), mat(0xf3e8d8), x, 0.65 * s, z, s);
      put(g, G.dome(), mat(cap), x, 1.25 * s, z, 1.05 * s, 0.75 * s, 1.05 * s);
      for (let i = 0; i < 5; i++) { const a = i * 1.3 + o.rot; put(g, G.ico(), mat(0xfff6ea), x + Math.cos(a) * 0.55 * s, (1.25 + 0.5) * s, z + Math.sin(a) * 0.55 * s, 0.12 * s); }
    };
    one(-0.1, 0, 1);
    one(0.7, 0.5, 0.42);
  },
  runePillar(g, o, ticks) {
    put(g, G.box(0.95, 0.3, 0.95), mat(0x474a6e), 0, 0.15, 0, 1, 1, 1, 0, Math.PI / 4);
    put(g, G.box(0.75, 2.5, 0.75), mat(0x5b5f86), 0, 1.4, 0, 1, 1, 1, 0, Math.PI / 4);
    put(g, G.box(0.95, 0.25, 0.95), mat(0x474a6e), 0, 2.75, 0, 1, 1, 1, 0, Math.PI / 4);
    const ring = put(g, G.torus(0.95, 0.04), glow(0xa58cff, 2), 0, 1.8, 0, 1, 1, 1, Math.PI / 2 + 0.3, 0, 0);
    ticks.push((t) => { ring.rotation.z = t * 0.8 + o.s * 6; ring.position.y = 1.8 + Math.sin(t * 1.4 + o.s * 6) * 0.25; });
    const gem = put(g, G.oct(), glow(0xc8b4ff, 2.2), 0, 3.35, 0, 0.2, 0.32, 0.2);
    ticks.push(spin(gem, 1.5));
  },
  obelisk(g, o, ticks) {
    put(g, G.box(1.1, 0.25, 1.1), mat(0x221a2c), 0, 0.12, 0, 1, 1, 1, 0, o.rot);
    put(g, G.cone(0.7, 3.2, 4), mat(0x1e1428, { roughness: 0.4, metalness: 0.3 }), 0, 1.85, 0, 1, 1, 1, 0, o.rot);
    put(g, G.box(0.06, 1.6, 0.06), glow(0xb36bff, 2.4), 0.25 * Math.cos(o.rot + 0.8), 1.3, 0.25 * Math.sin(o.rot + 0.8), 1);
    const core = put(g, G.oct(), glow(0xd08cff, 2.4), 0, 3.9, 0, 0.22, 0.34, 0.22);
    ticks.push(bob(core, 0.15, 1.6, o.s * 6), spin(core, 1.2));
  },
  coral(g, o, ticks) {
    put(g, G.sph(10), mat(0xe8d6a8), 0, 0, 0, 1, 0.28, 1);
    const cols = [0xff7f5c, 0xffd25c, 0xc86bff, 0x5cd8ff, 0xff5c9e];
    for (let i = 0; i < 6; i++) {
      const a = o.rot + i * 1.05, d = 0.2 + (i % 3) * 0.22, h = 0.9 + (i % 3) * 0.45;
      const c = cols[(i + Math.floor(o.v * 5)) % 5];
      const x = Math.cos(a) * d, z = Math.sin(a) * d, tx = Math.cos(a) * 0.35, tz = Math.sin(a) * 0.35;
      put(g, G.cyl(0.06, 0.11, h, 5), mat(c), x, h / 2, z, 1, 1, 1, tz, 0, -tx);
      put(g, G.ico(), glow(c, 0.5), x + Math.cos(a) * h * 0.33, h * 0.95, z + Math.sin(a) * h * 0.33, 0.14);
    }
    if (o.v > 0.5) { // 大きな貝
      put(g, G.dome(), mat(0xf6e2d6), 0.55, 0.15, 0.4, 0.5, 0.35, 0.45, 0.5, o.rot);
      put(g, G.sph(8), glow(0xfff6ff, 1.4), 0.5, 0.2, 0.42, 0.12);
    }
  },
  crates(g, o, ticks) {
    const wood = mat(0xa07443), dark = mat(0x6e4c2c);
    const crate = (x, y, z, s, ry) => {
      put(g, G.box(1, 1, 1), wood, x, y, z, s, s, s, 0, ry);
      put(g, G.box(1.04, 0.12, 1.04), dark, x, y + s * 0.38, z, s, 1, s, 0, ry);
      put(g, G.box(1.04, 0.12, 1.04), dark, x, y - s * 0.38, z, s, 1, s, 0, ry);
    };
    crate(-0.25, 0.42, -0.1, 0.85, o.rot);
    crate(0.4, 0.33, 0.45, 0.66, o.rot + 0.5);
    crate(-0.15, 1.15, -0.05, 0.6, o.rot + 0.3);
    if (o.v > 0.4) {
      put(g, G.cyl(0.32, 0.32, 0.85, 10), mat(0x7a4f2e), 0.6, 0.43, -0.5);
      for (const y of [0.15, 0.71]) put(g, G.torus(0.33, 0.035), mat(0x3a3f48, { metalness: 0.6 }), 0.6, y, -0.5, 1, 1, 1, Math.PI / 2);
    }
  },
  rod(g, o, ticks) {
    put(g, G.dod(), mat(0xb8a060), 0, 0.3, 0, 1, 0.5, 0.95, 0, o.rot);
    put(g, G.dod(), mat(0x9c8650), 0.6, 0.2, 0.4, 0.45);
    put(g, G.cyl(0.07, 0.11, 3.3, 6), mat(0x8f98a6, { metalness: 0.7, roughness: 0.3 }), 0, 2, 0);
    put(g, G.torus(0.2, 0.04), mat(0x8f98a6, { metalness: 0.7 }), 0, 2.9, 0, 1, 1, 1, Math.PI / 2);
    const top = put(g, G.sph(8), glow(0xffe14a, 2.4), 0, 3.75, 0, 0.2);
    ticks.push((t) => { const f = Math.sin(t * 17 + o.s * 30) > 0.7 ? 4 : 1.8; top.material.emissiveIntensity = f; });
  },
  obsidian(g, o, ticks) {
    const m = mat(0x1a1418, { roughness: 0.2, metalness: 0.35 });
    const n = 4;
    for (let i = 0; i < n; i++) {
      const a = o.rot + i * 1.6, d = i ? 0.45 : 0, h = i ? 1.3 + (i % 2) * 0.6 : 2.7;
      put(g, G.cone(i ? 0.3 : 0.5, h, 5), m, Math.cos(a) * d, h / 2, Math.sin(a) * d, 1, 1, 1, Math.sin(a) * 0.3 * (d ? 1 : 0), a, -Math.cos(a) * 0.3 * (d ? 1 : 0));
    }
    const ring = put(g, G.torus(0.9, 0.08), glow(0xff3018, 2.2), 0, 0.05, 0, 1, 1, 1, Math.PI / 2);
    ticks.push((t) => { ring.material.emissiveIntensity = 1.8 + Math.sin(t * 2.4 + o.s * 9) * 0.7; });
  },
  frozenPillar(g, o, ticks) {
    const stone = mat(0x8a9ab8);
    put(g, G.box(1.2, 0.3, 1.2), stone, 0, 0.15, 0, 1, 1, 1, 0, o.rot);
    put(g, G.cyl(0.5, 0.58, 2.7, 10), stone, 0, 1.6, 0);
    put(g, G.box(1.1, 0.3, 1.1), stone, 0, 3.05, 0, 1, 1, 1, 0, o.rot);
    const ice = mat(0xcff0ff, { transparent: true, opacity: 0.8, emissive: 0x4a9fd0, emissiveIntensity: 0.4, roughness: 0.15 });
    put(g, G.oct(), ice, 0.45, 0.5, 0.2, 0.4, 0.8, 0.4, 0.3, o.rot, 0.2);
    put(g, G.oct(), ice, -0.35, 0.4, 0.4, 0.3, 0.6, 0.3, -0.3, o.rot, 0);
    put(g, G.sph(8), mat(0xf6fbff), 0, 3.22, 0, 0.5, 0.12, 0.5);
    for (let i = 0; i < 3; i++) put(g, G.cone(0.06, 0.4, 4), ice, Math.cos(o.rot + i * 2) * 0.48, 2.75, Math.sin(o.rot + i * 2) * 0.48, 1, 1, 1, Math.PI);
  },
  candy(g, o, ticks) {
    const cols = [0xff6fb0, 0x7fd8ff, 0xffe066, 0x9dff8a, 0xc89dff];
    const c1 = cols[Math.floor(o.s * 5)], c2 = cols[(Math.floor(o.s * 5) + 2) % 5];
    if (o.v < 0.34) { // ケーキ
      put(g, G.cyl(0.95, 0.95, 0.6, 18), mat(0xfff0e0), 0, 0.3, 0);
      put(g, G.cyl(0.97, 0.97, 0.1, 18), mat(c1), 0, 0.6, 0);
      put(g, G.cyl(0.65, 0.65, 0.5, 18), mat(0xfff0e0), 0, 0.9, 0);
      put(g, G.cyl(0.67, 0.67, 0.1, 18), mat(c2), 0, 1.15, 0);
      put(g, G.sph(8), mat(0xe0303a), 0, 1.35, 0, 0.18);
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; put(g, G.sph(6), mat(0xffffff), Math.cos(a) * 0.82, 0.68, Math.sin(a) * 0.82, 0.12); }
    } else if (o.v < 0.67) { // ぺろぺろキャンディ
      put(g, G.cyl(0.06, 0.06, 2.4, 6), mat(0xfff6ee), 0, 1.2, 0);
      const pop = new THREE.Group(); pop.position.y = 2.6; pop.rotation.y = o.rot; g.add(pop);
      put(pop, G.cyl(0.85, 0.85, 0.2, 18), mat(c1), 0, 0, 0, 1, 1, 1, Math.PI / 2);
      for (const z of [0.1, -0.1]) {
        put(pop, G.torus(0.55, 0.08), mat(0xffffff), 0, 0, z);
        put(pop, G.torus(0.28, 0.07), mat(c2), 0, 0, z);
      }
      put(g, G.sph(10), mat(0xfff0f6), 0, 0.15, 0, 0.7, 0.25, 0.7);
      ticks.push((t) => { pop.rotation.z = Math.sin(t * 1.2 + o.s * 6) * 0.15; });
    } else { // キャンディケイン
      const red = mat(0xe8304a), white = mat(0xffffff);
      put(g, G.cyl(0.16, 0.16, 2.2, 8), white, 0, 1.1, 0);
      for (let i = 0; i < 6; i++) put(g, G.torus(0.165, 0.05), red, 0, 0.25 + i * 0.36, 0, 1, 1, 1, Math.PI / 2 + 0.3, 0, 0);
      put(g, G.torus(0.42, 0.16, Math.PI), white, 0.42, 2.2, 0, 1, 1, 1, 0, o.rot, 0);
      put(g, G.cyl(0.16, 0.16, 0.5, 8), red, 0.84, 1.95, 0, 1);
      put(g, G.ico(), mat(c1), -0.5, 0.2, 0.4, 0.3);
      put(g, G.ico(), mat(c2), 0.45, 0.18, 0.5, 0.25);
    }
  },
  glowTree(g, o, ticks) {
    put(g, G.cyl(0.18, 0.32, 1.8, 6), mat(0x2a4a48), 0, 0.9, 0, 1, 1, 1, 0.08, 0, 0.06);
    const canopy = put(g, G.ico(1), glow(0x5fe8c8, 0.55, { transparent: true, opacity: 0.88 }), 0, 2.3, 0, 1.1, 0.9, 1.1);
    put(g, G.ico(1), glow(0x9fffe6, 0.8), 0.4, 2.7, 0.2, 0.5);
    ticks.push((t) => { canopy.material.emissiveIntensity = 0.5 + Math.sin(t * 1.2 + o.s * 6) * 0.2; });
    for (let i = 0; i < 4; i++) {
      const f = put(g, G.sph(6), glow(0xfaffa0, 3), Math.cos(i * 1.6) * 1.0, 1 + i * 0.35, Math.sin(i * 1.6) * 1.0, 0.05);
      const a0 = i * 1.6, h0 = f.position.y;
      ticks.push((t) => { const a = a0 + t * 0.6; f.position.set(Math.cos(a) * 1.05, h0 + Math.sin(t * 2 + i) * 0.2, Math.sin(a) * 1.05); });
    }
  },
  pine(g, o, ticks) {
    put(g, G.sph(10), mat(0xf4f8ff), 0, 0, 0, 1, 0.3, 1);
    put(g, G.cyl(0.14, 0.2, 0.8, 6), mat(0x4a3424), 0, 0.4, 0);
    const green = mat(0x2c5a48), snow = mat(0xf6faff);
    [[0.95, 1.2, 1.05], [0.75, 1.0, 1.75], [0.5, 0.8, 2.35]].forEach(([r, h, y]) => {
      put(g, G.cone(r, h, 7), green, 0, y, 0, 1, 1, 1, 0, o.rot);
      put(g, G.cone(r * 0.62, h * 0.45, 7), snow, 0, y + h * 0.3, 0, 1, 1, 1, 0, o.rot);
    });
    if (o.v > 0.5) put(g, G.dod(), mat(0xdde6f0), 0.7, 0.25, 0.5, 0.35);
  },
  books(g, o, ticks) {
    const cols = [0x8a2e2e, 0x2e5a8a, 0x3d7a3d, 0x8a6a2e, 0x5a2e7a, 0x2e7a7a];
    let y = 0;
    const n = 6 + Math.floor(o.v * 3);
    for (let i = 0; i < n; i++) {
      const h = 0.18 + ((i * 13) % 5) * 0.03, w = 1.3 - i * 0.05;
      put(g, G.box(w, h, w * 0.72), mat(cols[(i + Math.floor(o.s * 6)) % 6]), ((i * 7) % 3 - 1) * 0.06, y + h / 2, 0, 1, 1, 1, 0, o.rot + i * 0.35);
      put(g, G.box(w * 0.94, h * 0.7, w * 0.72 + 0.02), mat(0xf2e8d0), ((i * 7) % 3 - 1) * 0.06 + 0.04, y + h / 2, 0, 1, 1, 1, 0, o.rot + i * 0.35);
      y += h;
    }
    put(g, G.cyl(0.08, 0.08, 0.35, 8), mat(0xf6efe0), 0.1, y + 0.17, 0.05);
    const fl = put(g, G.cone(0.06, 0.18, 6), glow(0xffb84a, 3), 0.1, y + 0.45, 0.05);
    ticks.push((t) => { fl.scale.y = 1 + Math.sin(t * 13 + o.s * 20) * 0.25; });
    const page = put(g, G.box(0.5, 0.02, 0.36), glow(0xfff2c8, 1.2), -0.2, y + 0.9, 0, 1, 1, 1, 0.3, o.rot, 0);
    ticks.push(bob(page, 0.18, 1.3, o.s * 6), spin(page, 0.4));
  },
  island(g, o, ticks) {
    for (let i = 0; i < 5; i++) { const a = o.rot + i * 1.25; put(g, G.ico(1), mat(0xf6f9ff, { roughness: 1 }), Math.cos(a) * 0.6, 0.22, Math.sin(a) * 0.6, 0.42, 0.3, 0.42); }
    const isl = new THREE.Group(); isl.position.y = 1.3; g.add(isl);
    put(isl, G.cone(0.95, 1.4, 7), mat(0x8a7a66), 0, 0, 0, 1, 1, 1, Math.PI, o.rot);
    put(isl, G.cyl(0.98, 0.95, 0.22, 7), mat(0x5fae5a), 0, 0.78, 0, 1, 1, 1, 0, o.rot);
    if (o.v > 0.5) { put(isl, G.cyl(0.07, 0.1, 0.7, 5), mat(0x6b4a2e), 0.3, 1.2, 0); put(isl, G.ico(), mat(0x6fc86a), 0.3, 1.65, 0, 0.42); }
    else put(isl, G.dod(), mat(0x9a8a78), -0.2, 1.1, 0.1, 0.35);
    ticks.push(bob(isl, 0.18, 1.1, o.s * 6), (t) => { isl.rotation.y = Math.sin(t * 0.4 + o.s) * 0.15; });
  },
  marble(g, o, ticks) {
    const white = mat(0xf2ede0, { roughness: 0.5 }), gold = mat(0xe8c66a, { metalness: 0.6, roughness: 0.35 });
    put(g, G.box(1.15, 0.3, 1.15), white, 0, 0.15, 0, 1, 1, 1, 0, o.rot);
    put(g, G.cyl(0.45, 0.5, 2.7, 12), white, 0, 1.65, 0);
    put(g, G.torus(0.5, 0.05), gold, 0, 0.45, 0, 1, 1, 1, Math.PI / 2);
    put(g, G.torus(0.47, 0.05), gold, 0, 2.85, 0, 1, 1, 1, Math.PI / 2);
    put(g, G.box(1.1, 0.3, 1.1), white, 0, 3.15, 0, 1, 1, 1, 0, o.rot);
    const orb = put(g, G.sph(12), glow(o.v < 0.5 ? 0xffe39a : 0xcfe0ff, 2), 0, 3.85, 0, 0.26);
    ticks.push(bob(orb, 0.12, 1.4, o.s * 6));
  },
  grave(g, o, ticks) {
    const stone = mat(0xa4aaa2);
    put(g, G.sph(8), mat(0x56684e), 0, 0, 0, 0.95, 0.18, 0.95);
    if (o.v < 0.55) {
      const tomb = new THREE.Group(); tomb.rotation.set(0, o.rot, 0.06); tomb.scale.setScalar(1.3); g.add(tomb);
      put(tomb, G.box(0.9, 1.1, 0.25), stone, 0, 0.6, 0);
      put(tomb, G.cyl(0.45, 0.45, 0.25, 10), stone, 0, 1.15, 0, 1, 1, 1, Math.PI / 2);
      put(g, G.box(0.45, 0.5, 0.2), stone, 0.6, 0.25, 0.45, 1, 1, 1, 0.1, o.rot + 0.4, -0.15);
    } else {
      const bark = mat(0x5a4a3e);
      put(g, G.cyl(0.12, 0.26, 2.4, 5), bark, 0, 1.2, 0, 1, 1, 1, 0.05, 0, 0.08);
      for (let i = 0; i < 4; i++) { const a = o.rot + i * 1.6; put(g, G.cyl(0.03, 0.08, 1, 4), bark, Math.cos(a) * 0.35, 1.6 + i * 0.22, Math.sin(a) * 0.35, 1, 1, 1, Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9); }
      put(g, G.box(0.1, 0.8, 0.1), stone, 0.6, 0.4, 0.3); put(g, G.box(0.45, 0.1, 0.1), stone, 0.6, 0.6, 0.3);
    }
    const wisp = put(g, G.sph(8), glow(0x7dffa0, 2.4, { transparent: true, opacity: 0.85 }), 0.3, 1.7, -0.3, 0.12);
    ticks.push((t) => { wisp.position.set(Math.cos(t * 0.8 + o.s * 6) * 0.7, 1.6 + Math.sin(t * 2 + o.s) * 0.2, Math.sin(t * 0.8 + o.s * 6) * 0.7); });
  },
  shard(g, o, ticks, theme) {
    put(g, G.dod(), mat(0x2a1820), 0, 0.2, 0, 1, 0.35, 0.95, 0, o.rot);
    const cols = [0xff4f8a, 0x7fd8ff, 0xffe066, 0xb38cff, new THREE.Color(theme[0]).getHex()];
    for (let i = 0; i < 4; i++) {
      const c = cols[(i + Math.floor(o.s * 5)) % 5];
      const a = o.rot + i * 1.6, d = i ? 0.55 : 0;
      const m = put(g, G.oct(), glow(c, 1, { transparent: true, opacity: 0.9, roughness: 0.2 }), Math.cos(a) * d, i ? 1 + i * 0.35 : 1.9, Math.sin(a) * d, i ? 0.2 : 0.38, i ? 0.5 : 1.0, i ? 0.2 : 0.38);
      ticks.push(bob(m, 0.15, 1 + i * 0.3, i + o.s * 6), spin(m, (i % 2 ? -1 : 1) * (0.4 + i * 0.2)));
      if (!i) ticks.push((t) => { m.material.emissiveIntensity = Math.sin(t * 9 + o.s * 30) > 0.92 ? 3 : 1; });
    }
  },
  lantern(g, o, ticks) {
    put(g, G.cyl(0.08, 0.1, 2.8, 6), mat(0x4a3a2e), 0, 1.4, 0);
    put(g, G.box(0.9, 0.08, 0.08), mat(0x4a3a2e), 0, 2.6, 0, 1, 1, 1, 0, o.rot);
    for (const s of [-1, 1]) {
      const l = put(g, G.sph(10), glow(o.v < 0.5 ? 0xff6a4a : 0xffc04a, 1.6), Math.cos(o.rot) * 0.4 * s, 2.25, -Math.sin(o.rot) * 0.4 * s, 0.24, 0.32, 0.24);
      ticks.push((t) => { l.rotation.z = Math.sin(t * 1.5 + s) * 0.1; });
    }
    put(g, G.dod(), mat(0x6a6a72), 0, 0.2, 0, 0.7, 0.3, 0.7);
  },
};

// 障害物のメッシュを作ってシーンに置く。毎フレーム呼ぶ tick(t, dt) と、手前で隠れたときに透かす fade(i, a) を返す。
export function buildObstacles(scene, stage, list, theme, shadowTex) {
  const style = obstacleStyle(stage);
  const ticks = [];
  const groups = list.map((o) => {
    const g = new THREE.Group();
    (BUILD[style] || BUILD.runePillar)(g, o, ticks, theme);
    g.position.set(o.x, 0, o.z);
    g.rotation.y = o.rot * 0.25;
    g.scale.setScalar(o.r);
    // 足元の影
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.8), new THREE.MeshBasicMaterial({ map: shadowTex, color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false }));
    sh.rotation.x = -Math.PI / 2; sh.position.y = 0.035;
    g.add(sh);
    // マテリアルを障害物ごとに複製して、個別に透かせるようにする
    const own = new Map();
    g.traverse((m) => {
      if (!m.isMesh || m === sh) return;
      if (!own.has(m.material)) { const c = m.material.clone(); c.userData.op = c.transparent ? c.opacity : 1; own.set(m.material, c); }
      m.material = own.get(m.material);
    });
    g.userData.mats = [...own.values()];
    g.userData.a = 1;
    scene.add(g);
    return g;
  });
  return {
    groups,
    tick(t, dt) { for (const f of ticks) f(t, dt); },
    fade(i, target, dt) {
      const g = groups[i];
      const a = g.userData.a + (target - g.userData.a) * Math.min(1, dt * 10);
      if (Math.abs(a - g.userData.a) < 0.002) return;
      g.userData.a = a;
      for (const m of g.userData.mats) {
        const op = m.userData.op, see = a < 0.98;
        const tr = see || op < 1;
        if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; }
        m.opacity = op * (see ? a : 1);
        m.depthWrite = !see;
      }
    },
  };
}
