// SPDX-License-Identifier: GPL-3.0-or-later
//
// What years of monsoon leave on the viaduct's concrete: dark streaks from every edge that water runs
// over, and a band of road dust on the feet of the piers. The pieces carry where the water comes from,
// and the concrete's own shader darkens them, so there is nothing more to draw.
import * as THREE from 'three';
import { seededRandom } from './geoKit';

/**
 * Carried by each corner of a piece: metres along the wall; 1 at the edge the water comes from, falling
 * to 0 where the longest streaks end; 1 at the ground, falling to 0 where the dust ends. All of it is 0
 * on pieces that do not have it, and leaves them clean.
 */
export const STAIN = 'rainStain';
export type Stain = [along: number, reach: number, dust: number];

/** Streaks on a wall end this far below its top, and on a pier this far below the deck. */
export const WALL_RUN_M = 2.6;
export const PIER_RUN_M = 6.5;
const DUST_M = 1.5;

export const reachAt = (downM: number, runM: number): number => 1 - downM / runM;
export const dustAt = (upM: number): number => 1 - upM / DUST_M;

/** The corner of a pier's crosshead, beam or base, from where it is and where it faces. */
export function pierStain(p: THREE.Vector3, n: THREE.Vector3, topY: number, groundY: number): Stain {
  // Water drips off an underside and leaves no streak there
  const upright = Math.abs(n.y) < 0.35;
  return [p.x * n.z - p.z * n.x, upright ? reachAt(topY - p.y, PIER_RUN_M) : 0, n.y > -0.35 ? dustAt(p.y - groundY) : 0];
}

const SIZE = 512;

/** One row of noise. Red and green: how far the water runs at this spot; blue: wet and dry stretches. */
export function streakRow(): Uint8Array {
  const rand = seededRandom(1907);
  const row = new Float32Array(SIZE * 4);
  const streaks = (channel: number, count: number, widest: number, longest: number): void => {
    for (let i = 0; i < count; i++) {
      const [mid, half] = [rand() * SIZE, 1.5 + rand() * rand() * widest];
      const long = longest * (0.25 + 0.75 * rand());
      for (let x = Math.ceil(mid - half); x <= mid + half; x++) {
        const at = ((x + SIZE) % SIZE) * 4 + channel;
        row[at] = Math.max(row[at], long * (1 - ((x - mid) / half) ** 2));
      }
    }
  };
  streaks(0, 34, 15, 1);
  streaks(1, 52, 7, 0.75);
  for (let x = 0; x < SIZE; x++) {
    const a = (x / SIZE) * Math.PI * 2;
    row[x * 4 + 2] = 0.5 + 0.22 * Math.sin(a * 3 + 1) + 0.16 * Math.sin(a * 7 + 4) + 0.12 * Math.sin(a * 13 + 2);
    row[x * 4 + 3] = 1;
  }
  return Uint8Array.from(row, (v) => Math.round(Math.min(1, v) * 255));
}

let shared: THREE.DataTexture | null = null;
function streakTexture(): THREE.DataTexture {
  if (!shared) {
    shared = new THREE.DataTexture(streakRow(), SIZE, 1);
    shared.wrapS = THREE.RepeatWrapping;
    shared.magFilter = THREE.LinearFilter;
    shared.minFilter = THREE.LinearMipmapLinearFilter;
    shared.generateMipmaps = true;
    shared.needsUpdate = true;
  }
  return shared;
}

/** Lets a concrete material show the stains that its pieces carry. */
export function stained<T extends THREE.Material>(material: T): T {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.uStreaks = { value: streakTexture() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec3 ${STAIN};\nvarying vec3 vStain;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvStain = ${STAIN};`);
    const mark = '#include <color_fragment>';
    if (!shader.fragmentShader.includes(mark)) throw new Error('rainStains: three.js colour chunk not found');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uStreaks;\nvarying vec3 vStain;')
      .replace(
        mark,
        `${mark}
        {
          // Three lengths that do not fit into one another, so that no stretch looks like the next
          float wide = texture2D(uStreaks, vec2(vStain.x / 11.0, 0.5)).r;
          float fine = texture2D(uStreaks, vec2(vStain.x / 3.7, 0.5)).g;
          float wet = texture2D(uStreaks, vec2(vStain.x / 97.0, 0.5)).b;
          float reach = clamp(vStain.y, 0.0, 1.0);
          float streak = smoothstep(0.0, 0.45, min(1.0, max(wide, fine) * (0.5 + 0.8 * wet)) - 1.0 + reach);
          float edge = 0.35 * smoothstep(0.88, 1.0, reach);
          diffuseColor.rgb *= mix(vec3(1.0), vec3(0.46, 0.47, 0.42), min(1.0, 0.8 * streak + edge));
          float dust = clamp(vStain.z, 0.0, 1.0);
          diffuseColor.rgb *= mix(vec3(1.0), vec3(0.60, 0.52, 0.43), 0.8 * smoothstep(0.0, 0.9, dust * (0.7 + 0.6 * fine)));
        }`
      );
  };
  material.customProgramCacheKey = () => `${key()}-stained`;
  return material;
}
