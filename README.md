# Kochi Metro Blue Line Simulator

Browser driving simulator for Kochi Metro's elevated Blue Line between Aluva and Thrippunithura Terminal (~27.9 km, 25 stations). Built with TypeScript, Vite, Three.js (WebGL2), Tailwind CSS, and the Web Audio API.

> Unofficial fan prototype for entertainment only. Not affiliated with Kochi Metro Rail Limited (KMRL) or any building or brand owner shown. No official KMRL logos, Tata Elxsi station murals, or copyrighted KMRL audio recordings are included.

![Home page: choose where from, where to and the weather, with the Periyar behind](docs/screenshots/launch.jpg)

## Screenshots

| | |
| --- | --- |
| ![Cab view approaching Edappally and LuLu Mall](docs/screenshots/cab-edappally.jpg)<br>Cab view approaching Edappally | ![Night cab view on MG Road past Centre Square Mall](docs/screenshots/night-cab.jpg)<br>Night cab view past Centre Square Mall |
| ![Edappally station, skywalk, LuLu Mall, and Kochi Marriott](docs/screenshots/edappally-lulu.jpg)<br>Edappally station, skywalk, and LuLu Mall | ![Train crossing the steel truss bridge before Thrippunithura](docs/screenshots/truss-bridge.jpg)<br>Steel truss bridge and Choice Paradise |
| ![Muttom Yard train washer and depot sheds](docs/screenshots/muttom-yard.jpg)<br>Muttom Yard spur and train washer | ![Aluva dead-end spur and glazed footbridge](docs/screenshots/aluva.jpg)<br>Aluva dead end and highway footbridge |
| ![NH 544 crossing the Periyar on the Marthanda Varma bridges](docs/screenshots/river-bridge.jpg)<br>Marthanda Varma bridges over the Periyar | ![Cab view in the monsoon with a train passing](docs/screenshots/monsoon-cab.jpg)<br>Monsoon cab view with a passing train |

<img src="docs/screenshots/map.jpg" width="480" alt="Satellite map in the game: the Blue Line, the Pink Line and the proposed airport link, with their stations">

## What's in it

- **Screens:** for laptops, desktop computers and tablets. A phone shows a message asking to open the game on a laptop.
- **Trips:** choose From and To on the home page and drive between any two stations, in either direction. Muttom Yard is in both lists: yard trains run to and from Muttom only, either into the yard by a crossover and over the washer, or out of it by the second ramp. Pink Line stations are listed as a preview of a line under construction. Includes a zoomable corridor map, with Roads, Waterways, Parks, and Speed Limits toggles, that can also start a trip. A trip can be linked with `?from=ALVA&to=EDAP`.
- **Pink Line preview:** the Phase 2 line under construction, JLN Stadium to Infopark (11 stations, about 10 km), driven by hand or in ATO. Trains leave from platform 1 at JLN Stadium onto the line's own viaduct and cross above both Blue Line tracks; trains towards JLN Stadium stop at platform 2. Roads, buildings, water and greenery along it come from OpenStreetMap, with the well-known places drawn by hand from Palarivattom to Infopark; heights, and the sizes of a few buildings missing from the map, are estimates. Unofficial, and details may differ from the line that is built.
- **Choosing the line and changing tracks:** at JLN Stadium pick the Blue Line to Aluva or the Pink Line to Infopark; the points slide across while the starter signal stays red. At Aluva, Thrippunithura, and Infopark the train can change tracks and go back the other way.
- **First day:** a new player meets Latha, a senior train operator, in a three-picture story and then drives from Cochin University to Edappally with Latha in the cab: a tour of the screen, setting off, slowing down for a limit (a 45 km/h zone that is there for this drive only), and stopping at the board, with another try after an overshoot. It can be taken again from Controls on the home page.
- **Levels:** station stops, easy goals and challenge medals earn points, and points open the line in five steps: Aluva to Edappally, on to Vyttila, on to Thrippunithura, the Pink Line with Muttom Yard, and the airport link, each with its challenges. Stops made before earn half, and those of the autopilot nothing. The rules are in [levels.ts](src/progress/levels.ts) and [store.ts](src/progress/store.ts); progress stays in the browser. While developing, `?unlock=1` opens everything.
- **Challenges:** short runs with a story, checkpoints and medals, on their own tab of the home page. Playable now: **Diwali Sky**, a ride by night under fireworks of a dozen kinds, past rows of lamps and two drone shows, with nothing to win; **Catch the Boat**, from M. G. Road to Vyttila before the ferry leaves; **First Train Out**, looking for what a storm left on the line; **The Chaya Test**, with a full glass of tea on the desk from Town Hall to Vyttila; **No Power**, where the supply dies between stations and you coast to the platform; **Rescue from CUSAT**, where you run non-stop to CUSAT, stop at the signals that are red, couple up to a failed train and tow it to the yard; **Edavapathi**, five stops as the monsoon breaks, each with its own grip on the rail and no automatic braking to help; **Green Corridor**, a heart in a box carried 12 km without a stop, fast but gently, over wet slopes and past crowded platforms; and **Night Race**, from Maharaja's College to Vyttila without speed protection, where fast bends wear the wheels until they sway, slide and lift. More challenges are coming soon. Best results stay in the browser.
- **Race a friend:** the Night Race also runs between two computers, side by side on the two tracks. On the Multiplayer tab of the home page, one player makes a room and sends the link or its five-letter code; nobody signs in. Alone, you race your own best run.
- **Home page:** a train on the viaduct on a dry day, and the Periyar bridges at Aluva at night or in rain (stills, with smaller ones for phones). It makes no sound. An icon links to this repository. While a ride loads, the picture stays up for at least three seconds with a fact about Kochi Metro; the facts and their sources are in [rideFacts.ts](src/ui/rideFacts.ts).
- **Gameplay map:** press `G` or click the minimap during a regular run for an offline Sentinel-2 satellite map of the metro region, rendered from local zoom-level tiles and centered on the lines, with the phase legend and controls in a side panel, Phase 1, Phase 2, and proposed Phase 3 corridors, station markers, and a direction-aware current-train marker. Drag, pinch, or scroll to explore; zooming runs from the whole network to the imagery's native detail. The Train button recenters on the train, and Fit all brings back the whole network. The map pauses the run. The separate home-page corridor map remains the trip picker.
- **Weather:** day or night, each with or without rain.
- **North of Aluva:** NH 544 continues past the terminus to the Periyar and over the two arched Marthanda Varma bridges (1940 and 2002), with slip roads, crossings, signs, river banks, and the far bank.
- **Aluva to Kalamassery:** NH 544 follows its mapped course where it leaves the viaduct: the twin flyover beside Aluva station, the Container Road junction past Muttom, and the two bridges over the railway at Kalamassery. The viaduct stands on portal piers where the southbound carriageway passes below it.
- **Aluva & Muttom Yard:** Extended Aluva dead-end spur on its own pier with buffer stops and the glazed highway footbridge. Drivable Muttom Yard spur over the railway, ramp, drive-through train washer, OSM track centrelines, sheds, solar canopies, and 10 parked trainsets.
- **Landmarks along the line:** LuLu Mall, Kochi Marriott, and the Edappally metro-coach skywalk; Ginger hotel and Njalakam Juma Masjid (Kalamassery); Kinder Hospital (Pathadipalam); Pothys (Kaloor); Seematti; ibis hotel and Centre Square Mall (MG Road); The Chennai Silks; Malayala Manorama (Manorama Junction); Choice Paradise; Changampuzha Park, CUSAT gate, JLN Stadium (at its mapped place and size, with its ring of eateries, parked cars and autos, the Stadium Road arch, and the golden football), Lisie Hospital, Maharaja's College, GCDA and Rajiv Gandhi Indoor Stadium, Vyttila Mobility Hub with Water Metro jetty, and Kaniyampuzha River bridge.
- **Track & surroundings:** Steel truss bridge before Thrippunithura, the Ernakulam South cantilever curve, 750 V DC third-rail hood, M-headed starter signals, and the mapped Indian Railways main line alongside and under the viaduct with electrification, stations, and parked trains. The first line of buildings, walls, trees and ground on both sides of the Blue Line, of the Pink Line from Palarivattom to Infopark, and of the airport line from Aluva to past Kariyad, follows notes made by eye ([docs/front-row.md](docs/front-row.md)); landmarks keep their names and ordinary shops have invented ones. Behind it, infill houses/shops/sheds and procedural grass, bushes, and trees keep clear of buildings, stations, and tracks.
- **Stations & people:** Platforms with LED train boards, louvred walls, signage, and Blender-sculpted passengers and guards who wait near the train berth, sit, and board.
- **Simulation & cab:** 60 Hz 1D spline physics, CBTC/ATP curves, starter signal interlock, ATO autopilot, and missed-stop scoring if you run past a station without opening doors. The Speed button runs ordinary trips at 2x or 3x between stops; every stop, and every challenge and race, is at normal speed. Randomly assigned river trainset per run (25 total), interactive 3D cab desk with drag-to-look controls, 3-screen console (TCMS, ATP speedometer, platform cameras), trilingual PA queue (`ML → EN → HI`), day or night with or without rain, live Open-Meteo weather sync, and tabbed graphics settings.

## Run locally

```bash
npm install
npm test      # Vitest suite (75 files, 551 tests)
npm run build # TypeScript check + production bundle
npm run dev   # Local dev server
```

## Deploy

`wrangler.jsonc` targets static deployment on Cloudflare Workers:

```bash
npm run build && npx wrangler deploy
```

A small Worker ([worker/index.ts](worker/index.ts)) passes messages between two friends in a race, with one Durable Object for each room. It knows players only by a random number and forgets the room two minutes after both have left. Everything else is served as plain files.

To try a race on one computer, run the Worker beside the game and open two windows:

```bash
npx wrangler dev --port 8787 --compatibility-date 2026-10-19
```

```bash
npm run dev
```

### Visitor counts

The public build loads Google Analytics and Microsoft Clarity ([analytics.ts](src/analytics.ts)). Their ids are not in the repository. Put them in `.env.production`, which git ignores, or set them as build variables where the game is built:

```bash
VITE_GOOGLE_ID=G-XXXXXXXXXX
VITE_CLARITY_ID=xxxxxxxxxx
```

A service without an id is left out, and the build says so. The copy with everything open has neither, and nothing is counted on `localhost`.

Neither service is loaded before the player presses Allow in a small notice ([cookieNotice.ts](src/ui/cookieNotice.ts)). It comes before the story on a first visit, above the last line of the home page for players who are not new, and on the page that phones get. **Cookie choices**, in the last line of the home page, asks again; No thanks then also removes the cookies.

### A copy with everything open

For yourself: every route and challenge is open from the start, the first day does not play, and phones get the touch controls instead of the note about a laptop. The public game is not changed.

```bash
npm run dev:unlocked   # http://localhost:5174
```

`npm run build:unlocked` puts the same thing as plain files in `dist-unlocked/`, apart from the public build in `dist/`. To host it as a second Worker, with its own address:

```bash
npm run build:unlocked && npx wrangler deploy --name kochi-metro-unlocked --assets dist-unlocked
```

Anyone with that address can open it, unless you put Cloudflare Access in front.

## Controls

| Key | Action |
| --- | --- |
| `W` / `↑` | Power up |
| `S` / `↓` | Brake |
| `X` | Coast (neutral) |
| `R` | Reverse / set-back (when stopped) |
| `Space` | Emergency brake |
| `E` | Open / close doors |
| `A` | Toggle ATO autopilot |
| `C` | Cycle camera (`Cab` / `Chase` / `Trackside`) |
| `←` / `→` | Look around in cab |
| `V` | Reset cab view ahead |
| `1` / `2` | At JLN Stadium: Blue Line to Aluva / Pink Line to Infopark |
| `H` | Horn (hold) |
| `M` | Mute audio |
| `G` | Open / close the offline satellite map (regular runs) |
| `Esc` | Pause / resume |

## Data pipeline

- `scripts/build-track-data.ts` (`npm run build-data`) — cleans OSM GeoJSON and merges DPR curves and grades.
- `scripts/fetch-osm-corridor.py` — fetches OSM buildings, roads, waterways, and parks along the corridor.
- `scripts/fetch-osm-yard.py` — pulls Muttom Yard track centrelines from OSM.
- `scripts/build-aluva-north.py` — builds the highway, bridges, and Periyar north of Aluva from OSM.
- `scripts/build-nh544.py` — builds the course of NH 544 between Aluva and Kalamassery from OSM.
- `scripts/build-railway-data.py` — builds Indian Railways lines, platforms, and stations from OSM.
- `scripts/fetch-geo-layers.py` — bakes Copernicus GLO-30 DEM, ESA WorldCover 10 m, and Microsoft ML building footprints into `public/data/`.
- `tools/people/latha.py` — renders the stills of Latha for the first day and the result screen (Blender 5).
- `scripts/build-satellite-map.sh` — color-composites Sentinel-2 imagery into an offline Web Mercator tile pyramid (requires GDAL).
- `tools/people/run.sh` — rebuilds the passenger and guard meshes, and the finer heads for close-ups (requires Blender 5).
- `scripts/build-platform-pa.py` — makes the home page's chime and platform announcements (needs numpy, ffmpeg and `uvx edge-tts`).

## Data & licenses

Bundled open datasets in `public/data/`:

- OpenStreetMap (`relation/7752157`: 3,762 buildings, 1,744 roads, 13 waterways, 32 parks; plus railway and yard tracks)
- © OpenStreetMap contributors, ODbL: surroundings of the Pink Line (`public/data/pink_corridor.json`: 1,861 buildings, 1,192 road pieces, 17 waters, 61 green areas, made by `scripts/build-pink-corridor.ts`)
- Microsoft Global ML Building Footprints (337 deduplicated footprints)
- Copernicus GLO-30 DEM (`-2 m` to `79 m`)
- ESA WorldCover 10 m 2021 v200
- Sentinel-2C true-color offline tile pyramid of the Kochi region (acquired 2026-11-23; `public/data/kochimetro_satellite_tiles/`)
- Live weather from [Open-Meteo.com](https://open-meteo.com/)

### Pink Line sources

Station names, distances, curves, gradients, and structures follow public documents:

- Kochi Metro Rail Limited, [Detailed Project Report (Revised), February 2018](https://kochimetro.org/wp-content/uploads/2026/06/DPR&AAR-Kochi_Metro_Phase_II_Corridor-%20JLN_Stadium%20_to_Infopark_via_Kakkanad.pdf)
- [EIA Due Diligence Report, January 2024](https://www.aiib.org/en/projects/details/2023/_download/India/EDDR-Final-R1-31-01-24.pdf) and [tender notice KBC-3, September 2023](https://www.aiib.org/en/opportunities/business/project-procurement/_download/India/1.SPN-01.09.2023-NIT.pdf), published by AIIB
- JLN Stadium platforms, tracks, and flyover: [Metro Rail News](https://metrorailnews.in/kochi-metro-jln-stadium-interchange-pink-line/), [Swarajya](https://swarajyamag.com/news-brief/jln-stadium-confirmed-as-key-transfer-point-between-kochi-metros-blue-and-pink-lines-from-august-2027), [Urban Acres](https://urbanacres.in/kochi-metro-pink-line-to-make-jln-stadium-a-key-interchange-ua74fa4103bf7d7bfb/)
- Structures: Swarajya on the [steel span at Palarivattom](https://swarajyamag.com/news-brief/kochis-palarivattom-flyover-to-soar-over-metro-viaduct-in-edappallyaroor-highway-upgrade-nhai-revises-plan) and the [U-girders](https://swarajyamag.com/news-brief/kochi-metro-begins-girder-installation-on-palarivattomkakkanad-extension)

The centreline, turn directions, levels at JLN Stadium and Alinchuvadu, and the 18.5 minute trip are estimates made for this game. They are not from KMRL. Trains keep to the left, as on the real line.

### JLN Stadium sources

The stadium's outline is from OpenStreetMap. Its look, the shops, the arch, and the football are drawn in code after a [short film of Stadium Road](https://www.instagram.com/p/DTcRHNjEgaQ/), Google Maps and Street View, and published aerial photos; none of those pictures are in the game. Heights and sizes are judged by eye, and shop positions are approximate. Shop and club names belong to their owners, who have no link to this project.

### Challenge sources

The challenges are inspired by reported events, retold with invented people, times and numbers. The articles they draw on are listed under Sources on the challenges page (in [registry.ts](src/challenges/registry.ts)). The Water Metro boats are drawn in code after photos, without logos; none of the photos are in the game.

Original code, shaders, procedural 3D geometry, textures, and docs are licensed under **GPL-3.0-or-later** — see [LICENSE](LICENSE). Third-party data, npm dependencies, trademark notes, and TTS audio notices are listed in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
