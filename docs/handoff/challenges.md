# Challenges: where the work stands

27 December 2026. Branch `claude/challenges-c64ecd`, based on 75d424c (Pink Line, first build). Local only, not pushed.
The work is **paused at the owner's request**. Ask before resuming.

The full brief is `docs/briefs/challenges.md` in the main checkout. It is untracked on purpose: it names the owner and
this repository is public. Never commit `docs/briefs/`, `.claude/`, `graphify-out/` or `wrangler.jsonc`.

## State in short

The foundation and the first challenge (Catch the Boat) are written but **have never been run**. The other nine are
cards marked "Coming soon", with their text in the registry and no rules.

| Check | Result |
|---|---|
| `npx tsc --noEmit` | Clean |
| `npx vitest run` | 92 of 92 pass, but none of them touch the new code |
| `npx vite build` | Clean |
| Any new screen, the run, or the jetty in a browser | **Not tested** |
| Ordinary Blue Line, yard and Pink Line trips after the `main.ts` edits | **Not tested** |

## What is written

| File | What it does |
|---|---|
| `src/challenges/types.ts` | Definitions: challenge, story shot, run setup, rules, result |
| `src/challenges/registry.ts` | All ten as data, medal total (24), source links. A challenge is playable once it has `play` |
| `src/challenges/store.ts` | Medals, best run and "story seen", in localStorage under `kochi_metro_challenges_v1` |
| `src/challenges/controller.ts` | Page, story, briefing, run, result; checkpoints and retries. Reaches the game only through `ChallengeHost` |
| `src/challenges/rules/boat.ts` | Catch the Boat, as pure functions of the train's state |
| `src/ui/challengesPage.ts`, `storyPlayer.ts`, `challengeHud.ts`, `resultCard.ts`, `challengeKit.ts` | The screens |
| `src/world/vyttilaJetty.ts` | Canal, basin, two boats, people walking aboard, a ferry that leaves with a wake |

Edits to existing files:
- `src/main.ts`: the host for the controller, a `director` that moves the camera for stories, `showWeather` (changes the
  world without saving) split from `applyWeatherAll`, `ownWeather` for the player's own choice, and hooks for doors,
  station stops, missed stations, autopilot, map, restart and menu.
- `src/ui/launchOverlay.ts`: a Challenges button with the medal count.
- `src/world/landmarks.ts`: the old jetty block replaced by `buildVyttilaJetty`, and clear circles along the canal.

How a run hangs together: a checkpoint is taken when the starter signal clears after the doors shut. Running past a
station fails the part and goes back to the last checkpoint. The rules' whole state is what `save()` returns.

## Known gaps

- `landmarks.setWeather` does not call `jetty.setWeather`, so the water stays in its daytime colour.
- `landmarks.jetty.depart()` runs only from a story shot with the cue `ferry-leaves`. Catch the Boat has no `outro` yet,
  so the ferry never sails and the walkers are never seen.
- No pictures in `public/challenges/`. Images that fail to load remove themselves. The brief wants WebP stills of about
  960 by 480, captured from the game.
- Story camera positions were chosen from coordinates, not by eye.
- After four failures the brief wants an offer to pass the part without points. Only the tip after two is written.
- The README does not credit the sources yet.
- The canal cuts across a mapped road and removes some houses behind the bus hub.

## Why the ferry leaves at 12:30, not 12:20

With the brief's 12:20, a careful scripted driver got 31 people aboard without holding the doors at Ernakulam South and
29 with it. Bronze needs 30, so the kind choice cost a careful player the medal. By calculation, 12:30 gives about 38
and 39. Fast and good drivers got 60 and 80 either way. Those runs were at 12:20; 12:30 has not been simulated.
The owner was told of this change and has not commented on it.

## What the owner said in chat, beyond the brief

- Wait for the Pink Line's first commit before building. Done.
- Pause challenges. This still stands.

Proposed in chat, with no answer either way:
- Loosen Catch the Boat slightly (above).
- Build the graphics levels just before Diwali Sky, not in the foundation.

Constraints passed on by the session that started this work: best graphics a browser can run, with settings for weaker
machines; hard challenges solvable and interesting, not annoying; trains keep right; no copyrighted images or logos; ask
before downloading any file; nothing personal in requests to outside services.

## Numbers checked against the code

Measured at 1913a77 with throwaway scripted drivers, which are not in the repository.

| Item | Brief | Code |
|---|---|---|
| Kalamassery Town / M. G. Road stop | 6,838 / 17,023 | 6,863 / 17,049 |
| Yard route length, board | 3,765, 3,753 | 3,790, 3,778 |
| Turnout, washer, throat | 2,522, 3,025, 3,367 | 2,547, 3,051, 3,393 |
| Muttom stop on the yard route | 2,386 | 2,440 |
| Green Corridor wet slopes | 1.8% | 2.0% |

- Rescue: put the failed train's nose near 2,100 (contact at 1,690 on the mirrored route), not 2,050. After 40 s P1 then
  gives 6.6 km/h and P2 26.8. From 2,175 up, P1 does not move the pair.
- No Power: part 2 works at 38 to 43 km/h and 37 stops 61 m short; part 3 works at 39 to 43 and 38 stops 79 m short.
- Chaya: careful 96%, novice 98%, good with P3 43%, autopilot 46%.
- Edavapathi: respecting grip stops within 0.5 m; braking as if dry overshoots 11 to 17 m on four legs.
- First Train Out: 50 km/h takes 9:15 with no bumps on all sets; 60 bumps once or twice.
- Green Corridor (time, box): fast 13:48 81, good 14:07 95, careful 15:09 99, novice 16:11 96, good as if dry 14:00 26.
- Night Shift: the three listed solutions are legal and shortest (8, 9, 13). A plain solver took 2.1 s on Festival; the
  brief allows 2 s.
- Not checked: Flood Day driving, Rescue contact and full tow.
- Frame time before any of this work, cab view, Balanced, M4 with other jobs running: median 13 to 33 ms, 260 to 440
  draw calls. Vyttila is the heaviest place. Full-screen effects and extra shadow maps need care.

Things to know in the code:
- `Trip.north` means both "on the Aluva-bound track" and "heading for Aluva". Rescue needs these apart.
- `Trip.keepOut` with `scenery.setKeepOut` already clears other trains from a stretch.
- The ATP reads `TRAIN_CONSTANTS.monsoonBrakeFactor`. Grip needs an optional argument, not a changed global.
- `monsoon: true` also weakens the notches in `stepPhysics`; the grip challenges need dry notch values.

## Next steps, in order

1. Bring in `main` (9c04be7 when this was written), which has the new home page. Expect conflicts in `main.ts` and
   `launchOverlay.ts`. By that session's own description, which has not been checked here:
   - it has a hook for a Challenges tab: use it and drop the button added here;
   - `monsoon` becomes `day-rain` and `night-rain`, with `isRain()` and `isNight()`: update `vyttilaJetty.ts`;
   - it adds trips between any two stations: use them in `startRun` if they fit;
   - it adds a run out of Muttom Yard: build Rescue on it.
2. Write tests for the store, the boat rules and the scripted drivers in section 9 of the brief, including 12:30.
3. Play Catch the Boat in a browser: page, story, briefing, run, a missed station, a retry, result. Then check ordinary
   Blue Line, yard and Pink Line trips. In development, `__km.challenges.open('boat')` starts it directly.
4. Close the gaps above: jetty weather, the closing scene, pictures, camera positions, README credits.
5. Build the rest in the brief's order: The Chaya Test, Diwali Sky, No Power, Edavapathi, First Train Out,
   The Flood Day, Green Corridor, Night Shift at Muttom, Rescue from Muttom.
