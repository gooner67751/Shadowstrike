// Weapon definitions. Pure data, shared by client and server (no DOM / Three.js).
// All angles are in DEGREES, times in SECONDS, distances in METERS, damage in HP.
//
// To add a weapon: add one `def(...)` entry below. Nothing else needs to change.

export const SLOT = { PRIMARY: 1, SECONDARY: 2, UTILITY_1: 3, UTILITY_2: 4 };

// Model part helpers (procedural viewmodel; weapon local space: -Z is forward, origin ~ grip)
const B = (w, h, d, x, y, z, color, tag) => ({ k: 'b', s: [w, h, d], p: [x, y, z], c: color, tag });
const C = (r, len, x, y, z, color) => ({ k: 'c', r, len, p: [x, y, z], c: color });

const DARK = 0x23272f, MID = 0x363c48, LIGHT = 0x4a5160, BLACK = 0x14161b;

const REGISTRY = new Map();
function def(w) {
  const d = {
    pellets: 1,
    reload: { type: 'mag', time: 2, emptyTime: null, startTime: 0, shellTime: 0, endTime: 0.25 },
    ...w,
  };
  d.range = { max: 300, ...w.range };
  d.fire = { burstCount: 1, burstRpm: 0, ...w.fire };
  d.spread = { ...w.spread };                                   // all guns: half the spread
  for (const k of ['hip', 'ads', 'perShot', 'max', 'move', 'air']) d.spread[k] = w.spread[k] / 2;
  if (d.pelletSpread) d.pelletSpread /= 2;
  REGISTRY.set(d.id, d);
  return d;
}

// ============================ PRIMARY WEAPONS ============================

def({
  id: 'assault_rifle', name: 'Assault Rifle', cls: 'Assault Rifle', slot: SLOT.PRIMARY,
  desc: 'Reliable full-auto. Good at every range.',
  fire: { mode: 'auto', rpm: 650 },
  damage: 20, headMult: 1.5,
  range: { falloffStart: 40, falloffEnd: 90, minMult: 0.7, max: 300 },
  mag: 30, reserve: 120, reload: { type: 'mag', time: 2.3, emptyTime: 2.6 }, equipTime: 0.45,
  spread: { hip: 2.4, ads: 0.25, perShot: 0.35, max: 3.0, recover: 2.5, move: 1.6, air: 3.5 },
  recoil: { pitch: 0.85, pitchRand: 0.3, yaw: 0.45, recover: 9, delay: 0.07, adsMult: 0.65 },
  ads: { fov: 55, time: 0.16, speedMult: 0.75, sens: 0.8, scope: false },
  moveMult: 0.95, sound: 'rifle',
  model: {
    hip: [0.17, -0.17, -0.36], ads: [0, -0.072, -0.28], muzzle: [0, 0.005, -0.68],
    parts: [
      B(0.055, 0.085, 0.30, 0, 0, -0.05, MID), B(0.05, 0.055, 0.24, 0, -0.005, -0.32, LIGHT),
      C(0.012, 0.22, 0, 0.005, -0.57, BLACK), B(0.045, 0.075, 0.20, 0, -0.01, 0.20, MID),
      B(0.032, 0.09, 0.04, 0, -0.08, 0.06, DARK), B(0.035, 0.13, 0.06, 0, -0.095, -0.07, BLACK, 'mag'),
      B(0.02, 0.03, 0.03, 0, 0.058, 0.0, BLACK), B(0.012, 0.04, 0.012, 0, 0.045, -0.46, BLACK),
      B(0.058, 0.012, 0.12, 0, 0.05, -0.12, 0x4cc9f0),
    ],
  },
});

def({
  id: 'smg', name: 'SMG', cls: 'Submachine Gun', slot: SLOT.PRIMARY,
  desc: 'Huge fire rate and mobility. Falls off quickly.',
  fire: { mode: 'auto', rpm: 900 },
  damage: 14, headMult: 1.35,
  range: { falloffStart: 18, falloffEnd: 45, minMult: 0.5, max: 200 },
  mag: 32, reserve: 160, reload: { type: 'mag', time: 1.9, emptyTime: 2.1 }, equipTime: 0.3,
  spread: { hip: 3.4, ads: 0.8, perShot: 0.45, max: 4.5, recover: 4, move: 1.2, air: 3.0 },
  recoil: { pitch: 0.55, pitchRand: 0.35, yaw: 0.4, recover: 12, delay: 0.05, adsMult: 0.7 },
  ads: { fov: 62, time: 0.11, speedMult: 0.88, sens: 0.9, scope: false },
  moveMult: 1.05, sound: 'smg',
  model: {
    hip: [0.16, -0.16, -0.30], ads: [0, -0.066, -0.24], muzzle: [0, 0.0, -0.46],
    parts: [
      B(0.05, 0.08, 0.26, 0, 0, -0.03, MID), B(0.042, 0.05, 0.12, 0, -0.005, -0.21, LIGHT),
      C(0.011, 0.14, 0, 0.0, -0.40, BLACK), B(0.03, 0.06, 0.14, 0, -0.005, 0.17, DARK),
      B(0.03, 0.085, 0.04, 0, -0.07, 0.05, DARK), B(0.03, 0.16, 0.05, 0, -0.12, -0.07, BLACK, 'mag'),
      B(0.018, 0.026, 0.03, 0, 0.052, 0.0, BLACK), B(0.01, 0.034, 0.01, 0, 0.04, -0.34, BLACK),
      B(0.052, 0.01, 0.1, 0, 0.044, -0.1, 0xffb703),
    ],
  },
});

def({
  id: 'shotgun', name: 'Shotgun', cls: 'Pump Shotgun', slot: SLOT.PRIMARY,
  desc: 'Devastating up close. Nine pellets per shot.',
  fire: { mode: 'semi', rpm: 75 },
  damage: 29, pellets: 9, pelletSpread: 3.2, headMult: 1.3,
  range: { falloffStart: 3.5, falloffEnd: 18, minMult: 0.1, max: 80 },
  mag: 6, reserve: 30,
  reload: { type: 'shell', time: 0, startTime: 0.38, shellTime: 0.44, endTime: 0.3 }, equipTime: 0.6,
  spread: { hip: 5.5, ads: 3.8, perShot: 0, max: 5.5, recover: 6, move: 1.5, air: 2.5 },
  recoil: { pitch: 4.2, pitchRand: 0.2, yaw: 0.8, recover: 6, delay: 0.1, adsMult: 0.8 },
  ads: { fov: 60, time: 0.2, speedMult: 0.8, sens: 0.9, scope: false },
  moveMult: 0.92, sound: 'shotgun',
  model: {
    hip: [0.17, -0.17, -0.36], ads: [0, -0.07, -0.3], muzzle: [0, 0.005, -0.78],
    parts: [
      B(0.05, 0.075, 0.26, 0, 0, -0.02, MID), C(0.017, 0.46, 0, 0.012, -0.5, BLACK),
      B(0.056, 0.05, 0.2, 0, -0.025, -0.36, 0x7a5a38, 'pump'), C(0.013, 0.42, 0, -0.022, -0.48, BLACK),
      B(0.045, 0.08, 0.22, 0, -0.015, 0.2, 0x7a5a38), B(0.03, 0.085, 0.04, 0, -0.075, 0.06, DARK),
      B(0.012, 0.03, 0.012, 0, 0.034, -0.72, 0xff6b6b), B(0.02, 0.012, 0.05, 0, 0.044, 0.0, BLACK),
    ],
  },
});

def({
  id: 'sniper', name: 'Sniper Rifle', cls: 'Bolt-Action Sniper', slot: SLOT.PRIMARY,
  desc: 'One headshot kills. Scope in for pinpoint accuracy.',
  fire: { mode: 'semi', rpm: 48 },
  damage: 82, headMult: 3.2,
  range: { falloffStart: 500, falloffEnd: 600, minMult: 1, max: 600 },
  mag: 5, reserve: 20, reload: { type: 'mag', time: 3.2, emptyTime: 3.4 }, equipTime: 0.8,
  spread: { hip: 7, ads: 0.03, perShot: 3, max: 7, recover: 4, move: 4, air: 8 },
  recoil: { pitch: 3.5, pitchRand: 0.2, yaw: 0.6, recover: 5, delay: 0.15, adsMult: 0.8 },
  ads: { fov: 16, time: 0.28, speedMult: 0.5, sens: 0.25, scope: true },
  moveMult: 0.85, sound: 'sniper',
  model: {
    hip: [0.18, -0.18, -0.4], ads: [0, -0.09, -0.3], muzzle: [0, 0.01, -1.0],
    parts: [
      B(0.05, 0.08, 0.34, 0, 0, -0.04, MID), C(0.014, 0.7, 0, 0.012, -0.64, BLACK),
      B(0.04, 0.09, 0.3, 0, -0.01, 0.26, 0x3a4a3a), B(0.03, 0.085, 0.04, 0, -0.075, 0.07, DARK),
      B(0.034, 0.08, 0.06, 0, -0.07, -0.08, BLACK, 'mag'), C(0.022, 0.22, 0, 0.075, -0.1, DARK),
      C(0.028, 0.04, 0, 0.075, -0.23, BLACK), C(0.028, 0.04, 0, 0.075, 0.03, BLACK),
      B(0.012, 0.03, 0.03, 0.045, 0.02, 0.0, LIGHT), B(0.05, 0.012, 0.18, 0, 0.05, -0.55, 0x9b5de5),
    ],
  },
});

def({
  id: 'burst_rifle', name: 'Burst Rifle', cls: 'Burst Rifle', slot: SLOT.PRIMARY,
  desc: 'Precise three-round bursts. Rewards rhythm.',
  fire: { mode: 'burst', rpm: 200, burstCount: 3, burstRpm: 900 },
  damage: 26, headMult: 1.6,
  range: { falloffStart: 45, falloffEnd: 100, minMult: 0.75, max: 300 },
  mag: 36, reserve: 144, reload: { type: 'mag', time: 2.5, emptyTime: 2.8 }, equipTime: 0.45,
  spread: { hip: 2.0, ads: 0.15, perShot: 0.5, max: 3, recover: 3.5, move: 1.5, air: 3.2 },
  recoil: { pitch: 0.9, pitchRand: 0.25, yaw: 0.3, recover: 10, delay: 0.1, adsMult: 0.6 },
  ads: { fov: 50, time: 0.15, speedMult: 0.75, sens: 0.75, scope: false },
  moveMult: 0.95, sound: 'burst',
  model: {
    hip: [0.17, -0.17, -0.36], ads: [0, -0.07, -0.28], muzzle: [0, 0.005, -0.7],
    parts: [
      B(0.052, 0.08, 0.3, 0, 0, -0.05, LIGHT), B(0.046, 0.05, 0.26, 0, -0.005, -0.34, MID),
      C(0.011, 0.24, 0, 0.005, -0.6, BLACK), B(0.04, 0.07, 0.2, 0, -0.01, 0.2, LIGHT),
      B(0.03, 0.09, 0.04, 0, -0.08, 0.06, DARK), B(0.03, 0.11, 0.05, 0.0, -0.09, -0.08, BLACK, 'mag'),
      B(0.02, 0.05, 0.05, 0, 0.06, -0.06, BLACK), B(0.054, 0.012, 0.1, 0, 0.05, -0.18, 0x06d6a0),
      B(0.01, 0.034, 0.01, 0, 0.044, -0.5, BLACK),
    ],
  },
});

// The grappling hook sits in the primary slot (it replaced the LMG). It is built like a weapon so the whole pipeline handles it.
const NO_SPREAD = { hip: 0, ads: 0, perShot: 0, max: 0, recover: 1, move: 0, air: 0 };
def({
  id: 'grappling_hook', name: 'Grappling Hook', cls: 'Gadget', slot: SLOT.PRIMARY, grapple: { range: 60, speed: 26, maxTime: 3.5 },
  desc: 'Not a gun: fire a hook at a wall, a player or even a grenade and reel yourself in. 2.3 s cooldown, 60 m range.',
  fire: { mode: 'semi', rpm: 26.1 }, damage: 0, headMult: 1,
  range: { falloffStart: 50, falloffEnd: 60, minMult: 1, max: 60 },
  mag: 1, reserve: 0, equipTime: 0.4,
  spread: NO_SPREAD, recoil: { pitch: 0.6, pitchRand: 0, yaw: 0, recover: 12, delay: 0.05, adsMult: 1 },
  ads: { fov: 80, time: 0.1, speedMult: 1, sens: 1, scope: false },
  moveMult: 1.0, sound: 'knife',
  model: {
    hip: [0.14, -0.14, -0.28], ads: [0.14, -0.14, -0.28], muzzle: [0, 0.01, -0.22],
    parts: [
      B(0.05, 0.06, 0.18, 0, 0, -0.08, 0x363c48), C(0.014, 0.12, 0, 0.01, -0.2, 0x14161b), B(0.03, 0.07, 0.04, 0, -0.06, 0.0, 0x23272f),
      B(0.052, 0.012, 0.1, 0, 0.036, -0.08, 0x4cc9f0), C(0.02, 0.04, 0, 0.01, -0.27, 0xc9d1de),
    ],
  },
});

// ============================ SECONDARY WEAPONS ============================

def({
  id: 'pistol', name: 'Pistol', cls: 'Pistol', slot: SLOT.SECONDARY,
  desc: 'Accurate sidearm with a quick draw.',
  fire: { mode: 'semi', rpm: 420 },
  damage: 30, headMult: 1.6,
  range: { falloffStart: 20, falloffEnd: 55, minMult: 0.6, max: 200 },
  mag: 15, reserve: 90, reload: { type: 'mag', time: 1.5, emptyTime: 1.7 }, equipTime: 0.28,
  spread: { hip: 1.8, ads: 0.25, perShot: 0.6, max: 3, recover: 4, move: 1.2, air: 2.5 },
  recoil: { pitch: 1.0, pitchRand: 0.3, yaw: 0.3, recover: 11, delay: 0.06, adsMult: 0.7 },
  ads: { fov: 66, time: 0.09, speedMult: 0.95, sens: 0.95, scope: false },
  moveMult: 1.0, sound: 'pistol',
  model: {
    hip: [0.14, -0.14, -0.26], ads: [0, -0.052, -0.2], muzzle: [0, 0.01, -0.19],
    parts: [
      B(0.034, 0.045, 0.2, 0, 0.012, -0.06, MID), B(0.03, 0.085, 0.05, 0, -0.05, 0.03, DARK),
      B(0.03, 0.01, 0.1, 0, -0.016, -0.1, BLACK), B(0.036, 0.05, 0.04, 0, -0.095, 0.035, BLACK, 'mag'),
      B(0.014, 0.014, 0.02, 0, 0.042, 0.02, BLACK), B(0.008, 0.016, 0.008, 0, 0.042, -0.15, BLACK),
      B(0.036, 0.006, 0.06, 0, 0.037, -0.06, 0x4cc9f0),
    ],
  },
});

def({
  id: 'revolver', name: 'Revolver', cls: 'Revolver', slot: SLOT.SECONDARY,
  desc: 'Slow and punchy. Four body shots kill.',
  fire: { mode: 'semi', rpm: 180 },
  damage: 72, headMult: 2.0,
  range: { falloffStart: 25, falloffEnd: 70, minMult: 0.65, max: 250 },
  mag: 6, reserve: 36, reload: { type: 'mag', time: 2.4, emptyTime: 2.4 }, equipTime: 0.45,
  spread: { hip: 2.2, ads: 0.1, perShot: 1.2, max: 4, recover: 3, move: 1.3, air: 3 },
  recoil: { pitch: 3.0, pitchRand: 0.3, yaw: 0.5, recover: 7, delay: 0.1, adsMult: 0.75 },
  ads: { fov: 62, time: 0.12, speedMult: 0.9, sens: 0.9, scope: false },
  moveMult: 0.98, sound: 'revolver',
  model: {
    hip: [0.14, -0.15, -0.28], ads: [0, -0.058, -0.22], muzzle: [0, 0.015, -0.3],
    parts: [
      B(0.034, 0.05, 0.14, 0, 0.012, -0.02, MID), C(0.012, 0.22, 0, 0.018, -0.21, BLACK),
      C(0.03, 0.07, 0, 0.005, -0.1, LIGHT), B(0.03, 0.09, 0.05, 0, -0.055, 0.06, 0x7a5a38),
      B(0.012, 0.02, 0.02, 0, 0.046, 0.03, BLACK), B(0.008, 0.02, 0.008, 0, 0.04, -0.3, BLACK),
      B(0.036, 0.006, 0.06, 0, 0.04, -0.02, 0xff6b6b),
    ],
  },
});

def({
  id: 'machine_pistol', name: 'Machine Pistol', cls: 'Machine Pistol', slot: SLOT.SECONDARY,
  desc: 'Full-auto sidearm. Wild but deadly up close.',
  fire: { mode: 'auto', rpm: 1000 },
  damage: 13, headMult: 1.3,
  range: { falloffStart: 12, falloffEnd: 35, minMult: 0.45, max: 150 },
  mag: 20, reserve: 100, reload: { type: 'mag', time: 1.6, emptyTime: 1.8 }, equipTime: 0.25,
  spread: { hip: 4.2, ads: 1.8, perShot: 0.6, max: 6, recover: 4, move: 1.0, air: 2.5 },
  recoil: { pitch: 0.7, pitchRand: 0.4, yaw: 0.8, recover: 11, delay: 0.04, adsMult: 0.75 },
  ads: { fov: 68, time: 0.09, speedMult: 0.95, sens: 0.95, scope: false },
  moveMult: 1.08, sound: 'mpistol',
  model: {
    hip: [0.14, -0.14, -0.26], ads: [0, -0.052, -0.2], muzzle: [0, 0.01, -0.22],
    parts: [
      B(0.036, 0.05, 0.22, 0, 0.012, -0.07, DARK), B(0.03, 0.085, 0.05, 0, -0.05, 0.03, MID),
      B(0.028, 0.12, 0.04, 0, -0.1, -0.03, BLACK, 'mag'), B(0.014, 0.014, 0.02, 0, 0.042, 0.02, BLACK),
      B(0.008, 0.016, 0.008, 0, 0.042, -0.17, BLACK), B(0.038, 0.006, 0.07, 0, 0.037, -0.07, 0xffb703),
    ],
  },
});

def({
  id: 'hand_cannon', name: 'Hand Cannon', cls: 'Hand Cannon', slot: SLOT.SECONDARY,
  desc: 'Four rounds. Two shots to the body, one to the head.',
  fire: { mode: 'semi', rpm: 95 },
  damage: 74, headMult: 2.0,
  range: { falloffStart: 25, falloffEnd: 65, minMult: 0.6, max: 250 },
  mag: 4, reserve: 24, reload: { type: 'mag', time: 2.5, emptyTime: 2.5 }, equipTime: 0.55,
  spread: { hip: 2.5, ads: 0.05, perShot: 2, max: 5, recover: 2.5, move: 1.4, air: 3.2 },
  recoil: { pitch: 4.2, pitchRand: 0.25, yaw: 0.8, recover: 6, delay: 0.12, adsMult: 0.8 },
  ads: { fov: 60, time: 0.14, speedMult: 0.85, sens: 0.9, scope: false },
  moveMult: 0.95, sound: 'cannon',
  model: {
    hip: [0.15, -0.15, -0.28], ads: [0, -0.06, -0.22], muzzle: [0, 0.015, -0.28],
    parts: [
      B(0.04, 0.06, 0.22, 0, 0.015, -0.06, 0x555c6b), C(0.016, 0.2, 0, 0.02, -0.22, BLACK),
      B(0.034, 0.09, 0.055, 0, -0.055, 0.05, 0x2c2c34), B(0.04, 0.03, 0.1, 0, -0.025, -0.12, DARK),
      B(0.014, 0.022, 0.02, 0, 0.056, 0.03, BLACK), B(0.01, 0.02, 0.01, 0, 0.05, -0.27, BLACK),
      B(0.042, 0.008, 0.08, 0, 0.047, -0.06, 0x9b5de5),
    ],
  },
});

def({
  id: 'ricochet', name: 'Ricochet', cls: 'Bouncing Pistol', slot: SLOT.SECONDARY, bounce: { speed: 10, bounces: 9999, life: 24 },
  desc: 'Fully automatic, 700 RPM. Fires very slow glowing bullets (10 m/s) that bounce off walls and the floor. Each one vanishes after 4 bounces (or 24 s). They can hit you too once they have bounced.',
  fire: { mode: 'auto', rpm: 700 },
  damage: 24, headMult: 1.5,
  range: { falloffStart: 400, falloffEnd: 500, minMult: 1, max: 500 },
  mag: 14, reserve: 84, reload: { type: 'mag', time: 1.8, emptyTime: 2.0 }, equipTime: 0.3,
  spread: { hip: 1.2, ads: 0.3, perShot: 0.5, max: 2.5, recover: 4, move: 1.0, air: 2.0 },
  recoil: { pitch: 0.9, pitchRand: 0.2, yaw: 0.3, recover: 11, delay: 0.06, adsMult: 0.7 },
  ads: { fov: 66, time: 0.09, speedMult: 0.95, sens: 0.95, scope: false },
  moveMult: 1.0, sound: 'pistol',
  model: {
    hip: [0.14, -0.14, -0.26], ads: [0, -0.052, -0.2], muzzle: [0, 0.01, -0.2],
    parts: [
      B(0.036, 0.048, 0.21, 0, 0.012, -0.06, MID), B(0.03, 0.085, 0.05, 0, -0.05, 0.03, DARK),
      B(0.03, 0.01, 0.1, 0, -0.016, -0.1, BLACK), B(0.036, 0.05, 0.04, 0, -0.095, 0.035, BLACK, 'mag'),
      B(0.014, 0.014, 0.02, 0, 0.042, 0.02, BLACK), B(0.008, 0.016, 0.008, 0, 0.044, -0.16, BLACK),
      B(0.038, 0.008, 0.14, 0, 0.038, -0.07, 0xff4fd8), B(0.018, 0.018, 0.03, 0, 0.012, -0.175, 0xff4fd8),
    ],
  },
});

// ============================ PLAYABLE UTILITIES (slot 3) ============================
// The Knife and the Med Kit are built like weapons (so the whole combat pipeline - viewmodel, server-side hit
// detection, HUD - handles them) but live in their own registry so they never show up as primaries/secondaries.
const UTIL_REGISTRY = new Map();
function defUtil(w) {
  const d = { pellets: 1, reload: { type: 'mag', time: 1, emptyTime: null, startTime: 0, shellTime: 0, endTime: 0.25 }, ...w };
  d.range = { max: 300, ...w.range };
  d.fire = { burstCount: 1, burstRpm: 0, ...w.fire };
  UTIL_REGISTRY.set(d.id, d);
  return d;
}

defUtil({
  id: 'knife', name: 'Knife', cls: 'Melee', slot: SLOT.UTILITY_1, melee: true,
  desc: 'Fast, silent melee. Two stabs kill.',
  fire: { mode: 'semi', rpm: 130 }, damage: 55, headMult: 1,
  range: { falloffStart: 50, falloffEnd: 100, minMult: 1, max: 2.4 },
  mag: 1, reserve: 0, equipTime: 0.3,
  spread: NO_SPREAD, recoil: { pitch: 0.3, pitchRand: 0, yaw: 0, recover: 12, delay: 0.05, adsMult: 1 },
  ads: { fov: 80, time: 0.1, speedMult: 1, sens: 1, scope: false },
  moveMult: 1.08, sound: 'knife',
  model: {
    hip: [0.16, -0.17, -0.3], ads: [0.16, -0.17, -0.3], muzzle: [0, 0, -0.28],
    parts: [
      B(0.012, 0.04, 0.21, 0, 0.0, -0.17, 0xc9d1de), B(0.006, 0.012, 0.2, 0, 0.022, -0.17, 0x8f9aab),
      B(0.03, 0.03, 0.02, 0, 0, -0.05, 0x9b5de5), B(0.026, 0.034, 0.12, 0, -0.005, 0.02, 0x23272f),
    ],
  },
});

defUtil({
  id: 'med_kit', name: 'Med Kit', cls: 'Medical', slot: SLOT.UTILITY_1, heal: { total: 60, time: 4 },
  desc: 'Patch yourself up: restores 60 HP over 4 seconds. One per life.',
  fire: { mode: 'semi', rpm: 120 }, damage: 0, headMult: 1,
  range: { falloffStart: 50, falloffEnd: 100, minMult: 1, max: 1 },
  mag: 1, reserve: 0, equipTime: 0.5,
  spread: NO_SPREAD, recoil: { pitch: 0.2, pitchRand: 0, yaw: 0, recover: 12, delay: 0.05, adsMult: 1 },
  ads: { fov: 80, time: 0.1, speedMult: 1, sens: 1, scope: false },
  moveMult: 0.95, sound: 'knife',
  model: {
    hip: [0.14, -0.16, -0.3], ads: [0.14, -0.16, -0.3], muzzle: [0, 0, -0.1],
    parts: [
      B(0.1, 0.07, 0.15, 0, 0, -0.1, 0xe9edf5), B(0.1, 0.012, 0.06, 0, 0.04, -0.1, 0xb7c0d0),
      B(0.05, 0.072, 0.018, 0, 0, -0.178, 0xe03a3a), B(0.018, 0.072, 0.05, 0, 0, -0.178, 0xe03a3a),
    ],
  },
});

// Grenades: thrown with the left mouse button. kind -> shared/projectiles.js
const grenadeDef = (id, name, slot, kind, desc, color) => defUtil({
  id, name, cls: 'Grenade', slot, grenade: { kind }, desc,
  fire: { mode: 'semi', rpm: 60 }, damage: 0, headMult: 1,
  range: { falloffStart: 50, falloffEnd: 100, minMult: 1, max: 1 },
  mag: 3, reserve: 0, equipTime: 0.45,   // three throws per life
  spread: NO_SPREAD, recoil: { pitch: 0.4, pitchRand: 0, yaw: 0, recover: 12, delay: 0.05, adsMult: 1 },
  ads: { fov: 80, time: 0.1, speedMult: 1, sens: 1, scope: false },
  moveMult: 1.0, sound: 'knife',
  model: {
    hip: [0.15, -0.15, -0.3], ads: [0.15, -0.15, -0.3], muzzle: [0, 0.03, -0.12],
    parts: [C(0.032, 0.09, 0, 0, -0.12, color), C(0.024, 0.03, 0, 0.055, -0.12, 0x23272f), B(0.006, 0.012, 0.05, 0.02, 0.07, -0.12, 0xc9d1de), B(0.045, 0.012, 0.012, 0, 0, -0.12, 0x14161b)],
  },
});
grenadeDef('shockwave_grenade', 'Shockwave Grenade', SLOT.UTILITY_1, 'shockwave', 'After 1.6 s it shoves every player within 18 m 10 m straight away from it (you too). The vortex, reversed. Three per life.', 0x4cc9f0);
grenadeDef('vortex_grenade', 'Vortex Grenade', SLOT.UTILITY_1, 'vortex', 'A reversed shockwave: after 1.8 s it sucks players within 18 m toward it. Anyone within 10 m is pulled right onto it; anyone farther is pulled 10 m closer. Three per life.', 0x9b5de5);
grenadeDef('frag_grenade', 'Frag Grenade', SLOT.UTILITY_2, 'frag', 'Explodes after 2.4 s and fires a burst of rays in every direction. Each ray that hits you adds damage, so standing close is deadly (up to 320) and far away barely hurts. Walls block rays. Three per life.', 0x5a7d3a);
grenadeDef('smoke_grenade', 'Smoke Grenade', SLOT.UTILITY_2, 'smoke', 'Creates a thick cloud for 9 seconds that hides what is behind it. Three per life.', 0x9aa3b2);
grenadeDef('flash_grenade', 'Flash Grenade', SLOT.UTILITY_2, 'flash', 'Blinds anyone looking at it (up to 3.5 s), including you. Three per life.', 0xf2f2f2);
grenadeDef('incendiary_grenade', 'Incendiary Grenade', SLOT.UTILITY_2, 'incendiary', 'Bursts into flames on impact. Standing in the fire sets you alight: 9 damage per second while you are in it (6 s) and for 4 s after you leave. Three per life.', 0xff7a1a);

/** Utilities that can actually be used in a match. */
export const PLAYABLE_UTILITIES = new Set(['knife', 'med_kit', 'shockwave_grenade', 'vortex_grenade', 'frag_grenade', 'smoke_grenade', 'flash_grenade', 'incendiary_grenade']);
export const isPlayableUtility = (id) => PLAYABLE_UTILITIES.has(id);

// ============================ API ============================

export const WEAPONS = Object.fromEntries(REGISTRY);
export const WEAPON_LIST = [...REGISTRY.values()];
export const PRIMARIES = WEAPON_LIST.filter((w) => w.slot === SLOT.PRIMARY);
export const SECONDARIES = WEAPON_LIST.filter((w) => w.slot === SLOT.SECONDARY);

export function getWeapon(id) {
  const w = REGISTRY.get(id) || UTIL_REGISTRY.get(id);
  if (!w) throw new Error(`Unknown weapon: ${id}`);
  return w;
}

export const DEFAULT_LOADOUT = { primary: 'assault_rifle', secondary: 'pistol', utility1: 'knife', utility2: 'frag_grenade' };

/** Time to kill (seconds) from full health at point blank, body shots only (first shot at t=0). */
export function ttkBody(w, hp = 100) {
  const n = Math.ceil(hp / (w.damage * w.pellets));
  if (w.fire.mode === 'burst') {
    const bursts = Math.floor((n - 1) / w.fire.burstCount);
    const within = (n - 1) % w.fire.burstCount;
    return bursts * (60 / w.fire.rpm) + within * (60 / w.fire.burstRpm);
  }
  return (n - 1) * (60 / w.fire.rpm);
}

// ============================ Utilities (slots 3 and 4) ============================
// Selectable in the loadout screen and saved with the profile. All eight are playable.

export const UTILITIES = [
  // Slot 3: primary utilities
  { id: 'med_kit', name: 'Med Kit', slot: SLOT.UTILITY_1, desc: 'Patch yourself up and restore health over a few seconds.' },
  { id: 'knife', name: 'Knife', slot: SLOT.UTILITY_1, desc: 'Fast, silent melee. Lethal up close.' },
  { id: 'shockwave_grenade', name: 'Shockwave Grenade', slot: SLOT.UTILITY_1, desc: 'Shoves players within 18 m 10 m away from it (reversed vortex).' },
  // Slot 4: secondary utilities (grenades)
  { id: 'vortex_grenade', name: 'Vortex Grenade', slot: SLOT.UTILITY_1, desc: 'Reversed shockwave: sucks players toward the grenade.' },
  { id: 'frag_grenade', name: 'Frag Grenade', slot: SLOT.UTILITY_2, desc: 'Explodes after a short fuse. Heavy damage in a small radius.' },
  { id: 'smoke_grenade', name: 'Smoke Grenade', slot: SLOT.UTILITY_2, desc: 'Blocks line of sight for a few seconds.' },
  { id: 'flash_grenade', name: 'Flash Grenade', slot: SLOT.UTILITY_2, desc: 'Blinds players who are looking at it.' },
  { id: 'incendiary_grenade', name: 'Incendiary Grenade', slot: SLOT.UTILITY_2, desc: 'Sets the ground ablaze, burning anyone who stands in it.' },
].map((u) => Object.freeze({ ...u, implemented: PLAYABLE_UTILITIES.has(u.id) }));

export function getUtility(id) { return UTILITIES.find((u) => u.id === id) || null; }

/** True when `id` is a valid choice for the loadout key ('primary' | 'secondary' | 'utility1' | 'utility2'). */
export function validForSlot(key, id) {
  if (key === 'primary') return REGISTRY.get(id)?.slot === SLOT.PRIMARY;
  if (key === 'secondary') return REGISTRY.get(id)?.slot === SLOT.SECONDARY;
  if (key === 'utility1') return getUtility(id)?.slot === SLOT.UTILITY_1;
  if (key === 'utility2') return getUtility(id)?.slot === SLOT.UTILITY_2;
  return false;
}

/** Gun Game gives secondaries a boost: 40% more damage and half again as much ammo per magazine. */
export function ggWeapon(id) {
  const d = getWeapon(id);
  return d.slot === SLOT.SECONDARY ? { ...d, damage: Math.round(d.damage * 1.4), mag: Math.round(d.mag * 1.5) } : d;
}
