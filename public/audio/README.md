# Kochi Metro Audio Pack (`public/audio/`)

Bundled by default in this folder:
- **51 pre-made neural trilingual MP3 announcements** (`ml-IN-SobhanaNeural` Malayalam → `en-IN-NeerjaNeural` English → `hi-IN-SwaraNeural` Hindi), played through a **strict single-channel FIFO queue** so announcements never overlap.
- **Smooth studio-clean acoustic bell chimes** (`chime.mp3`, `chime_open.mp3`, `chime_close.mp3`) — used instead of synthetic drum approximations, since synthesized sine waves cannot faithfully mimic a real recorded wooden *chenda* & *ilathalam*.
- **Home page platform announcements** (`platform/`): `chime.mp3`, an original tune, and four messages (`yellow_line`, `let_off`, `mind_gap`, `bags`), each in `_ml`, `_en` and `_hi`. Made by `scripts/build-platform-pa.py`, played by `src/audio/platformPa.ts`.

## Drop-in Real Recorded Chime / Voice Override

For legal compliance, this repo does **not** bundle copyrighted official KMRL recordings. If you record or license your own real *chenda* / station clips locally, simply overwrite the matching filename here (zero code changes needed):

| File path | Played when |
|---|---|
| `chime.mp3` | Before station announcements |
| `chime_open.mp3` | Platform door opening cue (played before `doors_open.mp3`) |
| `chime_close.mp3` | Platform door closing cue (played before `doors_closing.mp3`) |
| `welcome.mp3` | Departure from Aluva |
| `doors-opening.mp3` | Doors opening and closing sound |
| `doors_open.mp3` | Doors opening (mind the gap) |
| `doors_closing.mp3` | Doors closing (stand clear) |
| `stations/<CODE>_next.mp3` | After leaving previous station (e.g. `stations/PNCU_next.mp3`) |
| `stations/<CODE>_arrive.mp3` | Approaching station (e.g. `stations/EDAP_arrive.mp3`) |

The train horn and the guard's whistle are synthesized in `src/audio/railSignals.ts`; `horn.mp3` is no longer played.
