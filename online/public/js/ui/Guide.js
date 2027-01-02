// "How to Play" panel: shown on the first visit, reopened from the menu. The on-screen instructions it replaces are hidden.
const SECTIONS = [
  ['The goal', 'Walk into a glowing portal. Deathmatch: be the last one standing, first to 3 rounds wins. Team Battle: red against blue, first team to 3 rounds. Gun Game: every kill heals you and gives you a new weapon, finish them all to win. Sandbox: practice.'],
  ['Online', 'Vote for a map before each match. Everyone is protected for the first 5 seconds of a round. Gun Game: red and blue boxes give you a gadget (keys 3 and 4).'],
  ['Move', 'W A S D move · Mouse look · Space jump · E dash · Ctrl or C crouch (also silences your steps)'],
  ['Fight', 'Left click shoot · Shift aim · R reload · 1 2 weapons · 3 4 gadgets · Q or wheel swap · Tab standings'],
  ['Menus', 'F loadout (at the lobby station) · K settings (lobby) · Esc pause · P private party (online)'],
  ['Sandbox', 'P O change weapon · B refill · T reset dummies · H hurt yourself · Y reset stats · G moving dummies'],
];
const KEY = 'arena-strike.howto.v1';

export function setupGuide() {
  if (!document.head || !document.body) return;
  const style = document.createElement('style');
  style.textContent = '#lobby-help, #dev, .sbx-keys, #debug, #overlay .controls { display: none !important; }'
    // every menu button: the same purple-and-black look, stacked in the middle
    + '#overlay .panel button:not(#play), #skins-close { background: #140f22 !important; color: #e6ebf5 !important; border: 2px solid #a06bff !important; border-radius: 8px; padding: 10px 24px; font: 700 14px "Segoe UI", system-ui, sans-serif; letter-spacing: .08em; cursor: pointer; }'
    + '#overlay .panel button:not(#play) { width: min(280px, 100%); margin: 8px auto !important; }'
    + '#overlay .panel button:not(#play):hover, #skins-close:hover { background: #a06bff33 !important; }'
    + '#overlay .panel #play, #fullscreen, #howto-open { display: block; margin-left: auto; margin-right: auto; }';
  document.head.appendChild(style);
  const make = (parent, tag, text, css) => { const e = document.createElement(tag); e.textContent = text; e.style.cssText = css; parent.appendChild(e); return e; };
  const button = 'margin:6px;padding:10px 24px;border-radius:8px;border:2px solid #a06bff;background:transparent;color:#e6ebf5;font-weight:700;cursor:pointer';
  const show = () => {
    const root = make(document.body, 'div', '', 'position:fixed;inset:0;z-index:1100;display:flex;align-items:center;justify-content:center;background:rgba(6,4,12,.88);color:#e6ebf5;font-family:"Segoe UI",system-ui,sans-serif');
    const box = make(root, 'div', '', 'background:#140f22;border:2px solid #a06bff;border-radius:12px;padding:20px 28px;width:min(560px,92vw);max-height:90vh;overflow:auto;text-align:center');
    make(box, 'h2', 'HOW TO PLAY', 'margin:0 0 8px');
    for (const [title, text] of SECTIONS) { make(box, 'h4', title.toUpperCase(), 'margin:12px 0 2px;color:#a06bff;letter-spacing:2px'); make(box, 'div', text, 'line-height:1.6'); }
    make(box, 'button', 'GOT IT', button).addEventListener('click', (e) => { e.stopPropagation(); root.remove(); try { localStorage.setItem(KEY, '1'); } catch { /* blocked */ } });
    root.addEventListener('click', (e) => e.stopPropagation());
  };
  const play = document.getElementById('play');
  if (play?.parentNode?.insertBefore) {
    const open = make(play.parentNode, 'button', 'HOW TO PLAY', '');
    open.id = 'howto-open';
    const before = document.getElementById('fullscreen');
    if (before) play.parentNode.insertBefore(open, before);
    open.addEventListener('click', (e) => { e.stopPropagation(); show(); });
  }
  let seen = false; try { seen = !!localStorage.getItem(KEY); } catch { /* blocked */ }
  if (!seen) show();
}
