# Kochi Metro Blue Line Simulator

An unofficial, 3D browser-based driving simulator for Kochi Metro's elevated **Blue Line (Phase I)** from **Aluva** to **Thrippunithura Terminal** (~27.9 km, 25 stations), built with **TypeScript (strict) + Vite + Three.js (WebGL2) + Tailwind CSS + Web Audio API**.

> **Disclaimer:** *Unofficial Fan Prototype — Entertainment Only.* Not affiliated with Kochi Metro Rail Limited (KMRL). Not a training, operational, or navigation tool. No KMRL logos, Tata Elxsi proprietary station artwork, or copyrighted KMRL audio recordings are redistributed.

## Highlights

- **Real Multi-Source Open Geospatial World**
  - **Track Alignment & Corridors:** © OpenStreetMap contributors (ODbL) — Kochi Metro `relation/7752157`, 3,762 buildings, 1,744 roads, 13 waterways (Periyar River & canals), and 32 parks.
  - **ML Building Footprints:** Microsoft Global ML Building Footprints (ODbL), deduplicated against OSM inside the corridor.
  - **Terrain Elevation:** Copernicus GLO-30 DEM (© DLR and Airbus), blended smoothly outside the viaduct corridor.
  - **Land Cover:** ESA WorldCover 10 m (2021 v200) driving terrain tinting, surface roughness, and vegetation placement.
  - **Live Weather:** [Open-Meteo.com](https://open-meteo.com/) real-time Kochi weather driving cloud cover, wind, rain, fog, and lighting (with manual Day / Night / Monsoon overrides).
  - **Civil Geometry & Dynamics:** August 2011 Kochi Metro DPR (Table 5.1 curve speed limits & Table 5.6 longitudinal grades), updated to as-built 3-coach Alstom Metropolis and 750 V DC third rail specs.
- **Graphics & Atmosphere**
  - Physical single-scattering **Rayleigh + Mie GLSL sky dome** with animated multi-octave fBM cumulus/monsoon clouds, solar disc & aureole, Ernakulam night skyglow, and moon halo.
  - Procedural **PBR texture engine** (paired albedo + Sobel tangent-space normal maps + roughness maps + sparse night emissive maps) and dynamic **PMREM sky/ground IBL**.
  - **Procedural Architecture & Traffic:** Flat concrete terrace roofs with parapet curbs & instanced rooftop tanks/penthouses/AC chillers, traditional Kerala Mangalore-tile pitched roofs, curved coconut palms, broadleaf tropical canopies, and sculpted multi-part Kerala road vehicles (hatchback, sedan, SUV, auto-rickshaw, KSRTC/low-floor city bus) with spinning wheels and headlight beams.
- **Realistic Simulation & Cab**
  - 60 Hz fixed-timestep 1D spline physics (66.55 m articulated 3-coach Alstom Metropolis, jerk limits, low-drag steel-wheel coasting, Monsoon 0.78× braking adhesion, door traction interlock, `R` reverse/set-back capped at 25 km/h).
  - **Urbalis 400-style CBTC/ATP** curve/approach speed protection, starter signals held red on approach and during boarding until doors shut + clearance, and **ATO autopilot** completing all 24 stops cleanly.
  - Lighting-aware 3-screen Alstom Metropolis cab interior (**TCMS**, **ATP Speedometer**, and **live 3D Platform CCTV** feed), analog brake cylinder gauge, and sliding Master Controller T-handle.
  - Single-channel FIFO trilingual PA queue (**Malayalam → English → Hindi**) with pre-generated neural MP3s (`public/audio/`) and smooth acoustic bell chimes (drop-in custom chime override supported — see `public/audio/README.md`).

## Controls

| Key | Action |
| --- | --- |
| `W` / `↑` | Power up |
| `S` / `↓` | Brake |
| `X` | Coast (Neutral) |
| `R` | Reverse / Set-back (when stopped) |
| `Space` | Emergency Brake |
| `E` | Open / Close Doors |
| `A` | Toggle ATO Autopilot |
| `C` | Cycle Camera (Cab / Chase / Trackside) |
| `H` | Horn |
| `M` | Mute Audio |
| `Esc` | Settings Drawer |

## Development

```bash
npm install
npm test          # Vitest physics, CBTC & full 25-station ATO verification
npm run build     # Type-check & production Vite build
npm run dev       # Start local dev server
```

## Data Pipeline Scripts

- `scripts/build-track-data.ts` (`npm run build-data`): Rebuilds `track_blue_line.json` and `stations.json` from `data/raw/export.geojson` and `data/raw/dpr_profiles.json`.
- `scripts/fetch-osm-corridor.py`: Fetches OSM buildings, roads, waterways, and parks along the Blue Line corridor.
- `scripts/fetch-geo-layers.py`: Fetches and bakes Copernicus GLO-30 DEM, ESA WorldCover 10m, and deduplicated Microsoft Global ML Building Footprints into `public/data/`.

## Attributions

- **© OpenStreetMap contributors (ODbL)**
- **Microsoft Global ML Building Footprints (ODbL)**
- **Copernicus GLO-30 DEM © DLR and Airbus**
- **ESA WorldCover 10m 2021 v200**
- **Weather:** Open-Meteo.com (`https://open-meteo.com/`)
