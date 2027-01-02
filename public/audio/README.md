# Kochi Metro Audio Pack (`public/audio/`)

Bundled by default in this folder:
- **On-board announcements** for all 35 stations of the Blue and Pink Lines, made by `scripts/build-train-pa.py` with neural voices (`ml-IN-SobhanaNeural` Malayalam → `en-IN-NeerjaNeural` English → `hi-IN-SwaraNeural` Hindi). Station names are respelled for the English and Hindi voices so that they come out as in Malayalam (where no spelling works, the Malayalam voice says the name itself); correct one in the `SPOKEN` table of that script. Each clip comes in three versions, one for each choice in the settings: `_ml` (Malayalam), `_ml_en` (Malayalam and English, the default) and no ending (all three). They play through a **strict single-channel FIFO queue** so announcements never overlap. The browser's own speech voices are never used.
- **Smooth studio-clean acoustic bell chimes** (`chime.mp3`, `chime_open.mp3`, `chime_close.mp3`) — used instead of synthetic drum approximations, since synthesized sine waves cannot faithfully mimic a real recorded wooden *chenda* & *ilathalam*.
- **Home page platform announcements** (`platform/`): `chime.mp3`, an original tune, and four messages (`yellow_line`, `let_off`, `mind_gap`, `bags`), each in `_ml`, `_en` and `_hi`. Made by `scripts/build-platform-pa.py`, played by `src/audio/platformPa.ts`.
- **Driver's intercom** (`intercom/`): the callers in the challenge Coach 2 Calling, and the answers of control and the stations. Made by `scripts/build-intercom.py` from the words in `src/challenges/rules/coach2.ts`, so run it again after changing them. Played by `src/audio/intercom.ts`.

## Drop-in Real Recorded Chime / Voice Override

For legal compliance, this repo does **not** bundle copyrighted official KMRL recordings. If you record or license your own real *chenda* / station clips locally, simply overwrite the matching filename here (zero code changes needed):

| File path | Played when |
|---|---|
| `chime.mp3` | Before station announcements |
| `chime_open.mp3` | Platform door opening cue (played before `doors_open_en.mp3`) |
| `chime_close.mp3` | Platform door closing cue (played before `doors_closing_en.mp3`) |
| `doors-opening.mp3` | Doors opening and closing sound |
| `doors_open_en.mp3`, `doors_open_ml.mp3` | Doors opening (mind the gap) |
| `doors_closing_en.mp3`, `doors_closing_ml.mp3` | Doors closing (stand clear) |
| `terminal_ml_en.mp3` | After the arrival clip at the last stop of the trip |
| `metro-horn.mp3` | Train horn (hold H) |
| `stations/<CODE>_next_ml_en.mp3` | After leaving previous station (e.g. `stations/PNCU_next_ml_en.mp3`) |
| `stations/<CODE>_arrive_ml_en.mp3` | Approaching station (e.g. `stations/EDAP_arrive_ml_en.mp3`) |

Station and last-stop clips are named here in their default version. The other language choices play the files ending in `_ml` and those with no ending.

The horn recording is one short toot; `src/audio/hornStitch.ts` keeps its attack and makes its note afresh, from the pitches heard in the recording, for as long as the horn is held. A different recording needs its own `STEADY_FROM` and `STEADY_TO` there. The guard's whistle is synthesized in `src/audio/railSignals.ts`. The door messages are in English, or in Malayalam when the player has chosen Malayalam only.
