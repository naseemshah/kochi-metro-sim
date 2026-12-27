# Handoff: Pink Line first build and JLN Stadium

Written 27 December 2026 for whoever takes over branch `claude/pink-line` in the main folder. "The user" is the project owner.

## Where it stands

No code is half-finished. The last piece of work, the JLN Stadium area, is complete and committed.

| Commit | What | Pushed |
|---|---|---|
| `75d424c` | Pink Line first build, JLN Stadium to Infopark, with moving points at JLN | Yes, to `origin/claude/pink-line` |
| `6497383` | JLN Stadium rebuilt, with eateries, parked vehicles, arch, football and banner | Yes, 27 December |
| the commit that adds this file | This note | Yes, 27 December |

`main` is at `0e2dc39` and has the new home page. It already contains the Pink Line first build, but not `6497383`.

## Open with the user

- **What comes after driving the Pink Line first build?** Asked, not answered: start stage 2, fix things first, or swap the running side to the left. The user has not said they have driven it yet.
- **Stage 2** (full scored return trip, other trains both ways, shared signals at JLN) has not been started. The Pink Line brief says to let the user drive the first build before starting it. The brief is kept outside the repository.

Nothing else the user asked this session for is outstanding.

## What the user decided

About the stadium:

- Parked cars instead of walking people, if that costs less to draw. It does, so nobody walks. The 24 still, seated diners were the previous agent's addition.
- The football stands on the median, just before the arch, at a spot the user marked on a screenshot.
- No shrubs or grass anywhere along Stadium Road.
- Parked autos as well, and they must not look broken.

Earlier, and still in force:

- It is a browser game, so any graphics improvement has to run smoothly there.
- Build from real references: Street View, photos, map data.
- Scenery must not grow through buildings.
- People on platforms must not cross the yellow line, except through open doors.
- Trains to and from the yard run empty.
- The Pink Line itself (from the brief): share the two JLN platforms, end at Infopark for now, use the existing trains, show the "preview" notice.

Choices made by the previous agent, which the user can overrule: shop, stadium and club names are drawn in code with no copied logos or pictures. The Blasters banner has no crest.

## Where the stadium code is

- `src/world/jlnStadium.ts`: bowl, roof, supports, pitch. `rim(u, out)` gives a point beside the stadium by bay number.
- `src/world/jlnRound.ts`: shops, tables, ring road, parked vehicles, arch, football, median, footpaths, banners. `JLN_ROUND_ZONES` keeps plants and houses off Stadium Road.
- `src/world/vehicles.ts`: `buildParkedVehicles` merges vehicles that never move. The auto model was rebuilt, and moving traffic uses it too.
- `src/world/landmarks.ts` and `src/main.ts`: connect it all. `addDiners` runs once the people have loaded.
- `src/world/__tests__/jln_round.test.ts`: six tests.

## Tested

- Type check, build and all 98 tests pass on `6497383`. `npx vitest run --maxWorkers=2` takes about 8 seconds. Without that limit, some tests have timed out at 5 seconds when the computer was busy.
- Stadium, arch, football and autos looked at close up in the browser by day and night, with no console errors.
- Rain was looked at before the football moved and the autos were rebuilt, not since.
- Drawing speed: no clear difference with the stadium area shown or hidden. Measured before the extra autos and footpaths, and frame times that day jumped between about 17 and 33 ms either way.
- Before `6497383`: moving points for both choices at JLN, changing the choice mid-trip with doors open, and the phone layout, menu and map. The yard and demo trips were only checked to start.

## Not tested

- A full trip past the rebuilt stadium.
- The whole Pink Line since the moving points were added.
- The rebuilt auto in moving traffic, close up.
- Any of this together with the new home page on `main`.

## Known problems and estimates

- Heights and sizes at the stadium are judged by eye. Eateries are on roughly the right side, not in exact units. Upstairs shop names, tea shops and juice shops are invented.
- Clearing Stadium Road removed or changed a few houses beside it.
- Mapped ground around the far side of the stadium is still bare.
- Trains keep to the right, so the JLN junction is a mirror image of the real layout. The Pink Line centreline and some levels are estimates; see the README.
- With the Pink Line first build, frame time near JLN went from about 19 to 22 ms, with roughly 30% more triangles.

## Merging

Trial merges on 27 December, with nothing changed on disk:

- With `main` (`0e2dc39`): one conflict, in `README.md`.
- With `claude/pink-surroundings-6f59ac` (`8744efd`): no conflicts. That session was still working, so check again.

`main` was rewritten on 27 December. Start from `0e2dc39` or later, and do not merge or push an older copy of it. This branch does not contain the old history.

A clean merge is not a tested one. `main` replaces the `monsoon` weather with `day-rain` and `night-rain`. The stadium code gets its weather through `SiteMaterials` in `siteKit.ts`, which `main` has already updated, so it should follow, but look at it in both kinds of rain.

## Other work, in its own branches

- `claude/pink-surroundings-6f59ac`: real surroundings along the Pink Line. It was asked to leave `jlnStadium.ts` to this branch.
- `claude/challenges-c64ecd`: challenges, paused. See `docs/handoff/challenges.md` on that branch.
- `claude/home-screen`: the new home page, already in `main`.
- `claude/phone-controls-design-e371f7`: phone controls.

## Files left uncommitted

`wrangler.jsonc`, `docs/screenshots/launch.png`, `.claude/` and `graphify-out/` are untracked in the main folder. The user has not said to commit them.
