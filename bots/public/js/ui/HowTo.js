// "How to play" panel: opens by itself on the first visit, and from a button in the pause menu.
const SEEN = 'arena-strike.howto';
const SECTIONS = [
  ['Move', 'WASD to move, Space to jump, Shift to dash, Ctrl or C to crouch (crouching is silent).'],
  ['Fight', 'Left click to shoot, right click to aim, R to reload, number keys to switch weapons.'],
  ['Start a match', 'Click PLAY, then walk into a glowing portal.'],
  ['Deathmatch', 'One life per round. The last one standing wins the round; first to 3 rounds wins.'],
  ['Gun Game', 'Each kill gives you the next weapon. Finish the ladder to win.'],
  ['Loadout', 'Walk up to the loadout station in the lobby and press F.'],
];

export function setupHowTo(before) {
  const add = (parent, tag, text, css = '') => { const e = document.createElement(tag); e.textContent = text; e.style.cssText = css; parent.appendChild(e); return e; };
  const button = 'margin:8px;padding:10px 24px;border-radius:8px;border:2px solid #a06bff;background:transparent;color:#e6ebf5;font-weight:700;cursor:pointer';
  const open = () => {
    if (document.getElementById('howto')) return;
    const root = add(document.body, 'div', '', 'position:fixed;inset:0;z-index:1001;display:flex;align-items:center;justify-content:center;background:rgba(6,4,12,.85);color:#e6ebf5;font-family:"Segoe UI",system-ui,sans-serif');
    root.id = 'howto';
    const box = add(root, 'div', '', 'background:#140f22;border:2px solid #a06bff;border-radius:12px;padding:20px 32px;max-width:min(520px,90vw);max-height:90vh;overflow:auto;text-align:center');
    add(box, 'h2', 'HOW TO PLAY', 'margin:0 0 8px');
    for (const [title, text] of SECTIONS) { add(box, 'h3', title, 'margin:10px 0 2px;color:#a06bff;font-size:15px'); add(box, 'p', text, 'margin:0'); }
    add(box, 'button', 'GOT IT', button).addEventListener('click', (e) => { e.stopPropagation(); root.remove(); try { localStorage.setItem(SEEN, '1'); } catch { /* blocked */ } });
    root.addEventListener('click', (e) => e.stopPropagation());
  };
  const link = document.createElement('button');
  link.textContent = 'HOW TO PLAY'; link.style.cssText = button;
  link.addEventListener('click', (e) => { e.stopPropagation(); open(); });
  before?.parentNode?.insertBefore(link, before);
  try { if (!localStorage.getItem(SEEN)) open(); } catch { /* blocked */ }
}
