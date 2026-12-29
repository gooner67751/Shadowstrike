import * as THREE from 'three';

// Owns the WebGL renderer, scene, and camera. Handles resize.
export class GameRenderer {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.autoClear = false;   // we clear manually so the weapon can be drawn on top
    this.onResize = null;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(80, 1, 0.05, 400);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.onResize?.(this.camera.aspect);
  }

  /** Draw the world, then (optionally) an overlay scene (first-person weapon) with a fresh depth buffer. */
  render(overlayScene = null, overlayCamera = null) {
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    if (overlayScene) {
      this.renderer.clearDepth();
      this.renderer.render(overlayScene, overlayCamera);
    }
  }
}
