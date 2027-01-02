// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from 'three';
import { CAST_FUNCTIONS, createCabShadow, type CabShadow } from './cabShadow';

/**
 * Daylight inside the driving cab, worked out per pixel instead of with shadow maps.
 *
 * Direct sun is traced to where it would leave the cab: through a window it lights the surface,
 * through bodywork it does not, so patches of sun slide over the desk as the train turns. Sky light
 * falls off with distance from the windows. Cab space is +X right, +Y up, -Z ahead, with the
 * driver's eye above the origin.
 */
export interface CabLight {
  /** Patches a material so it is lit as part of the cab. */
  apply: <T extends THREE.MeshStandardMaterial>(mat: T) => T;
  /** Patches a pane, which needs no more than its tint and a sheen where it is seen at a slant. */
  glass: <T extends THREE.MeshBasicMaterial>(mat: T) => T;
  /** Patches a display, so that daylight greys its black a little, more so towards the top. */
  screen: <T extends THREE.MeshBasicMaterial>(mat: T) => T;
  /** Patches a lit material that carries lettering, so that it stays crisp when seen small. */
  print: <T extends THREE.MeshStandardMaterial>(mat: T) => T;
  /** Call once the camera is final for the frame. */
  sync: (camera: THREE.Camera, cabWorld: THREE.Matrix4) => void;
  /** Ceiling lamp and glow from the displays. */
  setLamps: (lamp: number, glow: number) => void;
  /** How bright the sky is that glass mirrors, 0 to 1. */
  setVeil: (k: number) => void;
  /** What things on the desk throw on it. */
  shadow: CabShadow;
}

const FUNCTIONS = /* glsl */ `
uniform mat4 uViewToCab;
uniform vec3 uCabLamp;
uniform vec3 uCabGlow;

float cabRect( vec2 p, vec2 lo, vec2 hi, float soft ) {
  vec2 a = smoothstep( lo - soft, lo + soft, p ) * ( 1.0 - smoothstep( hi - soft, hi + soft, p ) );
  return a.x * a.y;
}

/** 1 where a ray from p towards the light leaves through glass, 0 where the body stops it. */
float cabSun( vec3 p, vec3 d ) {
  float top = d.y > 0.0 ? ( 3.16 - p.y ) / max( d.y, 1e-4 ) : 1e4;
  float side = ( 1.34 - sign( d.x ) * p.x ) / max( abs( d.x ), 1e-4 );
  // The windscreen leans back, so its plane moves towards the driver with height
  float gap = max( 0.0, p.z - 0.53 * ( p.y - 2.05 ) + 1.46 );
  float close = d.z - 0.53 * d.y;
  float front = close < 0.0 ? gap / -close : 1e4;
  float t = max( 0.0, min( top, min( side, front ) ) );
  vec3 h = p + d * t;
  if ( front <= top && front <= side ) {
    float overDesk = smoothstep( 1.95, 2.1, p.y );
    return overDesk * cabRect( h.xy, vec2( -0.94, 2.1 ), vec2( 0.94, 3.02 ), 0.02 );
  }
  if ( side <= top ) {
    float quarter = cabRect( h.zy, vec2( -0.72, 2.27 ), vec2( 0.5, 2.96 ), 0.02 );
    float door = cabRect( h.zy, vec2( 1.12, 2.0 ), vec2( 1.58, 2.76 ), 0.02 );
    return max( quarter, door );
  }
  return 0.0;
}

float cabWindow( vec3 p, vec3 n, vec3 centre, vec3 inward, float area ) {
  vec3 l = centre - p;
  float d2 = dot( l, l );
  l /= sqrt( d2 );
  float a = max( 0.0, dot( n, l ) * 0.8 + 0.2 );
  float b = max( 0.0, -dot( l, inward ) ) * 0.75 + 0.25;
  return area * a * b / ( 3.1416 * d2 * 0.6 + area );
}

float cabSky( vec3 p, vec3 n ) {
  float s = 0.34
    + 3.6 * cabWindow( p, n, vec3( 0.0, 2.6, -1.2 ), vec3( 0.0, -0.47, 0.88 ), 2.0 )
    + 2.3 * cabWindow( p, n, vec3( -1.33, 2.6, -0.1 ), vec3( 1.0, 0.0, 0.0 ), 0.85 )
    + 2.3 * cabWindow( p, n, vec3( 1.33, 2.6, -0.1 ), vec3( -1.0, 0.0, 0.0 ), 0.85 );
  // The desk keeps the sky off the footwell
  float well = ( 1.0 - smoothstep( 1.55, 2.02, p.y ) ) * ( 1.0 - smoothstep( -0.4, 0.5, p.z ) );
  return s * ( 1.0 - 0.72 * well );
}
`;

const AMBIENT = /* glsl */ `
{
  vec3 cabP = ( uViewToCab * vec4( - vViewPosition, 1.0 ) ).xyz;
  vec3 cabN = normalize( mat3( uViewToCab ) * normal );
  float sky = cabSky( cabP, cabN );
  // Light that has bounced off the lining loses most of the sky's blue
  float grey = dot( reflectedLight.indirectDiffuse, vec3( 0.3, 0.5, 0.2 ) ) / max( 1e-4, dot( material.diffuseColor, vec3( 0.3, 0.5, 0.2 ) ) );
  reflectedLight.indirectDiffuse = mix( reflectedLight.indirectDiffuse, grey * material.diffuseColor * vec3( 1.005, 1.0, 0.99 ), 0.65 ) * sky;
  reflectedLight.indirectSpecular *= min( 1.0, sky * 0.45 );
  vec3 up = vec3( 0.0, 3.1, 0.5 ) - cabP;
  float lamp = ( max( 0.0, dot( cabN, normalize( up ) ) ) * 0.85 + 0.15 ) / ( 0.7 + dot( up, up ) );
  vec3 scr = vec3( 0.0, 2.24, -0.68 ) - cabP;
  float glow = max( 0.0, dot( cabN, normalize( scr ) ) * 0.7 + 0.3 ) / ( 0.12 + dot( scr, scr ) );
  reflectedLight.indirectDiffuse += BRDF_Lambert( material.diffuseColor ) * ( uCabLamp * lamp + uCabGlow * glow );
}
`;

/** Takes the next sharper of the small copies of a picture, half a step early. */
const CRISP = THREE.ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )', 'texture2D( map, vMapUv, -0.6 )');

const SUN_CALL = 'getDirectionalLightInfo( directionalLight, directLight );';

export function createCabLight(): CabLight {
  const shadow = createCabShadow();
  const uniforms = {
    ...shadow.uniforms,
    uViewToCab: { value: new THREE.Matrix4() },
    uCabLamp: { value: new THREE.Color(0, 0, 0) },
    uCabGlow: { value: new THREE.Color(0, 0, 0) },
    uCabVeil: { value: new THREE.Color(0, 0, 0) },
  };
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  if (!chunk.includes(SUN_CALL)) throw new Error('cabLight: three.js light chunk has changed');
  // The sun is the first directional light; the sky fill light only leaks in a little
  const lights = chunk.replace(
    SUN_CALL,
    `${SUN_CALL}
    #if UNROLLED_LOOP_INDEX == 0
      vec3 sunP = ( uViewToCab * vec4( - vViewPosition, 1.0 ) ).xyz;
      float sunIn = cabSun( sunP, normalize( mat3( uViewToCab ) * directLight.direction ) );
      if ( sunIn > 0.003 ) sunIn *= cabCast( sunP, normalize( mat3( uViewToCab ) * nonPerturbedNormal ) );
      directLight.color *= sunIn;
      // Where no sun comes in, the shadow map need not be read
      directLight.visible = sunIn > 0.003;
    #else
      directLight.color *= 0.12;
    #endif`
  );
  const world = new THREE.Matrix4();
  const lit = <T extends THREE.MeshStandardMaterial>(mat: T, crisp: boolean): T => {
      mat.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, uniforms);
        if (crisp) sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', CRISP);
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', `#include <common>\n${FUNCTIONS}${CAST_FUNCTIONS}`)
          .replace('#include <lights_fragment_begin>', lights)
          .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${AMBIENT}`);
      };
      mat.customProgramCacheKey = () => (crisp ? 'cab-print' : 'cab-light');
      return mat;
  };

  return {
    shadow,
    apply: (mat) => lit(mat, false),
    print: (mat) => lit(mat, true),
    glass: (mat) => {
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uCabVeil = uniforms.uCabVeil;
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying float vSheen;')
          .replace('#include <project_vertex>', `#include <project_vertex>
            float slant = 1.0 - abs( dot( normalize( normalMatrix * normal ), normalize( mvPosition.xyz ) ) );
            vSheen = 0.015 + 0.5 * slant * slant * slant * slant;`);
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vSheen;\nuniform vec3 uCabVeil;')
          .replace('#include <opaque_fragment>', `float through = ( 1.0 - diffuseColor.a ) * ( 1.0 - vSheen );
            outgoingLight = ( outgoingLight * diffuseColor.a + uCabVeil * vSheen ) / max( 1e-3, 1.0 - through );
            diffuseColor.a = 1.0 - through;
            #include <opaque_fragment>`);
      };
      mat.customProgramCacheKey = () => 'cab-glass';
      return mat;
    },
    screen: (mat) => {
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uCabVeil = uniforms.uCabVeil;
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 uCabVeil;')
          .replace('#include <map_fragment>', CRISP)
          .replace('#include <opaque_fragment>', 'outgoingLight += uCabVeil * ( 0.012 + 0.02 * vMapUv.y * vMapUv.y );\n#include <opaque_fragment>');
      };
      mat.customProgramCacheKey = () => 'cab-screen';
      return mat;
    },
    sync: (camera, cabWorld) => {
      world.copy(cabWorld).invert();
      uniforms.uViewToCab.value.multiplyMatrices(world, camera.matrixWorld);
    },
    setLamps: (lamp, glow) => {
      uniforms.uCabLamp.value.setRGB(1, 0.93, 0.82).multiplyScalar(lamp);
      uniforms.uCabGlow.value.setRGB(0.55, 0.85, 1).multiplyScalar(glow);
    },
    setVeil: (k) => void uniforms.uCabVeil.value.setRGB(0.78, 0.9, 1).multiplyScalar(k),
  };
}
