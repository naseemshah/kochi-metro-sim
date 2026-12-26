// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from 'three';
import type { CameraMode, Notch, StationData, TrainsetInfo, WeatherMode } from '../types';
import { NOTCH_LABELS } from '../types';
import { TRAIN_CONSTANTS } from '../sim/physics';
import type { TrackSpline } from '../sim/spline';
import { buildCabCockpit, type CabCockpitRig } from './cabCockpit';
import { buildSculptedCoachGeos, makeRealKochiCoachSideTex } from './metroCoachGeometry';

export interface TrainUpdateInput {
  s: number;
  speedMs: number;
  permittedKmh: number;
  notch: Notch;
  doorsOpen: boolean;
  doorProgress: number;
  atpWarning: boolean;
  atoActive: boolean;
  cameraMode: CameraMode;
  nextStation: StationData;
  upcomingStations: StationData[];
  distToNextM: number;
  boardingPct: number | null;
  dwellRemainingSec: number | null;
  weather: WeatherMode;
  elapsedSec: number;
  runElapsedSec: number;
}

export interface TrainSystem {
  group: THREE.Group;
  cabObject: THREE.Group;
  setTrainset: (info: TrainsetInfo) => void;
  setWeather: (mode: WeatherMode) => void;
  update: (input: TrainUpdateInput, spline: TrackSpline) => void;
  renderLiveCctv: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    input: TrainUpdateInput,
    spline: TrackSpline
  ) => void;
  dispose: () => void;
}

interface DoorLeaf {
  mesh: THREE.Mesh;
  baseZ: number;
  dir: 1 | -1;
}

interface CoachRig {
  group: THREE.Group;
  doors: DoorLeaf[];
  offsetFromFrontM: number;
}

function fmtClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function trainsetNum(info: TrainsetInfo): string {
  const digits = info.id.replace(/\D+/g, '') || '13';
  return digits.padStart(4, '0');
}

function makeBodyLiveryTexture(coachLetter: 'A' | 'B' | 'C', info: TrainsetInfo): THREE.CanvasTexture {
  const num2 = (info.id.replace(/\D+/g, '') || '13').padStart(2, '0');
  const lowerCode = `${coachLetter}0${num2}`;
  const cantrailCode = `${coachLetter}1${num2}`;
  return makeRealKochiCoachSideTex(cantrailCode, `${lowerCode} · ${info.name}`, false);
}

/**
 * Photo-accurate Kochi Metro turquoise nose mask (matching kmrl_hero.webp & kmrl_shutter.jpg):
 * - Amber dot-matrix train number + destination LED INSIDE top windshield band (`0013  TRPT`)
 * - Centered Malayalam + English river name on the glossy black V-bezel BELOW windshield
 * - Teardrop dark headlight pods with segmented chevron LED dots (white front / red rear)
 * - Ribbed dark lower bumper intake vents
 */
function makeKochiFrontMaskTexture(
  isRear: boolean,
  trainset: TrainsetInfo,
  destCode: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const num4 = trainsetNum(trainset);

  // Sleek metallic turquoise shell
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#00b6c6');
  grad.addColorStop(0.55, '#009fa8');
  grad.addColorStop(1, '#085963');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Signature glossy black curved U/V windshield bezel wrapping glass + name area!
  ctx.fillStyle = '#080e12';
  ctx.beginPath();
  ctx.moveTo(84, 34);
  ctx.quadraticCurveTo(256, 12, 428, 34);
  ctx.quadraticCurveTo(458, 120, 412, 240);
  ctx.quadraticCurveTo(340, 355, 256, 372);
  ctx.quadraticCurveTo(172, 355, 100, 240);
  ctx.quadraticCurveTo(54, 120, 84, 34);
  ctx.closePath();
  ctx.fill();

  // Inner laminated front glass pane reflection
  const glassGrad = ctx.createLinearGradient(110, 68, 400, 232);
  glassGrad.addColorStop(0, '#18323e');
  glassGrad.addColorStop(0.5, '#0d1d26');
  glassGrad.addColorStop(1, '#091318');
  ctx.fillStyle = glassGrad;
  ctx.beginPath();
  ctx.roundRect(102, 100, 308, 138, 20);
  ctx.fill();

  // Top amber dot-matrix LED display INSIDE windshield (exact kmrl_hero.webp look: `0013  TRPT`!)
  ctx.fillStyle = '#040608';
  ctx.beginPath();
  ctx.roundRect(114, 48, 284, 46, 8);
  ctx.fill();
  ctx.fillStyle = '#ff9f1c';
  ctx.shadowColor = '#f59e0b';
  ctx.shadowBlur = 10;
  ctx.font = '800 30px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${num4}  ${destCode}`, 256, 72);
  ctx.shadowBlur = 0;

  // Wiper silhouette resting cleanly across bottom of front glass
  ctx.strokeStyle = '#1f2933';
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(256, 246);
  ctx.lineTo(132, 224);
  ctx.stroke();

  // Centered Trainset River Name RIGHT below windshield on glossy black V-bezel (kmrl_shutter.jpg!)
  ctx.fillStyle = '#e5f2f3';
  ctx.font = '700 28px "Noto Sans Malayalam", Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(trainset.nameMl, 256, 286);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 30px Inter, sans-serif';
  ctx.fillText(trainset.name, 256, 324);

  // Subtle decorative chevron bar (original geometric accent — no official KMRL logo copied)
  ctx.strokeStyle = '#2dd4bf';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(222, 349);
  ctx.lineTo(290, 349);
  ctx.stroke();

  // Teardrop dark headlight pods with segmented chevron LED dots (kmrl_hero.webp!)
  const drawPod = (leftSide: boolean) => {
    ctx.save();
    if (!leftSide) {
      ctx.translate(512, 0);
      ctx.scale(-1, 1);
    }
    ctx.fillStyle = '#090e12';
    ctx.beginPath();
    ctx.moveTo(46, 336);
    ctx.quadraticCurveTo(106, 356, 134, 412);
    ctx.quadraticCurveTo(138, 434, 114, 434);
    ctx.quadraticCurveTo(72, 412, 44, 354);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.35)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Segmented LED dots curving like elephant tusks
    ctx.fillStyle = isRear ? '#ff3b30' : '#f8fbff';
    ctx.shadowColor = isRear ? '#ef4444' : '#e0f2fe';
    ctx.shadowBlur = 12;
    for (let i = 0; i < 8; i++) {
      const t = i / 7;
      const dx = 62 + t * 56;
      const dy = 356 + Math.pow(t, 1.35) * 66;
      ctx.beginPath();
      ctx.arc(dx, dy, 6.2 - t * 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };
  drawPod(true);
  drawPod(false);

  // Dark ribbed lower bumper apron vents flanking the central Scharfenberg coupler!
  ctx.fillStyle = '#11161b';
  ctx.fillRect(0, 446, 512, 66);
  ctx.fillStyle = '#2c353d';
  for (let y = 456; y < 504; y += 10) {
    ctx.fillRect(18, y, 108, 4);
    ctx.fillRect(386, y, 108, 4);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeBrakeGaugeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#11161a';
  ctx.beginPath();
  ctx.arc(64, 64, 62, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e5e7eb';
  ctx.beginPath();
  ctx.arc(64, 64, 52, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 3;
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
    ctx.beginPath();
    ctx.moveTo(64 + Math.cos(a) * 38, 64 + Math.sin(a) * 38);
    ctx.lineTo(64 + Math.cos(a) * 48, 64 + Math.sin(a) * 48);
    ctx.stroke();
  }
  ctx.fillStyle = '#111827';
  ctx.beginPath();
  ctx.arc(64, 64, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = '700 12px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('BAR', 64, 96);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Articulated 3-coach Alstom Metropolis (DMC + TC + DMC, 66.55m).
 * Includes a reference-grade sculpted 3-screen cab cockpit visible in Cab view:
 *  - Left TCMS screen (route line, timetable, power/brake bar, 3-coach doors)
 *  - Center ATP Speedometer screen (radial analog dial, digital km/h, limit arc, clock)
 *  - Right Platform CCTV monitor (live animated door/platform schematic)
 */
export function buildTrain(initialTrainset: TrainsetInfo): TrainSystem {
  const group = new THREE.Group();
  group.name = 'train-alstom-metropolis';

  const coachLetters: Array<'A' | 'B' | 'C'> = ['A', 'B', 'C'];
  let bodyTexes = coachLetters.map((ch) => makeBodyLiveryTexture(ch, initialTrainset));
  const bodyMats = bodyTexes.map(
    (t) =>
      new THREE.MeshPhysicalMaterial({
        map: t,
        roughness: 0.24,
        metalness: 0.58,
        clearcoat: 0.55,
        clearcoatRoughness: 0.2,
      })
  );
  let frontMaskTex = makeKochiFrontMaskTexture(false, initialTrainset, 'TRPT');
  let rearMaskTex = makeKochiFrontMaskTexture(true, initialTrainset, 'TRPT');
  const frontMaskMat = new THREE.MeshBasicMaterial({ map: frontMaskTex, side: THREE.DoubleSide });
  const rearMaskMat = new THREE.MeshBasicMaterial({ map: rearMaskTex, side: THREE.DoubleSide });
  const whiteShellMat = new THREE.MeshPhysicalMaterial({
    color: 0xd9e0e3,
    roughness: 0.26,
    metalness: 0.56,
    clearcoat: 0.45,
    clearcoatRoughness: 0.22,
  });
  const tealMat = new THREE.MeshPhysicalMaterial({
    color: 0x00a4ad,
    roughness: 0.2,
    metalness: 0.16,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x10161b, roughness: 0.52, metalness: 0.48 });
  const consoleMat = new THREE.MeshStandardMaterial({ color: 0x11171c, roughness: 0.72, metalness: 0.25 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xd1d8dc, roughness: 0.46, metalness: 0.35 });
  const windowGlassMat = new THREE.MeshStandardMaterial({
    color: 0x0b1c24,
    roughness: 0.1,
    metalness: 0.8,
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0,
  });
  const doorMat = new THREE.MeshPhysicalMaterial({
    color: 0xd7dde1,
    roughness: 0.24,
    metalness: 0.58,
    clearcoat: 0.45,
  });
  const bogieMat = new THREE.MeshStandardMaterial({ color: 0x1d252b, roughness: 0.78, metalness: 0.52 });
  const gangwayMat = new THREE.MeshStandardMaterial({ color: 0x2c343a, roughness: 0.78, metalness: 0.22 });
  const headlightMat = new THREE.MeshBasicMaterial({ color: 0xfff8dc });
  const taillightMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xfff3c4,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  const tcmsCanvas = document.createElement('canvas');
  tcmsCanvas.width = 512;
  tcmsCanvas.height = 360;
  const tcmsCtx = tcmsCanvas.getContext('2d')!;
  const tcmsTex = new THREE.CanvasTexture(tcmsCanvas);
  tcmsTex.colorSpace = THREE.SRGBColorSpace;
  tcmsTex.anisotropy = 4;

  const speedoCanvas = document.createElement('canvas');
  speedoCanvas.width = 512;
  speedoCanvas.height = 360;
  const speedoCtx = speedoCanvas.getContext('2d')!;
  const speedoTex = new THREE.CanvasTexture(speedoCanvas);
  speedoTex.colorSpace = THREE.SRGBColorSpace;
  speedoTex.anisotropy = 4;

  const cctvCanvas = document.createElement('canvas');
  cctvCanvas.width = 512;
  cctvCanvas.height = 360;
  const cctvCtx = cctvCanvas.getContext('2d')!;
  const cctvTex = new THREE.CanvasTexture(cctvCanvas);
  cctvTex.colorSpace = THREE.SRGBColorSpace;
  cctvTex.anisotropy = 4;

  // REAL live 3D Platform CCTV camera + render target (just like Delhi NCR Drive!)
  const cctvRT = new THREE.WebGLRenderTarget(512, 360, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
  });
  const cctvCam = new THREE.PerspectiveCamera(58, 512 / 360, 0.2, 160);
  const cctvScreenMat = new THREE.MeshBasicMaterial({
    map: cctvTex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const cctvOverlayCanvas = document.createElement('canvas');
  cctvOverlayCanvas.width = 512;
  cctvOverlayCanvas.height = 36;
  const cctvOverlayCtx = cctvOverlayCanvas.getContext('2d')!;
  const cctvOverlayTex = new THREE.CanvasTexture(cctvOverlayCanvas);
  cctvOverlayTex.colorSpace = THREE.SRGBColorSpace;
  let cctvOverlayMesh: THREE.Mesh | null = null;
  let lastCctvRender = -999;

  const brakeGaugeTex = makeBrakeGaugeTexture();

  const coachLen = TRAIN_CONSTANTS.coachLengthM;
  const coachW = TRAIN_CONSTANTS.widthM;

  const coaches: CoachRig[] = [];
  const offsets = [11.2, 33.2, 55.2];

  const sculpted = buildSculptedCoachGeos(20.6);
  const bogieGeo = new THREE.BoxGeometry(2.3, 0.72, 2.8);
  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.14, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const doorGeo = new THREE.BoxGeometry(0.05, 2.15, 1.12);
  const doorGlassGeo = new THREE.BoxGeometry(0.06, 0.96, 0.36);
  const gangwayGeo = sculpted.bellowsGeo;
  const camDomeGeo = new THREE.CylinderGeometry(0.24, 0.28, 0.34, 12);
  camDomeGeo.rotateX(Math.PI / 2);
  const sideCowlGeo = new THREE.BoxGeometry(0.18, 1.9, 0.88);
  const bumperGeo = new THREE.BoxGeometry(2.44, 0.5, 1.25);
  const couplerGeo = new THREE.BoxGeometry(0.44, 0.34, 0.58);

  let headlightSpot: THREE.SpotLight | null = null;
  const cabRig: CabCockpitRig & { cctvOverlayMesh: THREE.Mesh } = buildCabCockpit(
    tcmsTex,
    speedoTex,
    cctvScreenMat,
    cctvOverlayTex,
    brakeGaugeTex
  );
  cctvOverlayMesh = cabRig.cctvOverlayMesh;
  const leadExteriorMeshes: THREE.Object3D[] = [];

  offsets.forEach((offsetM, idx) => {
    const cg = new THREE.Group();
    cg.name = `coach-${idx}`;
    const isLead = idx === 0;
    const isRear = idx === 2;

    // Rounded brushed-stainless Alstom Metropolis coach shell + distortion-free livery panels
    const shell = new THREE.Mesh(sculpted.shellGeo, whiteShellMat);
    shell.castShadow = true;
    shell.receiveShadow = true;
    const sidePanels = new THREE.Mesh(sculpted.sidePanelGeo, bodyMats[idx]);
    sidePanels.castShadow = true;
    sidePanels.receiveShadow = true;
    const skirt = new THREE.Mesh(sculpted.skirtGeo, darkMetalMat);
    skirt.position.set(0, 0.86, 0);
    cg.add(shell, sidePanels, skirt);
    if (isLead) leadExteriorMeshes.push(shell, sidePanels, skirt);

    // Sleek chamfered aerodynamic HVAC roof pods
    for (const rz of [-5.2, 5.2]) {
      const pod = new THREE.Mesh(sculpted.roofPodGeo, roofMat);
      pod.position.set(0, 3.88, rz);
      cg.add(pod);
      if (isLead) leadExteriorMeshes.push(pod);
    }

    // Detailed bogies + steel wheels underneath the dark skirt
    for (const bz of [-6.6, 6.6]) {
      const bg = new THREE.Mesh(bogieGeo, bogieMat);
      bg.position.set(0, 0.52, bz);
      cg.add(bg);
      for (const wz of [-0.95, 0.95]) {
        for (const wx of [-0.74, 0.74]) {
          const wh = new THREE.Mesh(wheelGeo, darkMetalMat);
          wh.position.set(wx, 0.42, bz + wz);
          cg.add(wh);
        }
      }
    }

    // Flush sliding double-door leaves aligned exactly to the 3 painted door bays (-6.44, 0, +6.44)
    const doors: DoorLeaf[] = [];
    for (const side of [-1, 1]) {
      for (const dz of [-6.44, 0, 6.44]) {
        const leftLeaf = new THREE.Mesh(doorGeo, doorMat);
        leftLeaf.position.set(side * (coachW / 2 + 0.02), 2.1, dz - 0.58);
        const lg = new THREE.Mesh(doorGlassGeo, windowGlassMat);
        lg.position.set(side * 0.015, 0.34, 0);
        leftLeaf.add(lg);
        leftLeaf.visible = false; // Crisp livery shows door seams when shut; revealed during slide!
        cg.add(leftLeaf);
        doors.push({ mesh: leftLeaf, baseZ: dz - 0.58, dir: -1 });
        if (isLead) leadExteriorMeshes.push(leftLeaf);

        const rightLeaf = new THREE.Mesh(doorGeo, doorMat);
        rightLeaf.position.set(side * (coachW / 2 + 0.02), 2.1, dz + 0.58);
        const rg = new THREE.Mesh(doorGlassGeo, windowGlassMat);
        rg.position.set(side * 0.015, 0.34, 0);
        rightLeaf.add(rg);
        rightLeaf.visible = false;
        cg.add(rightLeaf);
        doors.push({ mesh: rightLeaf, baseZ: dz + 0.58, dir: 1 });
        if (isLead) leadExteriorMeshes.push(rightLeaf);
      }
    }

    if (isLead || isRear) {
      const dir = isLead ? 1 : -1;
      const cabGroup = new THREE.Group();
      cabGroup.position.set(0, 0, dir * 10.1);
      if (isRear) cabGroup.rotation.y = Math.PI;

      // Smooth multi-station lofted curved fiberglass nose shell (zero sharp box edges!)
      const noseShell = new THREE.Mesh(sculpted.noseGeo, tealMat);
      noseShell.castShadow = true;
      noseShell.receiveShadow = true;
      const noseFace = new THREE.Mesh(sculpted.noseFaceGeo, isLead ? frontMaskMat : rearMaskMat);
      // Iconic top-center marker/CCTV camera dome (`kmrl_hero.webp`!)
      const camDome = new THREE.Mesh(camDomeGeo, darkMetalMat);
      camDome.position.set(0, 3.66, 1.05);
      // Glossy black side cab mirror/door cowls bridging curved nose cheeks to cantrail band
      for (const sx of [-1.26, 1.26]) {
        const cowl = new THREE.Mesh(sideCowlGeo, darkMetalMat);
        cowl.position.set(sx, 2.52, 0.14);
        cowl.rotation.y = sx > 0 ? 0.12 : -0.12;
        cabGroup.add(cowl);
      }
      // Sculpted lower dark anti-climber apron + recessed Scharfenberg coupler
      const bumper = new THREE.Mesh(bumperGeo, darkMetalMat);
      bumper.position.set(0, 0.96, 1.08);
      const coupler = new THREE.Mesh(couplerGeo, bogieMat);
      coupler.position.set(0, 0.9, 1.92);

      cabGroup.add(noseShell, noseFace, camDome, bumper, coupler);
      cg.add(cabGroup);
      if (isLead) leadExteriorMeshes.push(cabGroup);

      if (isLead) {
        // Volumetric headlight beam cones
        const coneGeo = new THREE.ConeGeometry(4.4, 38, 18, 1, true);
        coneGeo.rotateX(-Math.PI / 2);
        coneGeo.translate(0, 0, 19);
        for (const lx of [-0.85, 0.85]) {
          const cone = new THREE.Mesh(coneGeo, coneMat);
          cone.position.set(lx, 1.48, coachLen / 2 + 0.6);
          cone.rotation.x = 0.08;
          cg.add(cone);
        }

        headlightSpot = new THREE.SpotLight(0xfff3d1, 0, 95, Math.PI / 6.2, 0.52, 1.15);
        headlightSpot.position.set(0, 1.8, coachLen / 2 + 0.8);
        headlightSpot.target.position.set(0, 0.4, coachLen / 2 + 44);
        cg.add(headlightSpot, headlightSpot.target);
      }
    }

    group.add(cg);
    coaches.push({ group: cg, doors, offsetFromFrontM: offsetM });
  });

  const gangways: THREE.Mesh[] = [];
  for (let gi = 0; gi < 2; gi++) {
    const gw = new THREE.Mesh(gangwayGeo, gangwayMat);
    gw.name = `gangway-${gi}`;
    group.add(gw);
    gangways.push(gw);
  }

  let currentTrainset = initialTrainset;
  let lastDrawTime = -999;
  let lastDestCode = 'TRPT';

  function drawTcmsScreen(input: TrainUpdateInput): void {
    const ctx = tcmsCtx;
    // Crisp light-mode TCMS panel for authentic metro cab contrast against dark dashboard
    ctx.fillStyle = '#e8edf2';
    ctx.fillRect(0, 0, 512, 360);

    // Header
    ctx.fillStyle = '#0f3f4c';
    ctx.fillRect(0, 0, 512, 44);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 21px Inter, sans-serif';
    ctx.textAlign = 'left';
    const destName = input.upcomingStations[input.upcomingStations.length - 1]?.name ?? 'Thrippunithura';
    ctx.fillText(`To ${destName}`, 16, 29, 340);
    ctx.textAlign = 'right';
    ctx.fillStyle = input.atoActive ? '#6ee7b7' : '#bae6fd';
    ctx.font = '700 17px Inter, sans-serif';
    ctx.fillText(input.atoActive ? 'ATO On' : 'On time', 494, 29);

    // Left vertical Blue Line route list (up to 6 upcoming stations)
    const list = input.upcomingStations.slice(0, 6);
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 4;
    if (list.length > 1) {
      ctx.beginPath();
      ctx.moveTo(34, 72);
      ctx.lineTo(34, 72 + (list.length - 1) * 34);
      ctx.stroke();
    }
    list.forEach((st, i) => {
      const y = 72 + i * 34;
      ctx.fillStyle = i === 0 ? '#0284c7' : '#f8fafc';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(34, y, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = i === 0 ? '#0f172a' : '#334155';
      ctx.font = i === 0 ? '800 19px Inter, sans-serif' : '600 17px Inter, sans-serif';
      ctx.fillText(st.name, 54, y + 6, 240);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#475569';
      ctx.font = '600 16px Inter, sans-serif';
      ctx.fillText(fmtClock(st.schedSec), 372, y + 6);
    });

    // Right vertical Power / Brake notch gauge
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(402, 62, 86, 212);
    ctx.fillStyle = '#334155';
    ctx.font = '700 15px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Power', 445, 82);
    ctx.fillText('Brake', 445, 260);

    const n = input.notch;
    const midY = 168;
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(420, midY - 1, 50, 2);
    if (n > 0) {
      const h = (n / 3) * 68;
      ctx.fillStyle = '#16a34a';
      ctx.fillRect(422, midY - h, 46, h);
    } else if (n < 0) {
      const h = (Math.abs(n) / 4) * 68;
      ctx.fillStyle = n === -4 ? '#dc2626' : '#f59e0b';
      ctx.fillRect(422, midY, 46, h);
    }
    ctx.fillStyle = '#0f172a';
    ctx.font = '800 22px Inter, sans-serif';
    ctx.fillText(NOTCH_LABELS[n], 445, midY + 8);

    // 3-coach door indicators
    const coachLabels = ['Coach 1', 'Coach 2', 'Coach 3'];
    for (let c = 0; c < 3; c++) {
      const x = 18 + c * 158;
      ctx.fillStyle = input.doorsOpen ? '#fef3c7' : '#d1fae5';
      ctx.strokeStyle = input.doorsOpen ? '#d97706' : '#059669';
      ctx.lineWidth = 2;
      ctx.fillRect(x, 286, 146, 36);
      ctx.strokeRect(x, 286, 146, 36);
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 15px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(coachLabels[c], x + 73, 309);
    }

    // Bottom status bar (Boarding XX% / Departure in MM:SS or All doors shut)
    ctx.fillStyle = '#dbe4ec';
    ctx.fillRect(0, 330, 512, 30);
    ctx.font = '700 15px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = input.doorsOpen ? '#b45309' : '#065f46';
    if (input.doorsOpen && input.boardingPct !== null) {
      ctx.fillText(`Boarding ${Math.round(input.boardingPct)}%`, 16, 350);
    } else if (input.doorsOpen) {
      ctx.fillText('Doors open', 16, 350);
    } else {
      ctx.fillText('All doors shut', 16, 350);
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = '#334155';
    if (input.dwellRemainingSec !== null && input.doorsOpen) {
      ctx.fillText(`Departure in ${fmtClock(input.dwellRemainingSec)}`, 496, 350);
    } else {
      ctx.fillText(`${Math.max(0, Math.round(input.distToNextM))} m`, 496, 350);
    }

    tcmsTex.needsUpdate = true;
  }

  function drawSpeedoScreen(input: TrainUpdateInput): void {
    const ctx = speedoCtx;
    ctx.fillStyle = '#05080c';
    ctx.fillRect(0, 0, 512, 360);

    // Left vertical braking-distance tape bar (just like the reference ATP display!)
    const barX = 48;
    const barTop = 62;
    const barBot = 282;
    const barH = barBot - barTop;
    ctx.strokeStyle = 'rgba(148,163,184,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(barX, barTop);
    ctx.lineTo(barX, barBot);
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 13px Inter, sans-serif';
    ctx.textAlign = 'right';
    for (const [m, frac] of [
      ['1000', 0],
      ['500', 0.25],
      ['200', 0.5],
      ['100', 0.72],
      ['0', 1],
    ] as Array<[string, number]>) {
      const yy = barTop + frac * barH;
      ctx.fillText(m, barX - 8, yy + 4);
      ctx.fillRect(barX - 4, yy, 8, 2);
    }

    const distClamped = Math.max(0, Math.min(1000, input.distToNextM));
    const distFrac = 1 - Math.sqrt(distClamped / 1000);
    const fillH = Math.max(0, (1 - distFrac) * barH);
    ctx.fillStyle = input.distToNextM < 180 ? '#facc15' : '#38bdf8';
    ctx.fillRect(barX + 4, barBot - fillH, 12, fillH);

    // Speedometer dial shifted nicely right of the braking tape
    const cx = 290;
    const cy = 180;
    const r = 122;
    const startA = Math.PI * 0.75;
    const sweepA = Math.PI * 1.5;

    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, r, startA, startA + sweepA);
    ctx.stroke();

    const permFrac = Math.min(1, input.permittedKmh / 100);
    ctx.strokeStyle = input.atpWarning ? '#ef4444' : '#14b8a6';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, r, startA, startA + sweepA * permFrac);
    ctx.stroke();

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '700 19px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let spd = 0; spd <= 100; spd += 10) {
      const f = spd / 100;
      const a = startA + sweepA * f;
      const inner = spd % 20 === 0 ? r - 22 : r - 12;
      ctx.strokeStyle = spd >= input.permittedKmh ? '#f87171' : '#e2e8f0';
      ctx.lineWidth = spd % 20 === 0 ? 4 : 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
      ctx.lineTo(cx + Math.cos(a) * (r - 3), cy + Math.sin(a) * (r - 3));
      ctx.stroke();
      if (spd % 20 === 0) {
        ctx.fillText(String(spd), cx + Math.cos(a) * (r - 40), cy + Math.sin(a) * (r - 40));
      }
    }

    const spdKmh = input.speedMs * 3.6;
    const spdFrac = Math.min(1, spdKmh / 100);
    const na = startA + sweepA * spdFrac;
    ctx.strokeStyle = input.atpWarning ? '#ef4444' : '#f8fafc';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(na) * (r - 20), cy + Math.sin(na) * (r - 20));
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(cx, cy, 40, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = input.atpWarning ? '#fca5a5' : '#ffffff';
    ctx.font = '800 40px Inter, sans-serif';
    ctx.fillText(String(Math.round(spdKmh)), cx, cy - 2);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 13px Inter, sans-serif';
    ctx.fillText('km/h', cx, cy + 23);

    // Top bar
    ctx.textAlign = 'left';
    ctx.fillStyle = '#5eead4';
    ctx.font = '700 15px Inter, sans-serif';
    ctx.fillText(currentTrainset.name, 16, 26);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(`ATP ${Math.round(input.permittedKmh)}`, 494, 26);

    // Bottom status bar: target distance + run clock
    ctx.textAlign = 'left';
    ctx.fillStyle = input.doorsOpen ? '#fbbf24' : '#cbd5e1';
    ctx.font = '700 16px Inter, sans-serif';
    ctx.fillText(
      input.doorsOpen
        ? 'Doors open'
        : `0 km/h in ${Math.max(0, Math.round(input.distToNextM))} m`,
      16,
      334
    );
    ctx.textAlign = 'right';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 16px Inter, sans-serif';
    ctx.fillText(fmtClock(input.runElapsedSec), 494, 334);

    speedoTex.needsUpdate = true;
  }

  function drawCctvStandby(): void {
    const ctx = cctvCtx;
    ctx.fillStyle = '#070a0e';
    ctx.fillRect(0, 0, 512, 360);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = '600 16px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Cameras', 18, 28);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 22px Inter, sans-serif';
    ctx.fillText('Platform cameras', 256, 168);
    ctx.fillStyle = '#64748b';
    ctx.font = '500 17px Inter, sans-serif';
    ctx.fillText('Picture at the next stop', 256, 198);
    cctvTex.needsUpdate = true;
  }

  function updateCctvOverlay(input: TrainUpdateInput): void {
    const ctx = cctvOverlayCtx;
    ctx.clearRect(0, 0, 512, 36);
    ctx.fillStyle = 'rgba(5, 10, 15, 0.78)';
    ctx.fillRect(0, 0, 512, 36);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 17px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${input.nextStation.name}, right side`, 14, 24);
    ctx.textAlign = 'right';
    ctx.fillStyle = input.doorsOpen ? '#fbbf24' : '#34d399';
    ctx.fillText(input.doorsOpen ? '● BOARDING' : '● LIVE', 498, 24);
    cctvOverlayTex.needsUpdate = true;
  }

  /**
   * Renders a REAL live 3D platform CCTV feed from a camera mounted beside the lead coach
   * looking back down the platform (real articulated commuters, open doors, yellow edge, signs!).
   */
  function renderLiveCctv(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    input: TrainUpdateInput,
    spline: TrackSpline
  ): void {
    const inCab = input.cameraMode === 'cab';
    const atStation = Math.abs(input.distToNextM) <= 55 || input.doorsOpen;
    if (!inCab || !atStation) {
      if (cctvScreenMat.map !== cctvTex) {
        cctvScreenMat.map = cctvTex;
        cctvScreenMat.needsUpdate = true;
      }
      if (cctvOverlayMesh) cctvOverlayMesh.visible = false;
      return;
    }

    // Throttle live CCTV re-render to ~10 Hz so main viewport stays silky 60 FPS
    if (input.elapsedSec - lastCctvRender < 0.095 && cctvScreenMat.map === cctvRT.texture) return;
    lastCctvRender = input.elapsedSec;

    updateCctvOverlay(input);
    const camPose = spline.sampleAt(Math.max(12, input.s - 2.0));
    const lookPose = spline.sampleAt(Math.max(0, input.s - 42.0));
    // Mount CCTV on the right platform overhang looking back down the flank of the train + commuters!
    cctvCam.position.set(
      camPose.x + camPose.rx * 2.55,
      camPose.y + 3.15,
      camPose.z + camPose.rz * 2.55
    );
    cctvCam.lookAt(
      lookPose.x + lookPose.rx * 1.9,
      lookPose.y + 1.85,
      lookPose.z + lookPose.rz * 1.9
    );

    // Temporarily reveal lead coach exterior & hide cab overlay during CCTV render pass!
    const prevCabVis = cabRig?.group.visible ?? false;
    if (cabRig) cabRig.group.visible = false;
    for (const obj of leadExteriorMeshes) obj.visible = true;

    const prevTarget = renderer.getRenderTarget();
    const prevShadow = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(cctvRT);
    renderer.clear();
    renderer.render(scene, cctvCam);
    renderer.setRenderTarget(prevTarget);
    renderer.shadowMap.autoUpdate = prevShadow;

    // Restore cab view visibility
    if (cabRig) cabRig.group.visible = prevCabVis;
    for (const obj of leadExteriorMeshes) obj.visible = !prevCabVis;

    if (cctvScreenMat.map !== cctvRT.texture) {
      cctvScreenMat.map = cctvRT.texture;
      cctvScreenMat.needsUpdate = true;
    }
    if (cctvOverlayMesh) cctvOverlayMesh.visible = true;
  }

  function refreshIdentityTextures(info: TrainsetInfo, destCode: string): void {
    const oldFront = frontMaskTex;
    const oldRear = rearMaskTex;
    frontMaskTex = makeKochiFrontMaskTexture(false, info, destCode);
    rearMaskTex = makeKochiFrontMaskTexture(true, info, destCode);
    frontMaskMat.map = frontMaskTex;
    rearMaskMat.map = rearMaskTex;
    frontMaskMat.needsUpdate = true;
    rearMaskMat.needsUpdate = true;
    oldFront.dispose();
    oldRear.dispose();

    const oldBodies = bodyTexes;
    bodyTexes = coachLetters.map((ch) => makeBodyLiveryTexture(ch, info));
    bodyTexes.forEach((t, i) => {
      bodyMats[i].map = t;
      bodyMats[i].needsUpdate = true;
    });
    oldBodies.forEach((t) => t.dispose());
  }

  function setTrainset(info: TrainsetInfo): void {
    currentTrainset = info;
    refreshIdentityTextures(info, lastDestCode);
  }

  function setWeather(mode: WeatherMode): void {
    cabRig?.setWeather(mode);
    if (mode === 'night') {
      windowGlassMat.emissive.setHex(0xffdf9e);
      windowGlassMat.emissiveIntensity = 0.72;
      coneMat.opacity = 0.08;
      if (headlightSpot) headlightSpot.intensity = 24;
    } else if (mode === 'monsoon') {
      windowGlassMat.emissive.setHex(0xffe7b3);
      windowGlassMat.emissiveIntensity = 0.4;
      coneMat.opacity = 0.055;
      if (headlightSpot) headlightSpot.intensity = 14;
    } else {
      windowGlassMat.emissive.setHex(0x000000);
      windowGlassMat.emissiveIntensity = 0;
      coneMat.opacity = 0;
      if (headlightSpot) headlightSpot.intensity = 0;
    }
  }

  function update(input: TrainUpdateInput, spline: TrackSpline): void {
    for (const rig of coaches) {
      const cs = Math.max(0, input.s - rig.offsetFromFrontM);
      const pose = spline.sampleAt(cs);
      rig.group.position.set(pose.x, pose.y, pose.z);
      rig.group.rotation.order = 'YXZ';
      rig.group.rotation.y = pose.yaw;
      rig.group.rotation.x = -pose.pitch;

      const slide = input.doorProgress * 0.56;
      for (const d of rig.doors) {
        d.mesh.visible = input.doorProgress > 0.01;
        d.mesh.position.z = d.baseZ + d.dir * slide;
      }
    }

    const gOffsets = [
      (offsets[0] + offsets[1]) * 0.5,
      (offsets[1] + offsets[2]) * 0.5,
    ];
    gangways.forEach((gw, i) => {
      const pose = spline.sampleAt(Math.max(0, input.s - gOffsets[i]));
      gw.position.set(pose.x, pose.y, pose.z);
      gw.rotation.order = 'YXZ';
      gw.rotation.y = pose.yaw;
      gw.rotation.x = -pose.pitch;
    });

    // Show sculpted interior console & hide opaque exterior lead shell in Cab view
    const inCab = input.cameraMode === 'cab';
    if (cabRig) {
      cabRig.group.visible = inCab;
      cabRig.updateControls(
        input.notch,
        input.speedMs,
        input.doorsOpen,
        input.weather === 'monsoon',
        input.elapsedSec
      );
    }
    for (const obj of leadExteriorMeshes) {
      obj.visible = !inCab;
    }

    if (input.nextStation.code !== lastDestCode) {
      lastDestCode = input.nextStation.code;
      refreshIdentityTextures(currentTrainset, lastDestCode);
    }

    // Refresh cockpit displays cleanly at ~8 Hz when in Cab view
    if (inCab && input.elapsedSec - lastDrawTime > 0.12) {
      lastDrawTime = input.elapsedSec;
      drawTcmsScreen(input);
      drawSpeedoScreen(input);
      if (Math.abs(input.distToNextM) > 55 && !input.doorsOpen) {
        drawCctvStandby();
      }
    }
  }

  function dispose(): void {
    cabRig?.dispose();
    bodyTexes.forEach((t) => t.dispose());
    frontMaskTex.dispose();
    rearMaskTex.dispose();
    tcmsTex.dispose();
    speedoTex.dispose();
    cctvTex.dispose();
    cctvOverlayTex.dispose();
    cctvRT.dispose();
    cctvScreenMat.dispose();
    brakeGaugeTex.dispose();
    bodyMats.forEach((m) => m.dispose());
    frontMaskMat.dispose();
    rearMaskMat.dispose();
    whiteShellMat.dispose();
    tealMat.dispose();
    darkMetalMat.dispose();
    consoleMat.dispose();
    roofMat.dispose();
    windowGlassMat.dispose();
    doorMat.dispose();
    bogieMat.dispose();
    gangwayMat.dispose();
    headlightMat.dispose();
    taillightMat.dispose();
    coneMat.dispose();
    sculpted.shellGeo.dispose();
    sculpted.sidePanelGeo.dispose();
    sculpted.skirtGeo.dispose();
    sculpted.noseGeo.dispose();
    sculpted.noseFaceGeo.dispose();
    sculpted.roofPodGeo.dispose();
    sculpted.bellowsGeo.dispose();
    bogieGeo.dispose();
    wheelGeo.dispose();
    doorGeo.dispose();
    doorGlassGeo.dispose();
    camDomeGeo.dispose();
    sideCowlGeo.dispose();
    bumperGeo.dispose();
    couplerGeo.dispose();
  }

  return {
    group,
    cabObject: cabRig?.group ?? new THREE.Group(),
    setTrainset,
    setWeather,
    update,
    renderLiveCctv,
    dispose,
  };
}
