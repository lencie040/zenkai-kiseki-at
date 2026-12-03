import { boot } from './ui.js';

window.addEventListener('error', (e) => {
  const d = document.createElement('div');
  d.className = 'fatal';
  d.textContent = 'エラー: ' + (e.message || e.error);
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 6000);
});
// iOSのダブルタップ拡大を抑止
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
boot();
