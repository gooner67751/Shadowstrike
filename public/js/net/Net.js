// Thin WebSocket client: JSON messages, a join handshake with a timeout, and per-type handlers.
export class Net {
  constructor(url = Net.defaultUrl()) { this.url = url; this.ws = null; this.handlers = {}; this.id = null; this.open = false; }
  static defaultUrl() { return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`; }

  on(type, fn) { this.handlers[type] = fn; return this; }

  /** Resolves with the server's welcome message, rejects on error / timeout. */
  connect(join, timeoutMs = 2500) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (why) => { if (!settled) { settled = true; clearTimeout(timer); try { this.ws?.close(); } catch { /* */ } reject(new Error(why)); } };
      const timer = setTimeout(() => fail('timeout'), timeoutMs);
      try { this.ws = new WebSocket(this.url); } catch (e) { fail(e.message); return; }
      this.ws.onopen = () => { this.open = true; this.send({ t: 'join', ...join }); };
      this.ws.onerror = () => fail('error');
      this.ws.onclose = () => { const was = this.open; this.open = false; if (!settled) fail('closed'); else if (was) this.handlers.close?.(); };
      this.ws.onmessage = (e) => {
        let m; try { m = JSON.parse(e.data); } catch { return; }
        if (m.t === 'full' && !settled) { fail('full'); return; }
        if (m.t === 'welcome' && !settled) { settled = true; clearTimeout(timer); this.id = m.id; resolve(m); return; }
        this.handlers[m.t]?.(m);
      };
    });
  }

  send(obj) { if (this.open && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj)); }
  close() { this.handlers = {}; this.open = false; try { this.ws?.close(); } catch { /* */ } }
}
