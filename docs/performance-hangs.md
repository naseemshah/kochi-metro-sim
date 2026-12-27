# Hangs while driving: findings and fixes

Measured on 27 December 2026, on branch `claude/pink-line` at commit `361baa9`.

**Status: the fixes below are planned. None are in the code yet.**

## Summary

- The game freezes for 0.4 to 1 second at four places on the Blue Line.
- Picture quality is not the cause. The game already starts on Balanced (`DEFAULT_GRAPHICS` in
  `src/main.ts`), and players can change it in Settings.
- Each freeze is a large piece of loading work done inside a single frame. The fix is to do that work
  earlier, make it cheaper, or spread it over many frames.

## The four freezes

| # | Where | Longest frame | Cause |
|---|---|---|---|
| 1 | First station stop in cab view | 1,021 ms | The platform camera draws for the first time and compiles 30 shaders |
| 2 | 11.8 km, approaching JLN Stadium | 736 ms | The Pink Line surroundings are planned and set up in one go |
| 3 | 3.9 km, near Muttom | 469 ms | A viaduct section is built, and openings for the depot tracks are cut into it |
| 4 | 13.4 km, at the JLN junction | 427 ms | Same as 3, for the Pink Line tracks |

At 60 frames per second, a frame has about 17 ms.

### 1. Platform camera at the first station

**Finding.** The cab screen shows a live view of the platform (`renderLiveCctv` in
`src/world/train.ts`). It draws into a texture, and three.js needs a different version of each shader for
that than for the main picture. The loading screen prepares only the main versions, so the rest are
compiled at the first stop.

**Planned fix.** Prepare the platform camera's shaders behind the loading screen as well.
Loading will take a little longer.

### 2. Pink Line surroundings near JLN Stadium

**Finding.** The Pink Line's map data loads when a Blue Line train comes within 1.3 km of the junction.
`prepare` in `src/world/pinkScenery.ts` then does everything at once: it decides which buildings to keep,
places the houses and shops, and sets up plants, streets, traffic and landmarks. It also draws a foliage
texture that the Blue Line's plants have already made.

**Planned fix.** Split `prepare` into small steps with a time limit per frame, and share the foliage
texture between the two lines. At 80 km/h the train needs almost a minute to cover the 1.3 km, so
there is enough time.

### 3 and 4. Viaduct sections at Muttom and the JLN junction

**Finding.** `update` in `src/world/viaduct.ts` builds a detailed 250 m section in one frame. Most
sections take only a few milliseconds. The slow ones are those that `cutViaductForTracks`
(`src/world/yardGeometry.ts`) has to open up for tracks passing through the edge wall. It splits triangles
near the tracks into small ones and compares them with every point of those tracks. In a profile around
the junction, the cutting took 824 of the 990 ms spent on the viaduct.

**Planned fix.** Make the cutting skip triangles that cannot be affected, and spread what remains over
several frames. The simplified section stays visible until the detailed one is ready.

## General smoothness

This is separate from the freezes, and here the quality setting does matter.

- On Balanced, at 1440 × 900 on a high-density screen, a typical frame took about 24 ms, or roughly
  40 frames per second. The graphics chip is the main limit.
- Each frame is drawn in three passes, and three.js recalculates the position of every object in each
  pass. Once per frame would be enough.

Possible later step, not part of the four fixes: lower the quality automatically when the game runs
slowly, while still letting the player choose.

## How this was measured

- Headless Chrome on an Apple M4 laptop running on battery, using the development build.
- Freezes 2 to 4: a sweep of the whole Blue Line in cab view at 1000 × 625, moving the train 5.5 m
  further each frame. The small picture keeps graphics load from hiding the freezes.
- Freeze 1: an automatic run at real speed into a station at 1440 × 900.
- The figures are from single runs, so expect them to vary, and slower computers will freeze for longer.

**Not tested:** driving the Pink Line, rain, night, chase view, and other computers.
