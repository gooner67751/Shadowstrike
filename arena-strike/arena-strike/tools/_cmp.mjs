import { register } from 'node:module';
register('./loader.mjs', import.meta.url);
const ctx = new Proxy(function () {}, { get: () => ctx, apply: () => ctx, set: () => true });
globalThis.document ||= { createElement: () => ({ getContext: () => ctx }) };
export async function buildArenaForCompare() {
  const { buildTestArena } = await import('../public/js/world/TestArena.js');
  const { Scene } = await import('./three-stub.mjs');
  return buildTestArena(new Scene()).world;
}
