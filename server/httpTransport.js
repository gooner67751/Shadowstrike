// Fallback transport for networks that block WebSockets (school / work wifi): the same game messages over plain HTTPS.
//   POST /rt/open              -> { c }            a virtual connection (looks exactly like a WebSocket connection to the game)
//   POST /rt/send?c=ID         body: [ {..}, .. ]  messages from the player
//   GET  /rt/poll?c=ID         long poll: answers with the queued server messages (an array of JSON strings), or [] after ~20 s
//   POST /rt/close?c=ID
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';

const POLL_HOLD_MS = 20000, COALESCE_MS = 30, IDLE_MS = 15000, MAX_QUEUE = 600, MAX_BODY = 64 * 1024, MAX_CONNS = 200;

class PollConnection extends EventEmitter {
  constructor(id) { super(); this.id = id; this.queue = []; this.waiter = null; this.closed = false; this.seen = Date.now(); this.readyState = 1; }
  send(text) {
    if (this.closed) return;
    this.queue.push(text);
    if (this.queue.length > MAX_QUEUE) { this.close(1013); return; }          // client stopped polling
    if (this.waiter && !this.waiter.timer) this.waiter.timer = setTimeout(() => this._flush(), COALESCE_MS);
  }
  _flush() {
    const w = this.waiter; if (!w) return; this.waiter = null; clearTimeout(w.hold); clearTimeout(w.timer);
    const out = this.queue; this.queue = [];
    w.res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); w.res.end(JSON.stringify(out));
  }
  close() {
    if (this.closed) return; this.closed = true; this.readyState = 3;
    if (this.waiter) this._flush();
    this.emit('close');
  }
}

export function createPollTransport(onConnection) {
  const conns = new Map();
  const sweep = setInterval(() => { const n = Date.now(); for (const [id, c] of conns) if (n - c.seen > IDLE_MS) { c.close(); conns.delete(id); } }, 5000);
  sweep.unref?.();
  const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
  const forget = (c) => c.once('close', () => conns.delete(c.id));

  return {
    stop() { clearInterval(sweep); for (const c of [...conns.values()]) c.close(); conns.clear(); },
    count: () => conns.size,
    /** Returns true if the request was one of ours. */
    handle(req, res, urlPath, query) {
      if (!urlPath.startsWith('/rt/')) return false;
      const op = urlPath.slice(4), c = conns.get(query.get('c') || '');
      if (op === 'open' && req.method === 'POST') {
        if (conns.size >= MAX_CONNS) { json(res, 503, { error: 'busy' }); return true; }
        const conn = new PollConnection(crypto.randomBytes(12).toString('hex')); conns.set(conn.id, conn); forget(conn);
        onConnection(conn); json(res, 200, { c: conn.id }); return true;
      }
      if (!c || c.closed) { json(res, 410, { error: 'gone' }); return true; }
      c.seen = Date.now();
      if (op === 'poll' && req.method === 'GET') {
        if (c.waiter) c._flush();                                    // a newer poll replaces an older one
        c.waiter = { res, timer: null, hold: setTimeout(() => c._flush(), POLL_HOLD_MS) };
        res.on('close', () => { if (c.waiter && c.waiter.res === res) { clearTimeout(c.waiter.hold); clearTimeout(c.waiter.timer); c.waiter = null; } });
        if (c.queue.length) c.waiter.timer = setTimeout(() => c._flush(), COALESCE_MS);
        return true;
      }
      if (op === 'send' && req.method === 'POST') {
        let body = '', dead = false;
        req.on('data', (d) => { body += d; if (body.length > MAX_BODY && !dead) { dead = true; json(res, 413, { error: 'too big' }); req.destroy(); } });
        req.on('end', () => {
          if (dead) return;
          let arr; try { arr = JSON.parse(body); } catch { return json(res, 400, { error: 'bad json' }); }
          if (!Array.isArray(arr) || arr.length > 200) return json(res, 400, { error: 'bad batch' });
          for (const m of arr) if (m && typeof m === 'object') c.emit('message', JSON.stringify(m));
          res.writeHead(204).end();
        });
        return true;
      }
      if (op === 'close' && req.method === 'POST') { c.close(); json(res, 200, { ok: true }); return true; }
      json(res, 404, { error: 'unknown' }); return true;
    },
  };
}
