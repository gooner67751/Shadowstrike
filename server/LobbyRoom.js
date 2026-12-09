// The lobby is social only: everyone standing in the lobby can see everyone else (name, position, crouch, weapon).
// Nothing here affects a match, so the server just keeps positions inside the lobby bounds and broadcasts them.
import { cleanName, cleanLoadout } from './GameRoom.js';
import { handleChat } from './chat.js';

const BOUND = 23, MAX_PLAYERS = 60, SEND_EVERY = 0.1;
const num = (v, lo, hi, d = 0) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);

export class LobbyRoom {
  constructor({ store = null } = {}) { this.store = store; this.players = new Map(); this.nextId = 1; this.acc = 0; this.mode = 'lobby'; }
  get size() { return this.players.size; }

  join(conn, info = {}) {
    if (this.players.size >= MAX_PLAYERS) { conn.close?.(1013); return { id: null }; }
    const id = 'l' + this.nextId++;
    const saved = this.store && info.token ? this.store.get(this.store.keyOf(info.token)) : null;
    const cos = saved ? this.store.cosmetics(this.store.keyOf(info.token)) : { tags: [], skin: 'default' };
    const p = { id, conn, tags: cos.tags, skin: cos.skin, name: cleanName(saved ? saved.username : info.name), primary: cleanLoadout(saved ? saved.loadout : info.loadout).primary, x: 0, y: 0, z: 20, yaw: 0, cr: false };
    this.players.set(id, p);
    conn.send(JSON.stringify({ t: 'welcome', id, mode: 'lobby', players: this._list() }));
    return p;
  }

  leave(id) { this.players.delete(id); }

  message(id, m) {
    const p = this.players.get(id);
    if (!p || !m) return;
    if (m.t === 'chat') {                                       // live chat for everyone standing in the lobby
      const r = handleChat(p, m);
      if (r.error) { try { p.conn.send(JSON.stringify({ t: 'chat', sys: true, text: r.error })); } catch { /* closed */ } }
      else if (r.out) for (const q of this.players.values()) { try { q.conn.send(r.out); } catch { /* closed */ } }
      return;
    }
    if (m.t !== 'in') return;
    p.x = num(m.x, -BOUND, BOUND); p.y = num(m.y, 0, 6); p.z = num(m.z, -BOUND, BOUND, 20);
    p.yaw = num(m.yaw, -10, 10); p.cr = !!m.cr;
  }

  _list() { return [...this.players.values()].map((p) => ({ id: p.id, name: p.name, tg: p.tags.length ? p.tags : undefined, sk: p.skin !== 'default' ? p.skin : undefined, x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), yaw: +p.yaw.toFixed(3), cr: p.cr, w: p.primary, hp: 250, alive: true })); }

  tick(dt) {
    this.acc += dt; if (this.acc < SEND_EVERY) return; this.acc = 0;
    if (this.players.size < 2) { this.idle = (this.idle || 0) + SEND_EVERY; if (this.idle >= 15 && this.players.size) { this.idle = 0; for (const p of this.players.values()) { try { p.conn.send(JSON.stringify({ t: 'lobby', players: this._list() })); } catch { /* closed */ } } } return; }   // a heartbeat so idle connections are not dropped by proxies
    const msg = JSON.stringify({ t: 'lobby', players: this._list() });
    for (const p of this.players.values()) { try { p.conn.send(msg); } catch { /* closed */ } }
  }
}
