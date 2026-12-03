import * as THREE from 'three';

// 石畳・金の象嵌・光と影を戦闘開始時に1枚のテクスチャに焼き込む。
export function arenaFloor(color, high) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = high ? 1536 : 768;
  const g = canvas.getContext('2d');
  const turn = Math.PI * 2;
  let seed = 703;
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const disk = (radius, fill) => {
    g.beginPath(); g.arc(0, 0, radius, 0, turn); g.fillStyle = fill; g.fill();
  };
  g.translate(canvas.width / 2, canvas.height / 2);
  g.scale(canvas.width / 1000, canvas.height / 1000);
  disk(502, color);
  disk(502, '#14274695');

  // 石の粒と大きな色むら。低解像度のノイズを重ねて滑らかな濃淡を作る。
  const grain = document.createElement('canvas');
  for (const size of [12, 50, 180, 512]) {
    grain.width = grain.height = size;
    const ctx = grain.getContext('2d');
    const pixels = ctx.createImageData(size, size);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const n = rand() * 255;
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = n;
      pixels.data[i + 3] = size === 12 ? 32 : 13;
    }
    ctx.putImageData(pixels, 0, 0);
    g.drawImage(grain, -500, -500, 1000, 1000);
  }

  // 継ぎ目を互い違いにした環状の石積み
  for (let row = 2; row < 13; row++) {
    const r = row * 40, count = Math.ceil(row / 3) * 12;
    for (let i = 0; i < count; i++) {
      const a = turn * (i + (row % 2) / 2) / count, b = a + turn / count;
      g.beginPath(); g.arc(0, 0, r, a, b); g.arc(0, 0, r + 40, b, a, true); g.closePath();
      g.fillStyle = rand() < .5 ? '#06122514' : '#dfefc808'; g.fill();
      g.lineWidth = 2; g.strokeStyle = '#cae6ff23'; g.stroke();
      g.lineWidth = 1; g.strokeStyle = '#04112485'; g.stroke();
    }
  }

  const rim = g.createRadialGradient(-100, -180, 15, 0, 0, 498);
  rim.addColorStop(0, '#e3fff124'); rim.addColorStop(.58, '#111d3000'); rim.addColorStop(1, '#071326b8');
  disk(500, rim);
  disk(118, '#0a192a75');
  const gold = g.createLinearGradient(-460, -200, 460, 200);
  for (const [t, value] of [[0,'#896347'],[.38,'#edd499'],[.7,'#937153'],[1,'#ecc987']]) gold.addColorStop(t, value);
  for (const r of [36, 79, 112, 118, 280, 285, 431, 440, 479, 491]) {
    g.beginPath(); g.arc(0, 0, r, 0, turn);
    g.strokeStyle = '#071828ab'; g.lineWidth = 4; g.stroke();
    g.strokeStyle = gold; g.lineWidth = r === 440 ? 3 : 1.4; g.stroke();
  }
  function point(y, w, h) {
    for (const side of [-1, 1]) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(w * side, y - w); g.lineTo(0, y - h);
      g.fillStyle = side < 0 ? '#d7c084' : '#927149'; g.fill();
    }
  }
  for (let i = 0; i < 96; i++) {
    g.save(); g.rotate(turn * i / 96);
    g.fillStyle = '#dcc68f'; g.fillRect(-.6, -112, 1.2, i % 4 ? 3 : 7);
    point(-444, i % 4 ? 1.8 : 6, i % 4 ? 12 : 32);
    if (i % 12 === 0) {
      point(0, 10, i % 24 ? 68 : 102);
      point(-123, 5, 51);
      point(-287, 4, 32);
    }
    g.restore();
  }
  disk(14, gold); disk(12, '#1b3349'); disk(5, '#95e5eb');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = high ? 4 : 1;
  return map;
}

// 外周の石柱の金具や、雲海に浮かぶ岩をまとめて描画する。
export function arenaRim(scene, radius, theme, high) {
  const transform = new THREE.Object3D();
  const metal = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 8),
    new THREE.MeshStandardMaterial({ color: 0xe8bd78, metalness: .24, flatShading: true }), 36);
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6, h = 2 + (i % 3) * 1.4;
    [[.12, .96, .24], [h - .38, .69, .12], [h, .82, .23]].forEach(([y, r, height], j) => {
      transform.position.set(Math.cos(a) * (radius + 3), y, Math.sin(a) * (radius + 3));
      transform.scale.set(r, height, r); transform.updateMatrix();
      metal.setMatrixAt(i * 3 + j, transform.matrix);
    });
  }
  scene.add(metal);
  const count = high ? 94 : 38;
  const peaks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(),
    new THREE.MeshStandardMaterial({ flatShading: true }), count);
  for (let i = 0; i < count; i++) {
    const a = 2.4 * i, r = radius + 8 + (i * 13 % 22);
    const tall = 3 + i % 9;
    transform.position.set(Math.cos(a) * r, -6 - i % 4, Math.sin(a) * r);
    transform.rotation.set(.15 * Math.sin(i), a, .17 * Math.cos(i));
    transform.scale.set(1 + i % 4, tall, 2 + i % 3); transform.updateMatrix();
    peaks.setMatrixAt(i, transform.matrix);
    peaks.setColorAt(i, new THREE.Color(theme[0]).lerp(new THREE.Color('#435775'), .25 + (i % 4) * .19));
  }
  scene.add(peaks);
}
