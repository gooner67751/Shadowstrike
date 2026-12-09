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
- **Rooms:** a match needs 3 players. When the 3rd joins, a 15 s "STARTING IN" window opens so more can join (6 players max; the 6th starts it at once; a 7th is turned away). If only one player is left in a running match it ends and they win.
- **Spectating (online Deathmatch):** when you die you watch the player who killed you; if they die, you follow whoever killed them, and so on. (If nobody killed them, e.g. a fall, you watch someone who is alive.)
- **Deathmatch (online):** needs 3 players in the room (until then a "WAITING FOR PLAYERS" screen). Last player alive wins the round; first to 3 round wins ends the match and everyone returns to the lobby. Joining mid-round = spectate until the next round.
- **Gun Game (online):** ladder of 10 weapons (the Ricochet replaced the LMG). A kill promotes you; a death drops you one level and respawns you after 3 s; a kill with the last weapon wins the round. Like Deathmatch, the first to 3 round wins ends the match.
- **Sandbox (offline):** infinite ammo, free weapon swaps (P / O), live damage stats (Y resets, G toggles moving dummies).
- If the server can't be reached, Deathmatch and Gun Game fall back to **offline practice against stationary stand-in targets** (clearly labelled on screen). They do not move or shoot.

## Controls (rebindable in Settings, press K in the lobby)
| Key | Action |
|---|---|
| W A S D / Mouse | Move / look |
| Space, E, Ctrl or C | Jump, dash, crouch |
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
- **Pickups (online):** 2 ammo crates (+20 ammo), 8 grenade pickups (refill a thrown grenade, 30 s respawn) and 1 armor piece lie around the map. A taken crate returns after 90 s, armor after 150 s, somewhere else; everything is re-scattered each round. Armor: up to 5 pieces, lost on death; each piece gives an 8% chance (max 40%) that a hit only does half damage. Tunables: `shared/pickups.js`.

## Grappling Hook and Ricochet
- **Grappling Hook** is a *primary* choice (it replaced the LMG). Fire at anything up to 60 m away (walls, floor, players, thrown grenades) and be pulled to that point; 2.3 s cooldown. It does no damage, so a player who picks it has no gun in slot 1.
- **Ricochet** is a *secondary* gun: fully automatic (700 RPM) very slow glowing bullets (10 m/s, 24 damage, x1.5 head) that bounce off walls and the floor. A bullet never runs out of bounces: it keeps bouncing off walls, floor, outer walls and ceiling (it can never leave the arena) until its 24 s lifetime ends. Your own bullet can hit you once it has bounced. Simulated by the server online (same code offline in `shared/projectiles.js`).

## Networks that block WebSockets (school wifi)
The client tries a WebSocket first. If it can't open within 3 s, it switches to a fallback that carries the same messages over plain HTTPS requests (`server/httpTransport.js`: POST `/rt/send` batches up, a long-poll GET `/rt/poll` down). Online play then works on most school networks, a little laggier (a "COMPAT MODE" notice shows). It can't help if the whole site is blocked.

## Hitboxes
- Players have three boxes that follow the model: legs, torso with arms, and the head's bounding cube (head shots count extra). Crouching squashes them like the model.
- Ramps are exact wedges for shots, grappling hooks and grenades: the sloped top, two triangular sides and the tall back face. The invisible blockers around a ramp only stop *walking*, never bullets.
- No single hit can do more than 400 damage, and a broken (NaN/infinite) damage number is ignored.

## Utilities
Chosen at the loadout station (new profiles start with Knife + Frag Grenade). Press 3 / 4 in a match.
| Slot | Utility | What it does |
|---|---|---|
| 3 | Med Kit | Restores 60 HP over 4 s; one per life; can't be used at full health |
| 3 | Knife | 55 damage, about 2.4 m reach, blocked by walls |
| 3 | Shockwave Grenade | The vortex, reversed: after 1.6 s it shoves every player within 18 m (line of sight needed, you included) 10 m straight away from it |
| 3 | Vortex Grenade | The Shockwave's opposite: after 1.8 s it reels in every player within 18 m (line of sight needed, you included). Within 10 m you are pulled right onto it; farther away you are pulled 10 m closer, so you end up farther from it the farther away you were |
| 4 | Frag Grenade | Fuse 2.4 s, then 1200 rays burst out in all directions (9 m). Every ray that hits you adds 4.5 damage (max 320, half to yourself), so close = huge damage, far = little, and walls block rays |
| 4 | Smoke Grenade | Cloud for 9 s |
| 4 | Flash Grenade | Blinds anyone facing it, up to 3.5 s (including you) |
| 4 | Incendiary Grenade | Bursts into flames on impact (3.2 m circle, 6 s). Standing in it sets you alight: 9 damage per second, which keeps burning for 4 s after you leave the fire |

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

## Accounts and profiles
- **Accounts:** the pause menu (and the first screen) lets you create an account (username 3-16 letters/numbers/_, password 6+ characters) or log in. An account works on any device or browser: log in anywhere and your name, loadout, stats and rating follow you. Passwords are never stored: the server keeps only a salted scrypt hash. Logging in gives that browser a long random session token; logging out (or 8 newer devices) ends it. Too many wrong attempts from one address are slowed down. There is no email, so **there is no password reset**.
- **Usernames** are unique (case-insensitive) and cannot be changed in the game. The same name appears on player name tags, the kill feed, the standings, the lobby and the leaderboard.
- **Guests:** without an account you play as `Guest1234` (tied to that browser). Guests can play everything but are not rated and do not appear on the leaderboard. Creating an account from a guest profile keeps its stats and loadout.
- Profiles (name, loadout, lifetime stats, rating) are stored on the server in `data/profiles.json` (or `PROFILE_FILE`). Only the server changes stats. **Render free plan:** the disk is temporary, so accounts and profiles are lost when the service restarts or redeploys; for permanent accounts attach a persistent disk and point `PROFILE_FILE` at it.

## Look
The arena is a night sky with a moon, twinkling stars and an animated aurora borealis (`public/js/world/skyShader.js`, drawn as a dome that follows the camera). Floors, walls, towers, buildings, containers and ramps use procedural patterns (concrete slabs, panelled walls, brick, riveted plates, corrugated containers, hazard stripes), drawn on a canvas at start-up, so there are no image files (`public/js/world/Textures.js`). Glowing light strips run along the walls.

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

## Private parties

Press **P** in the lobby (or the PRIVATE PARTY button on the menu) to host a Deathmatch or Gun Game party. The server makes a 5-character code (shown on the waiting screen) and friends enter it under JOIN WITH CODE; the code decides the mode. Parties use the normal rules (3 to start, 15 s join window, 6 max), are **unrated and give no stats**, and are deleted 30 s after the last player leaves. Server limit: 30 parties at once; code lookups are rate-limited per IP. Parties live in memory, so a server restart ends them.

## Waiting room = the arena
Going into Deathmatch or Gun Game puts you straight into the map. While the room waits for players (and during the 15 s join window) you can run, jump, dash, shoot and throw grenades, but **nobody can be hurt** (bullets fly, grenades still push you, nothing counts: no damage, kills, stats or rating). When the round starts everybody is re-spawned with full health.

## Dash (replaces sprint)
Press **E** (rebindable) to dash: about 4 m at 19 m/s, 1.5 s cooldown. It goes in the direction of your movement keys (no keys = where you look). In the air a dash follows your view, so jump + dash while looking up dashes upwards. The server allows one dash per 1.2 s and gives that move the fast-move speed limit.

## Throwing grenades
Hold the fire button to charge a throw (a bar shows the power, 1.2 s to full), release to throw. Minimum power drops it about 1.5 m away, full power throws about 34 m (a quick tap is the minimum). The server measures how long you held the button, so the power can't be faked.

## Arena bounds
Players and bullets are kept inside the arena (`world.bounds`): the client clamps you, the server rejects any position outside (this closed the "grapple onto the top of the outer wall" exploit).

## Aiming accuracy and air state
Spread counts you as "in the air" only after 0.15 s without ground contact (or at once when you jump), so walking over bumps and ramps no longer flips your spread between ground and air every frame.

## Live chat
Press **Enter** anywhere (lobby, Deathmatch, Gun Game, private parties, even while waiting or dead) to open the chat box, Enter again to send, Esc to cancel, Up/Down arrows recall your last messages. Chat goes to the room you are in: everybody in the lobby, or everybody in your match / party; parties stay private. The server (`server/chat.js`) cleans each message (120 characters max, control characters removed), allows a burst of 4 then one message per 1.2 s, and drops an immediate repeat. Messages are shown as plain text only. The Sandbox is offline, so chat tells you it is not connected there. There is no profanity filter or moderation yet.

## Spectating
When you die you immediately watch the player who killed you, then whoever killed them, and so on. There is no text in the middle of the screen: only a small `< Name >` bar at the bottom. Click the arrows (when the mouse is free) or, with the mouse captured, **left click / right arrow = next**, **right click / left arrow = previous** (a locked mouse cannot click buttons). Works in Deathmatch and Gun Game (where you respawn after 3 s).

## Chat filter
`server/filter.js` stars out swear words, also disguised ones (`f.u.c.k`, `sh1t`, `fuuuck`), but leaves innocent words alone (class, assassin, Scunthorpe). Usernames are checked too. It is a word list, so it is never perfect; extend `STRONG` / `WHOLE` in that file.

## Skins, achievements and tags
Open **SKINS & TAGS** in the lobby menu. 12 skins (`shared/cosmetics.js`), the harder the unlock the cooler the skin:
Recruit (default), Sunset (10 kills), Cobalt (rating 1100), Verdant (win a match), Crimson (1300), Hunter (5 headshot kills in one match), Frost (win a Deathmatch round without taking damage, glows), Gold (1500), Voltage (win a Gun Game match, pulses), Obsidian (1800), Phantom (win a whole Deathmatch without taking ANY damage, see-through), Prism (2200, rainbow).
Rating skins use your *peak* rating, so losing points never takes a skin away. Achievements are tracked by the server only (never the client) and only for saved accounts in public matches: parties award nothing. Others see your skin on your character; you play in first person, so you only see yours in the menu.

Name tags (shown on the nameplate, in chat and in the spectate bar; at most 2): **[DEV]**, **[LEGEND]** (rating 2200+), **[ELITE]** (1800+), **[PRO]** (1500+), **[GHOST]** (won a Deathmatch without damage), **[OG]** (account created before `OG_UNTIL`, default 2027-02-01). Guests get no tags.
The developer is the account named **Developer** by default (change or extend with the `DEV_USERS` environment variable on Render, comma separated). **Register that account first**: whoever registers the name first owns it. Optionally set `OG_UNTIL` = `2027-01-15` (any date).

## Connection troubleshooting
The client tries WebSocket first, then HTTPS requests, and now **keeps trying for up to ~75 s** when the server answers with errors or not at all (the free Render plan *sleeps after 15 minutes without visitors* and takes up to a minute to wake: if the page came from a cache, that looks exactly like "online is offline"). The screen says "WAKING UP THE SERVER" meanwhile. If it still fails, the label shows why, e.g. `websocket: blocked, https: no answer`. Three situations, and what they mean:
1. **The site will not open at all**: the network's web filter blocks the `onrender.com` address. Code cannot fix this. A custom domain (cheap, then point it at Render) usually gets through filters.
2. **The site opens but online is offline**: usually the sleeping server above. Keep it awake by pinging `https://YOUR-APP.onrender.com/api/health` every 10 minutes (free: UptimeRobot, cron-job.org).
3. **Everything works.**
Requests now have time limits, the HTTPS fallback survives lost requests (join / chat messages are re-sent) and its long polls answer every 8 s so filters that cut long requests do not break it.

## Developer powers
Only the account named in `DEV_USERS` (default `Developer`) gets these, checked on the server: **invulnerable**, **unlimited ammo**, **V = fly** (Space up, Ctrl down, you still collide with walls) and **N = nuke** (kills everybody else in the room during a round, white flash and a message for all, 8 s cooldown). Nothing fancy, and it works in parties too. Keep the password safe: anyone who logs in as this account has these powers.
