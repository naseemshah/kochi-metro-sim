// SPDX-License-Identifier: GPL-3.0-or-later
//
// The light of a station on the trains that stand in it. The surfaces of a station glow by themselves, and the two
// real lamps hang between the tracks, so without this the side of a train that faces its platform is lit by nothing,
// and its steel mirrors the night sky. Here the two rows of tubes over the platform edges shine on it, and it
// mirrors them and the bright hall around. One hall at a time is lit: the one nearest to the train that is driven.
import * as THREE from 'three';

export interface Hall {
  /** Middle of the hall, at the height of the rails. */
  x: number;
  y: number;
  z: number;
  /** Unit vector across the tracks. */
  rx: number;
  rz: number;
  /** Half the length of the platforms. */
  half: number;
  /** From the middle of the hall to a row of tubes. */
  tubes: number;
}

const TUBES_UP_M = 4.36;

const uniforms = {
  uHallMid: { value: new THREE.Vector3() },
  /** Across the tracks (x, z), half the length, and how far out the tubes hang. */
  uHallShape: { value: new THREE.Vector4(1, 0, 35, 4) },
  uHallLight: { value: 0 },
};

/** `strength` is 1 for a station lit at night or underground, less by day, and 0 without power. */
export function lightHall(hall: Hall, strength: number): void {
  uniforms.uHallMid.value.set(hall.x, hall.y, hall.z);
  uniforms.uHallShape.value.set(hall.rx, hall.rz, hall.half, hall.tubes);
  uniforms.uHallLight.value = strength;
}

const LIGHT = /* glsl */ `
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
if ( uHallLight > 0.0 ) {
  vec3 hallP = cameraPosition - uHallMid + ( vec4( - vViewPosition, 0.0 ) * viewMatrix ).xyz;
  vec2 hallAcross = uHallShape.xy;
  float hallIn = uHallLight * ( 1.0 - smoothstep( uHallShape.z - 3.0, uHallShape.z + 8.0, abs( dot( hallP.xz, vec2( - hallAcross.y, hallAcross.x ) ) ) ) );
  if ( hallIn > 0.0 ) {
    // The hall looks the same all along, so its cross-section is enough: x to the right, y up
    vec2 at = vec2( dot( hallP.xz, hallAcross ), hallP.y );
    vec3 facing = inverseTransformDirection( geometryNormal, viewMatrix );
    vec3 away = inverseTransformDirection( reflect( - geometryViewDir, geometryNormal ), viewMatrix );
    vec2 n = vec2( dot( facing.xz, hallAcross ), facing.y );
    vec2 r = vec2( dot( away.xz, hallAcross ), away.y );
    float flat_ = max( length( r ), 0.05 );
    // Roof and walls above, platforms and the dim track below
    float fill = mix( 0.16, 0.34, smoothstep( - 0.7, 0.7, n.y ) );
    float seen = mix( 0.1, 0.3, smoothstep( - 0.5, 0.35, r.y ) );
    float wide = 0.03 + material.roughness * 0.5;
    for ( int k = - 1; k <= 1; k += 2 ) {
      vec2 to = vec2( float( k ) * uHallShape.w, ${TUBES_UP_M.toFixed(2)} ) - at;
      float far = max( length( to ), 0.6 );
      to /= far;
      fill += 1.5 * max( 0.0, dot( n, to ) * 0.9 + 0.1 ) / far;
      // The gleam of the tubes: narrow and bright in lacquer, a broad sheen on steel
      float miss = acos( clamp( dot( r / flat_, to ), - 1.0, 1.0 ) ) / wide;
      seen += 0.16 * exp( - miss * miss ) / ( wide * far );
    }
    vec3 tint = vec3( 0.97, 1.0, 1.0 ) * hallIn;
    iblIrradiance += tint * fill * PI;
    radiance += tint * seen;
  }
}
#endif
`;

/** Lets the hall that `lightHall` names shine on a material, along with whatever else has been done to it. */
export function litByHall<M extends THREE.MeshStandardMaterial>(m: M): M {
  const before = m.onBeforeCompile;
  const key = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (sh, renderer) => {
    before.call(m, sh, renderer);
    Object.assign(sh.uniforms, uniforms);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uHallMid;\nuniform vec4 uHallShape;\nuniform float uHallLight;')
      .replace('#include <lights_fragment_end>', `${LIGHT}\n#include <lights_fragment_end>`);
  };
  m.customProgramCacheKey = () => `${key()}-hall`;
  return m;
}
