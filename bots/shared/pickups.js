// Pickups scattered around the map: ammo crates and armor pieces. Pure logic (no Three.js / DOM), used by the server.
// Both are SCARCE: only a few exist at a time, and a taken one comes back later at a different random spot.

export const MAX_HP = 250;
export const PICKUPS = {
  ammo:  { amount: 20, count: 2, respawn: 90, label: 'AMMO' },
  grenade: { count: 8, respawn: 30, label: 'GRENADE' },       // refills a grenade you have thrown
  armor: { count: 1, respawn: 150, label: 'ARMOR', max: 5, evadeEach: 0.08 },   // each piece: 8% chance a bullet only does half damage
};
export const PICKUP_RADIUS = 1.3;

/** Gun Game: grenade drops become red (random primary utility) and blue (random secondary utility). */
export const GG_PICKUPS = { ammo: PICKUPS.ammo, armor: PICKUPS.armor, red: { count: 4, respawn: 25 }, blue: { count: 4, respawn: 25 } };
export const DROP_UTILITIES = {
  red: { slot: 3, ids: ['knife', 'med_kit', 'shockwave_grenade', 'vortex_grenade', 'grappling_hook'] },
  blue: { slot: 4, ids: ['frag_grenade', 'smoke_grenade', 'flash_grenade', 'incendiary_grenade'] },
};

/** Chance (0..1) that one bullet is evaded for a player wearing `pieces` armor. */
export const evadeChance = (pieces) => Math.min(PICKUPS.armor.max, Math.max(0, pieces)) * PICKUPS.armor.evadeEach;

/** Candidate spots: open, flat ground away from walls/buildings, on a coarse grid. Deterministic. */
export function findPickupSpots(world, avoid = [], { step = 2, edge = 15, clear = 0.7 } = {}) {
  const spots = [];
  for (let z = -edge; z <= edge; z += step) for (let x = -edge; x <= edge; x += step) {
    if (world.overlaps([x, 0.05, z], clear + 0.3, 1.7)) continue;
    if (avoid.some((a) => Math.hypot(a.x - x, a.z - z) < 3)) continue;
    spots.push({ x, y: 0, z });
  }
  return spots;
}

export class Pickups {
  /** @param {{spots:{x:number,y:number,z:number}[], rng?:()=>number}} o */
  constructor({ spots, rng = Math.random, defs = PICKUPS }) {
    this.defs = defs;
    this.spots = spots; this.rng = rng; this.items = []; this.pending = []; this.nextId = 1; this.version = 0;
    this.reset(0);
  }

  /** New round: scatter the full set again. */
  reset(now) {
    this.items = []; this.pending = [];
    for (const type of Object.keys(this.defs)) for (let i = 0; i < this.defs[type].count; i++) this._place(type);
    this.version++;
  }

  _place(type) {
    const free = this.spots.filter((s) => !this.items.some((it) => it.x === s.x && it.z === s.z));
    if (!free.length) return null;
    const s = free[Math.floor(this.rng() * free.length)];
    const it = { id: this.nextId++, type, x: s.x, y: s.y, z: s.z };
    this.items.push(it); return it;
  }

  /** Bring back pickups whose timer ran out. Returns true when something changed. */
  update(now) {
    let changed = false;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      if (this.pending[i].at <= now) { const { type } = this.pending.splice(i, 1)[0]; if (this._place(type)) changed = true; }
    }
    if (changed) this.version++;
    return changed;
  }

  /** The first pickup within reach of `pos` that `canTake(item)` accepts, or null. */
  near(pos, canTake = () => true) {
    for (const it of this.items) {
      if (Math.hypot(it.x - pos[0], it.z - pos[2]) <= PICKUP_RADIUS && Math.abs(it.y - pos[1]) < 1.6 && canTake(it)) return it;
    }
    return null;
  }

  /** Remove a pickup (taken) and schedule its replacement elsewhere. */
  take(id, now) {
    const i = this.items.findIndex((it) => it.id === id);
    if (i < 0) return null;
    const [it] = this.items.splice(i, 1);
    this.pending.push({ type: it.type, at: now + this.defs[it.type].respawn });
    this.version++;
    return it;
  }

  list() { return this.items.map((it) => ({ id: it.id, type: it.type, x: it.x, y: it.y, z: it.z })); }
}
