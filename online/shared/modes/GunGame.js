// Gun Game rules: pure state machine (no DOM / Three.js), server-ready like Deathmatch.js.
// Every kill promotes the killer one weapon up the ladder; dying drops you one level.
// Getting a kill with the LAST weapon wins the match. Dead players respawn (handled by the game, not here).
//   countdown -> live -> over -> (countdown, fresh ladder)

export const GG_LADDER = [
  'assault_rifle', 'smg', 'shotgun', 'burst_rifle', 'ricochet', 'sniper', 'pistol', 'machine_pistol', 'revolver', 'hand_cannon',
];
export const GG_DEFAULTS = { countdown: 3, endDelay: 7, minPlayers: 2, maxPlayers: 6, joinWindow: 0, winsToWin: 1, ladder: GG_LADDER };

export class GunGame {
  constructor(opts = {}) {
    this.cfg = { ...GG_DEFAULTS, ...opts };
    this.ladder = this.cfg.ladder;
    this.players = new Map();
    this.phase = 'waiting';
    this.match = 0;
    this.timer = 0; this.gather = null;
    this.winnerId = null;
    this.final = false;       // somebody reached winsToWin ladder wins: the series is over
    this._events = [];
  }
  get total() { return this.players.size; }
  weaponFor(id) { const p = this.players.get(id); return p ? this.ladder[p.level] : null; }

  addParticipant(id, name) {
    if (this.players.has(id)) return false;
    this.players.set(id, { id, name, level: 0, kills: 0, deaths: 0, wins: 0 });
    this._maybeGather();
    return true;
  }
  /** Waiting phase: once enough players are here, open the join window (or start at once if it is 0 s or the room is full). */
  _maybeGather() {
    if (this.phase !== 'waiting') return;
    if (this.total < this.cfg.minPlayers) { this.gather = null; this.voting = null; return; }
    if (this.voting != null) return;
    if (this.total >= this.cfg.maxPlayers || !(this.cfg.joinWindow > 0)) { this.gather = null; this._ready(); return; }
    if (this.gather === null) this.gather = this.cfg.joinWindow;
  }
  removeParticipant(id) {
    if (!this.players.delete(id)) return false;
    // the last player left: forget this match, so whoever comes next starts fresh (with a new map vote)
    if (this.total === 0) { this.phase = 'waiting'; this.round = 0; this.final = false; this.gather = null; this.voting = null; this.winnerId = null; return true; }
    if (this.phase === 'live' && this.total < 2) { this.phase = 'waiting'; this.gather = null; }       // nobody left to play against
    else if (this.phase === 'countdown' && this.total < this.cfg.minPlayers) { this.phase = 'waiting'; this.gather = null; }
    if (this.phase === 'waiting') this._maybeGather();
    return true;
  }
  _start() {
    this.match++; this.phase = 'countdown'; this.timer = this.cfg.countdown; this.winnerId = null;
    for (const p of this.players.values()) p.level = 0;
    this._events.push({ type: 'countdown', match: this.match });
  }

  /** killerId may be null / equal to victimId (suicide, falling): the victim still drops a level. */
  recordKill(killerId, victimId, meta = {}) {
    if (this.phase !== 'live') return false;
    const victim = this.players.get(victimId);
    if (!victim) return false;
    victim.deaths++;
    const lost = victim.level > 0;
    if (lost) victim.level--;
    const killer = killerId && killerId !== victimId ? this.players.get(killerId) : null;
    let won = false;
    if (killer) {
      killer.kills++;
      if (killer.level >= this.ladder.length - 1) won = true; else killer.level++;
    }
    this._events.push({
      type: 'elimination', killerId: killer ? killer.id : null, victimId, killerName: killer ? killer.name : null,
      victimName: victim.name, weapon: meta.weapon ?? null, headshot: !!meta.headshot,
      killerLevel: killer ? killer.level : null, victimLevel: victim.level, victimDropped: lost,
    });
    if (won) {
      this.phase = 'over'; this.timer = this.cfg.endDelay; this.winnerId = killer.id; killer.wins++;
      this._events.push({ type: 'matchEnd', winnerId: killer.id, winnerName: killer.name, standings: this.standings() });
      if (killer.wins >= this.cfg.winsToWin) { this.final = true; this._events.push({ type: 'seriesEnd', winnerId: killer.id, winnerName: killer.name, standings: this.standings() }); }
    }
    return true;
  }

  /** Enough players have gathered: hold the map vote first (when configured), then start. */
  _ready() { if (this.cfg.vote > 0) this.voting = this.cfg.vote; else this._start(); }

  update(dt) {
    if (this.phase === 'waiting' && this.gather !== null) { this.gather -= dt; if (this.gather <= 0) { this.gather = null; this._ready(); } }
    else if (this.phase === 'waiting' && this.voting != null) { this.voting -= dt; if (this.voting <= 0) { this.voting = null; this._events.push({ type: 'voteEnd' }); this._start(); } }
    else if (this.phase === 'countdown') {
      this.timer -= dt;
      if (this.timer <= 0) { this.phase = 'live'; this._events.push({ type: 'start', match: this.match }); }
    } else if (this.phase === 'over') {
      this.timer -= dt;
      if (this.timer <= 0) {
        if (this.final) { this.phase = 'closed'; this._events.push({ type: 'seriesOver', winnerId: this.winnerId }); }
        else if (this.total >= this.cfg.minPlayers) this._start(); else { this.phase = 'waiting'; this.gather = null; }
      }
    }
    const ev = this._events; this._events = []; return ev;
  }

  standings() {
    return [...this.players.values()]
      .map((p) => ({ id: p.id, name: p.name, level: p.level, kills: p.kills, deaths: p.deaths, wins: p.wins }))
      .sort((a, b) => b.level - a.level || b.kills - a.kills || a.deaths - b.deaths || a.name.localeCompare(b.name));
  }

  getState(myId) {
    const me = this.players.get(myId);
    const w = this.winnerId ? this.players.get(this.winnerId) : null;
    return {
      phase: this.phase, voting: this.voting == null ? 0 : Math.max(1, Math.ceil(this.voting)), match: this.match, levels: this.ladder.length, total: this.total, min: this.cfg.minPlayers, max: this.cfg.maxPlayers, gather: this.gather === null ? 0 : Math.max(1, Math.ceil(this.gather)), final: this.final, winsToWin: this.cfg.winsToWin,
      countdown: this.phase === 'countdown' ? Math.max(1, Math.ceil(this.timer)) : 0,
      nextIn: this.phase === 'over' ? Math.max(0, Math.ceil(this.timer)) : 0,
      level: me ? me.level : 0, weapon: me ? this.ladder[me.level] : null,
      nextWeapon: me && me.level < this.ladder.length - 1 ? this.ladder[me.level + 1] : null,
      standings: this.standings(), winnerId: this.winnerId, winnerName: w ? w.name : null,
    };
  }
}
