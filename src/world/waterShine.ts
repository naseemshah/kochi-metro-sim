// SPDX-License-Identifier: GPL-3.0-or-later
//
// Fireworks on water. The sparks are drawn once more upside down into a small picture, which the
// water then shows, broken up by its ripples and drawn out towards the eye.
import * as THREE from 'three';

export interface WaterShine {
  /** Share of the full picture's size; 0 turns it off. */
  setScale: (k: number) => void;
  /** Draws the mirrored scene. Call before the frame itself. */
  draw: (renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) => void;
  /** No fireworks on the water. */
  dark: () => void;
  dispose: () => void;
}

export function buildWaterShine(waters: readonly THREE.MeshStandardMaterial[]): WaterShine {
  let scale = 0.4;
  const target = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
  const uniforms = { tShine: { value: target.texture as THREE.Texture }, uShine: { value: 0 }, uShineSize: { value: new THREE.Vector2(1, 1) } };
  for (const m of waters) {
    const before = m.onBeforeCompile;
    m.onBeforeCompile = (sh, renderer) => {
      before.call(m, sh, renderer);
      Object.assign(sh.uniforms, uniforms);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D tShine; uniform float uShine; uniform vec2 uShineSize;')
        .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
          if (uShine > 0.0) {
            vec2 at = gl_FragCoord.xy / uShineSize;
            vec2 ripple = (normal.xy - normalize(vNormal).xy) * 0.09;
            vec3 lit = vec3(0.0);
            // Water stretches a light into a streak
            for (int i = -3; i <= 3; i++) lit += texture2D(tShine, at + ripple * (1.0 + float(i) * 0.25) + vec2(0.0, float(i) * 0.013)).rgb * (1.0 - abs(float(i)) * 0.2);
            totalEmissiveRadiance += lit * lit * uShine * 0.55;
          }`);
    };
    m.needsUpdate = true;
  }
  const size = new THREE.Vector2();
  const black = new THREE.Color(0, 0, 0);
  const clear = new THREE.Color();
  return {
    setScale: (k) => { scale = k; },
    draw: (renderer, scene, camera) => {
      if (scale <= 0) {
        uniforms.uShine.value = 0;
        return;
      }
      renderer.getDrawingBufferSize(size);
      const [w, h] = [Math.max(2, Math.round(size.x * scale)), Math.max(2, Math.round(size.y * scale))];
      if (target.width !== w || target.height !== h) target.setSize(w, h);
      uniforms.uShineSize.value.copy(size);
      uniforms.uShine.value = 1;
      renderer.getClearColor(clear);
      const alpha = renderer.getClearAlpha();
      const shadows = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;
      renderer.setClearColor(black, 1);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.setClearColor(clear, alpha);
      renderer.shadowMap.autoUpdate = shadows;
    },
    dark: () => { uniforms.uShine.value = 0; },
    dispose: () => target.dispose(),
  };
}
