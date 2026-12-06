// A small fake of the Three.js API surface this project uses, so client code can run headlessly in Node
// (arena checks, smoke tests). It does real vector math but renders nothing.
export const meshes = [];
export const stats = { renders: 0, clears: 0, depthClears: 0 };

export class Vector3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
  clone() { return new Vector3(this.x, this.y, this.z); }
  add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
  sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
  addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; }
  multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
  divideScalar(s) { return this.multiplyScalar(1 / s); }
  length() { return Math.hypot(this.x, this.y, this.z); }
  distanceTo(v) { return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z); }
  normalize() { const l = this.length() || 1; return this.divideScalar(l); }
  setScalar(s) { this.x = this.y = this.z = s; return this; }
}
export class Quaternion { setFromUnitVectors() { return this; } }
class Euler { constructor() { this.x = 0; this.y = 0; this.z = 0; this.order = 'XYZ'; } set(x, y, z, o) { this.x = x; this.y = y; this.z = z; if (o) this.order = o; return this; } copy(e) { this.x = e.x; this.y = e.y; this.z = e.z; return this; } }

export class Object3D {
  constructor() { this.position = new Vector3(); this.scale = new Vector3(1, 1, 1); this.rotation = new Euler(); this.quaternion = new Quaternion(); this.children = []; this.visible = true; this.userData = {}; }
  add(...c) { for (const x of c) { this.children.push(x); x.parent = this; } return this; }
  remove(c) { this.children = this.children.filter((x) => x !== c); return this; }
  getWorldPosition(v) { return v.copy(this.position); }
  localToWorld(v) { return v; }
  updateMatrixWorld() {}
  rotateZ() { return this; }
  lookAt() {}
}
export class Scene extends Object3D { constructor() { super(); this.background = null; this.fog = null; } }
export class Group extends Object3D {}
export class Fog { constructor() {} }
export class Color { constructor(c) { this.c = c; } clone() { return new Color(this.c); } lerp() { return this; } getHexString() { return '000000'; } setHex(h) { this.c = h; return this; } setRGB() { return this; } }
class Light extends Object3D { constructor(...a) { super(); this.args = a; this.intensity = 1; this.shadow = { mapSize: { set() {} }, camera: {} }; } }
export class HemisphereLight extends Light {}
export class DirectionalLight extends Light {}
export class PointLight extends Light {}
export class PerspectiveCamera extends Object3D {
  constructor(fov = 50, aspect = 1) { super(); this.fov = fov; this.aspect = aspect; }
  updateProjectionMatrix() {}
  getWorldDirection(v) { const { x: p, y: yw } = this.rotation; return v.set(-Math.sin(yw) * Math.cos(p), Math.sin(p), -Math.cos(yw) * Math.cos(p)); }
}
export class Material { constructor(o = {}) { Object.assign(this, o); this.color = new Color(o.color ?? 0); this.emissive = new Color(0); } }
export class MeshStandardMaterial extends Material {}
export class ShaderMaterial extends Material { constructor(o) { super(o); this.uniforms = o?.uniforms || {}; } }
export class MeshBasicMaterial extends Material { constructor(o) { super(o); this.basic = true; } }
export class LineBasicMaterial extends Material {}
export class PointsMaterial extends Material {}
export class SpriteMaterial extends Material {}
export class CanvasTexture { constructor(c) { this.image = c; this.wrapS = this.wrapT = 0; this.repeat = new Vector3(); this.offset = new Vector3(); } clone() { return this; } }
export class BufferAttribute { constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.needsUpdate = false; } }
export class BufferGeometry { constructor() { this.attributes = {}; } setAttribute(n, a) { this.attributes[n] = a; return this; } }
export class BoxGeometry extends BufferGeometry {
  constructor(w, h, d) { super(); this.params = { w, h, d }; const uv = new Array(24).fill(0).map(() => [0, 0]); this.attributes.uv = { getX: (i) => uv[i][0], getY: (i) => uv[i][1], setXY: (i, x, y) => { uv[i] = [x, y]; } }; }
  rotateX() { return this; } translate() { return this; }
}
export class CylinderGeometry extends BoxGeometry { constructor(r, r2, h) { super(r * 2, h, r * 2); } }
export class SphereGeometry extends BoxGeometry {}
export class PlaneGeometry extends BoxGeometry {}
export class ExtrudeGeometry extends BoxGeometry {}
export class EdgesGeometry extends BoxGeometry {}
export class Shape { moveTo() {} lineTo() {} closePath() {} }
export class Mesh extends Object3D { constructor(geometry, material) { super(); this.geometry = geometry; this.material = material; meshes.push(this); } }
export class LineSegments extends Object3D { constructor(g, m) { super(); this.geometry = g; this.material = m; } }
export class Points extends Object3D { constructor(g, m) { super(); this.geometry = g; this.material = m; } }
export class Sprite extends Object3D { constructor(m) { super(); this.material = m; } }
export class WebGLRenderer {
  constructor() { this.shadowMap = {}; this.domElement = {}; }
  setPixelRatio() {} setSize() {}
  clear() { stats.clears++; } clearDepth() { stats.depthClears++; }
  render() { stats.renders++; }
}
export const RepeatWrapping = 1000, SRGBColorSpace = 'srgb', PCFSoftShadowMap = 2, AdditiveBlending = 2, DoubleSide = 2;
export class RingGeometry extends BoxGeometry {}
