# SHADOWSTRIKE

Browser-based competitive 3D FPS. Client: Three.js (loaded from a CDN, no build step). Server: dependency-free Node.js (built-in HTTP + WebSocket).

## Run
```
cd arena-strike
npm start        # http://localhost:3000   (PORT env var overrides)
npm test         # every automated test (no network needed)
```
Open the page, click PLAY, walk around the lobby. Portals start Deathmatch, Gun Game or Sandbox. Other computers on your network join with `http://<your-ip>:3000`.

## Game modes
- **Deathmatch (online):** needs 2 players in the room (until then a "WAITING FOR PLAYERS" screen). Last player alive wins the round; first to 3 round wins ends the match and everyone returns to the lobby. Joining mid-round = spectate until the next round.
- **Gun Game (online):** ladder of all 10 weapons. A kill promotes you; a death drops you one level and respawns you after 3 s; a kill with the last weapon wins the round. Like Deathmatch, the first to 3 round wins ends the match.
- **Sandbox (offline):** infinite ammo, free weapon swaps (P / O), live damage stats (Y resets, G toggles moving dummies).
- If the server can't be reached, Deathmatch and Gun Game fall back to **offline practice against stationary stand-in targets** (clearly labelled on screen). They do not move or shoot.

## Controls (rebindable in Settings, press K in the lobby)
| Key | Action |
|---|---|
| W A S D / Mouse | Move / look |
| Space, E, Ctrl or C | Jump, sprint, crouch |
| Left click, Shift, R | Shoot, aim down sights, reload |
| 1 / 2 | Primary / secondary weapon |
| 3 / 4 | Primary utility / grenade |
| Q, mouse wheel | Quick swap, cycle |
| Tab | Standings |
| F | Interact (portals, loadout station) |
| Esc | Pause |
| F11 | Fullscreen (also a button in the pause menu and in Settings) |

## Combat
- **250 HP** per player (Sandbox dummies have 100).
- **Aim:** a shot goes where the crosshair points, plus a small random spread (55% of the base values, `SPREAD_SCALE` in `shared/combat.js`); spread grows when moving, jumping or firing and shrinks when crouching or aiming.
- **No recoil climb.** Each shot pushes you backwards instead (shotgun and sniper most, SMG least, less when aiming).
- **Hitboxes** (head and body) shrink when crouching, identically on server and client. Dead players can't be hit and shots only count in a live round.
- **Pickups (online):** 2 ammo crates (+20 ammo) and 1 armor piece lie around the map. A taken crate returns after 90 s, armor after 150 s, somewhere else; everything is re-scattered each round. Armor: up to 5 pieces, lost on death; each piece gives an 8% chance (max 40%) that a hit only does half damage. Tunables: `shared/pickups.js`.

## Utilities
Chosen at the loadout station (new profiles start with Grappling Hook + Frag Grenade). Press 3 / 4 in a match.
| Slot | Utility | What it does |
|---|---|---|
| 3 | Grappling Hook | Fire at anything up to 65 m away (walls, floor, players, thrown grenades) and be pulled to that point; 1 s cooldown |
| 3 | Med Kit | Restores 60 HP over 4 s; one per life; can't be used at full health |
| 3 | Knife | 55 damage, about 2.4 m reach, blocked by walls |
| 3 | Shockwave Grenade | Pulse that knocks players back (including you) |
| 4 | Frag Grenade | Fuse 2.4 s, then 1200 rays burst out in all directions (9 m). Every ray that hits you adds 3 damage (max 320, half to yourself), so close = huge damage, far = little, and walls block rays |
| 4 | Smoke Grenade | Cloud for 9 s |
| 4 | Flash Grenade | Blinds anyone facing it, up to 3.5 s (including you) |
| 4 | Incendiary Grenade | Bursts into flames on impact: 14 damage per second for 6 s in a 3.2 m circle |

Grenades are one per life. Online the server simulates them (`shared/projectiles.js`) and tells every client; offline modes run the same code locally.

## The arena
54 x 54 m. A 6.4 m central tower (a steep 45-degree ramp from the west, a long gentle ramp from the east), four 13.5 m corner buildings (each a single big 45-degree ramp up to a flat roof, tall side facing the middle), container stacks and crate piles. The four outer walls (14 m) each carry a tall thin slab, centred on top, one third of the wall's length and another 14 m high. Every obstacle can be stood on (`tools/test-climb.mjs`). Size is the constant `ARENA_HALF` in `public/js/world/TestArena.js`.
After changing the arena run `node tools/export-arena.mjs` (the server uses `shared/arenaWorld.json`); `npm test` fails if it is stale.

## Server and anti-cheat
- The server owns round rules, health, ammo, fire rate, pickups, grenades and wall-checked hit detection from the player's real eye height.
- Movement is computed on the client but validated (`shared/movement.js`): speed, walls (swept), flying/hovering, crouch speed. Illegal moves are snapped back. After a grapple or shockwave the server briefly allows higher speed.
- Not implemented: lag compensation.

## Rating and leaderboard
Online Deathmatch and Gun Game matches are rated with the chess (FIDE) Elo formula (`shared/rating.js`): everyone starts at 1000, expected score `1 / (1 + 10^((Rb - Ra) / 400))`, K = 40 for the first 30 rated games, then 20 (10 from 2400). A match with more than two players counts as a round robin: every pair is a game decided by final placement, and your change is the average over your opponents. The match winner is whoever reaches 3 round wins (placement follows the standings). Quitting a match that is under way counts as a loss: you are rated as last place (and get a loss), so you cannot dodge a defeat by leaving; if everyone else has left, the last player standing wins by forfeit and the match ends at once. Leaving while you are still waiting for an opponent is free. Only the match result is rated, not single rounds: winning one round but losing the match still costs rating. Offline modes are never rated.
The rating shows on the stats board (east wall of the lobby) and a global top-10 board hangs on the south wall (`GET /api/leaderboard` returns the top 50 plus your own rank). Ratings live in the profile file, so on Render's free plan they reset when the service restarts.

## Profiles
Name, loadout and lifetime stats are stored on the server (`data/profiles.json`, or `PROFILE_FILE`). Only the server changes stats. There are no passwords: each browser keeps a random token and the server stores only its hash. Clearing browser data = new profile.
**Render free plan:** the disk is temporary, so profiles reset when the service restarts or redeploys.

## Changing the website address (Render)
A `*.onrender.com` name is fixed when the service is created. Create a new Web Service from the same repo with the name you want, then delete the old one. A custom domain is the only way to pick any address.

## Layout
```
server/   index.js (HTTP + API), ws.js, GameRoom.js (authoritative room), ProfileStore.js, world.js
shared/   weapons, weaponState, combat, movement, pickups, projectiles, modes/ (Deathmatch, GunGame), arenaWorld.json
public/   index.html, css/, js/ (main.js loop; core, player, world, combat, ui, net, audio, settings, profile)
tools/    tests and arena checks (run all with npm test)
```

## Lobby
Everyone in the lobby can see each other (name tag, position, crouch). The lobby is a small social room on the server (`server/LobbyRoom.js`); it never affects a match. If the server can't be reached the lobby is just empty.
