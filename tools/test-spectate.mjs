import { Spectator } from '../public/js/net/Spectate.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const s = new Spectator(), known = ['a', 'b', 'c', 'd'];
s.start('b', 'me', known, ['a', 'b', 'c']); ok(s.target === 'b', 'you watch whoever killed you');
s.onElimination({ victimId: 'c', killerId: 'a' }, 'me', known, ['a', 'b']); ok(s.target === 'b', 'other deaths do not change the view');
s.onElimination({ victimId: 'b', killerId: 'a' }, 'me', known, ['a']); ok(s.target === 'a', 'when your killer dies you follow THEIR killer');
s.onElimination({ victimId: 'a', killerId: 'd' }, 'me', known, ['d']); ok(s.target === 'd', '...and so on down the chain');
s.start('a', 'me', known, ['a', 'b']); s.onElimination({ victimId: 'a', killerId: null }, 'me', known, ['b']); ok(s.target === 'b', 'killer died to a fall/quit: watch somebody alive');
s.start('a', 'me', known, ['a']); s.onElimination({ victimId: 'a', killerId: 'me' }, 'me', known, []); ok(s.target === 'a', 'if nobody is left alive you stay on the last one');
s.start(null, 'me', known, ['c']); ok(s.target === 'c', 'no killer (fall): watch someone alive');
s.start('b', 'me', known, ['b']); s.ensure('me', ['a', 'c'], ['c']); ok(s.target === 'c', 'if the watched player leaves, pick another');
s.reset(); ok(s.target === null, 'reset clears it');
// toggling between the players who are alive
s.target = 'a'; s.cycle(1, 'me', ['d', 'a', 'c']); ok(s.target === 'c', 'next alive player (sorted a, c, d)');
s.cycle(1, 'me', ['d', 'a', 'c']); ok(s.target === 'd', 'next again'); s.cycle(1, 'me', ['d', 'a', 'c']); ok(s.target === 'a', 'wraps around');
s.cycle(-1, 'me', ['d', 'a', 'c']); ok(s.target === 'd', 'previous wraps backwards');
s.target = 'dead1'; s.cycle(1, 'me', ['b', 'c']); ok(s.target === 'b', 'from a dead/unknown target it starts at the first alive player');
s.cycle(1, 'me', ['me']); ok(s.target === 'b', 'nobody else alive: stays put');
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
