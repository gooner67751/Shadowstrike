// Player rating, the same maths as chess (FIDE) ratings.
//   expected score   E = 1 / (1 + 10^((Rb - Ra) / 400))
//   rating change    dR = K * (S - E)        S = 1 win, 0.5 draw, 0 loss
//   K factor (FIDE)  40 while a player has fewer than 30 rated games, otherwise 20, and 10 once the rating reaches 2400.
// A match here has more than two players, so it is scored as a round robin: every pair of players is a "game"
// decided by their final placement, and a player's change is the average over their opponents.
export const START_RATING = 1000;
export const MIN_RATING = 100;
export const PROVISIONAL_GAMES = 30;

export const expected = (ra, rb) => 1 / (1 + 10 ** ((rb - ra) / 400));
export function kFactor(games, rating) { return games < PROVISIONAL_GAMES ? 40 : rating >= 2400 ? 10 : 20; }

/**
 * @param {{id:any, rating:number, games:number, place:number}[]} players  place 1 = best; equal places = draw
 * @returns {Map<any, {delta:number, rating:number}>}  rating = new rating (whole number, never below MIN_RATING)
 */
export function rateMatch(players) {
  const out = new Map();
  const n = players.length;
  for (const a of players) {
    let sum = 0;
    for (const b of players) {
      if (a === b) continue;
      const s = a.place < b.place ? 1 : a.place > b.place ? 0 : 0.5;
      sum += s - expected(a.rating, b.rating);
    }
    const raw = n > 1 ? kFactor(a.games, a.rating) * sum / (n - 1) : 0;
    const next = Math.max(MIN_RATING, Math.round(a.rating + raw));
    out.set(a.id, { delta: next - a.rating, rating: next });
  }
  return out;
}

/** Placements from a sorted standings list: players with identical numbers (ignoring id/name/alive) share a place. */
export function placesFromStandings(list) {
  const sig = (s) => JSON.stringify(Object.entries(s).filter(([k]) => !['id', 'name', 'alive'].includes(k)).map(([, v]) => v));
  const places = new Map(); let place = 0;
  list.forEach((s, i) => { if (i === 0 || sig(s) !== sig(list[i - 1])) place = i + 1; places.set(s.id, place); });
  return places;
}
