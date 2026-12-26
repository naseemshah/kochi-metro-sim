# Kochi Metro Blue Line Simulator

An unofficial 3D browser driving simulator for Kochi Metro's elevated **Blue Line (Phase I)** between **Aluva** and **Thrippunithura Terminal** (~27.9 km, 25 stations), built with **TypeScript (strict) · Vite · Three.js (WebGL2) · Tailwind CSS · Web Audio API**.

> **Unofficial Fan Prototype — Entertainment Only.** Not affiliated with Kochi Metro Rail Limited (KMRL). Not a training, operational, or navigation tool. No KMRL logos, Tata Elxsi station artwork, or copyrighted KMRL audio recordings are included.

## Features

- **Real-world Kochi corridor:** 25 ordered stations, **Aluva ↔ Thrippunithura** bidirectional driving (`Demo`, `Full 25`, `Return 25`), Quick Start station picker, and a zoomable **full-screen interactive corridor map** with layer toggles and click-to-spawn.
- **Multi-source open geospatial data (~1.5 MB):**
  - OpenStreetMap (`relation/7752157`, 3,762 buildings, 1,744 roads, 13 waterways, 32 parks)
  - Microsoft Global ML Building Footprints (337 deduplicated western-corridor footprints)
  - Copernicus GLO-30 DEM terrain (`-2 m` to `79 m`) & ESA WorldCover 10 m land cover
  - Live [Open-Meteo.com](https://open-meteo.com/) weather sync (with Day / Night / Monsoon presets)
- **Visuals & atmosphere:** Rayleigh + Mie GLSL sky dome with animated fBM clouds, Sobel PBR normal/roughness maps + PMREM sky IBL, parapet rooftops & Mangalore clay-tile roofs, curved coconut palms & clustered broadleaf canopies, sculpted Kerala road vehicles (hatchback, sedan, SUV, auto-rickshaw, KSRTC/low-floor bus), reference-accurate `750 V DC` composite third-rail hood, `M`-headed starter signals, and a zero-flicker boot loader.
- **Simulation & cab:** 60 Hz 1D spline physics, Urbalis 400-style CBTC/ATP curves, starter signal clearance interlock, ATO autopilot (`10/10` unit tests), randomly assigned river trainset per ride rendered inside the windshield LED + coach flanks, lighting-aware 3-screen cab (`TCMS`, `ATP Speedo`, live 3D Platform CCTV), FIFO trilingual PA queue (`ML → EN → HI`), and tabbed **Graphics Settings** (presets, Power Saver, FPS cap, detail distance, shadows).

## Quick Start

```bash
npm install
npm test      # Vitest physics, CBTC & full 25-station ATO suite
npm run build # Strict TypeScript check + production bundle
npm run dev   # Local dev server
```

## Controls

| Key | Action |
| --- | --- |
| `W` / `↑` | Power up |
| `S` / `↓` | Brake |
| `X` | Coast (Neutral) |
| `R` | Reverse / Set-back (stopped only) |
| `Space` | Emergency Brake |
| `E` | Open / Close Doors |
| `A` | Toggle ATO Autopilot |
| `C` | Cycle Camera (`Cab` / `Chase` / `Trackside`) |
| `H` | Horn |
| `M` | Mute Audio |
| `Esc` | Settings Drawer |

## Data Pipeline

- `scripts/build-track-data.ts` (`npm run build-data`) — cleans OSM GeoJSON and merges Aug 2011 DPR curves/grades.
- `scripts/fetch-osm-corridor.py` — pulls OSM buildings, roads, waterways, and parks along the corridor.
- `scripts/fetch-geo-layers.py` — bakes Copernicus GLO-30 DEM, ESA WorldCover 10 m, and Microsoft ML footprints into `public/data/`.

## Licensing

- **Original code (`src/`, `scripts/`, `index.html`, `README.md`):** **MIT** — see [LICENSE](LICENSE).
- **Third-party datasets & audio:** See [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) for exact ODbL 1.0 (OSM & Microsoft), Copernicus DEM, CC BY 4.0 (ESA WorldCover & Open-Meteo), and TTS audio notices.
