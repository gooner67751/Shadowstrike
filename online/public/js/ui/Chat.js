// Live chat box (lobby, deathmatch, gun game, parties). Messages come from the server; this only draws them and sends what you type.
// Enter opens the input, Enter sends, Esc closes. Lines fade out a few seconds after they arrive unless the input is open.
import { TAGS } from '../../../shared/cosmetics.js';
const MAX_LINES = 60, SHOW_MS = 9000;

export class Chat {
  /** send(text) -> true if it was sent; the Chat shows a hint when it could not be. */
  constructor({ root, log, input, send, canOpen = () => true, onOpen = () => {}, onClose = () => {} }) {
    this.root = root; this.log = log; this.input = input; this.send = send; this.canOpen = canOpen; this.onOpen = onOpen; this.onClose = onClose;
    this.isOpen = false; this.myId = null; this.sent = []; this.hist = -1;
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();                                       // typing must never reach the game's key handling
      if (e.key === 'Enter') { e.preventDefault(); this.submit(); }
      else if (e.key === 'Escape') { e.preventDefault(); this.close(); }
      else if (e.key === 'ArrowUp' && this.sent.length) { e.preventDefault(); this.hist = Math.min(this.sent.length - 1, this.hist + 1); input.value = this.sent[this.sent.length - 1 - this.hist]; }
      else if (e.key === 'ArrowDown') { e.preventDefault(); this.hist = Math.max(-1, this.hist - 1); input.value = this.hist < 0 ? '' : this.sent[this.sent.length - 1 - this.hist]; }
    });
    input.addEventListener('keyup', (e) => e.stopPropagation());
    input.addEventListener('keypress', (e) => e.stopPropagation());
    // Enter opens the chat from anywhere (in a match, in the lobby, on the pause screen), unless a menu is open
    document.addEventListener('keydown', (e) => {
      if (e.code !== 'Enter' || e.repeat || this.isOpen) return;
      const a = document.activeElement;
      if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT')) return;   // (a focused button, like PLAY after you click it, must not block this)
      if (a && a.tagName === 'BUTTON') a.blur();
      if (document.querySelector('#auth.open, #party.open, #settings.open') || !this.canOpen()) return;
      e.preventDefault(); e.stopPropagation(); this.open();
    }, true);
  }

  open() {
    if (this.isOpen) return; this.isOpen = true; this.hist = -1;
    this.root.classList.add('open'); this.input.value = ''; this.onOpen();
    this._show(true); try { this.input.focus(); } catch { /* ignore */ }
  }
  close() {
    if (!this.isOpen) return; this.isOpen = false; this.root.classList.remove('open'); this.input.blur(); this.input.value = ''; this.onClose();
    this._show(false);
  }
  submit() {
    const text = this.input.value.trim(); this.close();
    if (!text) return;
    this.sent.push(text); if (this.sent.length > 20) this.sent.shift();
    if (!this.send(text)) this.system('NOT CONNECTED. CHAT NEEDS AN ONLINE GAME OR THE LOBBY (SANDBOX IS OFFLINE).');
  }

  /** A message from the server: { id, name, text } or { sys:true, text }. */
  receive(m) {
    if (!m || typeof m.text !== 'string') return;
    if (m.sys) this.system(m.text); else this._line(String(m.name || '?'), m.text, m.id === this.myId, m.tg);
  }
  system(text) { this._line(null, text, false); }

  /** "X CHAT" and connection notices: only the newest one stays in the log. */
  notice(text) { for (const old of [...this.log.children]) if (old.dataset?.notice) old.remove(); this._line(null, text, false); const row = this.log.lastChild; if (row?.dataset) row.dataset.notice = '1'; }

  _line(name, text, me, tags) {
    try {                                                         // a chat problem must never break the game
    const row = document.createElement('div'); row.className = 'chat-line' + (name === null ? ' sys' : '') + (me ? ' me' : '');
    if (Array.isArray(tags)) for (const tg of tags) if (TAGS[tg]) { const s = document.createElement('i'); s.textContent = `[${tg}]`; s.style.color = TAGS[tg].color; s.style.fontStyle = 'normal'; s.style.fontWeight = '800'; s.style.marginRight = '4px'; row.appendChild(s); }
    if (name !== null) { const n = document.createElement('b'); n.textContent = name + ': '; row.appendChild(n); }
    const t = document.createElement('span'); t.textContent = text; row.appendChild(t);   // textContent only: nobody can inject HTML
    this.log.appendChild(row); while (this.log.children.length > MAX_LINES) this.log.firstChild.remove();
    row.dataset.t = String(Date.now()); this.log.scrollTop = this.log.scrollHeight;
    this._show(true); clearTimeout(this._hide); this._hide = setTimeout(() => this._show(false), SHOW_MS);
    } catch { /* ignore */ }
  }
  _show(on) { this.root.classList.toggle('show', on || this.isOpen); }
}
