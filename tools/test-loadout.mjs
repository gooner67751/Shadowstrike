// Unit tests for the loadout screen logic and profile validation (no DOM needed).
import { LoadoutUI, weaponStatRows, SLOT_KEYS } from '../public/js/ui/LoadoutUI.js';
import { WEAPON_LIST, UTILITIES, validForSlot } from '../shared/weapons.js';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };

// ---- every weapon has sane stat rows
for (const w of WEAPON_LIST) {
  const rows = weaponStatRows(w);
  ok(rows.length === 7 && rows.every(([l, f, t]) => l && f >= 0 && f <= 1 && Number.isFinite(f) && t && !/NaN|undefined/.test(t)), `${w.name}: stat rows valid`);
}
ok(weaponStatRows(WEAPON_LIST.find((w) => w.id === 'shotgun'))[6][2] === '1 shot', 'shotgun shows a 1-shot kill');

// ---- utilities catalog
ok(UTILITIES.length === 8 && UTILITIES.filter((u) => u.implemented).map((u) => u.id).sort().join() === 'knife,med_kit', '8 utilities; only Knife and Med Kit are flagged usable');
ok(validForSlot('utility1', 'knife') && !validForSlot('utility2', 'knife') && validForSlot('utility2', 'frag_grenade'), 'utility slot rules');
ok(validForSlot('primary', 'sniper') && !validForSlot('primary', 'pistol') && !validForSlot('secondary', 'nope'), 'weapon slot rules');

// ---- UI logic with fake elements
const fakeEl = () => ({ innerHTML: '', textContent: '', _l: {}, addEventListener(t, f) { (this._l[t] ||= []).push(f); } });
const els = { slots: fakeEl(), options: fakeEl(), note: fakeEl() };
const profile = { loadout: { primary: 'assault_rifle', secondary: 'pistol', utility1: null, utility2: null } };
let changes = 0;
const ui = new LoadoutUI(els, profile, () => changes++);
ok(SLOT_KEYS.length === 4 && (els.slots.innerHTML.match(/data-slotkey/g) || []).length === 4, 'four equipment slots are shown');
ok(els.options.innerHTML.includes('data-id="assault_rifle"') && !els.options.innerHTML.includes('data-id="pistol"'), 'primary slot lists primaries only');
ok(ui.select('primary', 'sniper') && profile.loadout.primary === 'sniper' && changes === 1, 'selecting a primary updates the loadout and notifies');
ok(!ui.select('primary', 'pistol') && profile.loadout.primary === 'sniper' && changes === 1, 'a secondary cannot go in the primary slot');
ok(!ui.select('primary', null) && !ui.select('secondary', ''), 'weapon slots cannot be emptied');
ok(ui.select('utility1', 'med_kit') && ui.select('utility2', 'smoke_grenade') && profile.loadout.utility1 === 'med_kit', 'utilities can be chosen');
ok(!ui.select('utility1', 'frag_grenade'), 'wrong utility slot rejected');
ok(ui.select('utility1', null) && profile.loadout.utility1 === null, 'utility slot can be cleared');
ui.selectSlot('secondary');
ok(els.options.innerHTML.includes('data-id="revolver"') && els.options.innerHTML.includes('class="opt sel" data-id="pistol"'), 'switching slot lists its options and marks the current one');
ui.selectSlot('utility2');
ok(els.options.innerHTML.includes('NOT USABLE YET') && /not built yet/.test(els.note.textContent), 'utility screen says they are not usable yet');
ui.selectSlot('bogus'); ok(ui.selected === 'utility2', 'bad slot key ignored');

// ---- profile persistence + sanitising
const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
const { loadProfile, saveProfile, levelFromXp } = await import('../public/js/profile/Profile.js');
const p1 = loadProfile();
ok(p1.loadout.primary === 'assault_rifle' && p1.loadout.secondary === 'pistol' && /^Player\d{4}$/.test(p1.username), 'fresh profile gets defaults');
p1.loadout.primary = 'sniper'; p1.loadout.utility2 = 'flash_grenade'; p1.username = 'Shade'; saveProfile(p1);
const p2 = loadProfile();
ok(p2.loadout.primary === 'sniper' && p2.loadout.utility2 === 'flash_grenade' && p2.username === 'Shade', 'loadout + username persist across loads');
store['arena-strike.profile.v1'] = JSON.stringify({ username: '   ', loadout: { primary: 'pistol', secondary: 'xx', utility1: 'frag_grenade', utility2: 5 }, stats: { kills: 7 } });
const p3 = loadProfile();
ok(p3.loadout.primary === 'assault_rifle' && p3.loadout.secondary === 'pistol' && p3.loadout.utility1 === null && p3.loadout.utility2 === null, 'corrupt/wrong-slot saved loadout is sanitised');
ok(p3.stats.kills === 7 && p3.stats.deaths === 0, 'saved stats kept, missing ones defaulted');
store['arena-strike.profile.v1'] = '{not json';
ok(loadProfile().loadout.primary === 'assault_rifle', 'unparseable save falls back to defaults');
ok(levelFromXp(0).level === 1 && levelFromXp(100).level === 2 && levelFromXp(400).level === 3, 'level curve');

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
