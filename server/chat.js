// Live chat shared by the lobby and every match room: cleaning, a per-player rate limit, and the broadcast message.
import { censor } from './filter.js';
const MAX_LEN = 120;

/** Trim, drop control characters and collapse whitespace. Returns '' if nothing is left. */
export function cleanChat(text) {
  if (typeof text !== 'string') return '';
  // control characters, zero-width and direction-override characters become spaces
  return text.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_LEN);
}

/** Token bucket: a burst of 4 messages, then one every 1.2 s; the same text twice in a row within 5 s is dropped too. */
export class ChatLimiter {
  constructor(now = () => Date.now()) { this.now = now; this.tokens = 4; this.t = now(); this.last = ''; this.lastAt = 0; }
  allow(text) {
    const n = this.now(); this.tokens = Math.min(4, this.tokens + (n - this.t) / 1200); this.t = n;
    if (this.tokens < 1) return 'slow';
    if (text === this.last && n - this.lastAt < 5000) return 'dup';
    this.tokens -= 1; this.last = text; this.lastAt = n; return null;
  }
}

/** Handle a {t:'chat', text} message from `player` (an object with id, name, limiter): returns the JSON to broadcast, or an error string. */
export function handleChat(player, m) {
  const raw = cleanChat(m && m.text);
  if (!raw) return { error: null };
  const text = censor(raw);                                      // bad words become ****
  player.limiter ||= new ChatLimiter();
  const why = player.limiter.allow(text);
  if (why) return { error: why === 'slow' ? 'SLOW DOWN' : 'DO NOT REPEAT YOURSELF' };
  const msg = { t: 'chat', id: player.id, name: player.name, text, ...(player.tags && player.tags.length ? { tg: player.tags } : {}) };
  return { msg, out: JSON.stringify(msg) };
}
