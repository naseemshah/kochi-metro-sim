import * as THREE from 'three';
import type { CameraMode, Notch, StationData, TrainsetInfo, WeatherMode } from '../types';
import { NOTCH_LABELS } from '../types';
import { TRAIN_CONSTANTS } from '../sim/physics';
import type { TrackSpline } from '../sim/spline';
import { buildCabCockpit, type CabCockpitRig } from './cabCockpit';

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

function makeFrontLedTexture(trainset: TrainsetInfo, destCode: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#070b0f';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#00a8a8';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 506, 122);

  ctx.fillStyle = '#48f5e6';
  ctx.font = '800 44px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(trainset.name, 256, 46);

  ctx.fillStyle = '#fbbf24';
  ctx.font = '700 28px "Noto Sans Malayalam", Inter, sans-serif';
  ctx.fillText(`${trainset.nameMl}  ·  ${destCode}`, 256, 94);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBodyLiveryTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Pearl-white Alstom Metropolis aluminium shell with Kochi Metro turquoise wave & lemon-yellow accents
  ctx.fillStyle = '#f2f6f7';
  ctx.fillRect(0, 0, 512, 256);

  // Dark flush panoramic window band
  ctx.fillStyle = '#0e1d24';
  ctx.fillRect(0, 50, 512, 84);

  // Signature Kochi Metro turquoise wave stripe
  ctx.fillStyle = '#009e9c';
  ctx.fillRect(0, 142, 512, 36);
  ctx.fillStyle = '#2dd4bf';
  ctx.beginPath();
  ctx.moveTo(0, 168);
  ctx.bezierCurveTo(140, 146, 360, 192, 512, 160);
  ctx.lineTo(512, 180);
  ctx.lineTo(0, 180);
  ctx.closePath();
  ctx.fill();

  // Lemon-yellow accent line echoing real Kochi Metro coach interiors
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 180, 512, 6);

  // Lower metallic skirt
  ctx.fillStyle = '#cfdadd';
  ctx.fillRect(0, 212, 512, 44);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Iconic Kochi Metro turquoise front mask featuring swept elephant-tusk LED headlights! */
function makeKochiFrontMaskTexture(isRear: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#008c8a');
  grad.addColorStop(0.55, '#00aba8');
  grad.addColorStop(1, '#094c52');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Dark panoramic windshield area
  ctx.fillStyle = '#0a141a';
  ctx.beginPath();
  ctx.roundRect(20, 28, 216, 108, 22);
  ctx.fill();

  // Iconic curved elephant-tusk LED headlight cluster
  ctx.strokeStyle = isRear ? '#ff3b30' : '#fffdf2';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.shadowColor = isRear ? '#ef4444' : '#fff3b0';
  ctx.shadowBlur = 18;
  ctx.beginPath();
  ctx.moveTo(52, 200);
  ctx.quadraticCurveTo(32, 174, 28, 136);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(204, 200);
  ctx.quadraticCurveTo(224, 174, 228, 136);
  ctx.stroke();
  ctx.shadowBlur = 0;

  ctx.fillStyle = '#facc15';
  ctx.fillRect(60, 224, 136, 8);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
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

  const bodyTex = makeBodyLiveryTexture();
  const frontMaskTex = makeKochiFrontMaskTexture(false);
  const rearMaskTex = makeKochiFrontMaskTexture(true);
  const bodyMat = new THREE.MeshStandardMaterial({ map: bodyTex, roughness: 0.28, metalness: 0.26 });
  const frontMaskMat = new THREE.MeshBasicMaterial({ map: frontMaskTex });
  const rearMaskMat = new THREE.MeshBasicMaterial({ map: rearMaskTex });
  const whiteShellMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f6, roughness: 0.25, metalness: 0.22 });
  const tealMat = new THREE.MeshStandardMaterial({ color: 0x009e9c, roughness: 0.3, metalness: 0.24 });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x0e1418, roughness: 0.65, metalness: 0.45 });
  const consoleMat = new THREE.MeshStandardMaterial({ color: 0x11171c, roughness: 0.72, metalness: 0.25 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xd5dfe0, roughness: 0.6, metalness: 0.2 });
  const windowGlassMat = new THREE.MeshStandardMaterial({
    color: 0x0b1c24,
    roughness: 0.1,
    metalness: 0.8,
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0,
  });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0xe2ebed, roughness: 0.28, metalness: 0.3 });
  const bogieMat = new THREE.MeshStandardMaterial({ color: 0x263138, roughness: 0.82, metalness: 0.5 });
  const gangwayMat = new THREE.MeshStandardMaterial({ color: 0x1b2328, roughness: 0.9, metalness: 0.1 });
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

  // Dynamic Front LED display
  let ledTex = makeFrontLedTexture(initialTrainset, 'TRPT');
  const ledMat = new THREE.MeshBasicMaterial({ map: ledTex });

  // 3 Razor-Sharp Cab Console Screens (Left TCMS, Center Speedo, Right Platform CCTV)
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
  const coachH = 2.95;

  const coaches: CoachRig[] = [];
  const offsets = [
    10.75,
    10.75 + coachLen + TRAIN_CONSTANTS.gapLengthM,
    10.75 + (coachLen + TRAIN_CONSTANTS.gapLengthM) * 2,
  ];

  const bodyGeo = new THREE.BoxGeometry(coachW, coachH, coachLen - 0.8);
  const roofPodGeo = new THREE.BoxGeometry(2.05, 0.34, 4.6);
  const bogieGeo = new THREE.BoxGeometry(2.3, 0.72, 2.8);
  const doorGeo = new THREE.BoxGeometry(0.08, 1.98, 0.68);
  const winGeo = new THREE.BoxGeometry(coachW + 0.04, 1.0, 2.5);
  const gangwayGeo = new THREE.BoxGeometry(2.15, 2.45, 1.35);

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

    const body = new THREE.Mesh(bodyGeo, [bodyMat, bodyMat, roofMat, bogieMat, whiteShellMat, whiteShellMat]);
    body.position.set(0, 0.92 + coachH / 2, isLead ? -0.4 : isRear ? 0.4 : 0);
    body.castShadow = true;
    body.receiveShadow = true;
    cg.add(body);
    if (isLead) leadExteriorMeshes.push(body);

    for (const wz of [-6.8, -2.2, 2.2, 6.8]) {
      const win = new THREE.Mesh(winGeo, windowGlassMat);
      win.position.set(0, 2.55, wz);
      cg.add(win);
      if (isLead) leadExteriorMeshes.push(win);
    }

    for (const rz of [-5.2, 5.2]) {
      const pod = new THREE.Mesh(roofPodGeo, roofMat);
      pod.position.set(0, 3.92, rz);
      cg.add(pod);
      if (isLead) leadExteriorMeshes.push(pod);
    }

    for (const bz of [-6.6, 6.6]) {
      const bg = new THREE.Mesh(bogieGeo, bogieMat);
      bg.position.set(0, 0.48, bz);
      cg.add(bg);
    }

    const doors: DoorLeaf[] = [];
    for (const side of [-1, 1]) {
      for (const dz of [-4.5, 0, 4.5]) {
        const leftLeaf = new THREE.Mesh(doorGeo, doorMat);
        leftLeaf.position.set(side * (coachW / 2 + 0.03), 1.98, dz - 0.36);
        cg.add(leftLeaf);
        doors.push({ mesh: leftLeaf, baseZ: dz - 0.36, dir: -1 });
        if (isLead) leadExteriorMeshes.push(leftLeaf);

        const rightLeaf = new THREE.Mesh(doorGeo, doorMat);
        rightLeaf.position.set(side * (coachW / 2 + 0.03), 1.98, dz + 0.36);
        cg.add(rightLeaf);
        doors.push({ mesh: rightLeaf, baseZ: dz + 0.36, dir: 1 });
        if (isLead) leadExteriorMeshes.push(rightLeaf);
      }
    }

    if (isLead || isRear) {
      const dir = isLead ? 1 : -1;
      // Iconic turquoise Kochi Metro sloped nose cone with elephant-tusk LED headlights!
      const noseGeo = new THREE.BoxGeometry(coachW - 0.04, coachH - 0.06, 1.55);
      const mask = isLead ? frontMaskMat : rearMaskMat;
      const noseMats = isLead
        ? [tealMat, tealMat, tealMat, darkMetalMat, mask, tealMat]
        : [tealMat, tealMat, tealMat, darkMetalMat, tealMat, mask];
      const nose = new THREE.Mesh(noseGeo, noseMats);
      nose.position.set(0, 2.34, dir * (coachLen / 2 - 0.42));
      nose.rotation.x = dir * -0.05;
      cg.add(nose);
      if (isLead) leadExteriorMeshes.push(nose);

      const bumperGeo = new THREE.BoxGeometry(coachW, 0.56, 1.72);
      const bumper = new THREE.Mesh(bumperGeo, darkMetalMat);
      bumper.position.set(0, 1.05, dir * (coachLen / 2 - 0.36));
      cg.add(bumper);
      if (isLead) leadExteriorMeshes.push(bumper);

      // Authentic Scharfenberg automatic coupler jutting from the dark front bumper slot
      const coupler = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.36, 0.62), bogieMat);
      coupler.position.set(0, 0.96, dir * (coachLen / 2 + 0.45));
      cg.add(coupler);
      if (isLead) leadExteriorMeshes.push(coupler);

      const ledPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.52, 0.34), ledMat);
      ledPlane.position.set(0, 3.48, dir * (coachLen / 2 + 0.38));
      if (isRear) ledPlane.rotation.y = Math.PI;
      cg.add(ledPlane);
      if (isLead) leadExteriorMeshes.push(ledPlane);

      if (isLead) {
        // Volumetric headlight beam cones
        const coneGeo = new THREE.ConeGeometry(4.4, 38, 18, 1, true);
        coneGeo.rotateX(-Math.PI / 2);
        coneGeo.translate(0, 0, 19);
        for (const lx of [-0.85, 0.85]) {
          const cone = new THREE.Mesh(coneGeo, coneMat);
          cone.position.set(lx, 1.48, coachLen / 2 + 0.3);
          cone.rotation.x = 0.08;
          cg.add(cone);
        }

        headlightSpot = new THREE.SpotLight(0xfff3d1, 0, 95, Math.PI / 6.2, 0.52, 1.15);
        headlightSpot.position.set(0, 1.8, coachLen / 2 + 0.5);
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

  function setTrainset(info: TrainsetInfo): void {
    currentTrainset = info;
    const oldTex = ledTex;
    ledTex = makeFrontLedTexture(info, lastDestCode);
    ledMat.map = ledTex;
    ledMat.needsUpdate = true;
    oldTex.dispose();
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

      const slide = input.doorProgress * 0.62;
      for (const d of rig.doors) {
        d.mesh.position.z = d.baseZ + d.dir * slide;
      }
    }

    const gOffsets = [coachLen + 0.55, coachLen * 2 + 1.65];
    gangways.forEach((gw, i) => {
      const pose = spline.sampleAt(Math.max(0, input.s - gOffsets[i]));
      gw.position.set(pose.x, pose.y + 2.25, pose.z);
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
      const oldTex = ledTex;
      ledTex = makeFrontLedTexture(currentTrainset, lastDestCode);
      ledMat.map = ledTex;
      ledMat.needsUpdate = true;
      oldTex.dispose();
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
    bodyTex.dispose();
    frontMaskTex.dispose();
    rearMaskTex.dispose();
    ledTex.dispose();
    tcmsTex.dispose();
    speedoTex.dispose();
    cctvTex.dispose();
    cctvOverlayTex.dispose();
    cctvRT.dispose();
    cctvScreenMat.dispose();
    brakeGaugeTex.dispose();
    bodyMat.dispose();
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
    ledMat.dispose();
    bodyGeo.dispose();
    roofPodGeo.dispose();
    bogieGeo.dispose();
    doorGeo.dispose();
    winGeo.dispose();
    gangwayGeo.dispose();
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
