# Kochi Metro Blue Line Simulator

An unofficial 3D browser driving simulator for Kochi Metro's elevated **Blue Line (Phase I)** between **Aluva** and **Thrippunithura Terminal** (~27.9 km, 25 stations), built with **TypeScript (strict) · Vite · Three.js (WebGL2) · Tailwind CSS · Web Audio API**.

> **Unofficial Fan Prototype — Entertainment Only.** Not affiliated with Kochi Metro Rail Limited (KMRL) or any depicted landmark owner. Not a training, operational, or navigation tool. No official KMRL logos, Tata Elxsi station murals, or copyrighted KMRL audio recordings are included.

## Features

- **Real-world Kochi corridor:** 25 ordered stations, **Aluva ↔ Thrippunithura** bidirectional driving (`Demo`, `Full 25`, `Return 25`), a `Yard` run into the depot, Quick Start station picker, and a zoomable **full-screen interactive corridor map** with layer toggles and click-to-spawn.
- **Real-world corridor landmarks & Muttom Depot:** Aluva/Tripunithura end buffers & Kerala heritage terminal motifs, Aluva/Edappally/Palarivattom/Vyttila flyovers, **Muttom Metro Yard** (drivable: spur viaduct over the railway, ramp, drive-through train washer with spinning brushes and water, throat and stabling lines on real OSM track centrelines, sheds, solar canopies, 10 parked trainsets), HMT/Kalamassery industrial stretch, CUSAT gate, **LuLu Mall + Kochi Marriott, with the metro-coach skywalk from Edappally station**, **Pothys at Kaloor**, Changampuzha Park pavilion/amphitheater, Phase 2 Pink Line under-construction junction + rotating crane, **JLN International Stadium**, Lisie Hospital, **Seematti flagship bend**, Centre Square Mall & The Chennai Silks skybridge, **Maharaja's College Ground & brick campus**, GCDA & Rajiv Gandhi Indoor Stadium, **Vyttila Mobility Hub + Water Metro jetty & bobbing catamarans**, Kaniyampuzha River bridge, and **Choice Paradise (137 m, 40 floors + helipad)**.
- **The steel bridge before Thrippunithura and the turn before Ernakulam South**, shaped and coloured after the real ones, with the road flyover and the buildings around them.
- **Indian Railways main line beside and under the metro**, on its mapped alignment, with electrification, five stations and parked trains.
- **Platforms modelled on photographs:** LED train boards, navy and lime signs, louvred walls, and passengers and guards sculpted in Blender who wait, sit and board.
- **Street level:** kerbs, footpaths, shopfronts, power lines and billboards. Shop names and adverts are invented, apart from the landmark stores (LuLu, Pothys, Seematti), whose signs are redrawn in code.
- **Generated houses, shops and sheds where the map has no buildings**, and natural grass, bushes and trees that keep clear of buildings, stations and railway tracks.
- **Multi-source open geospatial data (~1.5 MB):**
  - OpenStreetMap (`relation/7752157`, 3,762 buildings, 1,744 roads, 13 waterways, 32 parks)
  - Microsoft Global ML Building Footprints (337 deduplicated western-corridor footprints)
  - Copernicus GLO-30 DEM terrain (`-2 m` to `79 m`) & ESA WorldCover 10 m land cover
  - Live [Open-Meteo.com](https://open-meteo.com/) weather sync (with Day / Night / Monsoon presets)
- **Visuals & atmosphere:** Rayleigh + Mie GLSL sky dome with animated fBM clouds, Sobel PBR normal/roughness maps + PMREM sky IBL, parapet rooftops & Mangalore clay-tile roofs, coconut palms & clustered broadleaf canopies, sculpted Kerala road vehicles (hatchback, sedan, SUV, auto-rickshaw, KSRTC/low-floor bus), reference-accurate `750 V DC` composite third-rail hood, `M`-headed starter signals, and a zero-flicker boot loader.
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
| `H` | Horn (sounds for as long as you hold it) |
| `M` | Mute Audio |
| `Esc` | Pause / Resume (Settings via gear icon) |

## Data Pipeline

- `scripts/build-track-data.ts` (`npm run build-data`) — cleans OSM GeoJSON and merges Aug 2011 DPR curves/grades.
- `scripts/fetch-osm-corridor.py` — pulls OSM buildings, roads, waterways, and parks along the corridor.
- `scripts/build-railway-data.py` — prepares the railway lines and stations from OpenStreetMap.
- `tools/people/run.sh` — rebuilds the passengers and guard (needs Blender 5).
- `scripts/fetch-geo-layers.py` — bakes Copernicus GLO-30 DEM, ESA WorldCover 10 m, and Microsoft ML footprints into `public/data/`.

## Licensing

- **Original code, shaders, procedural 3D models, landmarks, textures & docs (`src/`, `scripts/`, `index.html`, `README.md`):** **GNU GPL v3.0 or later (`GPL-3.0-or-later`)** — see [LICENSE](LICENSE).
- **Third-party datasets, npm deps & audio:** See [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) for exact ODbL 1.0 (OSM & Microsoft), Copernicus DEM, CC BY 4.0 (ESA WorldCover & Open-Meteo), CC0 1.0 (`horn.mp3`, no longer used), and TTS audio notices.
