// SPDX-License-Identifier: GPL-3.0-or-later
//
// Commercial airliners (A320, A321, B737, B777, B787) on the 3-degree Runway 09 ILS final
// approach into Cochin International Airport, crossing overhead above the NH 544 / Airport metro
// viaduct near Nedumbassery-Athani (around c = 5690) with landing gear extended before touchdown.
import * as THREE from 'three';
import { isNight, isRain } from '../sim/weather';
import type { WeatherMode } from '../types';
import { disposeGroup } from './geoKit';

export interface ApproachPlanesSystem {
  group: THREE.Group;
  update: (elapsedSec: number) => void;
  setWeather: (mode: WeatherMode) => void;
  dispose: () => void;
}

interface AircraftSpec {
  type: 'A320' | 'A321' | 'B737' | 'B777' | 'B787';
  len: number;
  span: number;
  rad: number;
  tailHex: number;
  bellyHex: number;
  engR: number;
  widebody: boolean;
}

interface AircraftLights {
  strobes: THREE.Mesh[];
  beacons: THREE.Mesh[];
  nav: THREE.Mesh[];
  tail: THREE.Mesh[];
  landing: THREE.Mesh[];
}

const FLEET: readonly AircraftSpec[] = [
  { type: 'A320', len: 37.6, span: 35.8, rad: 1.98, tailHex: 0x0e3373, bellyHex: 0x0e3373, engR: 1.15, widebody: false },
  { type: 'B777', len: 73.9, span: 64.8, rad: 3.1, tailHex: 0xc81c28, bellyHex: 0xf4f5f6, engR: 1.85, widebody: true },
  { type: 'B787', len: 62.8, span: 60.1, rad: 2.88, tailHex: 0xb82234, bellyHex: 0x2c1b47, engR: 1.68, widebody: true },
  { type: 'A321', len: 44.5, span: 35.8, rad: 1.98, tailHex: 0xd94826, bellyHex: 0xd94826, engR: 1.15, widebody: false },
  { type: 'B737', len: 39.5, span: 35.8, rad: 1.88, tailHex: 0xf26422, bellyHex: 0x4b2473, engR: 1.08, widebody: false },
];

// Runway 09 threshold & heading derived from CIAL OSM runway data (public/data/airport_corridor.json)
const RWY_ORIGIN = { x: 3900.6, z: -4483.7 };
const RWY_DIR = { x: 0.9993, z: -0.0377 };
const APPROACH_START = -7600;
const ROLLOUT_END = 1850;
const LOOP_SPAN = ROLLOUT_END - APPROACH_START;
const GLIDE_TAN = Math.tan((3.0 * Math.PI) / 180);
const TCH_M = 15;
const AIR_SPEED_MS = 72;
// 180 seconds gives about 13 km of spacing at this approach speed.
const MIN_ARRIVAL_INTERVAL_SEC = 180;
const APPROACH_DURATION_SEC = LOOP_SPAN / AIR_SPEED_MS;
// Landing lights are used below 10,000 ft; this modeled final is entirely below that.
const LANDING_LIGHT_ALTITUDE_M = 3048;

function buildAircraftMesh(
  spec: AircraftSpec,
  mats: {
    fuse: THREE.Material;
    wing: THREE.Material;
    gear: THREE.Material;
    tyre: THREE.Material;
    glass: THREE.Material;
    landingLight: THREE.Material;
    navRed: THREE.Material;
    navGreen: THREE.Material;
    strobe: THREE.Material;
    beacon: THREE.Material;
    tailLight: THREE.Material;
  }
): { root: THREE.Group; tailMat: THREE.MeshStandardMaterial; lights: AircraftLights } {
  const root = new THREE.Group();
  const lights: AircraftLights = { strobes: [], beacons: [], nav: [], tail: [], landing: [] };
  const tailMat = new THREE.MeshStandardMaterial({ color: spec.tailHex, roughness: 0.42, metalness: 0.15 });
  const bellyMat = new THREE.MeshStandardMaterial({ color: spec.bellyHex, roughness: 0.46, metalness: 0.12 });
  const half = spec.span / 2;
  const bodyLen = spec.len * 0.72;

  // Main cylindrical fuselage, tapered nose & tailcone (+Z forward)
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(spec.rad, spec.rad, bodyLen, 14), mats.fuse);
  cyl.rotation.x = Math.PI / 2;
  root.add(cyl);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(spec.rad, spec.len * 0.15, 14), mats.fuse);
  nose.rotation.x = Math.PI / 2;
  nose.position.z = bodyLen / 2 + spec.len * 0.075;
  root.add(nose);

  const tailCone = new THREE.Mesh(new THREE.ConeGeometry(spec.rad, spec.len * 0.2, 14), bellyMat);
  tailCone.rotation.x = -Math.PI / 2;
  tailCone.position.z = -bodyLen / 2 - spec.len * 0.1;
  root.add(tailCone);

  // Cockpit windshield & lower livery belly accent
  const cockpit = new THREE.Mesh(new THREE.BoxGeometry(spec.rad * 1.1, spec.rad * 0.45, spec.rad * 1.1), mats.glass);
  cockpit.position.set(0, spec.rad * 0.45, bodyLen / 2 + spec.len * 0.02);
  root.add(cockpit);

  // Swept left & right wings with upward winglets / raked wingtips (+Z is forward)
  for (const side of [-1, 1]) {
    const sweep = 0.42;
    const wFull = half * 0.96;
    const wHalf = wFull / 2;
    const wCx = side * (wHalf + spec.rad * 0.32);
    const wCz = -spec.len * 0.02;
    const wing = new THREE.Mesh(new THREE.BoxGeometry(wFull, spec.rad * 0.22, spec.len * 0.16), mats.wing);
    wing.position.set(wCx, -spec.rad * 0.35, wCz);
    wing.rotation.y = side * sweep;
    wing.rotation.z = side * 0.07;
    root.add(wing);

    const tipX = wCx + side * wHalf * Math.cos(sweep);
    const tipZ = wCz - wHalf * Math.sin(sweep);
    const tipY = -spec.rad * 0.35 + side * (side * wHalf) * 0.07;

    if (spec.type !== 'B777') {
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.32, spec.rad * 0.95, spec.len * 0.055), tailMat);
      tip.position.set(tipX, tipY + spec.rad * 0.42, tipZ);
      tip.rotation.z = side * -0.22;
      root.add(tip);
    }

    // Underwing turbofan pod attached along the swept wing span
    const engFrac = 0.36;
    const engX = wCx + side * (engFrac - 0.5) * wFull * Math.cos(sweep);
    const engZ = wCz - (engFrac - 0.5) * wFull * Math.sin(sweep) + spec.len * 0.05;
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(spec.engR, spec.engR * 0.88, spec.len * 0.14, 12), mats.wing);
    pod.rotation.x = Math.PI / 2;
    pod.position.set(engX, -spec.rad * 0.82, engZ);
    root.add(pod);

    const intake = new THREE.Mesh(new THREE.CylinderGeometry(spec.engR * 0.82, spec.engR * 0.82, 0.4, 12), mats.tyre);
    intake.rotation.x = Math.PI / 2;
    intake.position.set(engX, -spec.rad * 0.82, engZ + spec.len * 0.07);
    root.add(intake);

    // Wingtip navigation & wing-root landing lights
    const nav = new THREE.Mesh(new THREE.SphereGeometry(0.72, 8, 8), side === -1 ? mats.navRed : mats.navGreen);
    nav.position.set(tipX, tipY + 0.1, tipZ);
    root.add(nav);
    lights.nav.push(nav);

    const landing = new THREE.Mesh(new THREE.SphereGeometry(0.65, 8, 8), mats.landingLight);
    landing.position.set(side * (spec.rad + 1.8), -spec.rad * 0.4, spec.len * 0.06);
    root.add(landing);
    lights.landing.push(landing);

    const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.8, 8, 8), mats.strobe);
    strobe.position.set(tipX, tipY + 0.3, tipZ);
    root.add(strobe);
    lights.strobes.push(strobe);

    // Horizontal stabilizer (swept cleanly aft)
    const hstab = new THREE.Mesh(new THREE.BoxGeometry(half * 0.34, spec.rad * 0.14, spec.len * 0.09), mats.wing);
    hstab.position.set(side * half * 0.17, spec.rad * 0.2, -bodyLen / 2 - spec.len * 0.12);
    hstab.rotation.y = side * 0.45;
    root.add(hstab);

    // Deployed main landing gear strut + dual/bogie wheels
    const gearY = -spec.rad - spec.rad * 0.72;
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, spec.rad * 1.45, 6), mats.gear);
    strut.position.set(side * spec.rad * 1.35, gearY, -spec.len * 0.05);
    root.add(strut);

    const axles = spec.widebody ? [-1.1, 0, 1.1] : [0];
    for (const az of axles) {
      for (const wx of [-0.42, 0.42]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.38, 10), mats.tyre);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(side * spec.rad * 1.35 + wx, -spec.rad * 2.15, -spec.len * 0.05 + az);
        root.add(wheel);
      }
    }
  }

  // Vertical tail fin
  const vtail = new THREE.Mesh(new THREE.BoxGeometry(0.45, spec.rad * 2.8, spec.len * 0.16), tailMat);
  vtail.position.set(0, spec.rad * 1.6, -bodyLen / 2 - spec.len * 0.11);
  vtail.rotation.x = -0.38;
  root.add(vtail);

  // Deployed nose landing gear + bright LED nose taxi/landing lamp
  const noseStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, spec.rad * 1.35, 6), mats.gear);
  noseStrut.position.set(0, -spec.rad * 1.45, bodyLen / 2 + spec.len * 0.01);
  root.add(noseStrut);
  for (const wx of [-0.28, 0.28]) {
    const nwheel = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.28, 10), mats.tyre);
    nwheel.rotation.z = Math.PI / 2;
    nwheel.position.set(wx, -spec.rad * 2.15, bodyLen / 2 + spec.len * 0.01);
    root.add(nwheel);
  }
  const noseLamp = new THREE.Mesh(new THREE.SphereGeometry(0.6, 6, 6), mats.landingLight);
  noseLamp.position.set(0, -spec.rad * 1.7, bodyLen / 2 + spec.len * 0.02 + 0.3);
  root.add(noseLamp);

  // Red anti-collision beacons are separate from the white wingtip strobes.
  for (const y of [spec.rad + 0.35, -spec.rad - 0.35]) {
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.75, 8, 8), mats.beacon);
    beacon.position.set(0, y, 0);
    root.add(beacon);
    lights.beacons.push(beacon);
  }

  const tailLight = new THREE.Mesh(new THREE.SphereGeometry(0.65, 8, 8), mats.tailLight);
  tailLight.position.set(0, spec.rad * 0.7, -bodyLen / 2 - spec.len * 0.17);
  root.add(tailLight);
  lights.tail.push(tailLight);

  root.userData.extraMats = [tailMat, bellyMat];
  return { root, tailMat, lights };
}

export function approachFlightAt(elapsedSec: number): { aircraftIndex: number; flightElapsedSec: number } | null {
  if (!Number.isFinite(elapsedSec) || elapsedSec < 0) return null;
  const arrival = Math.floor(elapsedSec / MIN_ARRIVAL_INTERVAL_SEC);
  const flightElapsedSec = elapsedSec - arrival * MIN_ARRIVAL_INTERVAL_SEC;
  if (flightElapsedSec >= APPROACH_DURATION_SEC) return null;
  return { aircraftIndex: arrival % FLEET.length, flightElapsedSec };
}

export function buildApproachPlanes(): ApproachPlanesSystem {
  const group = new THREE.Group();
  group.name = 'cial-approach-planes';

  const mats = {
    fuse: new THREE.MeshStandardMaterial({ color: 0xf4f6f7, roughness: 0.38, metalness: 0.18 }),
    wing: new THREE.MeshStandardMaterial({ color: 0xd9dfe3, roughness: 0.44, metalness: 0.25 }),
    gear: new THREE.MeshStandardMaterial({ color: 0x737b82, roughness: 0.5, metalness: 0.7 }),
    tyre: new THREE.MeshStandardMaterial({ color: 0x16181a, roughness: 0.9 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x102230, roughness: 0.12, metalness: 0.6 }),
    landingLight: new THREE.MeshStandardMaterial({
      color: 0xfff8e2,
      emissive: 0xfff0c2,
      emissiveIntensity: 2.2,
      roughness: 0.2,
      toneMapped: false,
    }),
    navRed: new THREE.MeshStandardMaterial({
      color: 0xff2a2a,
      emissive: 0xff1e1e,
      emissiveIntensity: 1.8,
      toneMapped: false,
    }),
    navGreen: new THREE.MeshStandardMaterial({
      color: 0x1eff6a,
      emissive: 0x1eff6a,
      emissiveIntensity: 1.8,
      toneMapped: false,
    }),
    strobe: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 2.0,
      toneMapped: false,
    }),
    beacon: new THREE.MeshStandardMaterial({
      color: 0xff3030,
      emissive: 0xff2020,
      emissiveIntensity: 2.0,
      toneMapped: false,
    }),
    tailLight: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 0.9,
      toneMapped: false,
    }),
  };

  // Heading along Runway 09 eastward (+Z axis points forward in local aircraft frame)
  const yaw = Math.atan2(RWY_DIR.x, RWY_DIR.z);
  const planes = FLEET.map((spec, idx) => {
    const built = buildAircraftMesh(spec, mats);
    group.add(built.root);
    return {
      spec,
      root: built.root,
      lights: built.lights,
      index: idx,
    };
  });

  function update(elapsedSec: number): void {
    const flight = approachFlightAt(elapsedSec);
    for (const p of planes) p.root.visible = flight?.aircraftIndex === p.index;
    if (!flight) return;

    const p = planes[flight.aircraftIndex];
    const along = APPROACH_START + flight.flightElapsedSec * AIR_SPEED_MS;
    const x = RWY_ORIGIN.x + RWY_DIR.x * along;
    const z = RWY_ORIGIN.z + RWY_DIR.z * along;
    const groundClear = p.spec.rad * 2.15 + 0.68;
    // 3-degree glide path descending to threshold, flaring cleanly onto Runway 09
    const y =
      along < 0
        ? Math.max(groundClear + 0.5, -along * GLIDE_TAN + TCH_M)
        : along < 360
          ? groundClear + (TCH_M - groundClear) * Math.max(0, 1 - along / 360) ** 2
          : groundClear;
    const pitch = along < 0 ? 0.045 : along < 360 ? 0.06 * (1 - along / 360) : 0;
    p.root.position.set(x, y, z);
    p.root.rotation.set(-pitch, yaw, 0);

    const strobePhase = (flight.flightElapsedSec + p.index * 0.23) % 1;
    const beaconPhase = (flight.flightElapsedSec + p.index * 0.37) % 1.5;
    const strobeOn = strobePhase < 0.08 || (strobePhase >= 0.16 && strobePhase < 0.24);
    const beaconOn = beaconPhase < 0.16 || (beaconPhase >= 0.28 && beaconPhase < 0.44);
    p.lights.strobes.forEach((light) => (light.visible = strobeOn));
    p.lights.beacons.forEach((light) => (light.visible = beaconOn));
    p.lights.nav.forEach((light) => (light.visible = true));
    p.lights.tail.forEach((light) => (light.visible = true));
    const landingOn = y <= LANDING_LIGHT_ALTITUDE_M;
    p.lights.landing.forEach((light) => (light.visible = landingOn));
  }

  function setWeather(mode: WeatherMode): void {
    const bright = isNight(mode) || isRain(mode) ? 4.5 : 2.2;
    mats.landingLight.emissiveIntensity = bright;
    mats.navRed.emissiveIntensity = mats.navGreen.emissiveIntensity = isNight(mode) ? 3.2 : 1.8;
    mats.strobe.emissiveIntensity = isNight(mode) || isRain(mode) ? 3.2 : 2.2;
    mats.beacon.emissiveIntensity = isNight(mode) || isRain(mode) ? 3 : 1.8;
    mats.tailLight.emissiveIntensity = isNight(mode) ? 1.8 : 0.9;
  }

  update(0);

  return {
    group,
    update,
    setWeather,
    dispose: () => {
      for (const p of planes) {
        const extras = p.root.userData.extraMats as THREE.Material[] | undefined;
        extras?.forEach((m) => m.dispose());
      }
      disposeGroup(group);
      Object.values(mats).forEach((m) => m.dispose());
    },
  };
}
