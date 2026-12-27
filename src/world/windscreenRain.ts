// SPDX-License-Identifier: GPL-3.0-or-later
//
// Rain on the driver's windscreen. Every drop has its own small square of glass and lands there
// again and again; one is seen only if it landed after a blade last went over that spot. So the
// blades clear the glass with nothing to remember from frame to frame.
import * as THREE from 'three';

export interface WiperSweep {
  /** The blades' pivots, in the cab's own frame. */
  pivots: [number, number];
  baseY: number;
  from: number;
  to: number;
  /** Angle at rest, how far they turn, and seconds for one sweep there and back. */
  rest: number;
  turn: number;
  periodSec: number;
}

export function buildWindscreenRain(glass: THREE.BufferGeometry, sweep: WiperSweep) {
  const u = {
    uTime: { value: 0 },
    uRain: { value: 0 },
    uPhase: { value: 0 },
    /** Seconds since the blades last went; they are at rest. */
    uParked: { value: 0 },
    uGlow: { value: new THREE.Color() },
    uShade: { value: new THREE.Color() },
    uPivots: { value: new THREE.Vector2(...sweep.pivots) },
    uArm: { value: new THREE.Vector3(sweep.baseY, sweep.from, sweep.to) },
    uSweep: { value: new THREE.Vector3(sweep.rest, sweep.turn, sweep.periodSec) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: u,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vAt;
      void main() {
        vAt = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vAt;
      uniform float uTime, uRain, uPhase, uParked;
      uniform vec2 uPivots;
      uniform vec3 uArm, uSweep, uGlow, uShade;

      vec3 hash(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
        q += dot(q, q.yxz + 33.33);
        return fract((q.xxy + q.yzz) * q.zyx);
      }
      // Seconds since a blade went over this spot
      float sinceWiped(vec2 p) {
        float best = 60.0;
        for (int i = 0; i < 2; i++) {
          vec2 d = p - vec2(i == 0 ? uPivots.x : uPivots.y, uArm.x);
          float l = length(d);
          float k = (atan(d.y, d.x) - uSweep.x) / uSweep.y;
          if (l < uArm.y || l > uArm.z || k < 0.0 || k > 1.0) continue;
          float at = acos(1.0 - 2.0 * k) / 6.2831853;
          best = min(best, min(fract(uPhase - at), fract(uPhase - 1.0 + at)) * uSweep.z + uParked);
        }
        return best;
      }
      // One size of drop: how much of it covers the point, and its slope there
      vec3 drops(vec2 p, float cell, float every, float share, float since) {
        vec2 g = p / cell;
        vec2 id = floor(g);
        vec3 h = hash(id + cell * 911.0);
        if (h.z > share) return vec3(0.0);
        float t = uTime / every + h.x * 7.0 + h.y;
        float age = fract(t) * every;
        if (age > since) return vec3(0.0);
        vec3 n = hash(id + floor(t) * 17.0 + 5.0);
        float r = 0.09 + 0.26 * n.z * n.z;
        vec2 d = fract(g) - (0.36 + 0.28 * n.xy);
        // Big drops hang a little, and end in a thin run of water
        d.y *= d.y > 0.0 ? 0.78 : 1.1;
        float a = smoothstep(r, r * 0.72, length(d)) * smoothstep(every, every * 0.85, age);
        return vec3(a, d / r);
      }
      void main() {
        if (uRain < 0.01) discard;
        float since = sinceWiped(vAt);
        float share = min(1.0, 0.08 + uRain * 1.0);
        float every = mix(12.0, 2.0, uRain);
        vec3 a = drops(vAt, 0.052, every * 1.3, share * 0.6, since);
        vec3 b = drops(vAt + 0.37, 0.026, every, share, since);
        vec3 c = drops(vAt + 0.71, 0.013, every * 0.8, share, since);
        vec3 d = a.x > 0.02 ? a : b.x > 0.02 ? b : c;
        // A drop shows the view upside down: sky at its foot, ground at its top
        float up = clamp(0.5 - d.z * 0.6, 0.0, 1.0);
        vec3 col = mix(uShade, uGlow, up);
        float rim = smoothstep(0.55, 1.0, length(d.yz));
        col = mix(col, uShade * 0.6, rim * 0.55);
        col += uGlow * smoothstep(0.3, 0.05, length(d.yz - vec2(-0.3, 0.42))) * 0.3;
        float alpha = d.x * (0.3 + 0.28 * rim);
        // Water between the drops, where the blades have not been for a while
        float film = uRain * uRain * 0.2 * smoothstep(0.0, 1.4, since);
        col = mix(uGlow * 0.92, col, d.x);
        gl_FragColor = vec4(col, max(alpha, film));
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(glass, mat);
  mesh.renderOrder = 6;
  mesh.visible = false;
  let rain = 0;
  return {
    mesh,
    /** `rain` from 0 to 1. */
    set: (k: number, night: boolean) => {
      // The first drops fall on clean glass
      if (rain <= 0.01 && k > 0.01) u.uParked.value = 0;
      rain = k;
      mesh.visible = k > 0.01;
      u.uRain.value = k;
      u.uGlow.value.set(night ? '#4d6472' : '#dfe9ec').multiplyScalar(night ? 1 : 1 - 0.3 * k);
      u.uShade.value.set(night ? '#0b1317' : '#3e4d50');
    },
    update: (phase: number, dt: number) => {
      if (rain <= 0.01) return;
      // Long numbers lose their fine steps on the graphics card
      u.uTime.value = (u.uTime.value + dt) % 3600;
      u.uParked.value = phase > 0 ? 0 : Math.min(60, u.uParked.value + dt);
      u.uPhase.value = phase;
    },
  };
}
