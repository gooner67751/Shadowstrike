// Who a dead player watches: first the person who killed them; when that person dies, whoever killed *them*, and so on.
// Pure logic (no rendering) so it can be tested: the caller says who exists / who is alive.
export class Spectator {
  constructor() { this.target = null; }
  reset() { this.target = null; }

  /** I just died (killerId may be null: fall, quit, unknown). */
  start(killerId, myId, known, alive) { this.target = this._valid(killerId, myId, known) ? killerId : this._anyAlive(alive, myId); }

  /** An elimination happened while I'm spectating. `known` / `alive` are Sets or arrays of other players' ids. */
  onElimination(e, myId, known, alive) {
    if (this.target === null || e.victimId !== this.target) return;
    const next = this._valid(e.killerId, myId, known) && e.killerId !== e.victimId ? e.killerId : null;
    this.target = next ?? this._anyAlive(alive, myId, e.victimId);
    if (this.target === null) this.target = e.victimId;          // nobody else: keep watching where they fell
  }

  /** Every frame: if the watched player left the match, pick somebody else. */
  ensure(myId, known, alive) {
    const k = new Set(known);
    if (this.target === null || !k.has(this.target)) this.target = this._anyAlive(alive, myId);
  }

  /** Switch to the next (dir = 1) or previous (dir = -1) player who is alive. */
  cycle(dir, myId, alive) {
    const list = [...alive].filter((id) => id !== myId).sort();
    if (!list.length) return;
    const i = list.indexOf(this.target);
    this.target = list[i < 0 ? (dir > 0 ? 0 : list.length - 1) : (i + dir + list.length) % list.length];
  }

  _valid(id, myId, known) { return !!id && id !== myId && new Set(known).has(id); }
  _anyAlive(alive, myId, except = null) { for (const id of alive) if (id !== myId && id !== except) return id; return null; }
}
