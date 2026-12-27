// SPDX-License-Identifier: GPL-3.0-or-later
//
// Glow round bright things at night. It takes the finished frame, keeps what is bright, blurs it and
// adds it on top, so the way the game draws a frame does not have to change.
import * as THREE from 'three';

export interface NightGlow {
  /** Call after the frame is drawn. */
  draw: (renderer: THREE.WebGLRenderer) => void;
  dispose: () => void;
}

const LEVELS = [4, 8, 16, 32];

export function buildNightGlow(strength = 0.85): NightGlow {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const scene = new THREE.Scene();
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const vertexShader = 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, add = false): THREE.ShaderMaterial =>
    new THREE.ShaderMaterial({
      vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false,
      ...(add ? { transparent: true, blending: THREE.AdditiveBlending } : {}),
    });
  const bright = pass(/* glsl */ `
    uniform sampler2D tFrame; uniform vec2 uStep; varying vec2 vUv;
    vec3 keep(vec2 at) {
      vec3 c = texture2D(tFrame, at).rgb;
      float top = max(c.r, max(c.g, c.b));
      return c * smoothstep(0.52, 0.95, top);
    }
    void main() {
      vec3 c = keep(vUv + uStep * vec2(-1.0, -1.0)) + keep(vUv + uStep * vec2(1.0, -1.0)) + keep(vUv + uStep * vec2(-1.0, 1.0)) + keep(vUv + uStep);
      gl_FragColor = vec4(c * 0.25, 1.0);
    }`, { tFrame: { value: null }, uStep: { value: new THREE.Vector2() } });
  const blur = pass(/* glsl */ `
    uniform sampler2D tFrame; uniform vec2 uStep; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tFrame, vUv).rgb * 0.227;
      c += (texture2D(tFrame, vUv + uStep * 1.385).rgb + texture2D(tFrame, vUv - uStep * 1.385).rgb) * 0.316;
      c += (texture2D(tFrame, vUv + uStep * 3.231).rgb + texture2D(tFrame, vUv - uStep * 3.231).rgb) * 0.0703;
      gl_FragColor = vec4(c, 1.0);
    }`, { tFrame: { value: null }, uStep: { value: new THREE.Vector2() } });
  const add = pass(/* glsl */ `
    uniform sampler2D t0; uniform sampler2D t1; uniform sampler2D t2; uniform sampler2D t3; uniform float uStrength; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(t0, vUv).rgb * 0.34 + texture2D(t1, vUv).rgb * 0.42 + texture2D(t2, vUv).rgb * 0.5 + texture2D(t3, vUv).rgb * 0.5;
      gl_FragColor = vec4(c * uStrength, 1.0);
    }`, { t0: { value: null }, t1: { value: null }, t2: { value: null }, t3: { value: null }, uStrength: { value: strength } }, true);
  const mesh = new THREE.Mesh(tri, bright);
  mesh.frustumCulled = false;
  scene.add(mesh);

  const size = new THREE.Vector2();
  let frame: THREE.FramebufferTexture | null = null;
  let targets: Array<[THREE.WebGLRenderTarget, THREE.WebGLRenderTarget]> = [];
  const drop = (): void => {
    frame?.dispose();
    targets.flat().forEach((t) => t.dispose());
    targets = [];
  };
  function resize(): void {
    drop();
    frame = new THREE.FramebufferTexture(size.x, size.y);
    frame.minFilter = frame.magFilter = THREE.LinearFilter;
    targets = LEVELS.map((d) => {
      const make = (): THREE.WebGLRenderTarget => new THREE.WebGLRenderTarget(Math.max(2, Math.ceil(size.x / d)), Math.max(2, Math.ceil(size.y / d)), { depthBuffer: false });
      return [make(), make()];
    });
  }

  return {
    draw: (renderer) => {
      renderer.getDrawingBufferSize(size);
      if (!frame || frame.image.width !== size.x || frame.image.height !== size.y) resize();
      renderer.copyFramebufferToTexture(frame!);
      const { autoClear } = renderer;
      const shadows = renderer.shadowMap.autoUpdate;
      renderer.autoClear = false;
      renderer.shadowMap.autoUpdate = false;
      const run = (m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void => {
        mesh.material = m;
        renderer.setRenderTarget(to);
        renderer.render(scene, camera);
      };
      let from: THREE.Texture = frame!;
      targets.forEach(([a, b], i) => {
        // The first step keeps what is bright; the others only make it smaller
        if (i === 0) {
          bright.uniforms.tFrame.value = from;
          bright.uniforms.uStep.value.set(1 / size.x, 1 / size.y);
          run(bright, a);
        } else {
          blur.uniforms.tFrame.value = from;
          blur.uniforms.uStep.value.set(0.5 / a.width, 0);
          run(blur, a);
        }
        blur.uniforms.tFrame.value = a.texture;
        blur.uniforms.uStep.value.set(1 / a.width, 0);
        run(blur, b);
        blur.uniforms.tFrame.value = b.texture;
        blur.uniforms.uStep.value.set(0, 1 / a.height);
        run(blur, a);
        add.uniforms[`t${i}`].value = a.texture;
        from = a.texture;
      });
      run(add, null);
      renderer.autoClear = autoClear;
      renderer.shadowMap.autoUpdate = shadows;
    },
    dispose: () => {
      drop();
      for (const m of [bright, blur, add]) m.dispose();
      tri.dispose();
    },
  };
}
