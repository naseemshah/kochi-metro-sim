import * as THREE from 'three';
import type { StationData, WeatherMode } from '../types';
import type { TrackSpline } from '../sim/spline';

export interface StationsSystem {
  group: THREE.Group;
  setWeather: (mode: WeatherMode) => void;
  updateLights: (trainS: number, weather: WeatherMode) => void;
  updatePassengers: (elapsedSec: number, doorsOpen: boolean, trainS: number) => void;
  dispose: () => void;
}

/** Deterministic PRNG per station so passenger layouts & outfits look naturally varied. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Vitrified tile grid texture for Kochi Metro elevated platforms + subtle wear. */
function makePlatformTileTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#d3d7d9';
  ctx.fillRect(0, 0, size, size);

  const step = 64;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const shade = 205 + (((x * 7 + y * 13) >> 4) % 14);
      ctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 4})`;
      ctx.fillRect(x + 1, y + 1, step - 2, step - 2);
    }
  }
  ctx.strokeStyle = 'rgba(110,120,126,0.35)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= size; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.8, 22);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** White corrugated standing-seam interior soffit with structural purlins for the arched canopy. */
function makeCanopySoffitTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f2f6f8';
  ctx.fillRect(0, 0, w, h);

  // Fine longitudinal roof ribs
  for (let x = 0; x < w; x += 8) {
    ctx.fillStyle = x % 16 === 0 ? 'rgba(148,163,184,0.32)' : 'rgba(255,255,255,0.6)';
    ctx.fillRect(x, 0, 2, h);
  }
  // Cross panel joints
  ctx.fillStyle = 'rgba(100,116,139,0.22)';
  for (let y = 0; y < h; y += 64) {
    ctx.fillRect(0, y, w, 3);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 12);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Solar PV panel grid texture for Kochi Metro's famous solar-powered roofs! */
function makeSolarPanelTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0f2547';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#93c5fd';
  ctx.lineWidth = 2;
  for (let x = 0; x <= 256; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 128);
    ctx.stroke();
  }
  for (let y = 0; y <= 128; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 14);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Lush vertical garden foliage texture wrapping Kochi Metro concrete station piers! */
function makeVerticalGardenTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1f4d2e';
  ctx.fillRect(0, 0, 128, 256);
  const rand = mulberry32(321);
  const greens = ['#266639', '#388e3c', '#4caf50', '#1b5e20', '#66bb6a', '#2e7d32'];
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = greens[Math.floor(rand() * greens.length)];
    ctx.beginPath();
    ctx.arc(rand() * 128, rand() * 256, 4 + rand() * 9, 0, Math.PI * 2);
    ctx.fill();
  }
  // Vertical drip-irrigation grid stripes
  ctx.fillStyle = 'rgba(15,40,20,0.28)';
  for (let x = 0; x < 128; x += 32) {
    ctx.fillRect(x, 0, 3, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Crisp original bilingual fascia & hanging platform nameboard (English + Malayalam, turquoise + lemon accent). */
function makeStationSignTexture(station: StationData): THREE.CanvasTexture {
  const w = 512;
  const h = 152;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#082f36';
  ctx.fillRect(0, 0, w, h);

  // Kochi Metro signature turquoise + lemon-yellow accent bars (original styling, no KMRL logo)
  ctx.fillStyle = '#00a8a8';
  ctx.fillRect(0, 0, w, 12);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, h - 10, w, 10);

  // Code badge
  ctx.fillStyle = '#00a8a8';
  ctx.beginPath();
  ctx.roundRect(16, 36, 88, 76, 12);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 27px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(station.code, 60, 74);

  // English + Malayalam names
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  const enSize = station.name.length > 18 ? 30 : station.name.length > 13 ? 35 : 41;
  ctx.font = `800 ${enSize}px Inter, sans-serif`;
  ctx.fillText(station.name, 122, 62, w - 138);

  ctx.fillStyle = '#99f6e4';
  ctx.font = '700 27px "Noto Sans Malayalam", Inter, sans-serif';
  ctx.fillText(station.nameMl, 122, 108, w - 138);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Platform hanging PID (Passenger Information Display) showing next train ETA. */
function makePidTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 80;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0b1220';
  ctx.fillRect(0, 0, 256, 80);
  ctx.strokeStyle = '#00a8a8';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 76);
  ctx.fillStyle = '#fde047';
  ctx.font = '700 20px Inter, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('NEXT TRAIN  01 MIN', 14, 34);
  ctx.fillStyle = '#7dd3fc';
  ctx.font = '600 17px Inter, sans-serif';
  ctx.fillText('ALVA ⇄ TRPT · 3C', 14, 62);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeStopMarkerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 180;
  canvas.height = 216;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f5c518';
  ctx.fillRect(0, 0, 180, 216);
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#111827';
  ctx.strokeRect(5, 5, 170, 206);
  ctx.fillStyle = '#0f172a';
  ctx.font = '900 108px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('3C', 90, 90);
  ctx.font = '900 44px Inter, sans-serif';
  ctx.fillText('STOP', 90, 166);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface PassengerGeos {
  head: THREE.BufferGeometry;
  hairShort: THREE.BufferGeometry;
  hairLong: THREE.BufferGeometry;
  bun: THREE.BufferGeometry;
  neck: THREE.BufferGeometry;
  torsoUpper: THREE.BufferGeometry;
  waist: THREE.BufferGeometry;
  shoulder: THREE.BufferGeometry;
  thigh: THREE.BufferGeometry;
  calf: THREE.BufferGeometry;
  shoe: THREE.BufferGeometry;
  upperArm: THREE.BufferGeometry;
  foreArm: THREE.BufferGeometry;
  hand: THREE.BufferGeometry;
  sareeSkirt: THREE.BufferGeometry;
  pallu: THREE.BufferGeometry;
  bag: THREE.BufferGeometry;
  phone: THREE.BufferGeometry;
  shadow: THREE.BufferGeometry;
}

interface AnimatedPassenger {
  root: THREE.Group;
  stationS: number;
  baseX: number;
  side: -1 | 1;
  phase: number;
  strideSpeed: number;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  stepRange: number;
}

/**
 * Builds a lifelike, naturally proportioned commuter figure with:
 * - Tapered organic limbs (shoulders, elbows, thighs, calves, shoes, neck, head, varied hairstyles)
 * - Authentic Kerala commuter attire (saree + draped pallu, kurta/churidar, shirts + jeans, tees + backpack)
 * - Soft grounded contact shadow disc so every commuter feels physically anchored on the platform
 * - Varied natural poses (walking stride, looking down the track, holding phone/bag) + live sway/boarding animation
 */
const faceMatCache = new Map<string, THREE.MeshStandardMaterial>();

function getFaceMat(skinHex: number, isFemale: boolean): THREE.MeshStandardMaterial {
  const faceKey = `face_${skinHex.toString(16)}_${isFemale ? 'f' : 'm'}`;
  let faceMat = faceMatCache.get(faceKey);
  if (faceMat) return faceMat;

  const fc = document.createElement('canvas');
  fc.width = 128;
  fc.height = 128;
  const fctx = fc.getContext('2d')!;
  fctx.fillStyle = '#' + skinHex.toString(16).padStart(6, '0');
  fctx.fillRect(0, 0, 128, 128);

  const fGrad = fctx.createRadialGradient(64, 58, 10, 64, 64, 58);
  fGrad.addColorStop(0, 'rgba(255, 224, 198, 0.28)');
  fGrad.addColorStop(0.65, 'rgba(0, 0, 0, 0)');
  fGrad.addColorStop(1, 'rgba(42, 22, 12, 0.24)');
  fctx.fillStyle = fGrad;
  fctx.fillRect(0, 0, 128, 128);

  fctx.fillStyle = isFemale ? 'rgba(185, 72, 72, 0.18)' : 'rgba(165, 78, 62, 0.12)';
  fctx.beginPath();
  fctx.ellipse(46, 70, 9, 5, 0, 0, Math.PI * 2);
  fctx.ellipse(82, 70, 9, 5, 0, 0, Math.PI * 2);
  fctx.fill();

  fctx.strokeStyle = '#1d1612';
  fctx.lineWidth = isFemale ? 2.4 : 3.2;
  fctx.lineCap = 'round';
  fctx.beginPath();
  fctx.moveTo(42, 50);
  fctx.quadraticCurveTo(50, 46, 58, 49);
  fctx.moveTo(70, 49);
  fctx.quadraticCurveTo(78, 46, 86, 50);
  fctx.stroke();

  for (const ex of [50, 78]) {
    fctx.fillStyle = '#f8f5f0';
    fctx.beginPath();
    fctx.ellipse(ex, 57, 6.2, 3.8, 0, 0, Math.PI * 2);
    fctx.fill();
    fctx.fillStyle = '#1c120d';
    fctx.beginPath();
    fctx.arc(ex, 57, 3.2, 0, Math.PI * 2);
    fctx.fill();
    fctx.fillStyle = '#ffffff';
    fctx.beginPath();
    fctx.arc(ex + 1.1, 55.9, 1.0, 0, Math.PI * 2);
    fctx.fill();
  }

  fctx.strokeStyle = 'rgba(255, 232, 210, 0.34)';
  fctx.lineWidth = 2.0;
  fctx.beginPath();
  fctx.moveTo(64, 54);
  fctx.lineTo(64, 68);
  fctx.stroke();
  fctx.fillStyle = 'rgba(48, 24, 14, 0.42)';
  fctx.beginPath();
  fctx.ellipse(61, 70.5, 2.1, 1.4, 0, 0, Math.PI * 2);
  fctx.ellipse(67, 70.5, 2.1, 1.4, 0, 0, Math.PI * 2);
  fctx.fill();

  fctx.strokeStyle = isFemale ? '#9b3c46' : '#7b3a34';
  fctx.lineWidth = isFemale ? 3.2 : 2.6;
  fctx.beginPath();
  fctx.moveTo(55, 79);
  fctx.quadraticCurveTo(64, 84.5, 73, 79);
  fctx.stroke();

  if (isFemale) {
    fctx.fillStyle = '#b91c1c';
    fctx.beginPath();
    fctx.arc(64, 46, 1.6, 0, Math.PI * 2);
    fctx.fill();
  }

  const fTex = new THREE.CanvasTexture(fc);
  fTex.colorSpace = THREE.SRGBColorSpace;
  faceMat = new THREE.MeshStandardMaterial({ map: fTex, roughness: 0.65, metalness: 0.02 });
  faceMatCache.set(faceKey, faceMat);
  return faceMat;
}

function buildPassenger(
  rand: () => number,
  g: PassengerGeos,
  getMat: (hex: number, rough?: number) => THREE.MeshStandardMaterial,
  shadowMat: THREE.MeshBasicMaterial,
  baseX: number,
  side: -1 | 1,
  stationS: number
): AnimatedPassenger {
  const p = new THREE.Group();

  const skinTones = [0x9c6238, 0xb27345, 0x87512b, 0xc78959, 0x734422];
  const topPalette = [
    0xf4f6f8, // crisp white shirt
    0x1d4ed8, // royal blue shirt
    0x0f766e, // deep teal kurta
    0xbe123c, // crimson saree/top
    0xd97706, // mustard/ochre
    0x1f2937, // charcoal polo
    0x6d28d9, // plum churidar
    0x15803d, // emerald green
    0xbe185d, // magenta
    0x334155, // slate jacket
    0xe0f2fe, // sky cotton
  ];
  const palluPalette = [0xfde68a, 0xf59e0b, 0xfbcfe8, 0x99f6e4, 0xfed7aa, 0xfca5a5];
  const pantPalette = [0x1e293b, 0x334155, 0x1e40af, 0x374151, 0x44403c, 0x27272a];
  const hairPalette = [0x14110f, 0x1c1714, 0x0f0d0c];

  const skinMat = getMat(skinTones[Math.floor(rand() * skinTones.length)], 0.65);
  const hairMat = getMat(hairPalette[Math.floor(rand() * hairPalette.length)], 0.85);
  const topColor = topPalette[Math.floor(rand() * topPalette.length)];
  const topMat = getMat(topColor, 0.82);
  const botMat = getMat(pantPalette[Math.floor(rand() * pantPalette.length)], 0.86);
  const shoeMat = getMat(rand() < 0.35 ? 0x3f2e21 : 0x18181b, 0.55);

  const isFemale = rand() < 0.44;
  const wearsSaree = isFemale && rand() < 0.55;
  const hasBackpack = !wearsSaree && rand() < 0.52;
  const holdingPhone = rand() < 0.34;
  const isWalking = rand() < 0.4;
  const heightScale = (isFemale ? 0.91 : 0.98) + rand() * 0.1;

  // Grounded contact shadow disc right under the shoes
  const shadow = new THREE.Mesh(g.shadow, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.015;
  p.add(shadow);

  // Articulated Left & Right Legs (hip pivot at y = 0.82)
  const leftLegPivot = new THREE.Group();
  leftLegPivot.position.set(-0.088, 0.82, 0);
  const rightLegPivot = new THREE.Group();
  rightLegPivot.position.set(0.088, 0.82, 0);

  for (const pivot of [leftLegPivot, rightLegPivot]) {
    const legMat = wearsSaree ? skinMat : botMat;
    const thigh = new THREE.Mesh(g.thigh, legMat);
    thigh.position.set(0, -0.2, 0);
    const calf = new THREE.Mesh(g.calf, legMat);
    calf.position.set(0, -0.56, 0);
    const shoe = new THREE.Mesh(g.shoe, shoeMat);
    shoe.position.set(0, -0.785, 0.045);
    pivot.add(thigh, calf, shoe);
    p.add(pivot);
  }

  // Slight natural standing or walking stride
  if (isWalking) {
    leftLegPivot.rotation.x = 0.18;
    rightLegPivot.rotation.x = -0.18;
  } else {
    leftLegPivot.rotation.x = 0.03;
    rightLegPivot.rotation.x = -0.02;
    leftLegPivot.rotation.z = -0.02;
    rightLegPivot.rotation.z = 0.02;
  }

  // Saree / long pleated skirt wrap
  if (wearsSaree) {
    const skirt = new THREE.Mesh(g.sareeSkirt, topMat);
    skirt.position.set(0, 0.45, 0);
    p.add(skirt);
  }

  // Tapered organic waist + chest/shoulders
  const waist = new THREE.Mesh(g.waist, wearsSaree ? topMat : botMat);
  waist.position.set(0, 0.88, 0);
  p.add(waist);

  const torso = new THREE.Mesh(g.torsoUpper, topMat);
  torso.position.set(0, 1.15, 0);
  p.add(torso);

  // Rounded shoulder caps for organic human silhouette (zero Minecraft blockiness!)
  for (const sx of [-0.185, 0.185]) {
    const sh = new THREE.Mesh(g.shoulder, topMat);
    sh.position.set(sx, 1.32, 0);
    p.add(sh);
  }

  // Saree diagonal contrast pallu drape across shoulder
  if (wearsSaree) {
    const palluMat = getMat(palluPalette[Math.floor(rand() * palluPalette.length)], 0.78);
    const pallu = new THREE.Mesh(g.pallu, palluMat);
    pallu.position.set(-0.04, 1.18, 0.095);
    pallu.rotation.z = 0.56;
    p.add(pallu);
  }

  // Articulated Arms (left arm relaxed, right arm may hold phone or swing naturally)
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.205, 1.31, 0);
  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.205, 1.31, 0);

  for (const [idx, armP] of [leftArmPivot, rightArmPivot].entries()) {
    const upper = new THREE.Mesh(g.upperArm, topMat);
    upper.position.set(0, -0.14, 0);
    const forearm = new THREE.Mesh(g.foreArm, skinMat);
    forearm.position.set(0, -0.37, idx === 1 && holdingPhone ? 0.11 : 0.02);
    if (idx === 1 && holdingPhone) forearm.rotation.x = -1.15;
    const hand = new THREE.Mesh(g.hand, skinMat);
    hand.position.set(0, idx === 1 && holdingPhone ? -0.35 : -0.5, idx === 1 && holdingPhone ? 0.22 : 0.03);
    armP.add(upper, forearm, hand);
    if (idx === 1 && holdingPhone) {
      const phone = new THREE.Mesh(g.phone, getMat(0x090d12, 0.2));
      phone.position.set(0, -0.34, 0.26);
      phone.rotation.x = -0.45;
      armP.add(phone);
    }
    armP.rotation.z = idx === 0 ? -0.07 : 0.07;
    armP.rotation.x = isWalking ? (idx === 0 ? -0.15 : 0.15) : 0;
    p.add(armP);
  }

  // Neck, sculpted oval head WITH crisp painted human portrait face, and varied hair style
  const neck = new THREE.Mesh(g.neck, skinMat);
  neck.position.set(0, 1.41, 0);
  p.add(neck);

  const head = new THREE.Mesh(g.head, getFaceMat(skinMat.color.getHex(), isFemale));
  head.scale.set(0.92, 1.12, 1.0);
  head.position.set(0, 1.545, 0.01);
  // Rotate -PI/2 so SphereGeometry UV center (u=0.5) faces strictly +Z forward toward camera/train!
  head.rotation.y = -Math.PI / 2 + (rand() - 0.5) * 0.42;
  p.add(head);

  const hair = new THREE.Mesh(isFemale ? g.hairLong : g.hairShort, hairMat);
  hair.scale.set(0.95, 1.08, 1.02);
  hair.position.set(0, isFemale ? 1.575 : 1.585, -0.015);
  p.add(hair);

  if (isFemale && rand() < 0.72) {
    const bun = new THREE.Mesh(g.bun, hairMat);
    bun.position.set(0, 1.52, -0.115);
    p.add(bun);
  }

  // Optional backpack / shoulder bag
  if (hasBackpack) {
    const bagColors = [0x0f172a, 0x0f766e, 0x7c2d12, 0x1e3a8a, 0x374151];
    const bag = new THREE.Mesh(g.bag, getMat(bagColors[Math.floor(rand() * bagColors.length)], 0.85));
    bag.position.set(0, 1.14, -0.16);
    p.add(bag);
  }

  p.scale.setScalar(heightScale);

  return {
    root: p,
    stationS,
    baseX,
    side,
    phase: rand() * Math.PI * 2,
    strideSpeed: 0.9 + rand() * 0.5,
    leftLegPivot,
    rightLegPivot,
    rightArmPivot,
    stepRange: isWalking ? 0.25 + rand() * 0.25 : 0,
  };
}

/**
 * Builds all 25 authentic Kochi Metro elevated stations featuring:
 * - Sweeping arched tubular steel space-frame truss canopy with white corrugated soffit
 * - Rooftop Solar PV panel arrays (iconic KMRL green energy feature)
 * - Open ventilated glass-louver side facades with turquoise & lemon-yellow accent bands
 * - Angled white steel canopy columns + waist-high glass/steel platform edge barriers
 * - Vitrified tile platforms with crisp yellow tactile warning edges
 * - Vertical garden wraps on concrete street-level portal piers
 * - Multiple bilingual (EN + ML) hanging nameboards, digital PIDs, benches, and articulated passengers
 * - High-contrast yellow `3C STOP` marker at `station.s`
 */
export function buildStations(spline: TrackSpline, stations: StationData[]): StationsSystem {
  const group = new THREE.Group();
  group.name = 'stations';

  const textures: THREE.Texture[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const passengerMatCache = new Map<string, THREE.MeshStandardMaterial>();

  const getPassengerMat = (hex: number, rough = 0.78) => {
    const key = `${hex}_${rough}`;
    let m = passengerMatCache.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: 0.04 });
      passengerMatCache.set(key, m);
      materials.push(m);
    }
    return m;
  };
  const shadowDiscMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  materials.push(shadowDiscMat);
  const animatedPassengers: AnimatedPassenger[] = [];

  const tileTex = makePlatformTileTexture();
  const soffitTex = makeCanopySoffitTexture();
  const solarTex = makeSolarPanelTexture();
  const gardenTex = makeVerticalGardenTexture();
  const pidTex = makePidTexture();
  const stopMarkerTex = makeStopMarkerTexture();
  textures.push(tileTex, soffitTex, solarTex, gardenTex, pidTex, stopMarkerTex);

  const concourseMat = new THREE.MeshStandardMaterial({ color: 0xe3e8ea, roughness: 0.74, metalness: 0.06 });
  const platformMat = new THREE.MeshStandardMaterial({ map: tileTex, color: 0xe2e7e9, roughness: 0.36, metalness: 0.18 });
  const tactileMat = new THREE.MeshStandardMaterial({ color: 0xf4c430, roughness: 0.56 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.36, metalness: 0.42 });
  const darkSteelMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.65 });
  const tealMat = new THREE.MeshStandardMaterial({ color: 0x00a8a8, roughness: 0.38, metalness: 0.16 });
  const lemonMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.42, metalness: 0.08 });
  const gardenMat = new THREE.MeshStandardMaterial({ map: gardenTex, roughness: 0.92, metalness: 0.0 });
  const roofSoffitMat = new THREE.MeshStandardMaterial({
    map: soffitTex,
    color: 0xf8fafc,
    roughness: 0.48,
    metalness: 0.12,
    side: THREE.DoubleSide,
  });
  const solarMat = new THREE.MeshStandardMaterial({
    map: solarTex,
    roughness: 0.25,
    metalness: 0.65,
    side: THREE.DoubleSide,
  });
  const louverGlassMat = new THREE.MeshStandardMaterial({
    color: 0x164e5a,
    roughness: 0.16,
    metalness: 0.62,
    transparent: true,
    opacity: 0.66,
    emissive: new THREE.Color(0x00333b),
    emissiveIntensity: 0.2,
  });
  const railGlassMat = new THREE.MeshStandardMaterial({
    color: 0xb6dde3,
    roughness: 0.12,
    metalness: 0.2,
    transparent: true,
    opacity: 0.35,
  });
  const ledStripMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(0xe6fffa),
    emissiveIntensity: 0.85,
    roughness: 0.2,
  });
  const stopPoleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.6 });
  const stopMarkerMat = new THREE.MeshBasicMaterial({ map: stopMarkerTex, side: THREE.DoubleSide });
  const pidMat = new THREE.MeshBasicMaterial({ map: pidTex, side: THREE.DoubleSide });
  const targetStripMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
  const benchMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.38, metalness: 0.72 });

  materials.push(
    concourseMat,
    platformMat,
    tactileMat,
    steelMat,
    darkSteelMat,
    tealMat,
    lemonMat,
    gardenMat,
    roofSoffitMat,
    solarMat,
    louverGlassMat,
    railGlassMat,
    ledStripMat,
    stopPoleMat,
    stopMarkerMat,
    pidMat,
    targetStripMat,
    benchMat
  );

  // Shared station modular geometries
  const platformLen = 88;
  const platGeo = new THREE.BoxGeometry(3.8, 1.05, platformLen);
  const tactileGeo = new THREE.BoxGeometry(0.36, 0.04, platformLen);
  const waistRailBarGeo = new THREE.BoxGeometry(0.11, 0.09, platformLen - 2);
  const waistPostGeo = new THREE.BoxGeometry(0.12, 1.15, 0.12);
  const waistGlassGeo = new THREE.BoxGeometry(0.06, 0.86, 5.2);
  const outerParapetGeo = new THREE.BoxGeometry(0.24, 1.25, platformLen);
  const louverGeo = new THREE.BoxGeometry(0.14, 2.5, platformLen - 4);
  const concourseGeo = new THREE.BoxGeometry(16.2, 4.4, 68);
  const portalColGeo = new THREE.BoxGeometry(1.55, 11.2, 2.0);
  const gardenWrapGeo = new THREE.BoxGeometry(1.82, 5.6, 2.25);
  const stairGeo = new THREE.BoxGeometry(3.8, 8.5, 5.4);

  // Sweeping Kochi Metro arched steel canopy shell (wide overhang over both platforms!)
  const archR = 10.6;
  const roofArchGeo = new THREE.CylinderGeometry(
    archR,
    archR,
    platformLen + 8,
    24,
    1,
    true,
    Math.PI * 0.18,
    Math.PI * 0.64
  );
  roofArchGeo.rotateX(Math.PI / 2);
  roofArchGeo.rotateZ(Math.PI / 2);

  // Exterior rooftop solar PV strip perched cleanly along both sides of the curved roof
  const solarStripGeo = new THREE.BoxGeometry(4.0, 0.09, platformLen - 10);

  // Tubular arched steel truss ribs visible from inside the cab!
  const trussRibGeo = new THREE.TorusGeometry(archR - 0.16, 0.14, 6, 22, Math.PI * 0.64);
  trussRibGeo.rotateZ(Math.PI * 0.18);

  // Longitudinal steel purlin beams under roof
  const purlinGeo = new THREE.BoxGeometry(0.16, 0.18, platformLen + 6);

  // Angled white steel canopy support column
  const canopyColGeo = new THREE.BoxGeometry(0.32, 6.2, 0.34);

  // Linear LED ceiling lighting strips
  const ledStripGeo = new THREE.BoxGeometry(0.22, 0.08, 7.2);

  // Fascia & hanging bilingual signs + digital PIDs
  const signBoardGeo = new THREE.PlaneGeometry(7.6, 2.26);
  const hangSignGeo = new THREE.PlaneGeometry(3.8, 1.14);
  const pidGeo = new THREE.PlaneGeometry(2.1, 0.66);

  // Benches & bins
  const benchSeatGeo = new THREE.BoxGeometry(0.55, 0.1, 2.6);
  const benchLegGeo = new THREE.BoxGeometry(0.45, 0.42, 0.14);
  const binGeo = new THREE.CylinderGeometry(0.2, 0.18, 0.72, 8);

  // Stop marker
  const stopSignGeo = new THREE.PlaneGeometry(1.05, 1.26);
  const stopPoleGeo = new THREE.CylinderGeometry(0.055, 0.055, 3.0, 6);
  const targetStripGeo = new THREE.BoxGeometry(0.75, 0.05, 1.15);

  // Shared organic lifelike commuter geometries
  const pGeos: PassengerGeos = {
    head: new THREE.SphereGeometry(0.105, 12, 10),
    hairShort: new THREE.SphereGeometry(0.11, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairLong: new THREE.SphereGeometry(0.114, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.68),
    bun: new THREE.SphereGeometry(0.056, 8, 7),
    neck: new THREE.CylinderGeometry(0.046, 0.052, 0.1, 8),
    torsoUpper: new THREE.CylinderGeometry(0.165, 0.14, 0.42, 10),
    waist: new THREE.CylinderGeometry(0.138, 0.145, 0.16, 10),
    shoulder: new THREE.SphereGeometry(0.072, 8, 7),
    thigh: new THREE.CylinderGeometry(0.072, 0.058, 0.39, 8),
    calf: new THREE.CylinderGeometry(0.056, 0.042, 0.39, 8),
    shoe: new THREE.BoxGeometry(0.088, 0.072, 0.19),
    upperArm: new THREE.CylinderGeometry(0.052, 0.044, 0.27, 8),
    foreArm: new THREE.CylinderGeometry(0.042, 0.032, 0.26, 8),
    hand: new THREE.SphereGeometry(0.034, 7, 6),
    sareeSkirt: new THREE.CylinderGeometry(0.145, 0.22, 0.84, 12),
    pallu: new THREE.BoxGeometry(0.13, 0.52, 0.035),
    bag: new THREE.BoxGeometry(0.24, 0.32, 0.14),
    phone: new THREE.BoxGeometry(0.055, 0.095, 0.012),
    shadow: new THREE.CircleGeometry(0.28, 12),
  };

  geometries.push(
    platGeo,
    tactileGeo,
    waistRailBarGeo,
    waistPostGeo,
    waistGlassGeo,
    outerParapetGeo,
    louverGeo,
    concourseGeo,
    portalColGeo,
    gardenWrapGeo,
    stairGeo,
    roofArchGeo,
    solarStripGeo,
    trussRibGeo,
    purlinGeo,
    canopyColGeo,
    ledStripGeo,
    signBoardGeo,
    hangSignGeo,
    pidGeo,
    benchSeatGeo,
    benchLegGeo,
    binGeo,
    stopSignGeo,
    stopPoleGeo,
    targetStripGeo,
    ...Object.values(pGeos)
  );

  for (const st of stations) {
    const rand = mulberry32((st.index + 1) * 4999 + 13);
    const centreS = Math.max(46, Math.min(spline.totalLengthM - 46, st.s - 31));
    const pose = spline.sampleAt(centreS);
    const stopPose = spline.sampleAt(st.s);
    const trackCentre = spline.getTrackCentreAt(centreS);
    const deckMidShift = -trackCentre * 0.5;

    const stGroup = new THREE.Group();
    stGroup.name = `station-${st.code}`;
    stGroup.position.set(pose.x + pose.rx * deckMidShift, pose.y, pose.z + pose.rz * deckMidShift);
    stGroup.rotation.y = pose.yaw;

    const signTex = makeStationSignTexture(st);
    textures.push(signTex);
    const signMat = new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide });
    materials.push(signMat);

    // Side platforms (main driving track on right, return track on left) — generous 0.37m clearance from 1.35m coach flank!
    const platOffset = 3.62 + trackCentre * 0.5;
    for (const side of [-1, 1]) {
      // Vitrified tiled platform deck (top at y = 1.12m, cleanly above viaduct parapet y = 1.08m)
      const plat = new THREE.Mesh(platGeo, platformMat);
      plat.position.set(side * platOffset, 0.595, 0);
      plat.receiveShadow = true;
      stGroup.add(plat);

      // Crisp yellow tactile paving edge strip
      const tactile = new THREE.Mesh(tactileGeo, tactileMat);
      tactile.position.set(side * (platOffset - 1.54), 1.135, 0);
      stGroup.add(tactile);

      // Waist-high stainless-steel & glass outer parapet/safety railing along platform edge back
      const outerX = side * (platOffset + 1.82);
      const outerWall = new THREE.Mesh(outerParapetGeo, concourseMat);
      outerWall.position.set(outerX, 1.62, 0);
      stGroup.add(outerWall);

      const tealLip = new THREE.Mesh(waistRailBarGeo, tealMat);
      tealLip.position.set(outerX - side * 0.04, 2.28, 0);
      stGroup.add(tealLip);

      // Signature Kochi Metro turquoise & lemon-yellow accent stripe on outer facade
      const yellowLip = new THREE.Mesh(waistRailBarGeo, lemonMat);
      yellowLip.position.set(outerX + side * 0.08, 1.25, 0);
      stGroup.add(yellowLip);

      // Ventilated open glass louver wall panel
      const gWall = new THREE.Mesh(louverGeo, louverGlassMat);
      gWall.position.set(outerX, 3.55, 0);
      stGroup.add(gWall);

      // Crisp trackside safety railing posts behind yellow tactile strip (like screenshot 2!)
      const railX = side * (platOffset + 0.85);
      const topBar = new THREE.Mesh(waistRailBarGeo, steelMat);
      topBar.position.set(railX, 2.18, 0);
      stGroup.add(topBar);
      for (let pz = -39; pz <= 39; pz += 6.5) {
        const post = new THREE.Mesh(waistPostGeo, steelMat);
        post.position.set(railX, 1.62, pz);
        stGroup.add(post);

        // Sleek angled white steel canopy support column rising to the curved arch roof
        if (Math.abs(pz) % 13 < 0.1 || Math.abs(pz - 26) < 0.1 || Math.abs(pz + 26) < 0.1) {
          const cCol = new THREE.Mesh(canopyColGeo, steelMat);
          cCol.position.set(side * (platOffset + 1.15), 4.15, pz);
          cCol.rotation.z = side * -0.14;
          stGroup.add(cCol);
        }
      }

      // Linear white glowing LED ceiling light tubes along platform soffit
      for (let lz = -34; lz <= 34; lz += 11.3) {
        const led = new THREE.Mesh(ledStripGeo, ledStripMat);
        led.position.set(side * (platOffset - 0.15), 6.25, lz);
        stGroup.add(led);
      }

      // Multiple crisp bilingual hanging platform nameboards facing incoming trains
      for (const hz of [-22, 6, 30]) {
        const hSign = new THREE.Mesh(hangSignGeo, signMat);
        hSign.position.set(side * (platOffset - 0.2), 4.85, hz);
        hSign.rotation.y = Math.PI;
        stGroup.add(hSign);
      }

      // Overhead digital PID (Next Train 01 MIN)
      const pid = new THREE.Mesh(pidGeo, pidMat);
      pid.position.set(side * (platOffset - 0.5), 4.35, -8);
      pid.rotation.y = Math.PI;
      stGroup.add(pid);

      // Stainless-steel commuter benches & waste bins
      for (const bz of [-16, 16]) {
        const seat = new THREE.Mesh(benchSeatGeo, benchMat);
        seat.position.set(side * (platOffset + 0.35), 1.48, bz);
        stGroup.add(seat);
        for (const lo of [-1.0, 1.0]) {
          const leg = new THREE.Mesh(benchLegGeo, darkSteelMat);
          leg.position.set(side * (platOffset + 0.35), 1.24, bz + lo);
          stGroup.add(leg);
        }
        const bin = new THREE.Mesh(binGeo, tealMat);
        bin.position.set(side * (platOffset + 0.55), 1.41, bz + 2.2);
        stGroup.add(bin);
      }

      // Lifelike articulated Kerala commuters standing naturally behind the tactile strip!
      const pCount = 7 + Math.floor(rand() * 4);
      for (let pi = 0; pi < pCount; pi++) {
        const pz = -32 + pi * (64 / pCount) + (rand() - 0.5) * 4.0;
        const px = side * (platOffset - 0.96 + rand() * 0.92);
        const ap = buildPassenger(rand, pGeos, getPassengerMat, shadowDiscMat, px, side as -1 | 1, st.s);
        ap.root.position.set(px, 1.05, pz);
        // Face mostly toward the tracks with natural conversational angles
        ap.root.rotation.y =
          side === 1 ? -Math.PI / 2 + (rand() - 0.5) * 0.85 : Math.PI / 2 + (rand() - 0.5) * 0.85;
        stGroup.add(ap.root);
        animatedPassengers.push(ap);
      }

      // Exterior bilingual station fascia signboard
      const extSign = new THREE.Mesh(signBoardGeo, signMat);
      extSign.position.set(side * 8.32, -2.5, 0);
      extSign.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
      stGroup.add(extSign);
    }

    // Sweeping Kochi Metro arched canopy roof (corrugated white interior soffit)
    const roof = new THREE.Mesh(roofArchGeo, roofSoffitMat);
    roof.position.set(0, -1.65, 0);
    roof.scale.set(1.06, 1.02, 1.0);
    stGroup.add(roof);

    // Rooftop Solar PV Panel Arrays perched cleanly OUTSIDE the curved arch roof (y = 8.98m -> zero ceiling bleed!)
    for (const side of [-1, 1]) {
      const solar = new THREE.Mesh(solarStripGeo, solarMat);
      solar.position.set(side * 3.15, 8.98, 0);
      solar.rotation.z = side * -0.26;
      stGroup.add(solar);
    }

    // Exposed white arched steel truss ribs spanning overhead every ~11m (iconic silhouette!)
    for (let tz = -42; tz <= 42; tz += 10.5) {
      const rib = new THREE.Mesh(trussRibGeo, steelMat);
      rib.position.set(0, -1.65, tz);
      rib.scale.set(1.06, 1.02, 1.0);
      stGroup.add(rib);
    }

    // Turquoise curved fascia arch rims at BOTH station entrances (instant Kochi Metro identity!)
    for (const ez of [-(platformLen + 8) / 2, (platformLen + 8) / 2]) {
      const entryRim = new THREE.Mesh(trussRibGeo, tealMat);
      entryRim.position.set(0, -1.65, ez);
      entryRim.scale.set(1.07, 1.03, 1.8);
      stGroup.add(entryRim);
    }

    // Longitudinal steel roof purlins
    for (const px of [-5.8, -2.9, 0, 2.9, 5.8]) {
      const purlin = new THREE.Mesh(purlinGeo, steelMat);
      const yLift = Math.sqrt(Math.max(0, archR * archR - (px * 0.94) ** 2)) - 1.95;
      purlin.position.set(px, yLift, 0);
      stGroup.add(purlin);
    }

    // Lower concourse box (y = 6m to 10.4m relative to ground)
    const concourse = new THREE.Mesh(concourseGeo, concourseMat);
    concourse.position.set(0, -4.3, 0);
    concourse.receiveShadow = true;
    stGroup.add(concourse);

    // Concourse turquoise & yellow livery bands
    const bandGeo = new THREE.BoxGeometry(16.36, 0.65, 68.2);
    geometries.push(bandGeo);
    const band = new THREE.Mesh(bandGeo, tealMat);
    band.position.set(0, -2.45, 0);
    stGroup.add(band);

    const yellowBandGeo = new THREE.BoxGeometry(16.36, 0.22, 68.2);
    geometries.push(yellowBandGeo);
    const yBand = new THREE.Mesh(yellowBandGeo, lemonMat);
    yBand.position.set(0, -2.95, 0);
    stGroup.add(yBand);

    // Concourse glass louver facade band
    const cGlassGeo = new THREE.BoxGeometry(16.32, 1.55, 54);
    geometries.push(cGlassGeo);
    const cGlass = new THREE.Mesh(cGlassGeo, louverGlassMat);
    cGlass.position.set(0, -4.25, 0);
    stGroup.add(cGlass);

    // Portal piers with iconic Kochi Metro VERTICAL GARDENS wrapping the lower shafts!
    for (const side of [-1, 1]) {
      for (const pz of [-26, 0, 26]) {
        const col = new THREE.Mesh(portalColGeo, concourseMat);
        col.position.set(side * 6.5, -6.9, pz);
        stGroup.add(col);

        const garden = new THREE.Mesh(gardenWrapGeo, gardenMat);
        garden.position.set(side * 6.5, -9.2, pz);
        stGroup.add(garden);
      }
      const stair = new THREE.Mesh(stairGeo, louverGlassMat);
      stair.position.set(side * 9.8, -8.25, 0);
      stGroup.add(stair);
    }

    // Muttom special depot branch viaduct
    if (st.hasIsland) {
      const depotGeo = new THREE.BoxGeometry(10, 1.4, 90);
      geometries.push(depotGeo);
      const depotBranch = new THREE.Mesh(depotGeo, concourseMat);
      depotBranch.position.set(14.5, -1.4, -20);
      depotBranch.rotation.y = 0.28;
      stGroup.add(depotBranch);
    }

    group.add(stGroup);

    // High-contrast yellow 3C STOP marker board placed at EXACTLY `st.s` (pole tucked BEHIND board!)
    const stopGroup = new THREE.Group();
    stopGroup.position.set(stopPose.x + stopPose.rx * 2.15, stopPose.y, stopPose.z + stopPose.rz * 2.15);
    stopGroup.rotation.y = stopPose.yaw + Math.PI;
    const pole = new THREE.Mesh(stopPoleGeo, stopPoleMat);
    pole.position.set(0, 1.5, -0.07);
    const board = new THREE.Mesh(stopSignGeo, stopMarkerMat);
    board.position.set(0, 2.75, 0);
    const strip = new THREE.Mesh(targetStripGeo, targetStripMat);
    strip.position.set(-0.22, 1.15, 0);
    stopGroup.add(pole, board, strip);
    group.add(stopGroup);

    // Authentic Kochi Metro platform-end safety gate + red 'WARNING 750V DC' sign
    // + circular convex safety mirror + suspended red digital LED clock on hanger rod!
    const endFenceGeo = new THREE.BoxGeometry(2.6, 1.15, 0.08);
    const warnSignGeo = new THREE.PlaneGeometry(0.68, 0.44);
    const mirrorGeo = new THREE.CircleGeometry(0.32, 18);
    const clockBoxGeo = new THREE.BoxGeometry(1.15, 0.34, 0.14);
    const clockHangerGeo = new THREE.CylinderGeometry(0.03, 0.03, 2.8, 6);
    const fireBoxGeo = new THREE.BoxGeometry(0.45, 0.72, 0.24);
    geometries.push(endFenceGeo, warnSignGeo, mirrorGeo, clockBoxGeo, clockHangerGeo, fireBoxGeo);

    const wc = document.createElement('canvas');
    wc.width = 128;
    wc.height = 84;
    const wctx = wc.getContext('2d')!;
    wctx.fillStyle = '#b91c1c';
    wctx.fillRect(0, 0, 128, 84);
    wctx.strokeStyle = '#ffffff';
    wctx.lineWidth = 4;
    wctx.strokeRect(4, 4, 120, 76);
    wctx.fillStyle = '#ffffff';
    wctx.font = '900 18px Inter, sans-serif';
    wctx.textAlign = 'center';
    wctx.fillText('WARNING', 64, 28);
    wctx.font = '800 13px Inter, sans-serif';
    wctx.fillText('750V DC RAIL', 64, 48);
    wctx.fillText('DANGER', 64, 68);
    const warnTex = new THREE.CanvasTexture(wc);
    warnTex.colorSpace = THREE.SRGBColorSpace;
    textures.push(warnTex);
    const warnMat = new THREE.MeshBasicMaterial({ map: warnTex, side: THREE.DoubleSide });
    const mirrorMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.06, metalness: 0.96, side: THREE.DoubleSide });
    const fireMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4, metalness: 0.2 });

    const cc = document.createElement('canvas');
    cc.width = 160;
    cc.height = 48;
    const cctx = cc.getContext('2d')!;
    cctx.fillStyle = '#090d12';
    cctx.fillRect(0, 0, 160, 48);
    cctx.fillStyle = '#ff3b30';
    cctx.font = '800 32px monospace';
    cctx.textAlign = 'center';
    cctx.textBaseline = 'middle';
    cctx.fillText('11:59', 80, 25);
    const clkTex = new THREE.CanvasTexture(cc);
    clkTex.colorSpace = THREE.SRGBColorSpace;
    textures.push(clkTex);
    const clkMat = new THREE.MeshBasicMaterial({ map: clkTex });
    materials.push(warnMat, mirrorMat, fireMat, clkMat);

    for (const side of [-1, 1]) {
      const gate = new THREE.Mesh(endFenceGeo, darkSteelMat);
      gate.position.set(side * (platOffset + 0.05), 1.68, platformLen / 2 - 0.1);
      const warn = new THREE.Mesh(warnSignGeo, warnMat);
      warn.position.set(side * (platOffset + 0.05), 1.72, platformLen / 2 - 0.16);
      const mirror = new THREE.Mesh(mirrorGeo, mirrorMat);
      mirror.position.set(side * (platOffset - 1.15), 3.15, platformLen / 2 - 1.2);
      mirror.rotation.y = side * -0.45;
      const fireBox = new THREE.Mesh(fireBoxGeo, fireMat);
      fireBox.position.set(side * (platOffset + 1.4), 2.25, platformLen / 2 - 3.5);
      stGroup.add(gate, warn, mirror, fireBox);
    }
    const clockHanger = new THREE.Mesh(clockHangerGeo, darkSteelMat);
    clockHanger.position.set(platOffset - 0.65, 6.45, platformLen / 2 - 4.0);
    const clock = new THREE.Mesh(clockBoxGeo, [darkSteelMat, darkSteelMat, darkSteelMat, darkSteelMat, clkMat, clkMat]);
    clock.position.set(platOffset - 0.65, 5.05, platformLen / 2 - 4.0);
    stGroup.add(clockHanger, clock);
  }

  // Dynamic warm station interior light pool — illuminates the nearest station brightly at Night/Monsoon!
  const stationLights = [
    new THREE.PointLight(0xfff5e0, 0, 68, 1.4),
    new THREE.PointLight(0xfff5e0, 0, 68, 1.4),
  ];
  stationLights.forEach((l) => group.add(l));

  function updateLights(trainS: number, weather: WeatherMode): void {
    const intensity = weather === 'night' ? 42 : weather === 'monsoon' ? 18 : 0;
    if (intensity === 0) {
      stationLights.forEach((l) => (l.intensity = 0));
      return;
    }
    // Find nearest station to train
    let nearest = stations[0];
    let bestD = Infinity;
    for (const st of stations) {
      const d = Math.abs(st.s - trainS);
      if (d < bestD) {
        bestD = d;
        nearest = st;
      }
    }
    const centreS = Math.max(46, Math.min(spline.totalLengthM - 46, nearest.s - 31));
    const p1 = spline.sampleAt(Math.max(10, centreS - 18));
    const p2 = spline.sampleAt(Math.min(spline.totalLengthM - 10, centreS + 18));
    stationLights[0].position.set(p1.x - p1.rx * 1.8, p1.y + 5.6, p1.z - p1.rz * 1.8);
    stationLights[0].intensity = intensity;
    stationLights[1].position.set(p2.x - p2.rx * 1.8, p2.y + 5.6, p2.z - p2.rz * 1.8);
    stationLights[1].intensity = intensity;
  }

  function setWeather(mode: WeatherMode): void {
    if (mode === 'night') {
      ledStripMat.emissiveIntensity = 2.2;
      louverGlassMat.emissiveIntensity = 0.9;
      louverGlassMat.emissive.setHex(0x0b5b66);
      roofSoffitMat.color.setHex(0xdce7ec);
    } else if (mode === 'monsoon') {
      ledStripMat.emissiveIntensity = 1.55;
      louverGlassMat.emissiveIntensity = 0.5;
      louverGlassMat.emissive.setHex(0x083e47);
      roofSoffitMat.color.setHex(0xc8d5db);
    } else {
      ledStripMat.emissiveIntensity = 0.6;
      louverGlassMat.emissiveIntensity = 0.14;
      louverGlassMat.emissive.setHex(0x00333b);
      roofSoffitMat.color.setHex(0xf8fafc);
    }
  }

  function updatePassengers(elapsedSec: number, doorsOpen: boolean, trainS: number): void {
    for (const ap of animatedPassengers) {
      if (Math.abs(ap.stationS - trainS) > 150) continue;
      // Subtle natural breathing/weight shift + slight step toward train doors when boarding!
      const sway = Math.sin(elapsedSec * ap.strideSpeed + ap.phase);
      if (ap.stepRange > 0 && doorsOpen && ap.side === 1) {
        const walkFactor = (Math.sin(elapsedSec * 2.2 + ap.phase) + 1) * 0.5;
        ap.root.position.x = ap.baseX - ap.side * walkFactor * ap.stepRange;
        ap.leftLegPivot.rotation.x = Math.sin(elapsedSec * 4.2 + ap.phase) * 0.24;
        ap.rightLegPivot.rotation.x = -Math.sin(elapsedSec * 4.2 + ap.phase) * 0.24;
      } else {
        ap.root.position.x = ap.baseX;
        ap.leftLegPivot.rotation.x = 0.03 + sway * 0.015;
        ap.rightLegPivot.rotation.x = -0.02 - sway * 0.015;
      }
      ap.rightArmPivot.rotation.z = 0.07 + sway * 0.025;
    }
  }

  function dispose(): void {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
  }

  return { group, setWeather, updateLights, updatePassengers, dispose };
}
