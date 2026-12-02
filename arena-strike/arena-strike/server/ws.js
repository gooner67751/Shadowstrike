// Minimal dependency-free WebSocket server (RFC 6455): text frames, ping/pong, close, fragmentation.
// Enough for the game protocol; no compression/extensions. Browsers connect with the built-in WebSocket.
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PAYLOAD = 64 * 1024;

export class WsConnection extends EventEmitter {
  constructor(socket) {
    super();
    this.socket = socket; this.buf = Buffer.alloc(0); this.open = true; this.frag = null;
    socket.setNoDelay(true);
    socket.on('data', (d) => this._data(d));
    socket.on('close', () => this._closed());
    socket.on('error', () => this._closed());
  }
  _closed() { if (!this.open) return; this.open = false; this.emit('close'); }
  send(text) { if (this.open) this.socket.write(encode(0x1, Buffer.from(text))); }
  close(code = 1000) {
    if (!this.open) return;
    const b = Buffer.alloc(2); b.writeUInt16BE(code);
    this.socket.write(encode(0x8, b)); this.socket.end(); this._closed();
  }
  _data(d) {
    this.buf = Buffer.concat([this.buf, d]);
    for (;;) {
      const f = decode(this.buf);
      if (f === 'too-big') return this.close(1009);
      if (!f) return;
      this.buf = this.buf.subarray(f.used);
      if (!f.masked) return this.close(1002);
      if (f.opcode === 0x8) return this.close(1000);
      if (f.opcode === 0x9) { this.socket.write(encode(0xA, f.payload)); continue; }
      if (f.opcode === 0xA) continue;
      if (f.opcode === 0x1 || f.opcode === 0x0) {
        if (f.opcode === 0x1) this.frag = [];
        if (!this.frag) return this.close(1002);
        this.frag.push(f.payload);
        if (f.fin) { const msg = Buffer.concat(this.frag).toString('utf8'); this.frag = null; this.emit('message', msg); }
        continue;
      }
      return this.close(1003);   // binary / unknown opcodes are not used
    }
  }
}

export function encode(opcode, payload) {
  const n = payload.length;
  let head;
  if (n < 126) head = Buffer.from([0x80 | opcode, n]);
  else if (n < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | opcode; head[1] = 126; head.writeUInt16BE(n, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x80 | opcode; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
  return Buffer.concat([head, payload]);
}

/** @returns {null|'too-big'|{fin,opcode,masked,payload,used}} */
export function decode(buf) {
  if (buf.length < 2) return null;
  const fin = !!(buf[0] & 0x80), opcode = buf[0] & 0x0f, masked = !!(buf[1] & 0x80);
  let len = buf[1] & 0x7f, off = 2;
  if (len === 126) { if (buf.length < 4) return null; len = buf.readUInt16BE(2); off = 4; }
  else if (len === 127) { if (buf.length < 10) return null; const big = buf.readBigUInt64BE(2); if (big > BigInt(MAX_PAYLOAD)) return 'too-big'; len = Number(big); off = 10; }
  if (len > MAX_PAYLOAD) return 'too-big';
  const maskLen = masked ? 4 : 0;
  if (buf.length < off + maskLen + len) return null;
  const payload = Buffer.from(buf.subarray(off + maskLen, off + maskLen + len));
  if (masked) { const m = buf.subarray(off, off + 4); for (let i = 0; i < len; i++) payload[i] ^= m[i & 3]; }
  return { fin, opcode, masked, payload, used: off + maskLen + len };
}

/** Attach to an http.Server: upgrades requests for `path` and calls onConnection(conn). */
export function attachWebSocket(server, { path = '/ws', onConnection }) {
  server.on('upgrade', (req, socket) => {
    const url = new URL(req.url, 'http://x');
    const key = req.headers['sec-websocket-key'];
    if (url.pathname !== path || !key || String(req.headers.upgrade).toLowerCase() !== 'websocket') { socket.destroy(); return; }
    const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
    onConnection(new WsConnection(socket), req);
  });
}
