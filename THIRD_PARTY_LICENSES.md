# Third-Party Licenses & Data Attributions

Because this project bundles real-world open geographic datasets alongside
original MIT-licensed source code, **those datasets cannot legally be
relicensed as MIT**. Each component stays under its own compatible license:

| Path | Origin | License | Obligations |
| --- | --- | --- | --- |
| `src/`, `scripts/`, `index.html`, `README.md` | Original project code | **MIT** (see `LICENSE`) | Preserve copyright & permission notice |
| `data/raw/export.geojson`, `public/data/osm_corridor.json`, `data/processed/track_blue_line.json`, `public/data/track_blue_line.json`, `data/processed/stations.json`, `public/data/stations.json` | [OpenStreetMap](https://www.openstreetmap.org/copyright) | **ODbL 1.0** | Attribution (`© OpenStreetMap contributors`) & share-alike for derivative databases |
| `public/data/ms_buildings.json` | [Microsoft Global ML Building Footprints](https://github.com/microsoft/GlobalMLBuildingFootprints) | **ODbL 1.0** | Attribution (`Microsoft footprints (ODbL)`) & share-alike for derivative databases |
| `public/data/dem_kochi.bin`, `public/data/geo_meta.json` | [Copernicus GLO-30 DEM](https://registry.opendata.aws/copernicus-dem/) | **Copernicus DEM License** | Free, full, open; attribute `© DLR and Airbus` |
| `public/data/worldcover_kochi.bin` | [ESA WorldCover 10 m 2021 v200](https://esa-worldcover.org/) | **CC BY 4.0** | Attribution required |
| Live Weather API (`src/world/weatherApi.ts`) | [Open-Meteo.com](https://open-meteo.com/) | **CC BY 4.0** | Attribution required (`Weather: Open-Meteo.com`) |
| `data/raw/dpr_profiles.json`, `data/processed/trainsets.json` | Public engineering figures & river trainset names from Kochi Metro DPR (Aug 2011) | Factual data (unrestricted facts; attributed) | Keep unofficial prototype disclaimer |
| `public/audio/chime*.mp3` | Synthesized acoustic bell tones generated procedurally | **MIT / CC0** (original) | — |
| `public/audio/horn.mp3` | Trimmed & pitch-shifted from [Wikimedia Commons `File:Nathan_P5.ogg`](https://commons.wikimedia.org/wiki/File:Nathan_P5.ogg) | **CC0 1.0 Public Domain** | None required (credited courtesy) |
| `public/audio/welcome.mp3`, `doors_*.mp3`, `stations/*.mp3` | Synthesized neural speech generated via `edge-tts` (Microsoft Edge Read Aloud service) | **Caution — Not MIT!** | Subject to Microsoft service terms; **not relicensed under MIT**. Before strict FOSS redistribution, replace with locally generated open-weights TTS (e.g. Piper / Coqui) or your own recorded clips |
| npm packages (`three`, `vite`, `tailwindcss`, `vitest`) | Respective authors | **MIT** | Compatible with MIT |
| npm package (`typescript`) | Microsoft | **Apache-2.0** | Compatible with MIT |

## Trademarks & Fan Prototype Notice

This is an unofficial fan-made entertainment prototype. "Kochi Metro" and
train/station names are referenced solely to depict real-world public transit
geography; KMRL's official logo, Tata Elxsi proprietary station artwork, and
official KMRL audio recordings are not included.
