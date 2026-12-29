import * as THREE from 'three';

// Builds a weapon's 3D model from the plain-data parts in shared/weapons.js.
// Used by the first-person view model and by the lobby weapon previews.
export function buildWeaponModel(def) {
  const g = new THREE.Group();
  g.userData.mags = []; g.userData.pumps = [];
  for (const p of def.model.parts) {
    const mat = new THREE.MeshStandardMaterial({ color: p.c, roughness: 0.55, metalness: 0.35 });
    let geo;
    if (p.k === 'b') geo = new THREE.BoxGeometry(p.s[0], p.s[1], p.s[2]);
    else { geo = new THREE.CylinderGeometry(p.r, p.r, p.len, 14); geo.rotateX(Math.PI / 2); }
    const m = new THREE.Mesh(geo, mat);
    m.position.set(p.p[0], p.p[1], p.p[2]);
    m.userData.home = m.position.clone();
    g.add(m);
    if (p.tag === 'mag') g.userData.mags.push(m);
    if (p.tag === 'pump') g.userData.pumps.push(m);
  }
  const muzzle = new THREE.Object3D();
  muzzle.position.set(...def.model.muzzle);
  g.add(muzzle);
  g.userData.muzzle = muzzle;
  return g;
}
