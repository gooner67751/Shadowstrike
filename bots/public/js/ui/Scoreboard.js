// End-of-match scoreboard with a Play Again button.
export function showScoreboard({ winner, rows, myId, rating, onAgain, onClose }) {
  document.getElementById('scoreboard')?.remove();
  const root = document.createElement('div');
  root.id = 'scoreboard';
  root.style.cssText = 'position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;background:rgba(6,4,12,.8);color:#e6ebf5;font-family:"Segoe UI",system-ui,sans-serif';
  const add = (parent, tag, text = '', css = '') => { const e = document.createElement(tag); e.textContent = text; e.style.cssText = css; parent.appendChild(e); return e; };
  const box = add(root, 'div', '', 'background:#140f22;border:2px solid #a06bff;border-radius:12px;padding:24px 32px;min-width:min(440px,90vw);max-height:90vh;overflow:auto;text-align:center');
  add(box, 'h2', 'MATCH OVER', 'margin:0');
  add(box, 'p', `${winner || 'Someone'} won`, 'margin:4px 0 12px;color:#a06bff');
  const table = add(box, 'table', '', 'width:100%;border-collapse:collapse');
  const line = (cells, css) => { const tr = add(table, 'tr', '', css); cells.forEach((c, i) => add(tr, 'td', String(c), `padding:4px 8px;text-align:${i ? 'right' : 'left'}`)); };
  line(['PLAYER', 'KILLS', 'DEATHS', 'DAMAGE'], 'opacity:.6;font-size:12px');
  for (const r of rows) line([r.name, r.kills, r.deaths, Math.round(r.damage || 0)], r.id === myId ? 'background:#a06bff44;font-weight:700' : '');
  add(box, 'p', rating || 'Unrated match', 'font-weight:700');
  const button = (label, fn) => add(box, 'button', label, 'margin:4px 8px;padding:10px 24px;border-radius:8px;border:2px solid #a06bff;background:transparent;color:inherit;font-weight:700;cursor:pointer')
    .addEventListener('click', (e) => { e.stopPropagation(); root.remove(); fn?.(); });
  button('PLAY AGAIN', onAgain);
  button('CLOSE', onClose);
  root.addEventListener('click', (e) => e.stopPropagation());
  document.body.appendChild(root);
}
