// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from 'three';
import { ARM_PARS, type ArmPose } from './cabDriver';

/**
 * Shadows that the things on the driving desk, and the driver's arms, throw in direct sun.
 *
 * The shadow map of the scene covers 230 m, 11 cm to a pixel, which is no use for a knob. This one covers only
 * the desk, 2 to 3 mm to a pixel, and is drawn in the space of the cab. There the sun stands still as long as
 * the track is straight, so the picture is kept and drawn again only when the sun or something on the desk has moved.
 */
export interface CabShadow {
  uniforms: { uCastMap: THREE.IUniform; uCastFrom: THREE.IUniform; uCastOn: THREE.IUniform };
  /** Makes the map itself. Nothing in the cab may be drawn before: its shaders cannot do without one. */
  prepare: (renderer: THREE.WebGLRenderer) => void;
  /** Something that never moves, given in cab space. */
  addFixed: (geometry: THREE.BufferGeometry) => void;
  /** Something that moves; its place is read from the mesh itself. The driver has a pose as well. */
  addMoving: (mesh: THREE.Mesh, pose?: ArmPose) => void;
  /** Call when a moving part has moved. */
  touch: () => void;
  /** Draws the map if it is out of date. `sun` is the way to the sun in cab space, null while there is none. */
  update: (renderer: THREE.WebGLRenderer, sun: THREE.Vector3 | null, cab: THREE.Object3D) => void;
  /** How many times the map has been drawn. */
  readonly draws: number;
  dispose: () => void;
}

const SIZE = 1024;
/** What can be in shadow: the desk, and the driver's lap. */
const BOX = new THREE.Box3(new THREE.Vector3(-1.12, 1.84, -0.98), new THREE.Vector3(1.12, 2.5, 0.3));
/** The sun turns this much, in radians, before the map is drawn again: 2 mm at the height of the lever. */
const TURN = 0.006;

export const CAST_FUNCTIONS = /* glsl */ `
uniform highp sampler2DShadow uCastMap;
uniform mat4 uCastFrom;
uniform float uCastOn;

/** 1 in the sun, 0 behind something on the desk. */
float cabCast( vec3 p, vec3 n ) {
  if ( uCastOn < 0.5 ) return 1.0;
  vec3 q = ( uCastFrom * vec4( p + n * 0.0025, 1.0 ) ).xyz;
  if ( any( lessThan( q, vec3( 0.0 ) ) ) || any( greaterThan( q, vec3( 1.0 ) ) ) ) return 1.0;
  const float r = 1.6 / ${SIZE.toFixed(1)};
  float s = texture( uCastMap, q );
  s += texture( uCastMap, q + vec3( r, r * 0.4, 0.0 ) );
  s += texture( uCastMap, q + vec3( -r * 0.4, r, 0.0 ) );
  s += texture( uCastMap, q + vec3( -r, -r * 0.4, 0.0 ) );
  s += texture( uCastMap, q + vec3( r * 0.4, -r, 0.0 ) );
  return s * 0.2;
}
`;

export function createCabShadow(): CabShadow {
  const target = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: true, generateMipmaps: false, format: THREE.RedFormat });
  const depth = new THREE.DepthTexture(SIZE, SIZE, THREE.UnsignedIntType);
  depth.compareFunction = THREE.LessEqualCompare;
  depth.minFilter = depth.magFilter = THREE.LinearFilter;
  target.depthTexture = depth;

  const scene = new THREE.Scene();
  scene.matrixWorldAutoUpdate = false;
  const camera = new THREE.OrthographicCamera();
  camera.matrixAutoUpdate = false;
  // Window posts and ceiling are left out: cabLight knows where the windows are, and more exactly
  const caster = (pose?: ArmPose) => new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    colorWrite: false,
    uniforms: pose ? { uArm: pose } : {},
    vertexShader: /* glsl */ `
      ${pose ? ARM_PARS : ''}
      varying vec3 vCab;
      void main() {
        vec4 cab = modelMatrix * ${pose ? 'armPose() *' : ''} vec4( position, 1.0 );
        vCab = cab.xyz;
        gl_Position = projectionMatrix * viewMatrix * cab;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vCab;
      void main() {
        if ( vCab.y > 2.56 || abs( vCab.x ) > 1.18 || vCab.z < -1.05 ) discard;
        gl_FragColor = vec4( 1.0 );
      }`,
  });
  const material = caster();
  const materials = [material];

  const moving: Array<{ from: THREE.Mesh; cast: THREE.Mesh }> = [];
  const uniforms = { uCastMap: { value: depth }, uCastFrom: { value: new THREE.Matrix4() }, uCastOn: { value: 0 } };
  const drawnFor = new THREE.Vector3();
  const inverse = new THREE.Matrix4();
  const corner = new THREE.Vector3();
  const eye = new THREE.Vector3();
  const mid = BOX.getCenter(new THREE.Vector3());
  const UP = new THREE.Vector3(0, 0, -1);
  const TO_MAP = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  let stale = true;
  let draws = 0;

  /** Fits the map round the desk as the sun sees it. */
  function aim(sun: THREE.Vector3): void {
    eye.copy(mid).addScaledVector(sun, 3);
    camera.matrixWorld.lookAt(eye, mid, UP).setPosition(eye);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    const fit = new THREE.Box3();
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? BOX.max.x : BOX.min.x, i & 2 ? BOX.max.y : BOX.min.y, i & 4 ? BOX.max.z : BOX.min.z);
      fit.expandByPoint(corner.applyMatrix4(camera.matrixWorldInverse));
    }
    camera.left = fit.min.x;
    camera.right = fit.max.x;
    camera.bottom = fit.min.y;
    camera.top = fit.max.y;
    // Room towards the sun for what stands a little above the box
    camera.near = -fit.max.z - 0.4;
    camera.far = -fit.min.z;
    camera.updateProjectionMatrix();
    uniforms.uCastFrom.value.multiplyMatrices(TO_MAP, camera.projectionMatrix).multiply(camera.matrixWorldInverse);
  }

  return {
    uniforms,
    prepare: (renderer) => renderer.initRenderTarget(target),
    addFixed: (geometry) => {
      const m = new THREE.Mesh(geometry, material);
      m.matrixAutoUpdate = false;
      m.frustumCulled = false;
      scene.add(m);
    },
    addMoving: (from, pose) => {
      if (pose) materials.push(caster(pose));
      const cast = new THREE.Mesh(from.geometry, pose ? materials[materials.length - 1] : material);
      cast.matrixAutoUpdate = false;
      cast.frustumCulled = false;
      scene.add(cast);
      moving.push({ from, cast });
    },
    touch: () => void (stale = true),
    update: (renderer, sun, cab) => {
      uniforms.uCastOn.value = sun ? 1 : 0;
      if (!sun || (!stale && drawnFor.distanceToSquared(sun) < TURN * TURN)) return;
      stale = false;
      draws++;
      drawnFor.copy(sun);
      aim(sun);
      cab.updateMatrixWorld(true);
      inverse.copy(cab.matrixWorld).invert();
      for (const { from, cast } of moving) {
        cast.visible = from.visible;
        cast.matrixWorld.multiplyMatrices(inverse, from.matrixWorld);
      }
      const before = renderer.getRenderTarget();
      const auto = renderer.shadowMap.autoUpdate;
      const clear = renderer.autoClear;
      renderer.shadowMap.autoUpdate = false;
      renderer.autoClear = true;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(before);
      renderer.shadowMap.autoUpdate = auto;
      renderer.autoClear = clear;
    },
    get draws() {
      return draws;
    },
    dispose: () => {
      target.dispose();
      depth.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
