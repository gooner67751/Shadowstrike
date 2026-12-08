// Client connection: a WebSocket, or - when the network blocks WebSockets (school wifi) - the same JSON messages over
// plain HTTPS requests (server/httpTransport.js). JSON messages, a join handshake with a timeout, per-type handlers.

/** HTTPS fallback: batched POSTs up, a long-poll GET down. */
class PollTransport {
  constructor(base, onMessage, onClose) { this.base = base; this.onMessage = onMessage; this.onClose = onClose; this.c = null; this.open = false; this.out = []; this.sending = false; this.timer = null; }
  async start() {
    const r = await fetch(`${this.base}/rt/open`, { method: 'POST' });
    if (!r.ok) throw new Error('open ' + r.status);
    this.c = (await r.json()).c; this.open = true; this._poll();
  }
  async _poll() {
    let fails = 0;
    while (this.open) {
      try {
        const r = await fetch(`${this.base}/rt/poll?c=${this.c}`, { cache: 'no-store' });
        if (r.status === 410) break;                                   // server forgot us
        if (!r.ok) throw new Error('poll ' + r.status);
        fails = 0; for (const text of await r.json()) { if (!this.open) break; this.onMessage(text); }
      } catch { if (!this.open) return; if (++fails > 3) break; await new Promise((res) => setTimeout(res, 400 * fails)); }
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
    try { const r = await fetch(`${this.base}/rt/send?c=${this.c}`, { method: 'POST', body: JSON.stringify(batch) }); if (r.status === 410) this._dropped(); }
    catch { /* a lost batch is like a lost packet; the poll loop notices a dead connection */ }
    this.sending = false;
    if (this.out.length && !this.timer) this.timer = setTimeout(() => this._flush(), 40);
  }
  close() { const was = this.open; this.open = false; clearTimeout(this.timer); if (was && this.c) { try { fetch(`${this.base}/rt/close?c=${this.c}`, { method: 'POST', keepalive: true }); } catch { /* */ } } }
}

export class Net {
  constructor(url = Net.defaultUrl()) { this.url = url; this.ws = null; this.poll = null; this.handlers = {}; this.id = null; this.open = false; this.transport = 'websocket'; }
  static defaultUrl() { return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`; }
  static httpBase() { return `${location.protocol}//${location.host}`; }
  static pollOnly = false;       // set once a WebSocket has failed and the fallback worked: later connections skip straight to it

  on(type, fn) { this.handlers[type] = fn; return this; }

  _dispatch(text, st) {
    let m; try { m = JSON.parse(text); } catch { return; }
    if ((m.t === 'full' || m.t === 'noparty' || m.t === 'busy') && !st.settled) { st.fail(m.t); return; }
    if (m.t === 'welcome' && !st.settled) { st.settled = true; clearTimeout(st.timer); this.id = m.id; st.resolve(m); return; }
    this.handlers[m.t]?.(m);
  }

  /** Resolves with the server's welcome message, rejects on error / timeout. Tries a WebSocket first, then plain HTTPS. */
  connect(join, timeoutMs = 3000) {
    return new Promise((resolve, reject) => {
      const st = { settled: false, timer: null, resolve, fail: null };
      st.fail = (why) => { if (!st.settled) { st.settled = true; clearTimeout(st.timer); this.close(); reject(new Error(why)); } };
      const viaHttp = () => {
        if (st.settled || this.poll) return;
        clearTimeout(st.timer); st.timer = setTimeout(() => st.fail('timeout'), 9000);
        this.transport = 'http';
        this.poll = new PollTransport(Net.httpBase(), (text) => this._dispatch(text, st), () => { const was = this.open; this.open = false; if (!st.settled) st.fail('closed'); else if (was) this.handlers.close?.(); });
        this.poll.start().then(() => { this.open = true; Net.pollOnly = true; this.poll.send({ t: 'join', ...join }); }).catch((e) => st.fail(e.message || 'error'));
      };
      if (Net.pollOnly || typeof WebSocket === 'undefined') { viaHttp(); return; }
      // WebSocket first. If it can't open (blocked / filtered) or says nothing, fall back to HTTPS requests.
      let opened = false;
      st.timer = setTimeout(() => { try { this.ws?.close(); } catch { /* */ } this.ws = null; viaHttp(); }, timeoutMs);
      try { this.ws = new WebSocket(this.url); } catch { viaHttp(); return; }
      const ws = this.ws;
      ws.onopen = () => { opened = true; this.open = true; this.send({ t: 'join', ...join }); };
      ws.onerror = () => { if (!opened && !st.settled) { this.ws = null; viaHttp(); } };
      ws.onclose = () => { const was = this.open; this.open = false; if (!st.settled) { if (!opened) { this.ws = null; viaHttp(); } else st.fail('closed'); } else if (was && this.ws === ws) this.handlers.close?.(); };
      ws.onmessage = (e) => this._dispatch(e.data, st);
    });
  }

  send(obj) {
    if (!this.open) return;
    if (this.poll) this.poll.send(obj);
    else if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj));
  }
  close() { this.handlers = {}; this.open = false; try { this.ws?.close(); } catch { /* */ } this.poll?.close(); }
}
