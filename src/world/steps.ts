// SPDX-License-Identifier: GPL-3.0-or-later
//
// Large pieces of work are written as generators that stop between small steps. They can be run to the
// end at once, or a little at a time while the player uses the first screen.
import * as THREE from 'three';

/** Runs all steps at once. */
export function finish<T>(job: Generator<void, T>): T {
  for (;;) {
    const r = job.next();
    if (r.done) return r.value;
  }
}

/** How long the page may be held before clicks and drawing get their turn. */
const SLICE_MS = 8;

const channel = typeof MessageChannel === 'undefined' ? null : new MessageChannel();
const waiting: Array<() => void> = [];
if (channel) channel.port1.onmessage = () => waiting.shift()?.();

/** Lets clicks and drawing have their turn. Unlike a timer it is not slowed down in a tab out of sight. */
export function breathe(): Promise<void> {
  return new Promise((r) => {
    if (!channel) return void setTimeout(r, 0);
    waiting.push(r);
    channel.port2.postMessage(0);
  });
}

/** Runs the steps in short slices with breaks between them. `onSlice` is called at each break. */
export async function inSlices<T>(job: Generator<void, T>, onSlice?: () => void): Promise<T> {
  for (;;) {
    const until = performance.now() + SLICE_MS;
    do {
      const r = job.next();
      if (r.done) return r.value;
    } while (performance.now() < until);
    onSlice?.();
    await breathe();
  }
}

/**
 * Waits until the graphics chip has done all it was given. Any question to it before then would hold the
 * page until the answer comes, for seconds on a slow one.
 */
export async function graphicsCaughtUp(renderer: THREE.WebGLRenderer): Promise<void> {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!done) return;
  gl.flush();
  while (!gl.isContextLost() && gl.getSyncParameter(done, gl.SYNC_STATUS) !== gl.SIGNALED) {
    await new Promise((r) => setTimeout(r, 5));
  }
  gl.deleteSync(done);
}

/**
 * Finishes the shaders that have been asked for, one a step. Where the browser cannot say whether they are
 * ready, each holds the page at its first use, and the first drawing would use them all.
 */
export function* finishShadersSteps(renderer: THREE.WebGLRenderer): Generator<void, void> {
  for (const program of [...(renderer.info.programs ?? [])]) {
    program.getUniforms();
    yield;
  }
}

/** Hands the pictures on everything in sight to the graphics chip, one a step. The first drawing would send them all at once. */
export function* uploadTexturesSteps(renderer: THREE.WebGLRenderer, scene: THREE.Scene): Generator<void, void> {
  const textures = new Set<THREE.Texture>();
  scene.traverseVisible((o) => {
    const m = (o as THREE.Mesh).material;
    for (const material of Array.isArray(m) ? m : m ? [m] : []) {
      // Some are only known to the shader, which has them once it is prepared
      const { uniforms = {} } = renderer.properties.get(material) as { uniforms?: Record<string, THREE.IUniform> };
      for (const v of [...Object.values(material), ...Object.values(uniforms).map((u) => u.value as unknown)]) {
        if (v instanceof THREE.Texture && v.image && !v.isRenderTargetTexture) textures.add(v);
      }
    }
  });
  for (const t of textures) {
    renderer.initTexture(t);
    yield;
  }
}
