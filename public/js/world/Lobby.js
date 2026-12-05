import * as THREE from 'three';
import { CollisionWorld } from './Collision.js';
import { buildWeaponModel } from '../combat/WeaponModel.js';
import { getWeapon } from '../../../shared/weapons.js';
import { levelFromXp } from '../profile/Profile.js';

// The lobby hub: three mode portals on the north wall, a loadout station (west) with rotating weapon
// previews, a stats board (east) and a mannequin showing your character, username and primary weapon.
// Same rule as the arena: boxes only touch, never overlap (no z-fighting). `npm run check` verifies it.

export const PORTALS = [
  { id: 'deathmatch', name: 'DEATHMATCH', tagline: 'Fight other players. Last survivor wins.', color: 0xff5a4a, x: -12 },
  { id: 'gungame', name: 'GUN GAME', tagline: 'Get kills, upgrade your weapon, reach the final weapon first.', color: 0xffc83d, x: 0 },
  { id: 'sandbox', name: 'SANDBOX', tagline: 'Practice with weapons and test your damage.', color: 0xa06bff, x: 12 },
];
const hex = (c) => '#' + c.toString(16).padStart(6, '0');

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function setTexture(mesh, tex) { mesh.material.map?.dispose?.(); mesh.material.map = tex; mesh.material.needsUpdate = true; }

export function buildLobby(scene, { loadout, username, stats, rating = 1000, games = 0 }) {
  const world = new CollisionWorld();
  const group = new THREE.Group();
  scene.add(group);
  scene.background = new THREE.Color(0x08060f);
  scene.fog = new THREE.Fog(0x08060f, 24, 75);

  scene.add(new THREE.HemisphereLight(0x8f7fd6, 0x0e0a18, 0.55));
  const key = new THREE.DirectionalLight(0xcfc2ff, 0.7);
  key.position.set(10, 30, 25); scene.add(key);

  // ---- helpers --------------------------------------------------------------------------
  const mats = new Map();
  const std = (color, extra = {}) => {
    const k = color + JSON.stringify(extra);
    if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.3, ...extra }));
    return mats.get(k);
  };
  const glowMat = (color) => new THREE.MeshBasicMaterial({ color });
  function box(cx, by, cz, w, h, d, color = 0x17122a, solid = true) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), std(color));
    m.position.set(cx, by + h / 2, cz); group.add(m);
    if (solid) world.addBoxCentered(cx, by, cz, w, h, d);
    return m;
  }
  function glow(cx, cy, cz, w, h, d, color) {   // visual only
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), glowMat(color));
    m.position.set(cx, cy, cz); group.add(m); return m;
  }

  // ---- shell: floor, walls ---------------------------------------------------------------
  world.addBoxCentered(0, -1, 0, 52, 1, 52);   // floor collider (top at y = 0)
  const floorTex = canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = '#0b0914'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(160,107,255,0.35)'; g.lineWidth = 3; g.strokeRect(0, 0, w, h);
    g.strokeStyle = 'rgba(160,107,255,0.10)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
  });
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(12, 12);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(48, 48), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.35, metalness: 0.5 }));
  floor.rotation.x = -Math.PI / 2; group.add(floor);

  const WALL = 0x141024, H = 12;
  box(0, 0, -24.5, 50, H, 1, WALL);
  box(0, 0, 24.5, 50, H, 1, WALL);
  box(-24.5, 0, 0, 1, H, 48, WALL);
  box(24.5, 0, 0, 1, H, 48, WALL);
  for (const [x, z] of [[-22.8, -22.8], [22.8, -22.8], [-22.8, 22.8], [22.8, 22.8]]) glow(x, H / 2, z, 0.5, H, 0.5, 0xa06bff);
  // wall-base light strips (0.02 off the wall face so they never z-fight)
  glow(0, 0.15, -23.93, 48, 0.1, 0.06, 0xa06bff); glow(0, 0.15, 23.93, 48, 0.1, 0.06, 0xa06bff);
  glow(-23.93, 0.15, 0, 0.06, 0.1, 47.8, 0xa06bff); glow(23.93, 0.15, 0, 0.06, 0.1, 47.8, 0xa06bff);

  // ---- portals ------------------------------------------------------------------------------
  const portalFx = [];
  const portals = PORTALS.map((p) => {
    const z = -22.8;
    box(p.x - 3.2, 0, z, 1.2, 7, 1.2, 0x222a40);                 // pillars
    box(p.x + 3.2, 0, z, 1.2, 7, 1.2, 0x222a40);
    box(p.x, 7, z, 7.6, 0.8, 1.2, 0x222a40);                      // lintel sits ON the pillars (touching)
    glow(p.x - 2.57, 3.5, z + 0.0, 0.06, 7, 1.0, p.color);         // inner edge strips
    glow(p.x + 2.57, 3.5, z + 0.0, 0.06, 7, 1.0, p.color);
    const tex = canvasTexture(256, 512, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h);
      const c = hex(p.color);
      gr.addColorStop(0, c + '00'); gr.addColorStop(0.5, c + 'aa'); gr.addColorStop(1, c + '00');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 3;
      for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(0, i * 85 + 20); g.bezierCurveTo(w * 0.3, i * 85, w * 0.7, i * 85 + 40, w, i * 85 + 20); g.stroke(); }
    });
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(5.1, 7), new THREE.MeshBasicMaterial({
      map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    plane.position.set(p.x, 3.5, z); group.add(plane);
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.6, 3.1, 48), new THREE.MeshBasicMaterial({
      color: p.color, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(p.x, 0.03, -19.5); group.add(ring);
    const light = new THREE.PointLight(p.color, 14, 16, 1.6); light.position.set(p.x, 3.5, -20); scene.add(light);
    // Title + tagline on the wall above the portal
    const label = new THREE.Mesh(new THREE.PlaneGeometry(10.4, 2.6), new THREE.MeshBasicMaterial({
      map: canvasTexture(1024, 256, (g, w, h) => {
        g.textAlign = 'center';
        g.fillStyle = hex(p.color); g.font = '800 104px "Segoe UI", system-ui, sans-serif'; g.fillText(p.name, w / 2, 112);
        g.fillStyle = '#c4cbdb'; g.font = '500 34px "Segoe UI", system-ui, sans-serif'; g.fillText(p.tagline, w / 2, 190);
      }), transparent: true,
    }));
    label.position.set(p.x, 9.6, -23.93); group.add(label);
    portalFx.push({ tex, ring });
    return { ...p, z: -19.5, r: 3.2 };
  });

  // ---- loadout station (west) -------------------------------------------------------------------
  box(-19, 0, 2, 3.4, 0.9, 3.4, 0x1d2438);
  glow(-19, 0.92, 2, 3.0, 0.04, 3.0, 0xa06bff);
  const stationRing = new THREE.Mesh(new THREE.RingGeometry(3.4, 3.7, 48), new THREE.MeshBasicMaterial({ color: 0xa06bff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  stationRing.rotation.x = -Math.PI / 2; stationRing.position.set(-19, 0.03, 2); group.add(stationRing);
  const stationLight = new THREE.PointLight(0xa06bff, 10, 12, 1.6); stationLight.position.set(-19, 3, 2); scene.add(stationLight);
  const previews = new THREE.Group(); previews.position.set(-19, 1.7, 2); group.add(previews);
  const screenL = new THREE.Mesh(new THREE.PlaneGeometry(9, 4.5), new THREE.MeshBasicMaterial({ transparent: true }));
  screenL.rotation.y = Math.PI / 2; screenL.position.set(-23.93, 4, 2); group.add(screenL);

  // ---- stats board (east) --------------------------------------------------------------------
  const screenR = new THREE.Mesh(new THREE.PlaneGeometry(9, 6), new THREE.MeshBasicMaterial({ transparent: true }));
  screenR.rotation.y = -Math.PI / 2; screenR.position.set(23.93, 4.2, 0); group.add(screenR);

  // ---- leaderboard (south wall, behind the spawn point) -------------------------------------------------
  const screenB = new THREE.Mesh(new THREE.PlaneGeometry(14, 9), new THREE.MeshBasicMaterial({ transparent: true }));
  screenB.rotation.y = Math.PI; screenB.position.set(0, 5, 23.93); group.add(screenB);

  // ---- mannequin (your character) -----------------------------------------------------------
  const plinthY = 0.25;
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.2, plinthY, 36), std(0x1d2438));
  plinth.position.set(0, plinthY / 2, -6); group.add(plinth);
  world.addBoxCentered(0, 0, -6, 1.8, plinthY, 1.8);
  world.addBoxCentered(0, plinthY, -6, 0.8, 1.7, 0.8);       // the character itself is solid
  const man = new THREE.Group(); man.position.set(0, plinthY, -6); man.rotation.y = Math.PI; group.add(man);   // faces +z (toward spawn)
  const body = new THREE.Group(); man.add(body);
  const part = (geo, color, x, y, z, rx = 0) => { const m = new THREE.Mesh(geo, std(color)); m.position.set(x, y, z); m.rotation.x = rx; body.add(m); return m; };
  part(new THREE.BoxGeometry(0.17, 0.85, 0.2), 0x2a3248, -0.11, 0.425, 0);
  part(new THREE.BoxGeometry(0.17, 0.85, 0.2), 0x2a3248, 0.11, 0.425, 0);
  part(new THREE.BoxGeometry(0.46, 0.62, 0.26), 0x39425c, 0, 1.16, 0);
  part(new THREE.BoxGeometry(0.4, 0.08, 0.28), 0xa06bff, 0, 0.88, 0);
  const head = part(new THREE.SphereGeometry(0.13, 20, 14), 0xd2b49b, 0, 1.6, 0);
  part(new THREE.BoxGeometry(0.2, 0.06, 0.1), 0xa06bff, 0, 1.62, -0.1);         // visor
  part(new THREE.BoxGeometry(0.12, 0.5, 0.12), 0x39425c, 0.29, 1.2, -0.17, -1.2);  // right arm (holding the weapon)
  part(new THREE.BoxGeometry(0.12, 0.5, 0.12), 0x39425c, -0.2, 1.2, -0.27, -1.35); // left arm
  const hand = new THREE.Group(); hand.position.set(0.22, 1.2, -0.42); hand.scale.setScalar(0.85); body.add(hand);
  let handWeapon = null;
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false }));
  tag.scale.set(2.6, 0.5, 1); tag.position.set(0, 2.45, -6); group.add(tag);

  // ---- content that depends on the player's profile ------------------------------------------------
  const state = { loadout, username, stats, rating, games, board: null };
  const prettyTime = (s) => (s >= 3600 ? Math.floor(s / 3600) + 'h ' : '') + Math.floor((s % 3600) / 60) + 'm';

  function refreshTag() {
    const { level } = levelFromXp(state.stats.xp || 0);
    setTexture(tag, canvasTexture(512, 100, (g, w, h) => {
      g.fillStyle = 'rgba(10,7,18,0.7)'; g.fillRect(0, 10, w, 80);
      g.fillStyle = '#a06bff'; g.fillRect(0, 10, 6, 80);
      g.fillStyle = '#e6ebf5'; g.font = '700 44px "Segoe UI", system-ui, sans-serif'; g.textAlign = 'left';
      g.fillText(state.username, 22, 62);
      g.fillStyle = '#8892a6'; g.font = '600 28px "Segoe UI", system-ui, sans-serif'; g.textAlign = 'right';
      g.fillText('LV ' + level, w - 18, 60);
    }));
    tag.material.map && (tag.material.needsUpdate = true);
  }
  function refreshStats() {
    const s = state.stats, lv = levelFromXp(s.xp || 0);
    const rows = [
      ['RATING', state.rating + (state.games < 30 ? '  (provisional)' : '')], ['LEVEL', lv.level + `   (${Math.floor(lv.into)}/${lv.needed} XP)`], ['KILLS', s.kills], ['DEATHS', s.deaths],
      ['K/D', s.deaths ? (s.kills / s.deaths).toFixed(2) : s.kills.toFixed(2)], ['WINS', s.wins], ['LOSSES', s.losses],
      ['TOTAL DAMAGE', Math.round(s.damage)], ['PLAYTIME', prettyTime(s.playtime)],
    ];
    // 9 rows now: tighter spacing
    setTexture(screenR, canvasTexture(1024, 683, (g, w, h) => {
      g.fillStyle = 'rgba(10,7,18,0.85)'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#a06bff'; g.fillRect(0, 0, w, 8);
      g.textAlign = 'left'; g.fillStyle = '#e6ebf5'; g.font = '800 54px "Segoe UI", system-ui, sans-serif'; g.fillText('PLAYER STATS', 40, 90);
      g.fillStyle = '#8892a6'; g.font = '600 30px "Segoe UI", system-ui, sans-serif'; g.fillText(state.username, 40, 132);
      rows.forEach(([k, v], i) => {
        const y = 190 + i * 52;
        g.fillStyle = '#8892a6'; g.font = '600 32px "Segoe UI", system-ui, sans-serif'; g.textAlign = 'left'; g.fillText(k, 40, y);
        g.fillStyle = '#e6ebf5'; g.font = '700 36px "Segoe UI", system-ui, sans-serif'; g.textAlign = 'right'; g.fillText(String(v), w - 40, y);
      });
    }));
  }
  function refreshLoadout() {
    const pri = getWeapon(state.loadout.primary), sec = getWeapon(state.loadout.secondary);
    while (previews.children.length) previews.remove(previews.children[0]);
    [[pri, -1.0], [sec, 1.0]].forEach(([def, z]) => {
      const holder = new THREE.Group(); holder.position.z = z;
      const m = buildWeaponModel(def); m.scale.setScalar(def.slot === 1 ? 1.5 : 2.0); holder.add(m);
      previews.add(holder);
    });
    if (handWeapon) hand.remove(handWeapon);
    handWeapon = buildWeaponModel(pri); hand.add(handWeapon);
    setTexture(screenL, canvasTexture(1024, 512, (g, w, h) => {
      g.fillStyle = 'rgba(10,7,18,0.85)'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#a06bff'; g.fillRect(0, 0, w, 8);
      g.textAlign = 'left'; g.fillStyle = '#e6ebf5'; g.font = '800 58px "Segoe UI", system-ui, sans-serif'; g.fillText('LOADOUT STATION', 40, 100);
      const line = (label, text, y) => {
        g.fillStyle = '#8892a6'; g.font = '600 30px "Segoe UI", system-ui, sans-serif'; g.fillText(label, 40, y);
        g.fillStyle = '#e6ebf5'; g.font = '700 44px "Segoe UI", system-ui, sans-serif'; g.fillText(text, 40, y + 48);
      };
      line('PRIMARY', pri.name, 180); line('SECONDARY', sec.name, 290);
      g.fillStyle = '#8892a6'; g.font = '600 28px "Segoe UI", system-ui, sans-serif';
      g.fillText('UTILITY 1: ' + (state.loadout.utility1 || 'empty') + '    UTILITY 2: ' + (state.loadout.utility2 || 'empty'), 40, 440);
    }));
  }
  function refreshBoard() {
    const b = state.board;
    setTexture(screenB, canvasTexture(1024, 658, (g, w, h) => {
      g.fillStyle = 'rgba(10,7,18,0.88)'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#a06bff'; g.fillRect(0, 0, w, 8);
      g.textAlign = 'left'; g.fillStyle = '#e6ebf5'; g.font = '800 50px "Segoe UI", system-ui, sans-serif'; g.fillText('GLOBAL LEADERBOARD', 36, 76);
      g.fillStyle = '#8892a6'; g.font = '600 24px "Segoe UI", system-ui, sans-serif';
      g.fillText('Elo rating (chess/FIDE formula), updated after every online match', 36, 110);
      const cols = [36, 110, 640, 820]; g.font = '700 22px "Segoe UI", system-ui, sans-serif';
      ['#', 'PLAYER', 'RATING', 'GAMES'].forEach((t, i) => { g.textAlign = i >= 2 ? 'right' : 'left'; g.fillText(t, i === 2 ? 760 : i === 3 ? 980 : cols[i], 150); });
      if (!b) { g.textAlign = 'center'; g.fillStyle = '#8892a6'; g.font = '600 30px "Segoe UI", system-ui, sans-serif'; g.fillText('Leaderboard unavailable (server not reachable)', w / 2, 340); return; }
      if (!b.top.length) { g.textAlign = 'center'; g.fillStyle = '#8892a6'; g.font = '600 30px "Segoe UI", system-ui, sans-serif'; g.fillText('No rated matches yet - finish an online match!', w / 2, 340); }
      const show = b.top.slice(0, 10);
      const draw = (r, y, hi) => {
        if (hi) { g.fillStyle = 'rgba(160,107,255,0.22)'; g.fillRect(24, y - 30, w - 48, 40); }
        g.fillStyle = r.rank <= 3 ? ['#ffd24a', '#cfd6e4', '#d79b6a'][r.rank - 1] : '#e6ebf5'; g.font = '700 28px "Segoe UI", system-ui, sans-serif';
        g.textAlign = 'left'; g.fillText(String(r.rank), cols[0], y); g.fillText(r.username, cols[1], y);
        g.textAlign = 'right'; g.fillText(String(r.rating), 760, y); g.fillStyle = '#8892a6'; g.fillText(String(r.games), 980, y);
      };
      show.forEach((r, i) => draw(r, 192 + i * 42, r.you));
      if (b.you && b.you.rank > show.length) { g.fillStyle = '#8892a6'; g.textAlign = 'left'; g.fillText('...', cols[1], 192 + 10 * 42 - 6); draw(b.you, 192 + 10 * 42 + 20, true); }
    }));
  }
  refreshTag(); refreshStats(); refreshLoadout(); refreshBoard();

  // ---- API ---------------------------------------------------------------------------------------
  return {
    world,
    spawn: { x: 0, y: 0.1, z: 20, yaw: 0 },
    portals,
    stations: { loadout: { id: 'loadout', name: 'LOADOUT STATION', x: -19, z: 2, r: 4.2 } },
    setLoadout(l) { state.loadout = l; refreshLoadout(); },
    setUsername(n) { state.username = n; refreshTag(); refreshStats(); },
    setStats(s, rating, games) { state.stats = s; if (Number.isFinite(rating)) { state.rating = rating; state.games = games || 0; } refreshTag(); refreshStats(); },
    setLeaderboard(b) { state.board = b; refreshBoard(); },
    update(t, dt) {
      for (const f of portalFx) { f.tex.offset.y -= dt * 0.25; f.ring.material.opacity = 0.28 + 0.12 * Math.sin(t * 2.2); }
      previews.rotation.y = t * 0.8;
      previews.position.y = 1.7 + Math.sin(t * 1.6) * 0.06;
      body.position.y = Math.sin(t * 1.8) * 0.008;
      body.rotation.y = Math.sin(t * 0.5) * 0.25;
      head.rotation.y = Math.sin(t * 0.7) * 0.3;
    },
  };
}
