// Client connection: a WebSocket, or - when the network blocks WebSockets (school wifi) - the same JSON messages over
// plain HTTPS requests (server/httpTransport.js). JSON messages, a join handshake with a timeout, per-type handlers.

/** The same id for every connection from this browser tab, so the server never seats it twice. */
const SID = (() => {
  const fresh = Math.random().toString(36).slice(2) + Date.now().toString(36);
  try { const s = sessionStorage.getItem('ss.sid') || fresh; sessionStorage.setItem('ss.sid', s); return s; } catch { return fresh; }
})();
let seq = 0;

/** fetch with a time limit, so a request that hangs (a filter holding it, or a sleeping server) fails instead of waiting forever. */
async function fetchT(url, opts = {}, ms = 12000) {
  const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ac ? setTimeout(() => ac.abort(), ms) : null;
  try { return await fetch(url, { ...opts, ...(ac ? { signal: ac.signal } : {}) }); } finally { clearTimeout(timer); }
}

/** HTTPS fallback: batched POSTs up, a long-poll GET down. Built to survive flaky school / work networks: every request has a time limit,
 *  failed polls are retried for ~15 s before the connection is given up, and non-input messages (join, chat...) are re-sent if a batch is lost. */
class PollTransport {
  constructor(base, onMessage, onClose) { this.base = base; this.onMessage = onMessage; this.onClose = onClose; this.c = null; this.open = false; this.out = []; this.sending = false; this.timer = null; }
  async start() {
    const r = await fetchT(`${this.base}/rt/open`, { method: 'POST', cache: 'no-store' }, 10000);
    if (!r.ok) throw new Error('open ' + r.status);
    this.c = (await r.json()).c; this.open = true; this._poll();
  }
  async _poll() {
    let fails = 0;
    while (this.open) {
      try {
        const r = await fetchT(`${this.base}/rt/poll?c=${this.c}&_=${Date.now()}`, { cache: 'no-store' }, 16000);   // (the server answers within ~8 s even when idle)
        if (r.status === 410) break;                                   // server forgot us
        if (!r.ok) throw new Error('poll ' + r.status);
        fails = 0; for (const text of await r.json()) { if (!this.open) break; this.onMessage(text); }
      } catch { if (!this.open) return; if (++fails > 9) break; await new Promise((res) => setTimeout(res, Math.min(1500, 300 * fails))); }
    }
    this._dropped();
  }
  _dropped() { if (this.open) { this.open = false; this.onClose(); } }
  send(obj) {
    this.out.push(obj);
    if (obj.t === 'join') this._flush(); else if (!this.timer) this.timer = setTimeout(() => this._flush(), 40);   // batch inputs (~25 per second)
  }
  async _flush() {
    clearTimeout(this.timer); this.timer = null;
    if (this.sending || !this.open || !this.out.length) { if (this.out.length && this.open && !this.timer) this.timer = setTimeout(() => this._flush(), 40); return; }
    const batch = this.out.splice(0, 100); this.sending = true;
    try {
      const r = await fetchT(`${this.base}/rt/send?c=${this.c}`, { method: 'POST', body: JSON.stringify(batch), cache: 'no-store' }, 10000);
      if (r.status === 410) this._dropped(); else if (!r.ok) throw new Error('send ' + r.status);
    } catch {
      const keep = batch.filter((m) => m.t !== 'in');               // a lost movement packet does not matter, a lost join or chat message does
      if (keep.length && this.open) this.out.unshift(...keep.slice(0, 20));
    }
    this.sending = false;
    if (this.out.length && !this.timer) this.timer = setTimeout(() => this._flush(), 40);
  }
  close() { const was = this.open; this.open = false; clearTimeout(this.timer); if (was && this.c) { try { fetch(`${this.base}/rt/close?c=${this.c}`, { method: 'POST', keepalive: true }); } catch { /* */ } } }
}

export class Net {
  constructor(url = Net.defaultUrl()) { this.url = url; this.ws = null; this.poll = null; this.handlers = {}; this.id = null; this.open = false; this.transport = 'websocket'; }
  static defaultUrl() { return `${Net.httpBase().replace(/^http/, 'ws')}/ws`; }
  static httpBase() { return (globalThis.SERVER_URL || `${location.protocol}//${location.host}`).replace(/\/+$/, ''); }
  static diag = { ws: '', http: '' };   // why the last attempt failed (shown to the player so a blocked network can be told from a sleeping server)
  static diagText() { const d = Net.diag; return [d.ws && `websocket: ${d.ws}`, d.http && `https: ${d.http}`].filter(Boolean).join(', ') || 'no answer'; }
  static pollOnly = false;       // set once a WebSocket has failed and the fallback worked: later connections skip straight to it

  on(type, fn) { this.handlers[type] = fn; return this; }

  _dispatch(text, st) {
    let m; try { m = JSON.parse(text); } catch { return; }
    if ((m.t === 'full' || m.t === 'noparty' || m.t === 'busy') && !st.settled) { st.fail(m.t); return; }
    if (m.t === 'welcome' && !st.settled) { st.settled = true; clearTimeout(st.timer); this.id = m.id; st.resolve(m); return; }
    this.handlers[m.t]?.(m);
  }

  /** Resolves with the server's welcome message, rejects on error / timeout. Tries a WebSocket first, then plain HTTPS. */
  connect(join, timeoutMs = 3000, httpMs = 10000) {
    join = { ...join, sid: SID, seq: Date.now() * 100 + (seq++ % 100) };
    return new Promise((resolve, reject) => {
      const st = { settled: false, timer: null, resolve, fail: null };
      st.fail = (why) => { if (!st.settled) { st.settled = true; clearTimeout(st.timer); this.close(); reject(new Error(why)); } };
      const viaHttp = () => {
        if (st.settled || this.poll) return;
        clearTimeout(st.timer); st.timer = setTimeout(() => { Net.diag.http = 'no answer'; st.fail('timeout'); }, httpMs);
        this.transport = 'http';
        this.poll = new PollTransport(Net.httpBase(), (text) => this._dispatch(text, st), () => { const was = this.open; this.open = false; if (!st.settled) st.fail('closed'); else if (was) this.handlers.close?.(); });
        const poll = this.poll;
        poll.start().then(() => { if (this.poll !== poll || (st.settled)) { poll.close(); return; } this.open = true; Net.pollOnly = true; this.poll.send({ t: 'join', ...join }); }).catch((e) => { Net.diag.http = e.name === 'AbortError' ? 'no answer' : (e.message && /^open \d+/.test(e.message) ? e.message : 'blocked or offline'); st.fail(e.message || 'error'); });
      };
      if (Net.pollOnly || typeof WebSocket === 'undefined') { viaHttp(); return; }
      // WebSocket first. If it can't open (blocked / filtered) or says nothing, fall back to HTTPS requests.
      let opened = false;
      st.timer = setTimeout(() => { Net.diag.ws = 'no answer'; try { this.ws?.close(); } catch { /* */ } this.ws = null; viaHttp(); }, timeoutMs);
      try { this.ws = new WebSocket(this.url); } catch { viaHttp(); return; }
      const ws = this.ws;
      ws.onopen = () => { opened = true; this.open = true; this.send({ t: 'join', ...join }); };
      ws.onerror = () => { if (!opened && !st.settled) { Net.diag.ws = 'blocked'; this.ws = null; viaHttp(); } };
      ws.onclose = () => { const was = this.open; this.open = false; if (!st.settled) { if (!opened) { this.ws = null; viaHttp(); } else st.fail('closed'); } else if (was && this.ws === ws) this.handlers.close?.(); };
      ws.onmessage = (e) => this._dispatch(e.data, st);
    });
  }

  /**
   * connect(), but patient: a free server that was asleep takes up to a minute to wake, and flaky networks drop the first try.
   * Keeps trying (WebSocket, then HTTPS) for ~75 s if the server answered with errors or not at all, but gives up after ~20 s when
   * every try was refused outright (the network blocks us). onStatus(attempt, secondsElapsed) lets the screen say what is going on.
   * Real answers ('full', 'noparty', 'busy') are never retried.
   */
  static quickMs = 20000; static patientMs = 75000;
  async connectRetry(join, { onStatus = () => {}, patientMs = Net.patientMs, quickMs = Net.quickMs, stillWanted = () => true } = {}) {
    const t0 = Date.now(); let attempt = 0, sawSlow = false; const keep = { ...this.handlers };
    for (;;) {
      attempt++; this.handlers = { ...keep }; this.ws = null; this.poll = null; this.open = false;
      try { return await this.connect(join, attempt === 1 ? 3000 : 4000, attempt === 1 ? 10000 : 14000); }
      catch (e) {
        if (['full', 'noparty', 'busy'].includes(e.message)) throw e;
        if (/no answer|^open 5\d\d/.test(Net.diag.http) || Net.diag.ws === 'no answer') sawSlow = true;
        const elapsed = Date.now() - t0;
        if (!stillWanted() || elapsed > (sawSlow ? patientMs : quickMs)) throw e;
        onStatus(attempt, Math.round(elapsed / 1000), sawSlow);
        await new Promise((res) => setTimeout(res, 1500));
        if (!stillWanted()) throw e;
      }
    }
  }

  send(obj) {
    if (!this.open) return;
    if (this.poll) this.poll.send(obj);
    else if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj));
  }
  close() { this.handlers = {}; this.open = false; try { this.ws?.close(); } catch { /* */ } this.poll?.close(); }
}
