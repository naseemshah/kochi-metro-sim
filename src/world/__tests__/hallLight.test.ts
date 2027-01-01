// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { lightHall, litByHall } from '../hallLight';
import { mirrorSkyline } from '../trainFinish';

const compiled = (m: THREE.MeshStandardMaterial) => {
  const sh = {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  m.onBeforeCompile(sh as unknown as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer);
  return sh;
};

describe('the light of a station on trains', () => {
  it('goes into the shader once, after what the train mirrors of the open sky', () => {
    const { fragmentShader: f } = compiled(litByHall(mirrorSkyline(new THREE.MeshStandardMaterial())));
    expect(f.match(/uniform vec3 uHallMid;/g)).toHaveLength(1);
    expect(f.indexOf('float skyline')).toBeGreaterThan(-1);
    expect(f.indexOf('vec3 hallP')).toBeGreaterThan(f.indexOf('float skyline'));
    expect(f.indexOf('vec3 hallP')).toBeLessThan(f.indexOf('#include <lights_fragment_end>'));
  });

  it('is the same for every material of every train, and keeps their programs apart', () => {
    const plain = litByHall(new THREE.MeshStandardMaterial());
    const glossy = litByHall(mirrorSkyline(new THREE.MeshStandardMaterial()));
    const [a, b] = [compiled(plain), compiled(glossy)];
    lightHall({ x: 1, y: 2, z: 3, rx: 0, rz: 1, half: 35, tubes: 4.5 }, 0.5);
    for (const { uniforms } of [a, b]) {
      expect(uniforms.uHallLight.value).toBe(0.5);
      expect((uniforms.uHallShape.value as THREE.Vector4).toArray()).toEqual([0, 1, 35, 4.5]);
    }
    expect(plain.customProgramCacheKey()).not.toBe(glossy.customProgramCacheKey());
    lightHall({ x: 0, y: 0, z: 0, rx: 1, rz: 0, half: 35, tubes: 4 }, 0);
  });
});
