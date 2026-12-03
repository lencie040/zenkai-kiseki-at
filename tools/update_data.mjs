#!/usr/bin/env node
// スプレッドシートを取得して、予備データ(js/data.js)と画像一覧(js/images.js)を作り直す。
// ゲーム本体は起動時にシートを直接読むので、普段はこれを実行しなくても反映されます。
// 実行が必要なのは「新しい立ち絵を追加したとき」と「予備データを最新にしたいとき」だけ。
//
//   node tools/update_data.mjs                 # シートを取得 → 画像コピー → js/data.js, js/images.js
//   node tools/update_data.mjs --offline       # data/*.csv から作り直す（取得しない）
//   node tools/update_data.mjs --img-src DIR   # 立ち絵フォルダを指定（複数可）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TABS, fetchSheets, buildData, parseCSV, nameKey } from '../js/sheet.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA_DIR = path.join(ROOT, 'data');
const IMG_DIR = path.join(ROOT, 'img');
const args = process.argv.slice(2);
const imgSrc = [];
for (let i = 0; i < args.length; i++) if (args[i] === '--img-src') imgSrc.push(args[++i]);
if (!imgSrc.length) imgSrc.push('/Volumes/レンシェーのSSD/ALL/図鑑/illust', '/Volumes/レンシェーのSSD/ALL/イラスト');

let csv;
if (args.includes('--offline')) {
  csv = Object.fromEntries(Object.keys(TABS).map((k) => [k, fs.readFileSync(path.join(DATA_DIR, k + '.csv'), 'utf8')]));
} else {
  console.log('シートを取得中…');
  csv = await fetchSheets(30000);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  for (const [k, t] of Object.entries(csv)) fs.writeFileSync(path.join(DATA_DIR, k + '.csv'), t);
}

// ---- 立ち絵：番号ファイル(0001.png)を優先、なければキャラ名ファイル(はにょ.png)
const head = parseCSV(csv.characters);
const iId = head[0].indexOf('全界番号'), iName = head[0].indexOf('キャラ名');
const ids = new Set(), byName = {};
for (const r of head.slice(1)) { const id = (r[iId] || '').trim(); if (id && !id.includes('[CC]')) { ids.add(id); byName[nameKey(r[iName])] ??= id; } }
const prio = { '.png': 0, '.jpg': 1, '.jpeg': 1, '.webp': 1, '.svg': 2 };
const found = {};
for (const byNumber of [true, false]) {
  for (const src of imgSrc) {
    if (!fs.existsSync(src)) { if (byNumber) console.log('（立ち絵フォルダが見つからないので画像コピーは省略）', src); continue; }
    for (const fn of fs.readdirSync(src).sort()) {
      const ext = path.extname(fn).toLowerCase(), base = path.basename(fn, path.extname(fn));
      if (!(ext in prio)) continue;
      const cid = byNumber ? (ids.has(base) ? base : null) : byName[nameKey(base)];
      if (!cid || (!byNumber && found[cid]?.byNumber)) continue;
      if (!found[cid] || (found[cid].byNumber === byNumber && prio[ext] < prio[found[cid].ext])) found[cid] = { file: path.join(src, fn), ext, byNumber };
    }
  }
}
fs.mkdirSync(IMG_DIR, { recursive: true });
const images = {};
for (const [cid, f] of Object.entries(found)) {
  const out = cid.replace(/[[\]]/g, '_') + f.ext;
  fs.copyFileSync(f.file, path.join(IMG_DIR, out));
  images[cid] = out;
}
// img/ に既にある画像（手で置いたもの・前回コピーしたもの）も拾う
for (const fn of fs.readdirSync(IMG_DIR)) {
  const ext = path.extname(fn).toLowerCase(), base = path.basename(fn, path.extname(fn));
  if (!(ext in prio)) continue;
  const cid = ids.has(base) ? base : [...ids].find((id) => id.replace(/[[\]]/g, '_') === base);
  if (cid && !images[cid]) images[cid] = fn;
}
const sortedImages = Object.fromEntries(Object.entries(images).sort(([a], [b]) => (a < b ? -1 : 1)));
fs.writeFileSync(path.join(ROOT, 'js', 'images.js'), '// 自動生成：tools/update_data.mjs（キャラID → img/ のファイル名）\nexport const IMAGES = ' + JSON.stringify(sortedImages, null, 0) + ';\n');

// ---- 予備データ
const d = buildData(csv, sortedImages);
const { warnings, ...out } = d;
fs.writeFileSync(path.join(ROOT, 'js', 'data.js'), '// 自動生成：tools/update_data.mjs（シートを取得できなかったときの予備データ）\nexport const DATA = ' + JSON.stringify({ ...out, warnings }) + ';\n');

const fam = Object.values(d.family).reduce((n, a) => n + a.length, 0);
console.log(`キャラ ${Object.keys(d.chars).length} ／ 使用可 ${d.playable.length} ／ 分岐元 ${Object.keys(d.family).length} ／ 分岐後 ${fam} ／ 能力値なし ${Object.values(d.chars).filter((c) => c.noStats).length} ／ 技 ${d.moves.length} ／ 画像 ${Object.keys(sortedImages).length}`);
if (warnings.length) console.log('注意:\n  ' + warnings.join('\n  '));
