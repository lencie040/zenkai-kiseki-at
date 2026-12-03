// ゲームデータの読み込み：起動時にスプレッドシートから最新を取得する。
// 取れなかったとき（オフライン・シート編集中で壊れている等）は、前回取得分 → 同梱の data.js の順に使う。
import { fetchSheets, buildData, FORMAT } from './sheet.js';
import { IMAGES } from './images.js';

export const DATA = {};
const CACHE_KEY = 'zenkai_kiseki_at_data_cache';

export async function loadData() {
  let d = null, source = 'bundled', error = null, at = null;
  try {
    d = buildData(await fetchSheets(10000), IMAGES);
    source = 'live'; at = Date.now();
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ format: FORMAT, at, d })); } catch (e) { /* 容量不足などは無視 */ }
  } catch (e) {
    error = e.message || String(e);
    try {
      const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (c && c.format === FORMAT && c.d) { d = c.d; source = 'cache'; at = c.at; }
    } catch (e2) { /* 壊れたキャッシュは無視 */ }
  }
  if (!d) d = (await import('./data.js')).DATA;
  Object.assign(DATA, d, { source, error, at });
  if (DATA.warnings?.length) console.warn('[データ] シートの注意点:\n' + DATA.warnings.join('\n'));
  return DATA;
}
