// SPDX-License-Identifier: GPL-3.0-or-later
//
// The lamps of the drones: one point each, all in a single draw.
import * as THREE from 'three';
import type { DroneFleet } from '../sim/droneShow';

export interface DroneLights {
  /** Its x is the right of the picture, y is up and z is towards the viewer; its scale is half the width in metres. */
  points: THREE.Points;
  update: (camera: THREE.PerspectiveCamera, viewHeightPx: number) => void;
}

export function buildDroneLights(fleet: DroneFleet): DroneLights {
  const geo = new THREE.BufferGeometry();
  const at = new THREE.BufferAttribute(fleet.at, 3).setUsage(THREE.DynamicDrawUsage);
  const colour = new THREE.BufferAttribute(fleet.colour, 3).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', at);
  geo.setAttribute('aColour', colour);
  const uFocal = { value: 900 };
  const uLeast = { value: 6 };
  const material = new THREE.ShaderMaterial({
    uniforms: { uFocal, uLeast }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: /* glsl */ `
      attribute vec3 aColour; uniform float uFocal; uniform float uLeast; varying vec3 vCol;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        if (max(aColour.r, max(aColour.g, aColour.b)) < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        // The lamp with the shine round it is about seven metres across
        gl_PointSize = clamp(7.0 * uFocal / max(1.0, -mv.z), uLeast, 64.0);
        vCol = aColour;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vCol;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        if (r > 1.0) discard;
        float core = exp(-r * r * 26.0);
        float shine = (1.0 - r) * (1.0 - r) * 0.2;
        gl_FragColor = vec4(vCol * (core * 1.25 + shine) + vec3(core * core * 0.4) * max(vCol.r, max(vCol.g, vCol.b)), 1.0);
      }`,
  });
  const points = new THREE.Points(geo, material);
  points.name = 'drones';
  points.frustumCulled = false;
  points.renderOrder = 33;
  points.visible = false;
  return {
    points,
    update: (camera, viewHeightPx) => {
      points.visible = fleet.flying;
      if (!fleet.flying) return;
      at.needsUpdate = true;
      colour.needsUpdate = true;
      uFocal.value = viewHeightPx / 2 / Math.tan((camera.fov * Math.PI) / 360);
      uLeast.value = Math.max(6, viewHeightPx / 120);
    },
  };
}
