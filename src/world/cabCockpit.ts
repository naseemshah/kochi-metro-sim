// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from 'three';
import type { Notch, WeatherMode } from '../types';

export interface CabCockpitRig {
  group: THREE.Group;
  setWeather: (mode: WeatherMode) => void;
  updateControls: (notch: Notch, speedMs: number, doorsOpen: boolean, monsoon: boolean, elapsedSec: number) => void;
  dispose: () => void;
}

interface CabPalette {
  pillarHex: number;
  pillarOuter: string;
  pillarMid: string;
  pillarInner: string;
  ceilingTop: string;
  ceilingBot: string;
  gasket: string;
  gasketRim: string;
  cowlTop: string;
  cowlMid: string;
  deckDark: string;
  deckDeep: string;
  panelTop: string;
  bayTop: string;
  highlightRim: string;
  seamDark: string;
  seamLight: string;
  textMuted: string;
  grabBar: string;
  visorTop: string;
  glareTint: string;
  tealAccent: string;
}

function getPalette(mode: WeatherMode): CabPalette {
  if (mode === 'night') {
    return {
      pillarHex: 0x1d2732,
      pillarOuter: '#1b242f',
      pillarMid: '#263443',
      pillarInner: '#314252',
      ceilingTop: '#111820',
      ceilingBot: '#243240',
      gasket: '#0c1117',
      gasketRim: 'rgba(148, 197, 218, 0.25)',
      cowlTop: '#2a3846',
      cowlMid: '#1d2732',
      deckDark: '#121922',
      deckDeep: '#0a0f15',
      panelTop: '#1e2934',
      bayTop: '#141c24',
      highlightRim: 'rgba(148, 200, 224, 0.28)',
      seamDark: 'rgba(0, 0, 0, 0.62)',
      seamLight: 'rgba(148, 196, 218, 0.12)',
      textMuted: 'rgba(206, 224, 236, 0.72)',
      grabBar: '#85763a',
      visorTop: 'rgba(4, 10, 18, 0.44)',
      glareTint: 'rgba(140, 200, 235, 0.06)',
      tealAccent: 'rgba(45, 212, 191, 0.42)',
    };
  }
  if (mode === 'monsoon') {
    return {
      pillarHex: 0x556674,
      pillarOuter: '#50606e',
      pillarMid: '#667786',
      pillarInner: '#788997',
      ceilingTop: '#33404b',
      ceilingBot: '#5e707e',
      gasket: '#1c242b',
      gasketRim: 'rgba(218, 234, 245, 0.38)',
      cowlTop: '#4a5a68',
      cowlMid: '#36434e',
      deckDark: '#242e37',
      deckDeep: '#182027',
      panelTop: '#323f4a',
      bayTop: '#222c35',
      highlightRim: 'rgba(226, 240, 250, 0.36)',
      seamDark: 'rgba(0, 0, 0, 0.50)',
      seamLight: 'rgba(255, 255, 255, 0.16)',
      textMuted: 'rgba(226, 236, 244, 0.80)',
      grabBar: '#ca8a04',
      visorTop: 'rgba(16, 40, 48, 0.36)',
      glareTint: 'rgba(230, 244, 255, 0.09)',
      tealAccent: 'rgba(45, 212, 191, 0.50)',
    };
  }
  return {
    pillarHex: 0x7c8e9c,
    pillarOuter: '#798b99',
    pillarMid: '#96a7b4',
    pillarInner: '#b0bfc9',
    ceilingTop: '#475663',
    ceilingBot: '#8b9eab',
    gasket: '#202931',
    gasketRim: 'rgba(244, 250, 255, 0.55)',
    cowlTop: '#5b6c7b',
    cowlMid: '#414f5c',
    deckDark: '#2c3742',
    deckDeep: '#1e2730',
    panelTop: '#3b4855',
    bayTop: '#26313b',
    highlightRim: 'rgba(240, 248, 255, 0.52)',
    seamDark: 'rgba(0, 0, 0, 0.44)',
    seamLight: 'rgba(255, 255, 255, 0.22)',
    textMuted: 'rgba(234, 242, 248, 0.86)',
    grabBar: '#eab308',
    visorTop: 'rgba(8, 44, 52, 0.30)',
    glareTint: 'rgba(255, 255, 255, 0.11)',
    tealAccent: 'rgba(20, 184, 166, 0.62)',
  };
}

/**
 * Generates an ultra-crisp 2048x1024 sculpted Alstom Metropolis driver's cab surround
 * with natural daylight/night/monsoon bounce shading, fiberglass A-pillars, curved rubber
 * windshield gasket, molded glare-shield brow, Kochi teal trim fillet, AC louver vents,
 * recessed brushed-aluminum display wells, coiled radio cord, sculpted red mushroom EB,
 * brushed stainless-steel Master Controller gate plate, and transparent panoramic windshield.
 */
function drawCabBaseTexture(canvas: HTMLCanvasElement, mode: WeatherMode): void {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d')!;
  const p = getPalette(mode);
  const isNight = mode === 'night';
  const isMonsoon = mode === 'monsoon';

  ctx.clearRect(0, 0, w, h);

  // Sweeping panoramic windshield opening matching 16:9 composition
  const wxBotL = w * 0.098;
  const wxBotR = w * 0.902;
  const wxTopL = w * 0.05;
  const wxTopR = w * 0.95;
  const wyTop = h * 0.024;
  const wyBot = h * 0.614;
  const cr = 78;

  // Appends the windshield subpath WITHOUT calling beginPath() so callers can build evenodd cutouts cleanly!
  const appendWindshieldPath = () => {
    ctx.moveTo(wxBotL + cr, wyBot);
    ctx.lineTo(wxBotR - cr, wyBot);
    ctx.quadraticCurveTo(wxBotR, wyBot, wxBotR + 22, wyBot - cr);
    ctx.lineTo(wxTopR - 12, wyTop + cr);
    ctx.quadraticCurveTo(wxTopR, wyTop, wxTopR - cr, wyTop);
    ctx.lineTo(wxTopL + cr, wyTop);
    ctx.quadraticCurveTo(wxTopL, wyTop, wxTopL + 12, wyTop + cr);
    ctx.lineTo(wxBotL - 22, wyBot - cr);
    ctx.quadraticCurveTo(wxBotL, wyBot, wxBotL + cr, wyBot);
    ctx.closePath();
  };

  // 1. Interior molded fiberglass cab surround OUTSIDE the transparent windshield aperture
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  appendWindshieldPath();
  ctx.clip('evenodd');

  // Sculpted side A-pillars catching bright exterior sky bounce on their inner chamfered edges
  const pGrad = ctx.createLinearGradient(0, 0, w, 0);
  pGrad.addColorStop(0, p.pillarOuter);
  pGrad.addColorStop(0.055, p.pillarMid);
  pGrad.addColorStop(0.095, p.pillarInner);
  pGrad.addColorStop(0.14, p.pillarOuter);
  pGrad.addColorStop(0.86, p.pillarOuter);
  pGrad.addColorStop(0.905, p.pillarInner);
  pGrad.addColorStop(0.945, p.pillarMid);
  pGrad.addColorStop(1, p.pillarOuter);
  ctx.fillStyle = pGrad;
  ctx.fillRect(0, 0, w, h * 0.68);

  // Subtle vertical panel seam along left & right A-pillar fiberglass moldings
  ctx.strokeStyle = p.seamDark;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w * 0.03, 0);
  ctx.lineTo(w * 0.072, h * 0.62);
  ctx.moveTo(w * 0.97, 0);
  ctx.lineTo(w * 0.928, h * 0.62);
  ctx.stroke();

  // Overhead cab header ceiling console curve
  const headGrad = ctx.createLinearGradient(0, 0, 0, h * 0.068);
  headGrad.addColorStop(0, p.ceilingTop);
  headGrad.addColorStop(1, p.ceilingBot);
  ctx.fillStyle = headGrad;
  ctx.fillRect(0, 0, w, h * 0.068);

  // Rubber windshield seal gasket hugging the aperture perimeter
  ctx.beginPath();
  appendWindshieldPath();
  ctx.lineWidth = 42;
  ctx.strokeStyle = p.gasket;
  ctx.stroke();
  ctx.lineWidth = 5;
  ctx.strokeStyle = p.gasketRim;
  ctx.stroke();

  // Subtle recessed hex trim bolts along A-pillar fiberglass panels
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  for (const [bx, by] of [
    [w * 0.022, h * 0.21],
    [w * 0.044, h * 0.43],
    [w * 0.978, h * 0.21],
    [w * 0.956, h * 0.43],
  ]) {
    ctx.beginPath();
    ctx.arc(bx, by, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ergonomic yellow curved cab grab-handles on both A-pillars (classic metro cab detail)
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,0.32)';
  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.moveTo(w * 0.02, h * 0.27);
  ctx.quadraticCurveTo(w * 0.036, h * 0.41, w * 0.049, h * 0.56);
  ctx.moveTo(w * 0.98, h * 0.27);
  ctx.quadraticCurveTo(w * 0.964, h * 0.41, w * 0.951, h * 0.56);
  ctx.stroke();

  ctx.strokeStyle = p.grabBar;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(w * 0.018, h * 0.268);
  ctx.quadraticCurveTo(w * 0.034, h * 0.408, w * 0.047, h * 0.558);
  ctx.moveTo(w * 0.982, h * 0.268);
  ctx.quadraticCurveTo(w * 0.966, h * 0.408, w * 0.953, h * 0.558);
  ctx.stroke();

  ctx.restore();

  // 2. Subtle laminated-glass tint strip, corner glare, and monsoon raindrops INSIDE glass only
  ctx.save();
  ctx.beginPath();
  appendWindshieldPath();
  ctx.clip();

  const visorGrad = ctx.createLinearGradient(0, wyTop, 0, wyTop + 54);
  visorGrad.addColorStop(0, p.visorTop);
  visorGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = visorGrad;
  ctx.fillRect(0, wyTop, w, 58);

  // Faint diagonal specular reflections in far upper corners only (keeps center 100% crisp)
  const glLeft = ctx.createLinearGradient(w * 0.06, wyTop, w * 0.22, wyTop + 220);
  glLeft.addColorStop(0, p.glareTint);
  glLeft.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glLeft;
  ctx.beginPath();
  ctx.moveTo(w * 0.05, wyTop);
  ctx.lineTo(w * 0.19, wyTop);
  ctx.lineTo(w * 0.11, wyTop + 230);
  ctx.lineTo(w * 0.05, wyTop + 230);
  ctx.closePath();
  ctx.fill();

  const glRight = ctx.createLinearGradient(w * 0.94, wyTop, w * 0.78, wyTop + 190);
  glRight.addColorStop(0, p.glareTint);
  glRight.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glRight;
  ctx.beginPath();
  ctx.moveTo(w * 0.95, wyTop);
  ctx.lineTo(w * 0.83, wyTop);
  ctx.lineTo(w * 0.9, wyTop + 190);
  ctx.lineTo(w * 0.95, wyTop + 190);
  ctx.closePath();
  ctx.fill();

  // Subtle varied monsoon droplets near outer glass margins (never obscuring center view)
  if (isMonsoon) {
    let rSeed = 9191;
    const rr = () => {
      rSeed = (rSeed * 1664525 + 1013904223) >>> 0;
      return rSeed / 4294967296;
    };
    for (let i = 0; i < 95; i++) {
      const leftEdge = i % 2 === 0;
      const rx = leftEdge
        ? w * (0.065 + rr() * 0.14 * rr())
        : w * (0.935 - rr() * 0.14 * rr());
      const ry = wyTop + 24 + rr() * (wyBot - wyTop - 40);
      const rad = 1.6 + rr() * 3.1;
      ctx.fillStyle = `rgba(218, 240, 255, ${0.14 + rr() * 0.22})`;
      ctx.beginPath();
      ctx.ellipse(rx, ry, rad * 0.75, rad * (1.2 + rr() * 0.9), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
      ctx.beginPath();
      ctx.arc(rx - rad * 0.2, ry - rad * 0.35, rad * 0.28, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Wiper base pivot knuckle mounted cleanly at bottom lip
  ctx.fillStyle = '#182028';
  ctx.beginPath();
  ctx.arc(w * 0.37, wyBot + 3, 15, Math.PI, 0);
  ctx.fill();

  ctx.restore();

  // 3. Sculpted Curved Molded Dashboard Glare-Shield & Lower Console Desk
  const dashEdgeY = h * 0.626;
  const dashCrownY = h * 0.594;

  const traceDashTop = () => {
    ctx.moveTo(0, dashEdgeY);
    ctx.quadraticCurveTo(w * 0.5, dashCrownY, w, dashEdgeY);
  };

  ctx.beginPath();
  traceDashTop();
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  const cowlGrad = ctx.createLinearGradient(0, dashCrownY, 0, h);
  cowlGrad.addColorStop(0, p.cowlTop);
  cowlGrad.addColorStop(0.11, p.cowlMid);
  cowlGrad.addColorStop(0.42, p.deckDark);
  cowlGrad.addColorStop(1, p.deckDeep);
  ctx.fillStyle = cowlGrad;
  ctx.fill();

  // Daylight/sky specular rim along top curve of the glare-shield brow
  ctx.beginPath();
  traceDashTop();
  ctx.lineWidth = 4;
  ctx.strokeStyle = p.highlightRim;
  ctx.stroke();

  // Subtle signature Kochi Metro turquoise trim line tucked under the brow crest
  ctx.beginPath();
  ctx.moveTo(w * 0.04, dashEdgeY + 8);
  ctx.quadraticCurveTo(w * 0.5, dashCrownY + 14, w * 0.96, dashEdgeY + 8);
  ctx.lineWidth = 3;
  ctx.strokeStyle = p.tealAccent;
  ctx.stroke();

  // Soft molded dashboard micro-texture grain (prevents flat solid-color appearance)
  let seed = 4242;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  ctx.fillStyle = isNight ? 'rgba(255,255,255,0.018)' : 'rgba(255,255,255,0.036)';
  for (let i = 0; i < 4200; i++) {
    ctx.fillRect(rand() * w, dashCrownY + 8 + rand() * (h - dashCrownY), 2, 2);
  }

  // Dual cockpit defroster / AC louver vents flanking the glare-shield shoulders
  const drawVent = (vx: number, vy: number, vw: number, vh: number) => {
    ctx.fillStyle = 'rgba(0,0,0,0.52)';
    ctx.beginPath();
    ctx.roundRect(vx, vy, vw, vh, 6);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    for (let i = 1; i < 6; i++) {
      ctx.fillRect(vx + (vw / 6) * i, vy + 3, 2, vh - 6);
    }
  };
  drawVent(w * 0.06, h * 0.625, 118, 14);
  drawVent(w * 0.882, h * 0.625, 118, 14);

  // Sculpted wrap-around console modules: Left Wing, Center DDU Bay, Right Master Controller Wing
  const drawPanel = (x: number, y: number, pw: number, ph: number, r: number, label: string, topCol: string) => {
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath();
    ctx.roundRect(x - 4, y - 4, pw + 8, ph + 8, r + 3);
    ctx.fill();

    const pg = ctx.createLinearGradient(x, y, x, y + ph);
    pg.addColorStop(0, topCol);
    pg.addColorStop(0.55, p.deckDark);
    pg.addColorStop(1, p.deckDeep);
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.roundRect(x, y, pw, ph, r);
    ctx.fill();

    ctx.strokeStyle = p.seamLight;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = p.seamDark;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x + 2, y + 2, pw - 4, ph - 4, r - 1);
    ctx.stroke();

    // Brushed corner hex fasteners
    ctx.fillStyle = isNight ? '#475569' : '#94a3b8';
    for (const [sx, sy] of [
      [x + 14, y + 14],
      [x + pw - 14, y + 14],
      [x + 14, y + ph - 14],
      [x + pw - 14, y + ph - 14],
    ]) {
      ctx.beginPath();
      ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Silk-screened panel title
    ctx.fillStyle = p.textMuted;
    ctx.font = '700 14px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, x + pw / 2, y + 21);
  };

  drawPanel(w * 0.022, h * 0.648, w * 0.258, h * 0.312, 18, 'BRAKE · DOORS · SAFETY', p.panelTop);
  drawPanel(w * 0.289, h * 0.630, w * 0.422, h * 0.330, 18, 'ALSTOM URBALIS 400 · CAB DDU', p.bayTop);
  drawPanel(w * 0.720, h * 0.648, w * 0.258, h * 0.312, 18, 'TRACTION · MASTER CTRL', p.panelTop);

  // Subtle ambient bounce glow radiating softly off the 3 live displays onto the dashboard bay
  const glow = ctx.createRadialGradient(w * 0.5, h * 0.76, 40, w * 0.5, h * 0.80, 420);
  glow.addColorStop(0, isNight ? 'rgba(45, 212, 191, 0.18)' : 'rgba(200, 235, 255, 0.12)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(w * 0.26, h * 0.62, w * 0.48, h * 0.36);

  // Brushed anodized aluminum trim frames cradling the 3 inset glass screens (ratio 1.40:1 matching 512x360!)
  const drawScreenWell = (sx: number, sy: number, sw: number, sh: number) => {
    // Deep anti-glare hood shadow
    ctx.fillStyle = 'rgba(0,0,0,0.68)';
    ctx.beginPath();
    ctx.roundRect(sx - 9, sy - 9, sw + 18, sh + 18, 12);
    ctx.fill();
    ctx.strokeStyle = isNight ? 'rgba(130, 175, 198, 0.34)' : 'rgba(220, 232, 242, 0.52)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    // Thin dark glass inner recess
    ctx.fillStyle = '#060a0e';
    ctx.beginPath();
    ctx.roundRect(sx - 3, sy - 3, sw + 6, sh + 6, 7);
    ctx.fill();
  };
  drawScreenWell(w * 0.300, h * 0.674, w * 0.126, h * 0.160);
  drawScreenWell(w * 0.437, h * 0.674, w * 0.126, h * 0.160);
  drawScreenWell(w * 0.574, h * 0.674, w * 0.126, h * 0.160);

  // LEFT WING HARDWARE (positioned strictly ABOVE bottom-left minimap & keybind strip!)
  const drawButton = (bx: number, by: number, bw: number, bh: number, col: string, glowCol: string, lbl: string) => {
    ctx.fillStyle = '#090d12';
    ctx.beginPath();
    ctx.roundRect(bx - 4, by - 4, bw + 8, bh + 8, 7);
    ctx.fill();
    ctx.save();
    ctx.shadowColor = glowCol;
    ctx.shadowBlur = isNight ? 18 : 7;
    const bg = ctx.createLinearGradient(bx, by, bx, by + bh);
    bg.addColorStop(0, col);
    bg.addColorStop(1, '#111827');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 5);
    ctx.fill();
    ctx.restore();
    // Specular cap highlight
    ctx.fillStyle = 'rgba(255,255,255,0.34)';
    ctx.fillRect(bx + 3, by + 2, bw - 6, 4);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 10px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(lbl, bx + bw / 2, by + bh + 6);
  };

  drawButton(w * 0.044, h * 0.692, 46, 26, '#eab308', '#facc15', 'ACK');
  drawButton(w * 0.082, h * 0.692, 46, 26, '#10b981', '#34d399', 'DOOR L');
  drawButton(w * 0.120, h * 0.692, 46, 26, '#10b981', '#34d399', 'DOOR R');
  drawButton(w * 0.044, h * 0.758, 46, 26, '#0284c7', '#38bdf8', 'WIPER');
  drawButton(w * 0.082, h * 0.758, 46, 26, '#f97316', '#fb923c', 'HORN');

  // Coiled black radio cord resting neatly along upper-left margin
  ctx.strokeStyle = '#0c1015';
  ctx.lineWidth = 5.5;
  for (let cy = 0; cy < 6; cy++) {
    ctx.beginPath();
    ctx.arc(w * 0.025, h * 0.695 + cy * 12, 7, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.stroke();
  }

  // Sculpted 3D Red Mushroom Emergency Stop Button (yellow safety collar, clear of minimap/keybinds)
  const mx = w * 0.172;
  const my = h * 0.742;
  ctx.fillStyle = '#eab308';
  ctx.beginPath();
  ctx.arc(mx, my, 38, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath();
  ctx.arc(mx + 3, my + 5, 27, 0, Math.PI * 2);
  ctx.fill();
  const mGrad = ctx.createRadialGradient(mx - 7, my - 9, 4, mx, my, 27);
  mGrad.addColorStop(0, '#ff8f8f');
  mGrad.addColorStop(0.45, '#dc2626');
  mGrad.addColorStop(1, '#7f1d1d');
  ctx.fillStyle = mGrad;
  ctx.beginPath();
  ctx.arc(mx, my, 27, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff5f5';
  ctx.font = '900 13px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('EB', mx, my + 1);

  // Subtle recessed mounting shadow well behind the live chrome analog brake pressure gauge (u=0.236, v=0.742)
  ctx.fillStyle = 'rgba(0,0,0,0.52)';
  ctx.beginPath();
  ctx.arc(w * 0.236, h * 0.742, 56, 0, Math.PI * 2);
  ctx.fill();

  // RIGHT WING HARDWARE (positioned strictly ABOVE bottom-right square icon toolbar!)
  const drawAuxSwitch = (sx: number, sy: number, lbl: string, ledCol: string) => {
    ctx.fillStyle = '#090d12';
    ctx.beginPath();
    ctx.arc(sx, sy, 17, 0, Math.PI * 2);
    ctx.fill();
    const kg = ctx.createLinearGradient(sx - 12, sy - 12, sx + 12, sy + 12);
    kg.addColorStop(0, '#64748b');
    kg.addColorStop(1, '#1e293b');
    ctx.fillStyle = kg;
    ctx.beginPath();
    ctx.arc(sx, sy, 12.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(sx - 1.5, sy - 9, 3, 7);
    ctx.fillStyle = ledCol;
    ctx.beginPath();
    ctx.arc(sx, sy - 24, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = p.textMuted;
    ctx.font = '600 9.5px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(lbl, sx, sy + 21);
  };

  drawAuxSwitch(w * 0.752, h * 0.710, 'HEAD', isNight ? '#fde047' : '#475569');
  drawAuxSwitch(w * 0.794, h * 0.710, 'SALOON', isNight ? '#34d399' : '#475569');
  drawAuxSwitch(w * 0.836, h * 0.710, 'FLASH', '#475569');
  drawAuxSwitch(w * 0.752, h * 0.808, 'ATO', '#14b8a6');
  drawAuxSwitch(w * 0.794, h * 0.808, 'CBTC', '#34d399');
  drawAuxSwitch(w * 0.836, h * 0.808, 'BYP', '#475569');

  // Brushed stainless-steel Master Controller Gate Plate (ends at v=0.870, cleanly above bottom-right icons!)
  const gx = w * 0.872;
  const gy = h * 0.672;
  const gw = w * 0.086;
  const gh = h * 0.198;
  const gateGrad = ctx.createLinearGradient(gx, gy, gx + gw, gy + gh);
  gateGrad.addColorStop(0, isNight ? '#475569' : '#cbd5e1');
  gateGrad.addColorStop(0.5, isNight ? '#334155' : '#e2e8f0');
  gateGrad.addColorStop(1, isNight ? '#1e293b' : '#94a3b8');
  ctx.fillStyle = gateGrad;
  ctx.beginPath();
  ctx.roundRect(gx, gy, gw, gh, 9);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.52)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Deep recessed vertical lever slot
  ctx.fillStyle = '#070a0e';
  ctx.beginPath();
  ctx.roundRect(gx + 24, gy + 14, 22, gh - 28, 7);
  ctx.fill();

  const detents: Array<[string, number, string]> = [
    ['P3', 0.12, '#047857'],
    ['P2', 0.23, '#047857'],
    ['P1', 0.34, '#047857'],
    ['N', 0.47, '#0f172a'],
    ['B1', 0.59, '#b45309'],
    ['B2', 0.70, '#b45309'],
    ['B3', 0.81, '#b45309'],
    ['EB', 0.91, '#b91c1c'],
  ];
  ctx.font = '800 12px Inter, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const [lbl, frac, col] of detents) {
    const yy = gy + frac * gh;
    ctx.fillStyle = isNight ? '#f1f5f9' : col;
    ctx.fillText(lbl, gx + 56, yy);
    ctx.fillStyle = isNight ? 'rgba(255,255,255,0.32)' : 'rgba(0,0,0,0.42)';
    ctx.fillRect(gx + 46, yy - 1, 8, 2);
  }

  // Compact laminated Working Timetable card placed neatly to the RIGHT of the center speed capsule (100% unobstructed!)
  ctx.save();
  ctx.translate(w * 0.640, h * 0.880);
  ctx.rotate(-0.025);
  ctx.fillStyle = '#e5dccd';
  ctx.beginPath();
  ctx.roundRect(0, 0, 158, 60, 6);
  ctx.fill();
  ctx.fillStyle = '#0f766e';
  ctx.fillRect(0, 0, 158, 16);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 9.5px Inter, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('BLUE LINE TIMETABLE', 8, 8.5);
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 9.5px Inter, sans-serif';
  ctx.fillText('ALVA → TRPT · 750V DC', 8, 29);
  ctx.fillStyle = '#475569';
  ctx.font = '600 8.5px Inter, sans-serif';
  ctx.fillText('Max 80 km/h · CBTC ATO', 8, 45);
  ctx.restore();
}

/** Creates a dynamic cylindrical shaded T-handle knob texture for the Master Controller. */
function makeThrottleHandleTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(0,0,0,0.52)';
  ctx.beginPath();
  ctx.roundRect(14, 24, 228, 62, 22);
  ctx.fill();
  const g = ctx.createLinearGradient(0, 8, 0, 68);
  g.addColorStop(0, '#788896');
  g.addColorStop(0.28, '#334155');
  g.addColorStop(0.75, '#0f172a');
  g.addColorStop(1, '#020617');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(10, 8, 236, 56, 20);
  ctx.fill();
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(106, 12, 44, 48);
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  for (let x = 28; x < 98; x += 14) ctx.fillRect(x, 14, 4, 42);
  for (let x = 160; x < 230; x += 14) ctx.fillRect(x, 14, 4, 42);
  ctx.fillStyle = '#14b8a6';
  ctx.fillRect(122, 16, 12, 40);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds the camera-locked Alstom Metropolis cab interior with dynamic Day/Night/Monsoon
 * ambient shading, transparent panoramic windshield, 3 recessed glass displays, live dual-scale
 * analog brake gauge, sculpted T-handle Master Controller, and sweeping wiper blade.
 *
 * NOTE: Every cockpit mesh uses transparent:true, depthTest:false, depthWrite:false so Three.js
 * renders ALL of them strictly in renderOrder sequence (preventing opaque meshes from being
 * hidden behind the transparent cab surround plane).
 */
export function buildCabCockpit(
  tcmsTex: THREE.CanvasTexture,
  speedoTex: THREE.CanvasTexture,
  cctvMat: THREE.MeshBasicMaterial,
  cctvOverlayTex: THREE.CanvasTexture,
  brakeGaugeTex: THREE.CanvasTexture
): CabCockpitRig & { cctvOverlayMesh: THREE.Mesh } {
  const group = new THREE.Group();
  group.name = 'realistic-cab-cockpit';

  // Exact frustum plane at z = -1.05m for fov = 62deg, 16:9 viewport
  const zCab = -1.05;
  const planeH = 2 * Math.abs(zCab) * Math.tan((62 * Math.PI) / 360); // ~1.262 m
  const planeW = planeH * (16 / 9); // ~2.243 m

  const cabCanvas = document.createElement('canvas');
  cabCanvas.width = 2048;
  cabCanvas.height = 1024;
  drawCabBaseTexture(cabCanvas, 'day');

  const cabTex = new THREE.CanvasTexture(cabCanvas);
  cabTex.colorSpace = THREE.SRGBColorSpace;
  cabTex.anisotropy = 4;

  const cabMat = new THREE.MeshBasicMaterial({
    map: cabTex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const cabPlane = new THREE.Mesh(new THREE.PlaneGeometry(planeW, planeH), cabMat);
  cabPlane.position.set(0, 0, zCab);
  cabPlane.renderOrder = 10;
  group.add(cabPlane);

  // Subtle side pillar fill wings so ultrawide monitors never expose bare edges outside 16:9
  const sideWingMat = new THREE.MeshBasicMaterial({
    color: getPalette('day').pillarHex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sideWingGeo = new THREE.PlaneGeometry(1.2, planeH);
  const leftWing = new THREE.Mesh(sideWingGeo, sideWingMat);
  leftWing.position.set(-planeW / 2 - 0.6, 0, zCab);
  leftWing.renderOrder = 10;
  const rightWing = new THREE.Mesh(sideWingGeo, sideWingMat);
  rightWing.position.set(planeW / 2 + 0.6, 0, zCab);
  rightWing.renderOrder = 10;
  group.add(leftWing, rightWing);

  // Convert normalized [0..1] canvas coordinates into camera-space (x, y)
  const toXY = (u: number, v: number): [number, number] => [
    (u - 0.5) * planeW,
    (0.5 - v) * planeH,
  ];

  // Articulated windshield wiper arm sweeping behind the rubber gasket (renderOrder 9 < 10)
  const [wx, wy] = toXY(0.37, 0.614);
  const armPivot = new THREE.Group();
  armPivot.position.set(wx, wy, zCab - 0.002);
  const armGeo = new THREE.PlaneGeometry(0.58, 0.011);
  armGeo.translate(0.29, 0, 0);
  const armMat = new THREE.MeshBasicMaterial({
    color: 0x10161c,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const armMesh = new THREE.Mesh(armGeo, armMat);
  armMesh.renderOrder = 9;
  armPivot.add(armMesh);
  group.add(armPivot);

  // 3 Live Cockpit Displays fitted EXACTLY inside their brushed-steel recessed wells (ratio 1.40:1)
  const scrW = 0.126 * planeW;
  const scrH = 0.160 * planeH;
  const scrGeo = new THREE.PlaneGeometry(scrW, scrH);
  const [, scrY] = toXY(0.5, 0.674 + 0.160 / 2);

  const leftScrMat = new THREE.MeshBasicMaterial({
    map: tcmsTex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const leftScr = new THREE.Mesh(scrGeo, leftScrMat);
  leftScr.position.set(toXY(0.300 + 0.063, 0)[0], scrY, zCab + 0.004);
  leftScr.renderOrder = 12;
  group.add(leftScr);

  const midScrMat = new THREE.MeshBasicMaterial({
    map: speedoTex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const midScr = new THREE.Mesh(scrGeo, midScrMat);
  midScr.position.set(toXY(0.437 + 0.063, 0)[0], scrY, zCab + 0.004);
  midScr.renderOrder = 12;
  group.add(midScr);

  // Ensure shared CCTV material sorts into the transparent cockpit layer above cabPlane
  cctvMat.transparent = true;
  cctvMat.depthTest = false;
  cctvMat.depthWrite = false;
  const rightScr = new THREE.Mesh(scrGeo, cctvMat);
  rightScr.position.set(toXY(0.574 + 0.063, 0)[0], scrY, zCab + 0.004);
  rightScr.renderOrder = 12;
  group.add(rightScr);

  // CCTV live status label overlay
  const cctvOverlayMat = new THREE.MeshBasicMaterial({
    map: cctvOverlayTex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const cctvOverlayMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(scrW, scrH * 0.115),
    cctvOverlayMat
  );
  cctvOverlayMesh.position.set(
    toXY(0.574 + 0.063, 0)[0],
    scrY + scrH * 0.442,
    zCab + 0.006
  );
  cctvOverlayMesh.renderOrder = 14;
  cctvOverlayMesh.visible = false;
  group.add(cctvOverlayMesh);

  // Live chrome-bezel analog brake cylinder pressure gauge on Left Wing (u=0.236, v=0.742)
  const [gx, gy] = toXY(0.236, 0.742);
  const bezelGeo = new THREE.RingGeometry(0.056, 0.065, 32);
  const bezelMat = new THREE.MeshBasicMaterial({
    color: 0xcbd5e1,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const bezel = new THREE.Mesh(bezelGeo, bezelMat);
  bezel.position.set(gx, gy, zCab + 0.005);
  bezel.renderOrder = 12;
  group.add(bezel);

  const gaugeGeo = new THREE.CircleGeometry(0.056, 32);
  const gaugeMat = new THREE.MeshBasicMaterial({
    map: brakeGaugeTex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const gauge = new THREE.Mesh(gaugeGeo, gaugeMat);
  gauge.position.set(gx, gy, zCab + 0.004);
  gauge.renderOrder = 12;
  group.add(gauge);

  const needleGeo = new THREE.PlaneGeometry(0.044, 0.0048);
  needleGeo.translate(0.019, 0, 0);
  const needleMat = new THREE.MeshBasicMaterial({
    color: 0xef4444,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const brakeNeedle = new THREE.Mesh(needleGeo, needleMat);
  brakeNeedle.position.set(gx, gy, zCab + 0.007);
  brakeNeedle.renderOrder = 13;
  group.add(brakeNeedle);

  // Sculpted sliding Master Controller T-handle riding inside the brushed-steel gate slot
  const handleTex = makeThrottleHandleTexture();
  const handleMat = new THREE.MeshBasicMaterial({
    map: handleTex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const handleGeo = new THREE.PlaneGeometry(0.112, 0.042);
  const handleMesh = new THREE.Mesh(handleGeo, handleMat);
  const [hx] = toXY(0.872 + 0.017, 0);
  handleMesh.position.set(hx, toXY(0, 0.672 + 0.47 * 0.198)[1], zCab + 0.008);
  handleMesh.renderOrder = 15;
  group.add(handleMesh);

  let lastWeather: WeatherMode = 'day';

  function setWeather(mode: WeatherMode): void {
    if (mode === lastWeather) return;
    lastWeather = mode;
    drawCabBaseTexture(cabCanvas, mode);
    cabTex.needsUpdate = true;
    sideWingMat.color.setHex(getPalette(mode).pillarHex);
  }

  function updateControls(
    notch: Notch,
    _speedMs: number,
    _doorsOpen: boolean,
    monsoon: boolean,
    elapsedSec: number
  ): void {
    const fracMap: Record<Notch, number> = {
      [3]: 0.12,
      [2]: 0.23,
      [1]: 0.34,
      [0]: 0.47,
      [-1]: 0.59,
      [-2]: 0.70,
      [-3]: 0.81,
      [-4]: 0.91,
    };
    const vPos = 0.672 + fracMap[notch] * 0.198;
    handleMesh.position.y = toXY(0, vPos)[1];

    const brakeLoad = notch < 0 ? Math.abs(notch) / 4 : 0.12;
    brakeNeedle.rotation.z = Math.PI * 1.15 - brakeLoad * Math.PI * 1.2;

    armPivot.rotation.z = monsoon ? 0.04 + Math.abs(Math.sin(elapsedSec * 2.5)) * 1.05 : 0.015;
  }

  function dispose(): void {
    cabTex.dispose();
    cabMat.dispose();
    sideWingMat.dispose();
    sideWingGeo.dispose();
    armMat.dispose();
    armGeo.dispose();
    leftScrMat.dispose();
    midScrMat.dispose();
    cctvOverlayMat.dispose();
    bezelMat.dispose();
    bezelGeo.dispose();
    gaugeMat.dispose();
    gaugeGeo.dispose();
    needleMat.dispose();
    needleGeo.dispose();
    handleTex.dispose();
    handleMat.dispose();
    handleGeo.dispose();
    cabPlane.geometry.dispose();
    scrGeo.dispose();
    cctvOverlayMesh.geometry.dispose();
  }

  return { group, cctvOverlayMesh, setWeather, updateControls, dispose };
}
