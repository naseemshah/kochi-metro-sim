# Third-Party Licenses & Data Attributions

Original source code, WebGL shaders, procedural 3D models and scenery/landmark
geometry, procedural textures, build scripts, and documentation in this
repository are licensed under the **GNU General Public License v3.0 or later
(`GPL-3.0-or-later`)** — see [LICENSE](LICENSE).

Because this project bundles real-world open geographic datasets and third-party
dependencies alongside GPL-3.0-or-later code, **we cannot legally relicense
third-party copyright works under GPL-3.0-or-later**. Each component retains its
upstream license as documented below:

| Path | Origin | License | GPL-3.0-or-later Compatibility & Obligations |
| --- | --- | --- | --- |
| `src/`, `scripts/`, `index.html`, `README.md` (incl. procedural 3D scenery, landmarks, depot, stations, rolling stock, shaders, textures) | Original project work | **GPL-3.0-or-later** (see [LICENSE](LICENSE)) | Copyleft: derivative works distributed must remain GPL-3.0-or-later with source code available |
| `public/audio/chime*.mp3` | Synthesized acoustic bell tones generated procedurally | **GPL-3.0-or-later / CC0** (original) | Same as project |
| `public/audio/platform/chime.mp3` | Original tune synthesized by `scripts/build-platform-pa.py`; not a copy of the KMRL chime | **GPL-3.0-or-later** (original) | Same as project |
| `src/audio/railSignals.ts` (guard's whistle) | Synthesized in the browser, no recordings | **GPL-3.0-or-later** (original) | Same as project |
| `public/people/*`, `tools/people/` | Original figures sculpted and baked with Blender by the scripts in `tools/people/` | **GPL-3.0-or-later** (original) | Same as project |
| `data/raw/export.geojson`, `public/data/osm_corridor.json`, `public/data/pink_corridor.json`, `public/data/railway.json`, `public/data/aluva_north.json`, `data/processed/track_blue_line.json`, `public/data/track_blue_line.json`, `data/processed/stations.json`, `public/data/stations.json` | [OpenStreetMap](https://www.openstreetmap.org/copyright) | **ODbL 1.0** | **Separate database license** (not relicensed as GPL). Treated as an independent database / Produced Work; keep `© OpenStreetMap contributors` attribution & share-alike on derivative databases |
| `public/data/ms_buildings.json` | [Microsoft Global ML Building Footprints](https://github.com/microsoft/GlobalMLBuildingFootprints) | **ODbL 1.0** | **Separate database license**; keep `Microsoft footprints (ODbL)` attribution & share-alike on derivative databases |
| `public/data/frontage.json` | Notes made by eye for this project on the buildings, walls, plants and ground beside the Blue Line; the `at` points were taken from OpenStreetMap and Microsoft building outlines | **ODbL 1.0** for those points | Keep the `© OpenStreetMap contributors` and `Microsoft footprints (ODbL)` attribution & share-alike |
| `public/data/pink_frontage.json` | The same kind of notes, made by eye for this project, for the Pink Line; the `at` points were taken from OpenStreetMap building outlines | **ODbL 1.0** for those points | Keep the `© OpenStreetMap contributors` attribution & share-alike |
| `public/data/airport_frontage.json` | The same kind of notes, made by eye for this project, for the planned airport line; the `at` points were taken from OpenStreetMap building outlines | **ODbL 1.0** for those points | Keep the `© OpenStreetMap contributors` attribution & share-alike |
| `public/data/dem_kochi.bin`, `public/data/geo_meta.json` | [Copernicus GLO-30 DEM](https://registry.opendata.aws/copernicus-dem/) | **Copernicus DEM License** | Free, full, open; attribute `© DLR and Airbus` (not relicensed as GPL) |
| `public/data/worldcover_kochi.bin` | [ESA WorldCover 10 m 2021 v200](https://esa-worldcover.org/) | **CC BY 4.0** | One-way compatible with GPL-3.0; attribution required |
| `public/data/kochimetro_satellite_tiles/` | Copernicus Sentinel-2C L2A, tiles 43PFL and 43PFM, acquired 2026-11-23; processed into an offline tile pyramid with `scripts/build-satellite-map.sh` | [Copernicus Sentinel Data Legal Notice](https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice) | Free, full, open use; attribution shown in-game: `Contains modified Copernicus Sentinel data 2026` |
| Live Weather API (`src/world/weatherApi.ts`) | [Open-Meteo.com](https://open-meteo.com/) | **CC BY 4.0** | Attribution required (`Weather: Open-Meteo.com`) |
| `data/raw/dpr_profiles.json`, `data/processed/trainsets.json` | Public engineering figures & river trainset names from Kochi Metro DPR (Aug 2011) | Factual data (attributed) | Keep unofficial prototype disclaimer |
| `public/audio/terminal*.mp3`, `doors_*_en.mp3`, `stations/*.mp3`, `platform/*_{ml,en,hi}.mp3` | Synthesized neural speech generated via `edge-tts` (Microsoft Edge Read Aloud service) | **Caution — Not GPL-3.0!** | Subject to Microsoft service terms; **not covered by GPL-3.0-or-later**. Before strict GPL-only redistribution, replace with locally generated open-weights TTS (e.g. Piper / Coqui) or your own recorded clips |
| npm packages (`three`, `vite`, `tailwindcss`, `@tailwindcss/vite`, `vitest`, `tsx`, `@types/node`, `@types/three`) | Respective authors | **MIT** | Fully compatible with GPL-3.0-or-later |
| npm package (`typescript`) | Microsoft | **Apache-2.0** | Fully compatible with GPL-3.0-or-later |
| Fonts [Manjari](https://smc.org.in/fonts/manjari), [Noto Sans Malayalam](https://github.com/notofonts/malayalam), [Inter](https://rsms.me/inter/) | Swathanthra Malayalam Computing; The Noto Project; Rasmus Andersson | **OFL-1.1** | Loaded from Google Fonts, not bundled |
| Tools used to make the data, people and sound (Blender, OpenVDB, GDAL, FFmpeg, NumPy, PyWorld, edge-tts, Overpass API) | Respective authors | Their own licences, named on the game's Credits page (`src/ui/credits.ts`) | Only used to prepare files; not part of the game |

## Trademarks, Landmarks & Fan Prototype Notice

This is an unofficial fan-made entertainment prototype. "Kochi Metro", station
names, river trainset names, and corridor landmark names (such as `LuLu Mall`,
`Kochi Marriott`, `Pothys`, `SEEMATTI`, `Centre Square Mall`, `The Chennai Silks`, `CUSAT`,
`Lisie Hospital`, `GCDA Complex`, `Rajiv Gandhi Indoor Stadium`,
`Vyttila Mobility Hub`, `Choice Paradise`, `ibis`, `Ginger`, `Kinder Hospital`,
`Malayala Manorama` / `THE WEEK`, `Njalakam Juma Masjid`, `Hotel Periyar`,
`Marthanda Varma Bridge`, and Indian Railways station names), and the hospitals, hotels, schools, places of worship and
public buildings named in `public/data/frontage.json`, `public/data/pink_frontage.json` and `public/data/airport_frontage.json` (such as `Radisson Blu`, `Gokulam Park Hotel`, `Lotus Eye Hospital`,
`St. George's Forane Church`, `Kerala Media Academy`, `Pathadipalam Juma Masjid` and `Reserve Bank of India`),
are depicted solely as nominative geographic/architectural references using
original procedural 3D geometry and typography. No affiliation or endorsement is
implied. The signs of LuLu Mall, LuLu Hypermarket, Pothys, Seematti, ibis, Ginger, Kinder
Hospital, Centre Square Mall and Malayala Manorama are redrawn in code to resemble the real ones; those names and marks belong to their owners and are
not covered by this project's licence. Official KMRL logos, Tata Elxsi proprietary station murals, third-party
trademark logo files, other real shop brands, and copyrighted KMRL audio recordings are not included.
