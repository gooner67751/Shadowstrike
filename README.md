# SHADOWSTRIKE

Browser-based competitive 3D FPS (Three.js client, Node.js server).

## Run

```
cd arena-strike
npm start          # M1: static server on http://localhost:3000
```

Open http://localhost:3000, click **PLAY**, and move around.
(From M7 on, `npm install` will be needed for Socket.IO.)

## Architecture

```
arena-strike/
├─ package.json
├─ server/
│  ├─ index.js            HTTP static server (M1). Socket.IO attached in M7.
│  ├─ (M7) net/           Connection handling, rooms, protocol
│  ├─ (M7) game/          Authoritative sim: Room, Match, Deathmatch, GunGame, Sandbox
│  └─ (M7) data/          Persistent player profiles (JSON store)
├─ shared/                (M2+) Code used by BOTH client and server
│  ├─ weapons.js          Weapon definitions (damage, rate, recoil, ...)
│  ├─ maps.js             Collider data for arenas (server raycasts against it)
│  └─ protocol.js         Message names / constants
└─ public/
   ├─ index.html          Import map (Three.js via CDN), UI shells
   ├─ css/style.css       HUD / menu styling
   └─ js/
      ├─ main.js          Bootstraps everything, owns the game loop
      ├─ core/            Renderer, Input (keyboard/mouse/pointer lock)
      ├─ player/          PlayerController (movement + camera)
      ├─ world/           Collision (AABB world + raycast), arenas, lobby
      ├─ combat/          (M2) Weapon framework, recoil, reload, hit effects
      ├─ modes/           (M4-M6) Deathmatch, GunGame, Sandbox client logic
      ├─ net/             (M7) Socket client, interpolation, prediction
      ├─ ui/              (M3+) HUD, lobby menus, scoreboard
      └─ audio/           (M8) Procedural WebAudio sound effects
```

### How systems communicate

- **Game loop (`main.js`)** ticks Input → PlayerController → CollisionWorld → Renderer.
- **Input** is polled state (keys/mouse delta) plus a few events (pointer lock change). Nothing else touches the DOM for input.
- **PlayerController** owns position/velocity/yaw/pitch and asks **CollisionWorld** to resolve movement. It has no Three.js dependency except for writing to the camera, so the same movement rules can run on the server later.
- **CollisionWorld** is pure data + math (AABBs, raycast). It has no Three.js dependency, so `shared/` can reuse it on the server for wall-checked, server-authoritative hit detection (M7).
- **Arenas** build visual meshes and register colliders from one definition, so visuals and collision cannot drift apart.
- **Multiplayer (M7)**: clients send input/aim/fire intents; the server simulates, raycasts against the same colliders, applies damage, and broadcasts state. Clients predict their own movement and interpolate remote players.
- **Modes** are plug-in classes with a common interface (`onPlayerKilled`, `onRoundEnd`, `getHudState`, ...), so new modes/weapons/maps are data + one class.

## Milestone status

| Milestone | Status |
|---|---|
| M1 3D Foundation | Done (`npm run check` verifies the arena has no flickering overlapping surfaces) |
| M2 Combat | Done (weapons, shooting, recoil, ADS, reload, switching, health, death; training dummies are temporary until M6) |
| M3 Lobby/Loadouts | Done: 3D lobby, 3 portals, character, previews, stats board, loadout screen (4 slots, saved). Utilities are selectable; Knife and Med Kit are usable (M8), the rest are not yet |
| M4 Deathmatch | Done (single-player stand-ins): round rules in `shared/modes/Deathmatch.js` (countdown, last-alive wins, timeout by eliminations, draws, spectate, auto next round), DM spawn points, timer / alive count / kill feed / Tab standings, stats + XP saved. Opponents are stationary stand-in dummies until real players arrive in M7 |
| M5 Gun Game | Done (single-player stand-ins): ladder of all 10 weapons, kill = next weapon, death = one level down + 3 s respawn, last-weapon kill wins, auto restart. Rules in `shared/modes/GunGame.js` |
| M6 Sandbox | Done: infinite ammo, free weapon swaps (P/O), live stats panel (DPS, peak DPS, TTK, accuracy, head/body damage, kills), reset (Y), dummies move on/off (G), damage numbers |
| M7 Multiplayer | **Done (all parts): online Deathmatch + online Gun Game, first to 3 wins ends the match and sends everyone to the lobby.** Built-in WebSocket server (no Socket.IO / no install). The server owns round rules, health, ammo, fire rate and wall-checked hit detection; clients send position + aim. Speed-checked movement, mid-round join = spectate, disconnect handling. **Not yet:** lag compensation |
| M8 Polish | Not started |
| M9 Final testing | Not started |

## M1 controls

| Key | Action |
|---|---|
| W A S D | Move |
| Mouse | Look |
| Space | Jump |
| E | Sprint |
| Shift | Aim down sights (hold) |
| Ctrl or C | Crouch (C is a fallback because browsers can intercept Ctrl combos) |
| Esc | Release mouse / pause |


## Multiplayer (M7 part 1)

Run `npm start`, open http://localhost:3000 in **two browser windows**, pick the Deathmatch (or Gun Game) portal in all of them. A round starts when
three players are in the room (until then everyone sees a "WAITING FOR PLAYERS x / 3" screen; with only two windows open you stay on it). Other computers on your network can join with `http://<your-ip>:3000`.
If the server can't be reached the game says so and falls back to the clearly labelled offline stand-ins.

How it works: `server/ws.js` (WebSocket protocol), `server/GameRoom.js` (authoritative room), `shared/modes/Deathmatch.js`
(round rules, same code the offline mode uses), `shared/arenaWorld.json` (arena collision for the server; regenerate with
`node tools/export-arena.mjs` after changing the arena - `npm test` fails if it is stale).
Known limits: movement is client-side with a speed check (no wall check on position yet), no lag compensation,
stand-up hitboxes only, one room.

## Saved profiles (M7 part 3)

Your name, loadout and lifetime stats (kills, deaths, wins, losses, damage, playtime, XP) are kept **on the server** in
`data/profiles.json` (override with the `PROFILE_FILE` environment variable). Only the server can change stats - it records
them from real online matches; the client can only save its name and loadout (`/api/profile`).
There are no passwords: each browser keeps a random secret token (`localStorage`), the server stores only its hash.
Clearing your browser data = a new profile. Offline stand-in play only changes the local copy.
**Hosting note:** on hosts with a temporary disk (e.g. Render's free plan) profiles reset whenever the server restarts;
attach a persistent disk and point `PROFILE_FILE` at it to keep them.

## Utilities (M8)

Choose a primary utility at the loadout station, then press **3** in a match.
- **Knife** - melee, 55 damage, ~2.4 m reach, 2 stabs kill, blocked by walls. Resolved by the server like any shot.
- **Med Kit** - restores 60 HP over 4 s, one use per life, refuses to be used at full health.
Not built yet: Grappling Hook, Shockwave Grenade and the four grenades (they can be selected but say "NOT USABLE YET").

## Exact aim & anti-cheat

- **No random spread.** A bullet goes exactly along the crosshair. The shotgun fires a fixed 9-pellet pattern (same every shot). Recoil is a fixed, learnable pattern (no dice), and the server fires from the camera's real height.
- **Movement is validated by the server** (`shared/movement.js`): speed, walls (including a swept path check), flying/hovering, and crouch speed. Illegal moves are snapped back.
- **Hitboxes** shrink when crouching on both server and client, so what you see is what can be hit. Dead players cannot be hit, and shots only count during a live round.
- Ramps now have a solid back wall, so you can't walk under them.

## Settings
Press **K** in the lobby (or Esc, then SETTINGS) for mouse sensitivity, ADS sensitivity, invert Y, FOV, volume and keybinds. Saved in your browser.

## Changing the website address (Render)
A Render service's `*.onrender.com` name is fixed when the service is created. To get a new one: create a new Web Service from the same GitHub repo with the name you want (that name becomes the URL, a random suffix is added only if it is taken), then delete the old service so the old address stops working. Your own domain (custom domain) is the only way to pick any address you like.

## 250 HP, ammo crates and armor
- Every player has **250 HP** (training dummies in the Sandbox stay at 100).
- Online matches scatter **5 ammo crates** (+20 ammo for the gun in your hands) and **3 armor pieces** at random open spots. Walk over one to take it. Taken ones come back later somewhere else (crates after 40 s, armor after 90 s) and everything is re-scattered each round.
- **Armor:** up to 5 pieces, lost when you die. Each piece gives a 8% chance that a bullet hitting you only does half damage (max 40%).
- All of it is decided by the server. Tunables live in `shared/pickups.js`.

## Recoil = push-back
The view never climbs. Each shot pushes you backwards a bit instead (shotgun and sniper hardest, SMG lightest; less when aiming down sights). Random spread is 55% of the original values (`SPREAD_SCALE` in `shared/combat.js`).

## Compact map, push-back instead of recoil climb
- The arena is now 36 x 36 m (a quarter of the previous floor area) with a central tower and four big corner buildings. Every obstacle can be stood on (ramps, 1 m steps, or jumpable height). Size is one constant: `ARENA_HALF` in `public/js/world/TestArena.js`.
- Shooting no longer lifts the crosshair. Instead each shot pushes you backwards a little (a lot for shotgun / sniper / hand cannon, less when aiming).
- Spread is 55% of the original (`SPREAD_SCALE` in `shared/combat.js`).
- Pickups on the small map: 3 ammo crates and 2 armor pieces at a time.

## Utilities
- Slot 3 (primary): Grappling Hook (fire to latch onto a surface and get pulled, up to 45 m), Med Kit, Knife, Shockwave Grenade.
- Slot 4 (secondary): Frag, Smoke, Flash, Incendiary. One grenade per life.
- Online, the server simulates grenades and the grapple permission; the client only draws them and applies knock-back. Offline modes simulate locally (`shared/projectiles.js`).
