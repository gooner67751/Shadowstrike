// Deathmatch rules: a pure state machine (no DOM, no Three.js). The client runs it locally in M4;
// from M7 the server runs the very same class and clients just render its state.
//
// Round flow:  waiting -> countdown -> live -> over -> (countdown ...)
//   * everyone spawns at a different spawn point with full health and their loadout
//   * dead players spectate until the round ends
//   * last player alive wins; if time runs out the most eliminations among the living wins (tie = draw)
//   * the first player to win `winsToWin` rounds wins the whole match: 'seriesEnd' event, then 'seriesOver' (go back to the lobby)

export const DM_DEFAULTS = { countdown: 4, roundTime: 180, endDelay: 7, minPlayers: 2, maxPlayers: 6, joinWindow: 0, winsToWin: 3 };   // joinWindow: seconds to wait for more players once minPlayers is reached

export class Deathmatch {
  constructor(opts = {}) {
    this.cfg = { ...DM_DEFAULTS, ...opts };
    this.players = new Map();
    this.phase = 'waiting';          // waiting | countdown | live | over
    this.round = 0;
    this.timer = 0;                  // counts down in countdown / over
    this.timeLeft = this.cfg.roundTime;
    this.gather = null;              // seconds left of the join window (null = not running)
    this.winnerId = null;
    this.reason = null;              // last_survivor | time | draw
    this.final = false;              // somebody reached winsToWin: no further rounds
    this._events = [];
  }

  get total() { return this.players.size; }
  get aliveCount() { let n = 0; for (const p of this.players.values()) if (p.alive) n++; return n; }

  addParticipant(id, name, extra = {}) {
    if (this.players.has(id)) return false;
    this.players.set(id, { id, name, alive: this.phase !== 'live', kills: 0, deaths: 0, roundKills: 0, roundWins: 0, ...extra });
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

  /** A player left (disconnect). They are eliminated if the round is live, then removed. */
  removeParticipant(id) {
    const p = this.players.get(id);
    if (!p) return false;
    if (this.phase === 'live' && p.alive) {
      p.alive = false;
      this._events.push({ type: 'elimination', killerId: null, victimId: id, killerName: null, victimName: p.name, weapon: null, headshot: false, left: true });
    }
    this.players.delete(id);
    // the last player left: forget this match, so whoever comes next starts fresh (with a new map vote)
    if (this.total === 0) { this.phase = 'waiting'; this.round = 0; this.final = false; this.gather = null; this.voting = null; this.winnerId = null; return true; }
    if (this.phase === 'live') this._checkEnd();
    else if (this.phase === 'countdown' && this.total < this.cfg.minPlayers) this.phase = 'waiting';
    if (this.phase === 'waiting') this._maybeGather();
    return true;
  }

  startRound() {
    this.round++;
    this.phase = 'countdown';
    this.timer = this.cfg.countdown;
    this.timeLeft = this.cfg.roundTime;
    this.winnerId = null; this.reason = null;
    for (const p of this.players.values()) { p.alive = true; p.roundKills = 0; }
    this._events.push({ type: 'roundCountdown', round: this.round });
  }

  /** @returns {boolean} true if this counted as an elimination */
  recordKill(killerId, victimId, meta = {}) {
    if (this.phase !== 'live') return false;
    const victim = this.players.get(victimId);
    if (!victim || !victim.alive) return false;
    victim.alive = false; victim.deaths++;
    const killer = killerId && killerId !== victimId ? this.players.get(killerId) : null;
    if (killer) { killer.kills++; killer.roundKills++; }
    this._events.push({
      type: 'elimination', killerId: killer ? killer.id : null, victimId,
      killerName: killer ? killer.name : null, victimName: victim.name,
      weapon: meta.weapon ?? null, headshot: !!meta.headshot,
    });
    this._checkEnd();
    return true;
  }

  /** Advance time. Returns (and clears) the events that happened. */
  /** Enough players have gathered: hold the map vote first (when configured), then start. */
  _ready() { if (this.cfg.vote > 0) this.voting = this.cfg.vote; else this.startRound(); }

  update(dt) {
    if (this.phase === 'waiting' && this.gather !== null) { this.gather -= dt; if (this.gather <= 0) { this.gather = null; this._ready(); } }
    else if (this.phase === 'waiting' && this.voting != null) { this.voting -= dt; if (this.voting <= 0) { this.voting = null; this._events.push({ type: 'voteEnd' }); this.startRound(); } }
    else if (this.phase === 'countdown') {
      this.timer -= dt;
      if (this.timer <= 0) { this.phase = 'live'; this._events.push({ type: 'roundStart', round: this.round }); }
    } else if (this.phase === 'live') {
      this.timeLeft -= dt;
      if (this.timeLeft <= 0) { this.timeLeft = 0; this._endByTime(); }
    } else if (this.phase === 'over') {
      this.timer -= dt;
      if (this.timer <= 0) {
        if (this.final) { this.phase = 'closed'; this._events.push({ type: 'seriesOver', winnerId: this.winnerId }); }
        else if (this.total >= this.cfg.minPlayers) this.startRound(); else { this.phase = 'waiting'; this.gather = null; }
      }
    }
    const ev = this._events; this._events = [];
    return ev;
  }

  _alive() { return [...this.players.values()].filter((p) => p.alive); }

  _checkEnd() {
    if (this.phase !== 'live') return;
    const alive = this._alive();
    if (alive.length <= 1) this._endRound(alive[0]?.id ?? null, alive.length === 1 ? 'last_survivor' : 'draw');
  }

  _endByTime() {
    const alive = this._alive();
    const best = Math.max(...alive.map((p) => p.roundKills));
    const top = alive.filter((p) => p.roundKills === best);
    if (top.length === 1) this._endRound(top[0].id, 'time'); else this._endRound(null, 'draw');
  }

  _endRound(winnerId, reason) {
    this.phase = 'over'; this.timer = this.cfg.endDelay;
    this.winnerId = winnerId; this.reason = reason;
    const w = winnerId ? this.players.get(winnerId) : null;
    if (w) w.roundWins++;
    this._events.push({ type: 'roundEnd', round: this.round, winnerId, winnerName: w ? w.name : null, reason, standings: this.standings() });
    if (w && w.roundWins >= this.cfg.winsToWin) {
      this.final = true;
      this._events.push({ type: 'seriesEnd', winnerId, winnerName: w.name, standings: this.standings() });
    }
  }

  standings() {
    return [...this.players.values()]
      .map((p) => ({ id: p.id, name: p.name, kills: p.kills, deaths: p.deaths, wins: p.roundWins, alive: p.alive }))
      .sort((a, b) => b.wins - a.wins || b.kills - a.kills || a.deaths - b.deaths || a.name.localeCompare(b.name));
  }

  getState() {
    const w = this.winnerId ? this.players.get(this.winnerId) : null;
    return {
      phase: this.phase, voting: this.voting == null ? 0 : Math.max(1, Math.ceil(this.voting)), round: this.round,
      countdown: this.phase === 'countdown' ? Math.max(1, Math.ceil(this.timer)) : 0,
      timeLeft: Math.max(0, Math.ceil(this.timeLeft)),
      nextIn: this.phase === 'over' ? Math.max(0, Math.ceil(this.timer)) : 0, final: this.final, winsToWin: this.cfg.winsToWin,
      alive: this.aliveCount, total: this.total, min: this.cfg.minPlayers, max: this.cfg.maxPlayers, gather: this.gather === null ? 0 : Math.max(1, Math.ceil(this.gather)), standings: this.standings(),
      winnerId: this.winnerId, winnerName: w ? w.name : null, reason: this.reason,
    };
  }
}

/** Give every participant a different spawn point (shuffled each round). More players than points reuses them. */
export function assignSpawns(ids, points, rng = Math.random) {
  const pool = [...points];
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const out = new Map();
  ids.forEach((id, i) => out.set(id, pool[i % pool.length]));
  return out;
}
