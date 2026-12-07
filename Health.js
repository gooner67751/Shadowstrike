// Health for anything that can be damaged (player, training dummy, later: remote players).
export class Health {
  constructor(max = 100) {
    this.max = max;
    this.hp = max;
    this.alive = true;
    this.lastDamageAt = -Infinity;
    this.deaths = 0;
  }
  get ratio() { return this.hp / this.max; }

  /** @returns {{killed:boolean, hp:number, max:number, dealt:number}} */
  takeDamage(amount, now = 0) {
    if (!Number.isFinite(amount)) return { killed: false, hp: this.hp, max: this.max, dealt: 0 };
    amount = Math.min(amount, 400);
    if (!this.alive || amount <= 0) return { killed: false, hp: this.hp, max: this.max, dealt: 0 };
    const dealt = Math.min(this.hp, amount);
    this.hp -= dealt;
    this.lastDamageAt = now;
    if (this.hp <= 0) { this.hp = 0; this.alive = false; this.deaths++; return { killed: true, hp: 0, max: this.max, dealt }; }
    return { killed: false, hp: this.hp, max: this.max, dealt };
  }
  heal(amount) { if (this.alive) this.hp = Math.min(this.max, this.hp + amount); }
  reset() { this.hp = this.max; this.alive = true; }
}
