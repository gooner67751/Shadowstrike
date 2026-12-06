import * as THREE from 'three';

// Procedural surface patterns (drawn on a canvas, no image files). They are mostly grey so the material colour tints them:
// the same "brick" pattern can be purple on one building and teal on another. Every kind repeats once per `tile` metres.
const SIZE = 256;

function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const gray = (v) => { const c = Math.max(0, Math.min(255, Math.round(v * 255))); return `rgb(${c},${c},${c})`; };

function canvas() { const c = document.createElement('canvas'); c.width = c.height = SIZE; return [c, c.getContext('2d')]; }
function speckle(g, r, n, lo = 0.0, hi = 0.12) {                      // fine noise so flat areas are not perfectly flat
  for (let i = 0; i < n; i++) { g.fillStyle = `rgba(0,0,0,${lo + r() * (hi - lo)})`; g.fillRect(r() * SIZE, r() * SIZE, 1 + r() * 2, 1 + r() * 2); }
  for (let i = 0; i < n / 2; i++) { g.fillStyle = `rgba(255,255,255,${lo + r() * (hi - lo) * 0.7})`; g.fillRect(r() * SIZE, r() * SIZE, 1 + r() * 2, 1 + r() * 2); }
}
function bolt(g, x, y, rad = 3) {
  g.fillStyle = gray(0.35); g.beginPath(); g.arc(x + 1, y + 1, rad, 0, Math.PI * 2); g.fill();
  g.fillStyle = gray(0.95); g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
}

const KINDS = {
  // concrete floor: 2 x 2 slabs with joints and stains
  floor(g, r) {
    g.fillStyle = gray(0.82); g.fillRect(0, 0, SIZE, SIZE);
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { g.fillStyle = gray(0.74 + r() * 0.2); g.fillRect(i * 128 + 3, j * 128 + 3, 122, 122); }
    g.strokeStyle = gray(0.35); g.lineWidth = 4; g.strokeRect(2, 2, 124, 124); g.strokeRect(130, 2, 124, 124); g.strokeRect(2, 130, 124, 124); g.strokeRect(130, 130, 124, 124);
    for (let i = 0; i < 14; i++) { g.fillStyle = `rgba(0,0,0,${0.05 + r() * 0.08})`; g.beginPath(); g.arc(r() * SIZE, r() * SIZE, 8 + r() * 26, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1;                                     // hairline cracks
    for (let i = 0; i < 5; i++) { let x = r() * SIZE, y = r() * SIZE; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 5; k++) { x += (r() - 0.5) * 30; y += (r() - 0.5) * 30; g.lineTo(x, y); } g.stroke(); }
    speckle(g, r, 900);
  },
  // tall concrete wall panels with ribs, bolts and rain streaks
  wall(g, r) {
    g.fillStyle = gray(0.86); g.fillRect(0, 0, SIZE, SIZE);
    for (let i = 0; i < 4; i++) { g.fillStyle = gray(0.8 + r() * 0.12); g.fillRect(i * 64 + 2, 0, 60, SIZE); }
    g.fillStyle = gray(0.4); for (let i = 0; i < 4; i++) g.fillRect(i * 64 - 1, 0, 4, SIZE);                         // vertical seams
    g.fillStyle = gray(0.5); g.fillRect(0, 118, SIZE, 6); g.fillStyle = gray(1.0); g.fillRect(0, 124, SIZE, 2);       // horizontal rib
    g.fillStyle = gray(0.5); g.fillRect(0, 0, SIZE, 5);
    for (let i = 0; i < 4; i++) for (const y of [14, 112, 134, 242]) { bolt(g, i * 64 + 12, y); bolt(g, i * 64 + 52, y); }
    for (let i = 0; i < 26; i++) { const x = r() * SIZE, len = 30 + r() * 110, y = r() * (SIZE - len); const gr = g.createLinearGradient(0, y, 0, y + len); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, `rgba(0,0,0,${0.08 + r() * 0.12})`); g.fillStyle = gr; g.fillRect(x, y, 2 + r() * 3, len); }
    speckle(g, r, 700);
  },
  // brick, running bond
  brick(g, r) {
    g.fillStyle = gray(0.38); g.fillRect(0, 0, SIZE, SIZE);                                                             // mortar
    const bw = 64, bh = 32;
    for (let row = 0; row < 8; row++) for (let col = -1; col < 5; col++) {
      const x = col * bw + (row % 2 ? bw / 2 : 0), y = row * bh, v = 0.7 + r() * 0.3;
      g.fillStyle = gray(v); g.fillRect(x + 2, y + 2, bw - 4, bh - 4);
      g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(x + 2, y + 2, bw - 4, 3);                                      // lit top edge
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + 2, y + bh - 5, bw - 4, 3);                                       // shaded bottom edge
      if (r() < 0.25) { g.fillStyle = `rgba(0,0,0,${0.1 + r() * 0.15})`; g.fillRect(x + 2 + r() * 30, y + 2, 20 + r() * 20, bh - 4); }
    }
    speckle(g, r, 500);
  },
  // riveted metal plates with bevelled edges and scratches
  metal(g, r) {
    g.fillStyle = gray(0.84); g.fillRect(0, 0, SIZE, SIZE);
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      const x = i * 128, y = j * 128; g.fillStyle = gray(0.78 + r() * 0.16); g.fillRect(x + 4, y + 4, 120, 120);
      g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillRect(x + 4, y + 4, 120, 3); g.fillRect(x + 4, y + 4, 3, 120);
      g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(x + 4, y + 121, 120, 3); g.fillRect(x + 121, y + 4, 3, 120);
      for (const [bx, by] of [[14, 14], [114, 14], [14, 114], [114, 114]]) bolt(g, x + bx, y + by, 3.5);
      g.strokeStyle = gray(0.62); g.lineWidth = 2; g.beginPath(); g.moveTo(x + 24, y + 24); g.lineTo(x + 104, y + 104); g.moveTo(x + 104, y + 24); g.lineTo(x + 24, y + 104); g.stroke();   // X brace
    }
    g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 1;
    for (let i = 0; i < 40; i++) { const x = r() * SIZE, y = r() * SIZE; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 50, y + (r() - 0.5) * 8); g.stroke(); }
    speckle(g, r, 500);
  },
  // shipping container: corrugated ribs inside a frame
  container(g, r) {
    g.fillStyle = gray(0.9); g.fillRect(0, 0, SIZE, SIZE);
    for (let i = 0; i < 16; i++) { const x = i * 16; const gr = g.createLinearGradient(x, 0, x + 16, 0); gr.addColorStop(0, gray(1.0)); gr.addColorStop(0.5, gray(0.78)); gr.addColorStop(1, gray(0.55)); g.fillStyle = gr; g.fillRect(x, 8, 16, SIZE - 16); }
    g.fillStyle = gray(0.45); g.fillRect(0, 0, SIZE, 8); g.fillRect(0, SIZE - 8, SIZE, 8);
    g.fillStyle = gray(0.3); g.fillRect(0, 0, 4, SIZE); g.fillRect(SIZE - 4, 0, 4, SIZE);
    for (let i = 0; i < 18; i++) { g.fillStyle = `rgba(90,40,10,${0.06 + r() * 0.1})`; g.fillRect(r() * SIZE, 8 + r() * 150, 3 + r() * 6, 20 + r() * 90); }   // rust runs
    speckle(g, r, 500);
  },
  // yellow/black style hazard stripes for the ramps (the tint decides the colours)
  hazard(g, r) {
    g.fillStyle = gray(1.0); g.fillRect(0, 0, SIZE, SIZE);
    g.fillStyle = gray(0.38);
    for (let i = -2; i < 8; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64 + 32, 0); g.lineTo(i * 64 + 32 + SIZE, SIZE); g.lineTo(i * 64 + SIZE, SIZE); g.closePath(); g.fill(); }
    g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(0, 0, SIZE, 6); g.fillRect(0, SIZE - 6, SIZE, 6);
    speckle(g, r, 700, 0, 0.18);
  },
  // grippy diamond plate (ramps, decks)
  plate(g, r) {
    g.fillStyle = gray(0.7); g.fillRect(0, 0, SIZE, SIZE);
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
      const x = i * 32 + (j % 2 ? 16 : 0), y = j * 32, a = (i + j) % 2 ? 0.6 : -0.6;
      g.save?.(); g.translate?.(x + 16, y + 16); g.rotate?.(a);
      g.fillStyle = gray(1.0); g.fillRect(-10, -3, 20, 6); g.fillStyle = gray(0.4); g.fillRect(-10, 3, 20, 2);
      g.restore?.();
    }
    speckle(g, r, 400);
  },
};

const cache = new Map();
/** A repeating texture of `kind`. `repeat` > 1 makes the pattern smaller (for geometry whose UVs are already in metres, pass 1 / tile). */
export function patternTexture(kind, repeat = 1) {
  const key = kind + '@' + repeat;
  if (cache.has(key)) return cache.get(key);
  const [c, g] = canvas();
  (KINDS[kind] || KINDS.metal)(g, rng(kind.length * 7919 + kind.charCodeAt(0) * 31));
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat !== 1) t.repeat?.set(repeat, repeat);
  cache.set(key, t);
  return t;
}

/** Metres covered by one repeat of each pattern. */
export const TILE = { floor: 4, wall: 7, brick: 2.4, metal: 3, container: 2, hazard: 1.6, plate: 1.6 };
export const SURFACE = { floor: { rough: 0.95, metal: 0.0 }, wall: { rough: 0.9, metal: 0.05 }, brick: { rough: 0.92, metal: 0.0 }, metal: { rough: 0.45, metal: 0.55 }, container: { rough: 0.6, metal: 0.35 }, hazard: { rough: 0.7, metal: 0.2 }, plate: { rough: 0.5, metal: 0.5 } };
