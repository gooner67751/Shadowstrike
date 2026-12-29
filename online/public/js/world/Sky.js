import * as THREE from 'three';
import { SKY_VERT, SKY_FRAG } from './skyShader.js';

/** A night sky dome with a moon, stars and an aurora. It is drawn first, without depth, and follows the camera,
 *  so it always looks infinitely far away and never gets clipped by the camera's far plane. */
export function buildSky(scene) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), mat);
  mesh.frustumCulled = false; mesh.renderOrder = -1000;
  scene.add(mesh);
  return {
    mesh,
    update(camPos, seconds) { mesh.position.set(camPos.x, camPos.y, camPos.z); mat.uniforms.uTime.value = seconds; },
  };
}
