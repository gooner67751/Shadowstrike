// Chat / username word filter. Catches the usual disguises (leet speak, spaces or symbols between letters, stretched letters)
// while leaving innocent words alone (class, assassin, cockpit, Scunthorpe...). It is a list, so it can never be perfect.
const LEET = { a: '[a@4]', b: '[b8]', e: '[e3]', g: '[g9]', i: '[i1!|l]', l: '[l1|]', o: '[o0]', s: '[s$5z]', t: '[t7+]', u: '[uv]', c: '[ck]', k: '[kc]' };
const SEP = '[^a-z0-9]{0,2}';
const toPattern = (w) => [...w].map((ch) => `(?:${LEET[ch] || ch})+`).join(SEP);

// Matched even inside longer words ("motherfucker").
const STRONG = ['fuck', 'shit', 'bitch', 'cunt', 'nigga', 'nigger', 'faggot', 'retard', 'whore', 'slut', 'pussy', 'asshole', 'bastard', 'dumbass', 'jackass', 'bullshit', 'wanker'];
// Matched only as whole words (they sit inside many ordinary words).
const WHOLE = ['dick', 'cock', 'piss', 'ass', 'fag', 'rape', 'rapist', 'kys', 'porn', 'sex', 'nazi', 'hoe', 'tit', 'tits', 'cum', 'anal', 'twat', 'tranny', 'chink', 'spic', 'kike', 'coon', 'dildo', 'penis', 'vagina', 'boob', 'boobs'];

const strong = new RegExp(STRONG.map(toPattern).join('|'), 'gi');
const whole = new RegExp(`(?<![a-z0-9])(?:${WHOLE.map(toPattern).join('|')})(?![a-z0-9])`, 'gi');

/** Replace bad words with asterisks. */
const ALLOW = /scunthorpe|shiitake|shitake|cocoon|spicy/gi;   // innocent words that happen to contain a filtered one
export function censor(text) {
  const t = String(text ?? ''), keep = [];
  const masked = t.replace(ALLOW, (m) => { keep.push(m); return '\u0001'.repeat(m.length); });
  const out = masked
.replace(whole, (m) => '*'.repeat(m.length)).replace(strong, (m) => '*'.repeat(m.length));
  let i = 0; return out.replace(/\u0001+/g, () => keep[i++]);
}
/** True if the text contains a filtered word. */
export function isProfane(text) { return censor(text) !== String(text ?? ''); }
