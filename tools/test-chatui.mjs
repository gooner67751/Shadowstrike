// Chat box UI with a tiny fake DOM: Enter opens, typing never reaches the game, Enter sends, incoming lines are plain text.
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const el = (tag = 'div') => { const l = {}; const e = { tag, children: [], value: '', className: '', dataset: {}, scrollTop: 0, scrollHeight: 0, textContent: '', _l: l,
  classList: { s: new Set(), add(c) { this.s.add(c); }, remove(c) { this.s.delete(c); }, toggle(c, on) { on ? this.s.add(c) : this.s.delete(c); }, contains(c) { return this.s.has(c); } },
  addEventListener(t, f) { (l[t] ||= []).push(f); }, appendChild(c) { this.children.push(c); }, focus() { doc.activeElement = this; }, blur() { if (doc.activeElement === this) doc.activeElement = null; }, remove() {} };
  Object.defineProperty(e, 'firstChild', { get() { return { remove: () => e.children.shift() }; } }); return e; };
const docL = {}; const doc = { activeElement: null, createElement: (t) => el(t), addEventListener: (t, f) => (docL[t] ||= []).push(f), querySelector: () => null };
globalThis.document = doc;
const { Chat } = await import('../public/js/ui/Chat.js');
const root = el(), log = el(), input = el('input'); let sent = [], opened = 0, closed = 0, can = true;
const chat = new Chat({ root, log, input, send: (t) => { sent.push(t); return true; }, canOpen: () => can, onOpen: () => opened++, onClose: () => closed++ });
const key = (code, key = code) => { let stopped = false, prevented = false; const e = { code, key, repeat: false, target: doc.activeElement, preventDefault() { prevented = true; }, stopPropagation() { stopped = true; }, stopImmediatePropagation() { stopped = true; } }; for (const f of docL.keydown || []) f(e); return { stopped, prevented }; };
const typed = (k) => { let stopped = false; const e = { key: k, code: k, preventDefault() {}, stopPropagation() { stopped = true; } }; for (const f of input._l.keydown || []) f(e); return stopped; };
ok(!chat.isOpen, 'starts closed');
doc.activeElement = { tagName: 'BUTTON', blur() { doc.activeElement = null; } };   // e.g. the PLAY button you just clicked
key('Enter'); ok(chat.isOpen, 'Enter opens the chat even when a button (PLAY) has focus'); typed('Escape');
const r = key('Enter'); ok(chat.isOpen && opened === 2 && r.prevented && doc.activeElement === input && root.classList.contains('open'), 'Enter opens the chat and focuses the input');
ok(typed('w') && typed('Space'), 'keys typed in the box never reach the game (stopPropagation)');
input.value = 'hello team'; typed('Enter'); ok(!chat.isOpen && closed === 2 && sent[0] === 'hello team', 'Enter sends and closes');
key('Enter'); typed('Escape'); ok(!chat.isOpen && sent.length === 1, 'Esc cancels without sending');
key('Enter'); input.value = '   '; typed('Enter'); ok(sent.length === 1, 'blank messages are not sent');
can = false; key('Enter'); ok(!chat.isOpen, 'does not open while a menu says it cannot');
can = true; chat.receive({ t: 'chat', id: 'x', name: 'Bob', text: '<b>hi</b>' });
const row = log.children.at(-1); ok(row.children[0].textContent === 'Bob: ' && row.children[1].textContent === '<b>hi</b>', 'incoming messages are shown as plain text with the name');
chat.myId = 'me'; chat.receive({ id: 'me', name: 'Me', text: 'mine' }); ok(log.children.at(-1).className.includes('me'), 'your own lines are highlighted');
chat.receive({ sys: true, text: 'SLOW DOWN' }); ok(log.children.at(-1).className.includes('sys'), 'server notices are shown as system lines');
for (let i = 0; i < 100; i++) chat.receive({ id: 'x', name: 'B', text: 'm' + i }); ok(log.children.length <= 60, 'the log is capped at 60 lines');
const c2 = new Chat({ root: el(), log: el(), input: el('input'), send: () => false }); c2.input.value = 'x'; c2.isOpen = true; c2.submit(); ok(c2.log.children.at(-1).className.includes('sys') && /NOT CONNECTED/.test(c2.log.children.at(-1).children[0].textContent), 'offline: tells you chat is not connected');
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
