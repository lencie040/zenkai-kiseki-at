
window.addEventListener('error', (e) => {
  const d = document.createElement('div');
  d.className = 'fatal';
  d.textContent = 'エラー: ' + (e.message || e.error);
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 6000);
});
// iOSのダブルタップ拡大を抑止
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
// データ（スプレッドシート）を読み込んでから画面を作る
const ldMsg = (t) => { const m = document.getElementById('ldMsg'); if (m) m.textContent = t; };
const { loadData } = await import('./db.js');
ldMsg('キャラクターデータを読み込んでいます…');
await loadData();
ldMsg('全界の門を開いています…');
const { boot } = await import('./ui.js');
boot();
