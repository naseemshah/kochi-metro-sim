// SPDX-License-Identifier: GPL-3.0-or-later
import type { TrackSpline } from '../sim/spline';
import * as THREE from 'three';

export interface GeoMeta {
  sources: {
    dem: string;
    worldcover: string;
    buildings_ms: string;
    osm: string;
    weather: string;
  };
  bounds: {
    minLon: number;
    maxLon: number;
    minLat: number;
    maxLat: number;
    xMin: number;
    xMax: number;
    zMin: number;
    zMax: number;
  };
  dem: { cols: number; rows: number; scale: number; minElevM: number; maxElevM: number };
  worldcover: { cols: number; rows: number; classes: Record<string, number> };
  msBuildings: { count: number; sizeKB: number };
}

// [sApprox, heightM, colorIdx, roofStyle (0=flat parapet, 1=Mangalore tile pitched), [x0, z0, ...]]
export type MsBuildingRecord = [number, number, number, number, number[]];

export interface LoadedGeoLayers {
  meta: GeoMeta;
  dem: Int16Array;
  wc: Uint8Array;
  msBuildings: MsBuildingRecord[];
  sampleElevM: (x: number, z: number) => number;
  sampleLandCover: (x: number, z: number) => number;
  /** Height of the drawn ground at a point `dist` metres from the metro line. */
  groundHeight: (x: number, z: number, dist: number) => number;
  /** `shape` may move the ground at a point: it gets the height the terrain would have there. */
  buildTerrainMesh: (spline: TrackSpline, shape?: TerrainShape) => {
    mesh: THREE.Mesh;
    material: THREE.MeshStandardMaterial;
    albedoTex: THREE.CanvasTexture;
    roughTex: THREE.CanvasTexture;
    dispose: () => void;
  };
}

export type TerrainShape = (x: number, z: number, height: number, distToLine: number) => number;

/**
 * Loads baked Copernicus GLO-30 DEM, ESA WorldCover 10m land cover, and
 * Microsoft Global ML Building Footprints cleanly in parallel (< 1.5 MB total!).
 */
export async function loadGeoLayers(): Promise<LoadedGeoLayers | null> {
  try {
    const metaRes = await fetch('/data/geo_meta.json');
    if (!metaRes.ok) return null;
    const meta = (await metaRes.json()) as GeoMeta;

    const [demBuf, wcBuf, msRes] = await Promise.all([
      fetch('/data/dem_kochi.bin').then((r) => (r.ok ? r.arrayBuffer() : null)),
      fetch('/data/worldcover_kochi.bin').then((r) => (r.ok ? r.arrayBuffer() : null)),
      fetch('/data/ms_buildings.json').then((r) => (r.ok ? r.json() : null)),
    ]);

    if (!demBuf || !wcBuf) return null;
    const dem = new Int16Array(demBuf);
    const wc = new Uint8Array(wcBuf);
    const msBuildings: MsBuildingRecord[] =
      msRes && Array.isArray((msRes as { buildings?: MsBuildingRecord[] }).buildings)
        ? (msRes as { buildings: MsBuildingRecord[] }).buildings
        : [];

    const { xMin, xMax, zMin, zMax } = meta.bounds;
    const spanX = xMax - xMin;
    const spanZ = zMax - zMin;

    // DEM rows run north->south (zMin -> zMax), cols run west->east (xMin -> xMax)
    const sampleElevM = (x: number, z: number): number => {
      const u = ((x - xMin) / spanX) * (meta.dem.cols - 1);
      const v = ((z - zMin) / spanZ) * (meta.dem.rows - 1);
      const x0 = Math.max(0, Math.min(meta.dem.cols - 2, Math.floor(u)));
      const y0 = Math.max(0, Math.min(meta.dem.rows - 2, Math.floor(v)));
      const fx = Math.max(0, Math.min(1, u - x0));
      const fy = Math.max(0, Math.min(1, v - y0));
      const row0 = y0 * meta.dem.cols;
      const row1 = (y0 + 1) * meta.dem.cols;
      const h00 = dem[row0 + x0] * meta.dem.scale;
      const h10 = dem[row0 + x0 + 1] * meta.dem.scale;
      const h01 = dem[row1 + x0] * meta.dem.scale;
      const h11 = dem[row1 + x0 + 1] * meta.dem.scale;
      const h0 = h00 + (h10 - h00) * fx;
      const h1 = h01 + (h11 - h01) * fx;
      return h0 + (h1 - h0) * fy;
    };

    const sampleLandCover = (x: number, z: number): number => {
      const u = ((x - xMin) / spanX) * (meta.worldcover.cols - 1);
      const v = ((z - zMin) / spanZ) * (meta.worldcover.rows - 1);
      const cx = Math.max(0, Math.min(meta.worldcover.cols - 1, Math.round(u)));
      const cy = Math.max(0, Math.min(meta.worldcover.rows - 1, Math.round(v)));
      return wc[cy * meta.worldcover.cols + cx];
    };

    const groundHeight = (x: number, z: number, dist: number): number => {
      // Flat within 240 m of the line, so mapped roads and buildings sit flush; real hills beyond
      const blend = Math.max(0, Math.min(1, (dist - 240) / 1150));
      const smooth = blend * blend * (3 - 2 * blend);
      const rawH = Math.max(0, sampleElevM(x, z) - 6.0);
      return sampleLandCover(x, z) === 80 ? -0.18 : Math.min(140, rawH * 1.15) * smooth - 0.04;
    };

    const buildTerrainMesh = (spline: TrackSpline, shape?: TerrainShape) => {
      // Synthesize a crisp 512x640 ESA WorldCover + DEM-hillshade georeferenced PBR ground map!
      const tw = 512;
      const th = 640;
      const cAlb = document.createElement('canvas');
      const cRough = document.createElement('canvas');
      cAlb.width = cRough.width = tw;
      cAlb.height = cRough.height = th;
      const aCtx = cAlb.getContext('2d')!;
      const rCtx = cRough.getContext('2d')!;
      const aImg = aCtx.createImageData(tw, th);
      const rImg = rCtx.createImageData(tw, th);

      for (let py = 0; py < th; py++) {
        const z = zMin + (py / (th - 1)) * spanZ;
        for (let px = 0; px < tw; px++) {
          const x = xMin + (px / (tw - 1)) * spanX;
          const cls = sampleLandCover(x, z);
          const hE = sampleElevM(x + 90, z);
          const hW = sampleElevM(x - 90, z);
          const hN = sampleElevM(x, z - 90);
          const hS = sampleElevM(x, z + 90);
          const shade = Math.max(0.84, Math.min(1.14, 1.0 + ((hE - hW) * 0.4 + (hN - hS) * 0.35) * 0.015));

          // Micro dither breaks up pixel borders organically
          const n = (((px * 73 + py * 137) & 31) - 16) * 0.65;

          let cr = 46;
          let cg = 74;
          let cb = 52;
          let rough = 232;

          switch (cls) {
            case 10: // Tree cover (lush Kerala coconut canopy!)
              cr = 38;
              cg = 74;
              cb = 42;
              rough = 228;
              break;
            case 20: // Shrubland
              cr = 62;
              cg = 88;
              cb = 48;
              rough = 235;
              break;
            case 30: // Grassland
              cr = 74;
              cg = 104;
              cb = 58;
              rough = 238;
              break;
            case 40: // Cropland / emerald paddy fields
              cr = 82;
              cg = 112;
              cb = 54;
              rough = 224;
              break;
            case 50: // Built-up urban Kochi fabric
              cr = 92;
              cg = 94;
              cb = 92;
              rough = 212;
              break;
            case 60: // Bare / laterite soil
              cr = 122;
              cg = 96;
              cb = 76;
              rough = 242;
              break;
            case 80: // Permanent water (Periyar River, Vembanad Lake & canals!)
              cr = 20;
              cg = 86;
              cb = 98;
              rough = 42; // glossy water reflection of Rayleigh sky!
              break;
            case 90: // Herbaceous wetland
              cr = 44;
              cg = 78;
              cb = 62;
              rough = 158;
              break;
            case 95: // Mangroves
              cr = 30;
              cg = 68;
              cb = 46;
              rough = 195;
              break;
            default:
              cr = 52;
              cg = 78;
              cb = 54;
              rough = 230;
          }

          const idx = (py * tw + px) * 4;
          aImg.data[idx] = Math.max(0, Math.min(255, Math.round(cr * shade + n)));
          aImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(cg * shade + n)));
          aImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(cb * shade + n)));
          aImg.data[idx + 3] = 255;

          rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rough;
          rImg.data[idx + 3] = 255;
        }
      }
      aCtx.putImageData(aImg, 0, 0);
      rCtx.putImageData(rImg, 0, 0);

      const albedoTex = new THREE.CanvasTexture(cAlb);
      albedoTex.colorSpace = THREE.SRGBColorSpace;
      albedoTex.anisotropy = 4;
      const roughTex = new THREE.CanvasTexture(cRough);
      roughTex.anisotropy = 4;

      // Build displaced Copernicus GLO-30 mesh flattened smoothly beneath the Blue Line corridor
      // so viaduct piers, roads, buildings, and OSM waterways sit 100% flush with zero z-fighting!
      const segX = 110;
      const segZ = 140;
      const geo = new THREE.PlaneGeometry(spanX, spanZ, segX, segZ);
      geo.rotateX(-Math.PI / 2);
      // Translate plane center to match (xMin..xMax, zMin..zMax)
      geo.translate((xMin + xMax) * 0.5, 0, (zMin + zMax) * 0.5);

      // Build sparse lookup list of Blue Line centerline points every 100m
      const linePts: Array<[number, number]> = [];
      for (let s = spline.startM; s <= spline.totalLengthM; s += 100) {
        const p = spline.sampleAt(s);
        linePts.push([p.x, p.z]);
      }

      const posAttr = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i++) {
        const px = i % (segX + 1);
        const pz = Math.floor(i / (segX + 1));
        if (px === 0 || px === segX || pz === 0 || pz === segZ) {
          // Tuck the outer DEM rim cleanly under the fallback ground plane so distant hills never float
          posAttr.setY(i, -2.5);
          continue;
        }
        const vx = posAttr.getX(i);
        const vz = posAttr.getZ(i);
        let minD2 = 1e18;
        for (let k = 0; k < linePts.length; k++) {
          const dx = vx - linePts[k][0];
          const dz = vz - linePts[k][1];
          const d2 = dx * dx + dz * dz;
          if (d2 < minD2) minD2 = d2;
        }
        const dist = Math.sqrt(minD2);
        const h = groundHeight(vx, vz, dist);
        posAttr.setY(i, shape ? shape(vx, vz, h, dist) : h);
      }
      geo.computeVertexNormals();

      const material = new THREE.MeshStandardMaterial({
        map: albedoTex,
        roughnessMap: roughTex,
        roughness: 1.0,
        metalness: 0.06,
      });
      const mesh = new THREE.Mesh(geo, material);
      mesh.name = 'copernicus-worldcover-terrain';
      mesh.receiveShadow = true;

      return {
        mesh,
        material,
        albedoTex,
        roughTex,
        dispose: () => {
          geo.dispose();
          material.dispose();
          albedoTex.dispose();
          roughTex.dispose();
        },
      };
    };

    return {
      meta,
      dem,
      wc,
      msBuildings,
      sampleElevM,
      sampleLandCover,
      groundHeight,
      buildTerrainMesh,
    };
  } catch {
    return null;
  }
}
