# Phone controls: plan and progress

Updated 27 December 2026. **Ready to commit locally.** Fixes, investigations, unit tests, and simulated phone/desktop Chrome checks are complete. Uncommitted in the worktree (`claude/phone-controls`); not pushed.

Branch: `claude/phone-controls`, fast-forwarded to `origin/main` (`c7b6ace`, including `d508053`, `8919cc5`, `c7b6ace`).

## What is being built

Driving on a phone, always sideways, with see-through round buttons.

- **Left side**, top to bottom: Forward/Reverse, Emergency, Brake.
- **Right side**, top to bottom: Camera, Coast, Power. Horn and Menu are in the top corner.
- **Top:** distance and station, speed, step, and a speed line with the limit sign on it.
- **Bottom centre:** one place that says or offers the next thing to do, such as "Brake now" or Open doors. The button you need turns white.
- **Held upright:** iPhones cannot be made to turn the screen, so the game is drawn sideways with a "Turn your phone sideways" card.
- **Unchanged:** the desktop layout, tablets, and the home page, which stays upright. The game goes sideways when a trip starts.

## Progress

| Step | State |
| --- | --- |
| 1. New branch from the latest `main` | Done (merged `origin/main` at `c7b6ace`) |
| 2. Build the controls and layout | Done |
| 3. Connect them to the game | Done (three fixes + menu/reverse/PA/result-card fixes applied) |
| 4. Turn the picture when held upright | Done and verified |
| 5. Test at phone size, check desktop | Done in Chrome (`844x390`, `390x844`, `667x325`, `1280x800`) |
| 6. Commit locally | Ready (uncommitted in worktree) |

### Works in the tests so far

Tested with simulated touch and mouse in headless Chrome, in the real game. **Not yet on a real phone.**

- Emergency: a short tap only gives a reminder, holding applies it, a tap releases it to Brake 3.
- Power and Brake move one step per tap. Holding Brake from Power stops at Coast.
- Coast, all three camera views, and dragging to look around.
- The horn sounds only while held, and stops if the game loses focus.
- Forward/Reverse is refused while moving and works when stopped.
- Full stop, stopping too far, reversing back into the zone, switching back to Forward, and going too fast (overspeed/ATP).
- Menu (Autopilot toggle, Sound, Settings, touch Map drag/tap, End trip), JLN line choice & non-stop trips, Autopilot ("Drive it yourself"), yard trips ("Secure train" + `#yard-guide`), Catch the Boat & Rescue from Muttom (story, briefing, driving HUD), and end-of-trip summary card.
- All touch targets `>= 44 px` with zero overlaps or clipping at `844x390`, `390x844` (upright), and `667x325`.
- Desktop (`1280x800`): normal layout intact, `MapModal` mouse drag/hover/click verified.
- No errors in the browser console in any of these runs.
- `npx tsc --noEmit`, `npm test` (unit tests including `touchPrompt.test.ts` and `phone.test.ts`), and `npm run build` all pass.

### Fixed

1. **Reminder hiding the doors button:** `touchPrompt` now preserves the `Close doors` action while a reminder (`tip`) is shown when `doorsOpen && !doorsClosing`.
2. **Reminder hiding warnings:** `touchPrompt` now checks `interventionActive` ("The train is braking itself") and `overspeedWarning` ("Brake to X") before `tip`.
3. **Emergency brake prompt at standstill:** `touchPrompt` now shows "Release the emergency brake" with `need: 'emergency'` when `notch === -4` at standstill, `TouchControls` toggles `.need` on `#touch-emergency`, and `#touch-emergency.need .t-face` overrides `.set` in `touchControls.css` so the button turns white.
4. **Additional fixes found during verification:**
   - Reversing back into the stop zone while still in Reverse now prompts "Switch to Forward" (`need: 'direction'`) while keeping `Open doors`.
   - `TouchControls.setMenu(true)` now calls `drawMenu(this.data)` immediately so challenge rules (`#touch-auto` disabled, `#touch-map` hidden) apply on the opening frame.
   - `ResultCard` now applies `phoneWords` to challenge result tips on phones.
   - `main.ts` calls `syncPhoneStage()` immediately on `startTrip`, `openRun`, `backToLaunch`, and `stageIdle` (in addition to per-frame sync).

### Investigated

1. **Upright first touch on Emergency:** `syncPhoneStage()` now rotates/sizes `#app` synchronously on `startTrip`/`openRun` instead of waiting for the first animation frame; verified first-touch hit on `#touch-emergency` right after `Home -> Start` and `?start=1` in `390x844` upright mode.
2. **Upright camera label update:** Confirmed `#touch-camera` updates inside `touch.update()` on `requestAnimationFrame` (~16-50 ms after the click handler runs `cycleCamera()`), so reading synchronously before the next animation frame sees the previous label and reading after the second tap shows both updates.
3. **"Doors closing" past 9 seconds:** Caused by `arriving` (~12 s trilingual) and `doors_open_en` (~4.5 s) ahead of `doors_closing_en` (~4.5 s) in `SoundEngine.paQueue`, plus 2.2 s door close + 1.4 s signal release. `SoundEngine.triggerAnnouncement` now clears queued stale `next`, `arriving`, and `doors_open` items when `doors_closing` is queued.
4. **0.3 m creep in Coast with doors open:** Confirmed desktop does the exact same thing (`stepPhysics` is shared: `holdingBrakeActive` engages only at `speedMs <= 0.03`, whereas `openDoorsSynced` / `setDoorCommand` allow opening at `speedMs <= 0.25` and speed rounds to `0 km/h` below `0.139 m/s`).

## What is left

1. Commit locally when ready.
2. Try it on a real iPhone and Android phone: notch, browser bars, sound, full screen and speed.

## Needs a decision

- Pushing the branch or opening a pull request. Neither happens until asked for.

## Files

| File | What it does |
| --- | --- |
| `src/phone.ts` (new) | Decides what counts as a phone, turns the picture, and rewords keyboard instructions ("Press E" becomes "Tap Close doors") |
| `src/ui/touchControls.ts` (new) | The buttons, menu and line choice |
| `src/ui/touchControls.css` (new) | The look, and fitting the other cards round the controls |
| `src/ui/touchPrompt.ts` (new) | Decides the one thing to say or offer next |
| `src/main.ts` | Uses the phone controls in place of the desktop display on phones |
| `src/ui/cabControls.ts` | On phones, looks higher at the track and turns off taps on the desk |
| `src/world/scene.ts` | Sizes the picture correctly when it is turned |
| `src/ui/mapModal.ts` | Works by touch and when turned |
| `src/ui/challengeHud.ts`, `src/ui/yardGuide.ts` | Phone wording |
| `src/style.css` | Loads the new styles |

## Differences from the design

- When you stop too far, there is also an Open doors button, because desktop allows it there.
- After reversing to a stop, it tells you to switch back to Forward.
- "Tap Power to drive" shows whenever the train is standing and free to go.
- On short screens the buttons sit closer together. On small phones everything shrinks a little.

## Picking it up again

The test server runs on port 5187. The test scripts and pictures are in a temporary folder outside the project and can be cleared by a restart. If they are gone, the server settings and earlier scripts are kept with the design notes on the local branch `claude/phone-controls-design-e371f7`. **Never push that branch.**
