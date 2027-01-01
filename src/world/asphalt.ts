// SPDX-License-Identifier: GPL-3.0-or-later
//
// Asphalt dries to a worn grey. The roads are painted in the dark colours they have at night and in the
// rain; on a dry day they are lifted from there, all by the same amount, so that no joint between two
// roads shows. The lines on them are bright already and stay as they are.
import type * as THREE from 'three';

/** 1 on a dry day, 0 at night or on a wet road. */
const dry = { value: 1 };

export function dryness(night: boolean, wet: number): number {
  return night ? 0 : 1 - Math.max(0, Math.min(1, wet));
}

/** Call when the weather changes; it counts for every road. */
export function setAsphaltWeather(night: boolean, wet: number): void {
  dry.value = dryness(night, wet);
}

/** Makes a road material dry with the weather. Other changes to its shader must keep this one. */
export function asphalt<T extends THREE.Material>(material: T): T {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uAsphaltDry = dry;
    const mark = '#include <color_fragment>';
    if (!shader.fragmentShader.includes(mark)) throw new Error('asphalt: three.js colour chunk not found');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uAsphaltDry;')
      .replace(
        mark,
        `${mark}
        // More red than blue: in the shade only the blue sky lights it
        float asphaltDark = 1.0 - smoothstep(0.12, 0.4, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)));
        diffuseColor.rgb += vec3(0.085, 0.078, 0.069) * (uAsphaltDry * asphaltDark);`
      );
  };
  material.customProgramCacheKey = () => 'asphalt';
  return material;
}
