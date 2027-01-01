// Two teams, last team standing takes the round, first team to winsToWin. With an odd number, players take turns sitting out.
import { Deathmatch } from './Deathmatch.js';

const NAMES = { red: 'RED TEAM', blue: 'BLUE TEAM' };

export class TeamDeathmatch extends Deathmatch {
  constructor(o) { super(o); this.score = { red: 0, blue: 0 }; }

  addParticipant(id, name, extra = {}) {
    if (!super.addParticipant(id, name, { team: null, sits: 0, sitting: false, ...extra })) return false;
    const p = this.players.get(id);
    if (this.phase !== 'waiting' && !p.team && !p.sitting) p.team = this._count('red') <= this._count('blue') ? 'red' : 'blue';
    return true;
  }

  removeParticipant(id) {
    const r = super.removeParticipant(id);
    if (this.total === 0) this.score = { red: 0, blue: 0 };
    return r;
  }

  _count(team) { let n = 0; for (const p of this.players.values()) if (p.team === team && !p.sitting) n++; return n; }

  /** Pick who sits out (fewest turns so far), then keep the two sides even with as few swaps as possible. */
  _makeTeams() {
    const all = [...this.players.values()];
    for (const p of all) p.sitting = false;
    if (all.length % 2 && all.length > 2) {
      const out = all.reduce((a, b) => (b.sits < a.sits ? b : a));
      out.sits++; out.sitting = true;
    }
    const playing = all.filter((p) => !p.sitting), half = playing.length / 2, size = { red: 0, blue: 0 }, rest = [];
    for (const p of playing) { if (p.team && size[p.team] < half) size[p.team]++; else rest.push(p); }
    for (const p of rest) { p.team = size.red < half && size.red <= size.blue ? 'red' : 'blue'; size[p.team]++; }
  }

  startRound() {
    super.startRound();
    this._makeTeams();
    for (const p of this.players.values()) p.alive = !p.sitting;
  }

  sameTeam(a, b) { const x = this.players.get(a), y = this.players.get(b); return !!x && !!y && a !== b && x.team === y.team; }

  _checkEnd() {
    if (this.phase !== 'live') return;
    const red = this._alive().filter((p) => p.team === 'red').length, blue = this._alive().length - red;
    if (!red || !blue) this._endRound(red ? 'red' : blue ? 'blue' : null, red || blue ? 'last_survivor' : 'draw');
  }

  _endByTime() {
    const red = this._alive().filter((p) => p.team === 'red').length, blue = this._alive().length - red;
    this._endRound(red > blue ? 'red' : blue > red ? 'blue' : null, red === blue ? 'draw' : 'time');
  }

  _endRound(team, reason) {
    this.phase = 'over'; this.timer = this.cfg.endDelay; this.winnerId = team; this.reason = reason;
    if (team) this.score[team]++;
    this._events.push({ type: 'roundEnd', round: this.round, winnerId: team, winnerName: NAMES[team] ?? null, reason, standings: this.standings() });
    if (team && this.score[team] >= this.cfg.winsToWin) {
      this.final = true;
      this._events.push({ type: 'seriesEnd', winnerId: team, winnerName: NAMES[team], standings: this.standings() });
    }
  }

  standings() {
    return [...this.players.values()]
      .map((p) => ({ id: p.id, name: p.team ? `[${p.team.toUpperCase()}] ${p.name}` : p.name, kills: p.kills, deaths: p.deaths, wins: this.score[p.team] || 0, alive: p.alive }))
      .sort((a, b) => b.wins - a.wins || b.kills - a.kills || a.deaths - b.deaths);
  }

  getState() { const s = super.getState(); s.winnerName = NAMES[this.winnerId] ?? null; return s; }
}
