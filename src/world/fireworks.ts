// SPDX-License-Identifier: GPL-3.0-or-later
//
// Fireworks drawn on the graphics chip. Each spark is a short ribbon along its own path; the shader
// works out where it is from the time of the launch, so the game only sends a few numbers per shell.
import * as THREE from 'three';
import { BURN_SEC, SHELL_KINDS, type Shell } from '../sim/fireworkShow';

/** Most shells that can be drawn at once. */
export const SHELL_SLOTS = 44;
const SMOKE = 110;
const SMOKE_SEC = 26;
const WIND = new THREE.Vector3(2.1, 0.25, -1.3);

export interface FireLight {
  at: THREE.Vector3;
  colour: THREE.Color;
  /** 0 to about 1 near the line. */
  power: number;
}

export interface Fireworks {
  group: THREE.Group;
  /** The same sparks upside down under a water surface, for a picture that water can show. */
  mirrored: THREE.Scene;
  add: (shell: Shell) => void;
  clear: () => void;
  /** Sparks for each shell; the first thing to give up when frames get slow. */
  setSparks: (n: number) => void;
  setGlow: (level: number) => void;
  setWaterLevel: (y: number) => void;
  update: (now: number, camera: THREE.PerspectiveCamera, viewHeightPx: number) => void;
  /** The two bursts that light the city most, seen from a place. */
  lights: readonly [FireLight, FireLight];
  dispose: () => void;
}

const MOTION = /* glsl */ `
  #define SLOTS ${SHELL_SLOTS}
  uniform vec4 uA[SLOTS]; // burst point, time of the burst
  uniform vec4 uB[SLOTS]; // launch point, time of the launch
  uniform vec4 uC[SLOTS]; // first colour, kind
  uniform vec4 uD[SLOTS]; // second colour, size
  uniform vec4 uE[SLOTS]; // seed, burn time, bright, slowness
  uniform float uNow;
  uniform float uWater;
  uniform vec3 uWind;
  float hash(float n, float seed) { return fract(sin(n * 12.9898 + seed * 7.233) * 43758.5453); }
  vec3 seen(vec3 p) {
    #ifdef MIRRORED
      p.y = 2.0 * uWater - p.y;
    #endif
    return p;
  }`;

const SPARK_VERTEX = /* glsl */ `
  ${MOTION}
  uniform float uSparks;
  uniform vec2 uHalf;     // half the picture, in pixels
  uniform float uFocal;   // pixels per metre at one metre
  uniform float uThin;    // thinnest ribbon, in pixels
  varying vec3 vCol; varying float vSide;

  // Launch speed, pull and drag of one star, and how long its trail glows behind it
  vec3 v0; float drag; float pull; float trail;
  vec3 fall(vec3 from, float t) {
    float e = 1.0 - exp(-drag * t);
    vec3 p = from + v0 * e / drag;
    p.y -= pull * (t - e / drag) / drag;
    return p + uWind * t * t / (t + 1.5);
  }

  void main() {
    int slot = gl_InstanceID / int(uSparks);
    float i = float(gl_InstanceID - slot * int(uSparks));
    vec4 A = uA[slot]; vec4 B = uB[slot]; vec4 C = uC[slot]; vec4 D = uD[slot]; vec4 E = uE[slot];
    int kind = int(C.w + 0.5);
    float seed = E.x;
    float along = position.x;
    float h1 = hash(i, seed), h2 = hash(i + 311.7, seed), h3 = hash(i + 74.3, seed);
    vec3 col = vec3(0.0);
    vec3 p = A.xyz, q = A.xyz;
    float width = 0.3;
    bool on = false;

    if (kind == 5) {
      // A fountain: stars leave the ground all the time it plays
      float period = 1.25;
      float age = fract((uNow - B.w) / period + h1) * period;
      float born = uNow - age;
      if (born > B.w && born < A.w) {
        on = true;
        float up = sqrt(19.6 * D.w) * (0.62 + 0.38 * h2);
        float turn = h3 * 6.2832;
        vec3 v = vec3(cos(turn) * up * 0.17, up, sin(turn) * up * 0.17);
        float a0 = max(0.0, age - along * 0.16), a1 = max(0.0, a0 - 0.02);
        p = B.xyz + v * a0 - vec3(0.0, 4.9 * a0 * a0, 0.0);
        q = B.xyz + v * a1 - vec3(0.0, 4.9 * a1 * a1, 0.0);
        if (p.y < B.y) on = false;
        width = 0.075;
        float x = age / period;
        col = mix(vec3(1.0, 0.94, 0.8), C.rgb, smoothstep(0.0, 0.5, x)) * (1.0 - x * 0.75) * 1.5;
        col *= 0.55 + 0.9 * step(0.45, hash(floor(uNow * 26.0) + i, seed));
      }
    } else if (kind == 12) {
      // Comets from the ground, one after the other, spread like a fan towards the player
      float arm = mod(i, 9.0), j = floor(i / 9.0), many = uSparks / 9.0;
      float turnOrder = fract(seed);
      float order = turnOrder < 0.35 ? arm : turnOrder < 0.7 ? 8.0 - arm : abs(arm - 4.0) * 1.6;
      float lag = j < 1.0 ? 0.0 : pow(j / many, 1.15) * 1.15 + h1 * 0.05;
      float t = (uNow - B.w) / E.w - order * 0.17 - lag;
      float speed = sqrt(30.0 * D.w);
      float x = t / (speed / 15.0);
      if (t > 0.0 && x < 1.15) {
        on = true;
        vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), cameraPosition - B.xyz));
        float lean = (arm - 4.0) * 0.15;
        vec3 v = (side * sin(lean) + vec3(0.0, cos(lean), 0.0)) * speed;
        float a0 = max(0.0, t - along * (j < 1.0 ? 0.3 : 0.08)), a1 = max(0.0, a0 - 0.02);
        // What the comet drops hangs in the air and spreads
        vec3 off = (vec3(h1, h2, h3) - 0.5) * lag * 5.0 - vec3(0.0, lag * lag * 3.0, 0.0);
        p = B.xyz + v * a0 - vec3(0.0, 7.5 * a0 * a0, 0.0) + off;
        q = B.xyz + v * a1 - vec3(0.0, 7.5 * a1 * a1, 0.0) + off;
        vec3 star = mod(arm, 2.0) < 1.0 ? C.rgb : D.rgb;
        width = j < 1.0 ? 0.85 : 0.42;
        col = j < 1.0 ? mix(star, vec3(1.0), 0.25) * 2.4
          : mix(star, vec3(1.0, 0.8, 0.45), 0.35) * 2.3 * (1.0 - lag / 1.25) * (0.35 + 1.1 * step(0.5, hash(floor(uNow * 24.0) + i, seed)));
        col *= 1.0 - smoothstep(0.85, 1.15, x);
      }
    } else if (uNow < A.w) {
      // On its way up, dropping a few sparks
      if (i < 16.0 && uNow > B.w) {
        on = true;
        float dur = A.w - B.w;
        float lag = i < 1.0 ? 0.0 : (0.03 + i * 0.045);
        float t0 = uNow - B.w - lag * E.w - along * (i < 1.0 ? 0.32 : 0.05) * E.w;
        if (t0 < 0.0) t0 = 0.0;
        float u = t0 / dur, u1 = max(0.0, u - 0.01);
        p = mix(B.xyz, A.xyz, 1.0 - pow(1.0 - u, 1.7));
        q = mix(B.xyz, A.xyz, 1.0 - pow(1.0 - u1, 1.7));
        vec3 sway = vec3(sin(u * 9.0 + seed), 0.0, cos(u * 8.0 + seed)) * 0.7;
        p += sway; q += sway;
        vec3 off = vec3(h1 - 0.5, -2.2 * lag, h2 - 0.5) * lag * 5.0;
        p += off; q += off;
        width = i < 1.0 ? 0.32 : 0.12;
        col = vec3(1.0, 0.74, 0.42) * (i < 1.0 ? 1.15 : 0.6 * (1.0 - i / 16.0));
      }
    } else {
      float t = (uNow - A.w) / E.w;
      float life = E.y * (0.72 + 0.4 * h1);
      if (t < life) {
        on = true;
        // Evenly spread over the ball, then shaken a little
        float y = 1.0 - 2.0 * (i + 0.5) / uSparks;
        float turn = i * 2.399963 + seed;
        vec3 dir = vec3(sqrt(1.0 - y * y) * cos(turn), y, sqrt(1.0 - y * y) * sin(turn));
        dir = normalize(dir + (vec3(h1, h2, h3) - 0.5) * 0.22);
        float speed = 0.93 + 0.12 * h2;
        bool heart = false;
        drag = 1.55; pull = 4.2; trail = 0.26; width = 0.34;
        if (kind == 0) {
          heart = mod(i, 5.0) < 1.0;
          if (heart) speed = 0.42 + 0.06 * h3;
        } else if (kind == 1) {
          speed = 0.5 + 0.5 * sqrt(h2); drag = 1.15; pull = 6.4; trail = 1.7; width = 0.27;
        } else if (kind == 2) {
          float arm = floor(h1 * 15.0);
          float ay = 1.0 - 2.0 * (arm + 0.5) / 15.0;
          float at = arm * 2.399963 + seed;
          dir = normalize(vec3(sqrt(1.0 - ay * ay) * cos(at), ay + 0.24, sqrt(1.0 - ay * ay) * sin(at)) + (vec3(h2, h3, fract(h2 * 9.1)) - 0.5) * 0.09);
          speed = 0.62 + 0.4 * h3; drag = 1.25; pull = 6.0; trail = 0.95; width = 0.42;
        } else if (kind == 3) {
          float a = 6.2832 * (i + 0.4 * h1) / uSparks;
          float tilt = 0.5 + hash(3.0, seed) * 0.9, spin = hash(5.0, seed) * 6.2832;
          vec3 r = vec3(cos(a), sin(a) * sin(tilt), sin(a) * cos(tilt));
          dir = vec3(r.x * cos(spin) - r.z * sin(spin), r.y, r.x * sin(spin) + r.z * cos(spin));
          heart = mod(i, 4.0) < 1.0;
          speed = heart ? 0.46 : 1.0; drag = 1.6; pull = 3.2; trail = 0.22;
        } else if (kind == 4) {
          drag = 1.7; pull = 3.4; trail = 0.12; width = 0.3; speed = 0.55 + 0.5 * h2;
        } else if (kind == 6) {
          // A full ball of long tails
          speed = 0.86 + 0.18 * h2; drag = 1.35; pull = 4.4; trail = 1.15; width = 0.4;
        } else if (kind == 7) {
          // A ball with a ring round it
          heart = mod(i, 5.0) < 2.0;
          speed = heart ? 0.46 + 0.05 * h2 : 1.08 + 0.04 * h3;
          if (!heart) {
            float a = 6.2832 * h1, tilt = 0.24 + hash(3.0, seed) * 0.3, lean = (hash(5.0, seed) - 0.5) * 1.1;
            vec3 toEye = normalize(vec3(cameraPosition.x - A.x, 0.0, cameraPosition.z - A.z));
            vec3 side = vec3(toEye.z, 0.0, -toEye.x);
            vec3 upward = toEye * cos(tilt) + vec3(0.0, sin(tilt), 0.0);
            vec3 flat1 = side * cos(lean) + vec3(0.0, sin(lean), 0.0);
            dir = flat1 * cos(a) + upward * sin(a);
          }
          drag = 1.55; pull = 2.8; trail = 0.3; width = 0.5;
        } else if (kind == 8) {
          // A few stars that each break into four
          float arm = mod(i, 14.0);
          float ay = 1.0 - 2.0 * (arm + 0.5) / 14.0;
          float at = arm * 2.399963 + seed;
          dir = vec3(sqrt(1.0 - ay * ay) * cos(at), ay, sqrt(1.0 - ay * ay) * sin(at));
          speed = 0.78; drag = 1.35; pull = 3.6; trail = 0.45; width = 0.44;
        } else if (kind == 9) {
          // Stars that hang and blink
          speed = 0.25 + 0.8 * sqrt(h2); drag = 1.9; pull = 2.0; trail = 0.03; width = 1.0;
        } else if (kind == 10 || kind == 11) {
          // Shapes, turned towards whoever is watching
          vec3 toEye = normalize(cameraPosition - A.xyz);
          vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), toEye));
          vec3 upward = cross(toEye, side);
          vec2 shape;
          if (kind == 10) {
            float a = 6.2832 * (i + h1 * 0.5) / uSparks;
            shape = vec2(16.0 * pow(sin(a), 3.0), 13.0 * cos(a) - 5.0 * cos(2.0 * a) - 2.0 * cos(3.0 * a) - cos(4.0 * a) + 2.0) / 16.5;
            heart = mod(i, 3.0) < 1.0;
            if (heart) shape *= 0.58;
            pull = 1.6;
          } else {
            float f = sqrt((floor(i / 5.0) + h1) / (uSparks / 5.0));
            float a = mod(i, 5.0) * 1.2566 + f * 2.7 * (fract(seed) < 0.5 ? 1.0 : -1.0) + seed;
            shape = vec2(cos(a), sin(a)) * (0.1 + 0.95 * f) + (vec2(h2, h3) - 0.5) * 0.05;
            heart = f < 0.45;
            pull = 1.8;
          }
          dir = side * shape.x + upward * shape.y;
          speed = 1.0; drag = 1.9; trail = 0.24; width = 0.6;
        }
        v0 = dir * speed * D.w * drag * 1.05;
        float t0 = max(0.0, t - along * trail), t1 = max(0.0, t0 - 0.015);
        p = fall(A.xyz, t0); q = fall(A.xyz, t1);
        if (kind == 8) {
          float fork = mod(floor(i / 14.0), 4.0) * 1.5708 + 0.785;
          vec3 a = normalize(cross(dir, vec3(0.31, 0.9, 0.27))), b = cross(dir, a);
          vec3 out4 = (a * cos(fork) + b * sin(fork)) * D.w * 0.46 * (0.72 + 0.28 * h2);
          p += out4 * (1.0 - exp(-2.6 * max(0.0, t0 - 0.8)));
          q += out4 * (1.0 - exp(-2.6 * max(0.0, t1 - 0.8)));
        }
        float x = t / life;
        vec3 star = heart ? D.rgb : mix(C.rgb, D.rgb, smoothstep(0.42, 0.68, x) * (kind == 1 ? 0.0 : 0.85));
        star = mix(star, vec3(1.0, 0.95, 0.86), exp(-t * 9.0) * 0.6);
        star = mix(star, vec3(0.95, 0.32, 0.07), smoothstep(0.7, 1.0, x) * 0.8);
        float glow = (1.0 - smoothstep(0.55, 1.0, x)) * (1.2 + 0.9 * exp(-t * 4.0));
        if (kind == 8) {
          // Before they break, many stars lie on top of each other
          glow *= mix(0.22, 1.35, smoothstep(0.8, 0.95, t));
          star = mix(vec3(1.0, 0.8, 0.45), D.rgb, smoothstep(0.8, 1.1, t));
        } else if (kind == 9) {
          glow = (1.0 - smoothstep(0.8, 1.0, x)) * (0.14 + 3.0 * step(0.66, hash(floor(uNow * 8.0 + h3 * 8.0) + i * 2.3, seed)));
          star = mix(C.rgb, D.rgb, step(0.75, h1) * 0.8);
        } else if (kind == 6) {
          // Its tails all cross in the middle at first
          glow *= 0.5 + 0.5 * smoothstep(0.2, 1.3, t);
        } else if (kind == 7 || kind >= 10) {
          glow *= 1.45;
        }
        if (kind == 1 || kind == 2) glow *= 0.62 + 0.75 * step(0.5, hash(floor(uNow * 22.0) + i * 3.1 + floor(along * 8.0), seed));
        if (kind == 4) {
          float at = 0.75 + h3 * 1.5;
          float pop = step(at, t) * step(0.66, hash(floor(uNow * 30.0) + i * 1.7, seed));
          glow = mix(glow * 0.55, pop * 3.2 * (1.0 - smoothstep(0.7, 1.0, x)), step(at, t));
          star = mix(star, vec3(1.0, 0.92, 0.72), step(at, t));
        }
        col = star * glow * mix(0.72, 1.0, E.z);
        width *= 0.72 + D.w / 160.0;
      }
    }
    if (!on) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vCol = vec3(0.0); vSide = 0.0; return; }

    col *= pow(1.0 - along, 1.35);
    vec4 c0 = projectionMatrix * viewMatrix * vec4(seen(p), 1.0);
    vec4 c1 = projectionMatrix * viewMatrix * vec4(seen(q), 1.0);
    if (c0.w < 0.4 || c1.w < 0.4) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vCol = vec3(0.0); vSide = 0.0; return; }
    vec2 way = (c0.xy / c0.w - c1.xy / c1.w) * uHalf;
    way = length(way) > 1e-4 ? normalize(way) : vec2(0.0, 1.0);
    float px = width * uFocal / c0.w;
    // Thinner than a pixel would shimmer: keep the width and dim it instead
    float wide = max(px, uThin);
    col *= max(0.42, min(1.0, px / uThin));
    vec2 shift = vec2(-way.y, way.x) * position.y * wide * 1.5;
    // A round end in front of the head
    shift += way * (along < 0.001 ? wide * 0.8 : 0.0);
    c0.xy += shift / uHalf * c0.w;
    gl_Position = c0;
    vCol = col;
    vSide = position.y;
  }`;

const SPARK_FRAGMENT = /* glsl */ `
  varying vec3 vCol; varying float vSide;
  void main() {
    vec3 c = vCol * exp(-vSide * vSide * 4.2) * 1.5;
    // Brighter than white runs over into the other colours
    c += max(0.0, max(c.r, max(c.g, c.b)) - 1.0) * 0.45;
    gl_FragColor = vec4(1.0 - exp(-c * 1.35), 1.0);
  }`;

const HALO_VERTEX = /* glsl */ `
  ${MOTION}
  uniform float uGlow;
  varying vec2 vAt; varying vec3 vCol; varying float vHeart;
  void main() {
    vec4 A = uA[gl_InstanceID]; vec4 C = uC[gl_InstanceID]; vec4 D = uD[gl_InstanceID]; vec4 E = uE[gl_InstanceID];
    int kind = int(C.w + 0.5);
    float t = (uNow - A.w) / E.w;
    vec3 p = A.xyz;
    float size = D.w * 1.55, k = 0.0;
    vHeart = 0.0;
    if (kind == 5) {
      p.y += D.w * 0.5; size = D.w * 1.3;
      k = uNow > uB[gl_InstanceID].w && uNow < A.w ? 0.32 : 0.0;
    } else if (t > 0.0 && kind != 12) {
      k = 0.5 * exp(-t * (kind == 1 ? 0.75 : 1.5)) * smoothstep(0.0, 0.05, t) * mix(0.35, 1.0, E.z);
      p += vec3(0.0, -t * t * 1.2, 0.0) + uWind * t * 0.5;
      vHeart = 0.65 * E.z * exp(-t * 9.0) * smoothstep(0.0, 0.03, t);
    }
    if (k * uGlow < 0.004) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec4 mv = viewMatrix * vec4(seen(p), 1.0);
    mv.xy += position.xy * size;
    vAt = position.xy;
    vCol = mix(C.rgb, D.rgb, 0.25) * k * uGlow;
    gl_Position = projectionMatrix * mv;
  }`;

const HALO_FRAGMENT = /* glsl */ `
  varying vec2 vAt; varying vec3 vCol; varying float vHeart;
  void main() {
    float r = length(vAt);
    if (r > 1.0) discard;
    float soft = (1.0 - r) * (1.0 - r);
    vec3 c = vCol * soft * soft + vec3(1.0, 0.95, 0.85) * vHeart * exp(-r * r * 160.0);
    gl_FragColor = vec4(c, 1.0);
  }`;

const SMOKE_VERTEX = /* glsl */ `
  attribute vec4 aPuff;   // place, size
  attribute vec4 aLook;   // colour, thickness
  attribute float aTurn;
  varying vec2 vAt; varying vec4 vLook;
  void main() {
    if (aLook.a < 0.002) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec4 mv = viewMatrix * vec4(aPuff.xyz, 1.0);
    float c = cos(aTurn), s = sin(aTurn);
    mv.xy += mat2(c, s, -s, c) * position.xy * aPuff.w;
    vAt = position.xy;
    vLook = aLook;
    gl_Position = projectionMatrix * mv;
  }`;

const SMOKE_FRAGMENT = /* glsl */ `
  varying vec2 vAt; varying vec4 vLook;
  float h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float n(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    float r = length(vAt);
    if (r > 1.0) discard;
    float cloud = n(vAt * 2.3 + vLook.a * 40.0) * 0.65 + n(vAt * 5.1) * 0.35;
    float a = smoothstep(1.0, 0.15, r + (cloud - 0.5) * 0.7) * vLook.a;
    gl_FragColor = vec4(vLook.rgb * (0.7 + 0.6 * cloud), a);
  }`;

interface Puff {
  x: number; y: number; z: number;
  born: number;
  size: number;
  grow: number;
  turn: number;
  thick: number;
}

export function buildFireworks(): Fireworks {
  const group = new THREE.Group();
  group.name = 'fireworks';
  const mirrored = new THREE.Scene();
  const vec4s = (): THREE.Vector4[] => Array.from({ length: SHELL_SLOTS }, () => new THREE.Vector4());
  const shared = {
    uA: { value: vec4s() }, uB: { value: vec4s() }, uC: { value: vec4s() }, uD: { value: vec4s() }, uE: { value: vec4s() },
    uNow: { value: 0 }, uWater: { value: 0.22 }, uWind: { value: WIND }, uSparks: { value: 240 }, uGlow: { value: 1 },
    uHalf: { value: new THREE.Vector2(800, 450) }, uFocal: { value: 900 }, uThin: { value: 1.3 },
  };
  const additive = (vertexShader: string, fragmentShader: string, upsideDown: boolean): THREE.ShaderMaterial =>
    new THREE.ShaderMaterial({
      uniforms: shared, vertexShader, fragmentShader, defines: upsideDown ? { MIRRORED: '' } : {},
      transparent: true, depthWrite: false, depthTest: !upsideDown, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    });

  // A ribbon: x runs from the head of the spark to the end of its trail, y across it
  const PIECES = 9;
  const strip: number[] = [];
  const strips: number[] = [];
  for (let i = 0; i <= PIECES; i++) {
    strip.push(i / PIECES, -1, 0, i / PIECES, 1, 0);
    if (i < PIECES) strips.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const ribbon = new THREE.InstancedBufferGeometry();
  ribbon.setAttribute('position', new THREE.Float32BufferAttribute(strip, 3));
  ribbon.setIndex(strips);
  ribbon.instanceCount = 0;
  const quad = new THREE.InstancedBufferGeometry();
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  quad.instanceCount = 0;

  const materials: THREE.Material[] = [];
  for (const down of [false, true]) {
    for (const [geo, vertex, fragment, order] of [[quad, HALO_VERTEX, HALO_FRAGMENT, 31], [ribbon, SPARK_VERTEX, SPARK_FRAGMENT, 32]] as const) {
      const material = additive(vertex, fragment, down);
      materials.push(material);
      const mesh = new THREE.Mesh(geo, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      (down ? mirrored : group).add(mesh);
    }
  }

  // ---- smoke ------------------------------------------------------------------------------
  const cloud = new THREE.InstancedBufferGeometry();
  cloud.setAttribute('position', quad.attributes.position);
  cloud.setIndex(quad.index);
  const puffAt = new THREE.InstancedBufferAttribute(new Float32Array(SMOKE * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const puffLook = new THREE.InstancedBufferAttribute(new Float32Array(SMOKE * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const puffTurn = new THREE.InstancedBufferAttribute(new Float32Array(SMOKE), 1).setUsage(THREE.DynamicDrawUsage);
  cloud.setAttribute('aPuff', puffAt);
  cloud.setAttribute('aLook', puffLook);
  cloud.setAttribute('aTurn', puffTurn);
  cloud.instanceCount = 0;
  const smokeMat = new THREE.ShaderMaterial({ vertexShader: SMOKE_VERTEX, fragmentShader: SMOKE_FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  materials.push(smokeMat);
  const smoke = new THREE.Mesh(cloud, smokeMat);
  smoke.frustumCulled = false;
  smoke.renderOrder = 30;
  group.add(smoke);
  const puffs: Puff[] = [];

  let shells: Shell[] = [];
  const smoked = new Set<Shell>();
  const lights: [FireLight, FireLight] = [0, 1].map(() => ({ at: new THREE.Vector3(), colour: new THREE.Color(), power: 0 })) as [FireLight, FireLight];
  /** Which shell each light follows, so that a light does not jump between two bursts. */
  const follows: [Shell | null, Shell | null] = [null, null];

  /** How strongly a shell shines on its surroundings now. */
  const shine = (sh: Shell, now: number): number => {
    if (!sh.bright || sh.kind === 'fan') return 0;
    const t = (now - sh.burstAt) / sh.slow;
    if (t < 0) return 0;
    const slowBurn = sh.kind === 'willow' ? 0.85 : sh.kind === 'chrysanthemum' ? 1.3 : 1.7;
    return Math.min(1, t / 0.07) * Math.exp(-t * slowBurn) * (0.55 + sh.size / 130);
  };

  function smokeFrom(sh: Shell): void {
    for (let i = 0; i < 3; i++) {
      if (puffs.length >= SMOKE) puffs.shift();
      const a = sh.seed + i * 2.1;
      puffs.push({
        x: sh.at[0] + Math.cos(a) * sh.size * 0.42, y: sh.at[1] + Math.sin(a * 1.7) * sh.size * 0.3, z: sh.at[2] + Math.sin(a) * sh.size * 0.42,
        born: sh.burstAt + 0.5, size: sh.size * 0.42, grow: sh.size * 0.032, turn: a, thick: 0.13 * Math.min(1, sh.size / 50),
      });
    }
  }

  const tint = new THREE.Color();
  function drawSmoke(now: number): void {
    while (puffs.length && now - puffs[0].born > SMOKE_SEC) puffs.shift();
    puffs.forEach((p, i) => {
      const age = Math.max(0, now - p.born);
      const x = p.x + WIND.x * age;
      const y = p.y + WIND.y * age;
      const z = p.z + WIND.z * age;
      puffAt.setXYZW(i, x, y, z, p.size + p.grow * age);
      puffTurn.setX(i, p.turn + age * 0.014);
      // Unlit smoke is the colour of the night sky, so it is only seen while something lights it
      tint.setRGB(0.09, 0.14, 0.19);
      let lit = 0;
      for (const sh of shells) {
        const k = shine(sh, now) / (1 + ((sh.at[0] - x) ** 2 + (sh.at[1] - y) ** 2 + (sh.at[2] - z) ** 2) / 3600);
        if (k < 0.01) continue;
        lit += k;
        const [r, g, b] = sh.colours[0];
        tint.r += r * k * 0.55;
        tint.g += g * k * 0.55;
        tint.b += b * k * 0.55;
      }
      puffLook.setXYZW(i, tint.r, tint.g, tint.b, p.thick * (0.3 + Math.min(1, lit * 1.6)) * Math.min(1, age / 2.5) * (1 - age / SMOKE_SEC));
    });
    cloud.instanceCount = puffs.length;
    for (const a of [puffAt, puffLook, puffTurn]) a.needsUpdate = true;
    smoke.visible = puffs.length > 0;
  }

  function drawLights(now: number, eye: THREE.Vector3): void {
    const reach = (sh: Shell): number => shine(sh, now) / (1 + ((sh.at[0] - eye.x) ** 2 + (sh.at[2] - eye.z) ** 2) / 130000);
    for (const k of [0, 1] as const) {
      const had = follows[k];
      const other = follows[1 - k];
      const now0 = had && shells.includes(had) ? reach(had) : 0;
      if (now0 < 0.05) {
        let best: Shell | null = null;
        let most = 0.05;
        for (const sh of shells) {
          const p = sh === other ? 0 : reach(sh);
          if (p > most) [best, most] = [sh, p];
        }
        follows[k] = best;
      }
      const sh = follows[k];
      lights[k].power = sh ? reach(sh) : 0;
      if (!sh) continue;
      lights[k].at.fromArray(sh.at);
      const [r, g, b] = sh.colours[0];
      lights[k].colour.setRGB(r * 0.75 + 0.25, g * 0.75 + 0.25, b * 0.75 + 0.25);
    }
  }

  return {
    group,
    mirrored,
    lights,
    add: (shell) => {
      if (shells.length >= SHELL_SLOTS) shells.shift();
      shells.push(shell);
    },
    clear: () => {
      shells = [];
      smoked.clear();
      puffs.length = 0;
      follows[0] = follows[1] = null;
      lights[0].power = lights[1].power = 0;
    },
    setSparks: (n) => { shared.uSparks.value = n; },
    setGlow: (level) => { shared.uGlow.value = level; },
    setWaterLevel: (y) => { shared.uWater.value = y; },
    update: (now, camera, viewHeightPx) => {
      shells = shells.filter((sh) => {
        if (sh.endAt >= now) return true;
        smoked.delete(sh);
        return false;
      });
      shells.forEach((sh, i) => {
        if (now > sh.burstAt && sh.kind !== 'fountain' && sh.kind !== 'fan' && !smoked.has(sh)) {
          smoked.add(sh);
          smokeFrom(sh);
        }
        const [c, d] = sh.colours;
        shared.uA.value[i].set(sh.at[0], sh.at[1], sh.at[2], sh.burstAt);
        shared.uB.value[i].set(sh.from[0], sh.from[1], sh.from[2], sh.launchAt);
        shared.uC.value[i].set(c[0], c[1], c[2], SHELL_KINDS.indexOf(sh.kind));
        shared.uD.value[i].set(d[0], d[1], d[2], sh.size);
        shared.uE.value[i].set(sh.seed, BURN_SEC[sh.kind], sh.bright ? 1 : 0, sh.slow);
      });
      shared.uNow.value = now;
      ribbon.instanceCount = shells.length * shared.uSparks.value;
      quad.instanceCount = shells.length;
      shared.uHalf.value.set((viewHeightPx * camera.aspect) / 2, viewHeightPx / 2);
      shared.uFocal.value = viewHeightPx / 2 / Math.tan((camera.fov * Math.PI) / 360);
      shared.uThin.value = Math.max(1.05, viewHeightPx / 860);
      drawSmoke(now);
      drawLights(now, camera.position);
    },
    dispose: () => {
      for (const g of [ribbon, quad, cloud]) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
