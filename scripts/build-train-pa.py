#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Makes the on-board announcements: every station on both lines, the last-stop notice and the doors.

Each language has its own voice. The English and Hindi voices get the station names wrong from the
spelling on the signs, and cannot read Malayalam, so SPOKEN respells the names for them by ear to
come out as they are said in Malayalam. The respellings are only spoken, never shown.

No respelling works for some names. Those are written in Malayalam between braces, {like this}: the
sentence is spoken with a stand-in word, cut at the pauses around it, and the Malayalam voice, pitched
up a little, says that part instead.

Each announcement is written once for each choice in the settings: NAME_ml.mp3 (Malayalam),
NAME_ml_en.mp3 (Malayalam, English) and NAME.mp3 (Malayalam, English, Hindi).

Needs ffmpeg:
    uv run --with edge-tts --with numpy scripts/build-train-pa.py            # everything
    uv run --with edge-tts --with numpy scripts/build-train-pa.py ALVA INFO  # only these stations
"""
import asyncio
import re
import subprocess
import sys
from pathlib import Path

import edge_tts
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
AUDIO = ROOT / "public/audio"
RATE = 24000
VOICES = {"ml": "ml-IN-SobhanaNeural", "en": "en-IN-NeerjaNeural", "hi": "hi-IN-SwaraNeural"}
LEVEL_DB = -19.0  # loudness of the speech itself, pauses not counted
QUIET_DB = -42.0
SENTENCE, LANGUAGE = 0.38, 1.1
PARALLEL = 10

BORROWED_PITCH = 1.12
STAND_IN = {"en": "Rama", "hi": "रामा"}
BEFORE_NAME, AFTER_NAME = 0.09, 0.08

# How each voice is told to say each station: Malayalam, English, Hindi
SPOKEN = {
    "ALVA": ("ആലുവ", "Aaluva", "आलुवा"),
    "PNCU": ("പുളിഞ്ചോട്", "{പുളിഞ്ചോട്}", "{പുളിഞ്ചോട്}"),
    "CPPY": ("കമ്പനിപ്പടി", "{കമ്പനിപ്പടി}", "{കമ്പനിപ്പടി}"),
    "AATK": ("അമ്പാട്ടുകാവ്", "{അമ്പാട്ടുകാവ്}", "{അമ്പാട്ടുകാവ്}"),
    "MUTT": ("മുട്ടം", "{മുട്ടം}", "{മുട്ടം}"),
    "KLMT": ("കളമശ്ശേരി", "{കളമശ്ശേരി}", "{കളമശ്ശേരി}"),
    "CCUV": ("കൊച്ചിൻ യൂണിവേഴ്സിറ്റി", "Cochin University", "कोचिन यूनिवर्सिटी"),
    "PDPM": ("പത്തടിപ്പാലം", "{പത്തടിപ്പാലം}", "{പത്തടിപ്പാലം}"),
    "EDAP": ("ഇടപ്പള്ളി", "{ഇടപ്പള്ളി}", "{ഇടപ്പള്ളി}"),
    "CGPP": ("ചങ്ങമ്പുഴ പാർക്ക്", "{ചങ്ങമ്പുഴ} Park", "{ചങ്ങമ്പുഴ} पार्क"),
    "PARV": ("പാലാരിവട്ടം", "Paalaari vattam", "पालारिवट्टम"),
    "JLSD": ("ജെ എൽ എൻ സ്റ്റേഡിയം", "J L N Stadium", "जे एल एन स्टेडियम"),
    "KALR": ("കലൂർ", "Kaloor", "कलूर"),
    "LSSE": ("ടൗൺ ഹാൾ", "Town Hall", "टाउन हॉल"),
    "MGRD": ("എം ജി റോഡ്", "M G Road", "एम जी रोड"),
    "MACE": ("മഹാരാജാസ് കോളേജ്", "Maharaja's College", "महाराजास कॉलेज"),
    "ERNS": ("എറണാകുളം സൗത്ത്", "{എറണാകുളം സൗത്ത്}", "{എറണാകുളം സൗത്ത്}"),
    "KDVN": ("കടവന്ത്ര", "Kadavanthra", "कडवंत्रा"),
    "ELMK": ("ഇളങ്കുളം", "{ഇളങ്കുളം}", "{ഇളങ്കുളം}"),
    "VYTL": ("വൈറ്റില", "{വൈറ്റില}", "{വൈറ്റില}"),
    "TYKD": ("തൈക്കൂടം", "{തൈക്കൂടം}", "तइक्कूडम"),
    "PETA": ("പേട്ട", "{പേട്ട}", "पेट्टा"),
    "VKT": ("വടക്കേക്കോട്ട", "Vadakkay kotta", "वडक्केक्कोट्टा"),
    "SNJN": ("എസ് എൻ ജംഗ്ഷൻ", "S N Junction", "एस एन जंक्शन"),
    "TRPT": ("തൃപ്പൂണിത്തുറ ടെർമിനൽ", "{തൃപ്പൂണിത്തുറ} Terminal", "त्रिप्पूणित्तुरा टर्मिनल"),
    "PLJN": ("പാലാരിവട്ടം ജംഗ്ഷൻ", "Paalaari vattam Junction", "पालारिवट्टम जंक्शन"),
    "ALCH": ("ആലിൻചുവട്", "Aalinchuvadu", "आलिंचुवड"),
    "CMKU": ("ചെമ്പുമുക്ക്", "Chembumukk", "चेम्बुमुक्क"),
    "VZKL": ("വാഴക്കാല", "Vaarakkaala", "वारक्काला"),
    "PDML": ("പടമുകൾ", "{പടമുകൾ}", "{പടമുകൾ}"),
    "CVSJ": ("സിവിൽ സ്റ്റേഷൻ ജംഗ്ഷൻ", "Civil Station Junction", "सिविल स्टेशन जंक्शन"),
    "CSEZ": ("കൊച്ചിൻ സെസ്", "Cochin Sess", "कोच्चिन सेस"),
    "CTKR": ("ചിറ്റേത്തുകര", "{ചിറ്റേത്തുകര}", "{ചിറ്റേത്തുകര}"),
    "KNFR": ("കിൻഫ്ര പാർക്ക്", "Kinfra Park", "किन्फ्रा पार्क"),
    "INFO": ("ഇൻഫോപാർക്ക്", "Info park", "इन्फोपार्क"),
}

# Keep in step with STATION_LANDMARKS in src/audio/announcements.ts. Names in English and Hindi are written as above.
LANDMARKS = {
    "ALVA": {
        "en": "Aaluva Railway Station and KSRTC Bus Stand.",
        "ml": "ആലുവ റെയിൽവേ സ്റ്റേഷനും ബസ് സ്റ്റാൻഡും.",
        "hi": "आलुवा रेलवे स्टेशन और बस स्टैंड।",
    },
    "CCUV": {
        "en": "Alight here for Cochin University of Science and Technology.",
        "ml": "കൊച്ചി ശാസ്ത്ര സാങ്കേതിക സർവ്വകലാശാലയിലേക്ക് ഇവിടെ ഇറങ്ങുക.",
        "hi": "कोचीन विज्ञान एवं प्रौद्योगिकी विश्वविद्यालय के लिए यहां उतरें।",
    },
    "EDAP": {
        "en": "Change here for major shopping and bus interchange.",
        "ml": "ഷോപ്പിംഗ് മാളിലേക്കും ബസ് സ്റ്റോപ്പിലേക്കും ഇവിടെ ഇറങ്ങുക.",
        "hi": "प्रमुख शॉपिंग और बस इंटरचेंज के लिए यहां उतरें।",
    },
    "JLSD": {
        "en": "Jawaharlal Nehru International Stadium.",
        "ml": "ജവഹർലാൽ നെഹ്റു ഇന്റർനാഷണൽ സ്റ്റേഡിയം.",
        "hi": "जवाहरलाल नेहरू अंतर्राष्ट्रीय स्टेडियम।",
    },
    "LSSE": {
        "en": "Alight for Erranaakulam Town Railway Station.",
        "ml": "എറണാകുളം ടൗൺ റെയിൽവേ സ്റ്റേഷനിലേക്ക് ഇവിടെ ഇറങ്ങുക.",
        "hi": "{എറണാകുളം} टाउन रेलवे स्टेशन के लिए यहां उतरें।",
    },
    "ERNS": {
        "en": "Alight for {എറണാകുളം} Junction Railway Station.",
        "ml": "എറണാകുളം ജംഗ്ഷൻ റെയിൽവേ സ്റ്റേഷനിലേക്ക് ഇവിടെ ഇറങ്ങുക.",
        "hi": "{എറണാകുളം} जंक्शन रेलवे स्टेशन के लिए यहां उतरें।",
    },
    "VYTL": {
        "en": "Alight for {വൈറ്റില} Hub and {വൈറ്റില} Water Metro Station.",
        "ml": "വൈറ്റില ഹബ്ബിലേക്കും വൈറ്റില വാട്ടർ മെട്രോ സ്റ്റേഷനിലേക്കും ഇവിടെ ഇറങ്ങുക.",
        "hi": "{വൈറ്റില} हब और {വൈറ്റില} वॉटर मेट्रो स्टेशन के लिए यहां उतरें।",
    },
}

NEXT = {"ml": ["അടുത്ത സ്റ്റേഷൻ NAME."], "en": ["Next station is NAME."], "hi": ["अगला स्टेशन NAME है।"]}
ARRIVE = {"ml": ["അടുത്ത സ്റ്റേഷൻ NAME."], "en": ["Arriving at NAME."], "hi": ["अगला स्टेशन NAME है।"]}
# Trains keep left and every platform is on the outside, so the doors are always on the left
DOORS_LEFT = {
    "ml": "വാതിലുകൾ ഇടതുവശത്ത് തുറക്കുന്നു.",
    "en": "Doors will open on the left.",
    "hi": "दरवाजे बाईं ओर खुलेंगे।",
}
TERMINAL = {
    "ml": ["ഇത് അവസാന സ്റ്റേഷനാണ്. എല്ലാ യാത്രക്കാരും ഇവിടെ ഇറങ്ങുക."],
    "en": ["This is the terminal station. All passengers are requested to alight."],
    "hi": ["यह अंतिम स्टेशन है। कृपया सभी यात्री यहीं उतरें।"],
}
# The doors are announced in English, and in Malayalam for those who chose Malayalam only
DOORS = {
    "doors_open": {
        "ml": "വാതിലുകൾ ഇടതുവശത്ത് തുറക്കുന്നു. ട്രെയിനും പ്ലാറ്റ്‌ഫോമും തമ്മിലുള്ള ഗ്യാപ് ശ്രദ്ധിക്കുക.",
        "en": "Doors are opening on the left. Please mind the gap between the train and the platform.",
    },
    "doors_closing": {
        "ml": "വാതിലുകൾ അടയുന്നു. ദയവായി വാതിലുകളിൽ നിന്ന് മാറി നിൽക്കുക.",
        "en": "Doors are closing. Please stand clear of the doors.",
    },
}


def decode(mp3: bytes) -> np.ndarray:
    cmd = ["ffmpeg", "-v", "error", "-i", "-", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-"]
    return np.frombuffer(subprocess.run(cmd, input=mp3, capture_output=True, check=True).stdout, dtype="<f4").copy()


def frames_db(x: np.ndarray, step: int) -> np.ndarray:
    n = len(x) // step
    return 10 * np.log10(np.mean(x[: n * step].reshape(n, step) ** 2, axis=1) + 1e-12)


def trim(x: np.ndarray) -> np.ndarray:
    step = RATE // 200
    loud = np.flatnonzero(frames_db(x, step) > QUIET_DB)
    if not len(loud):
        raise ValueError("a piece of speech came out silent")
    pad = RATE // 50
    x = x[max(0, loud[0] * step - pad) : (loud[-1] + 1) * step + pad].copy()
    ramp = np.linspace(0, 1, RATE // 125)
    x[: len(ramp)] *= ramp
    x[-len(ramp) :] *= ramp[::-1]
    return x


def level(x: np.ndarray) -> np.ndarray:
    db = frames_db(x, RATE // 50)
    speech = 10 * np.log10(np.mean(10 ** (db[db > QUIET_DB] / 10)))
    return x * 10 ** ((LEVEL_DB - speech) / 20)


def raise_pitch(x: np.ndarray, ratio: float) -> np.ndarray:
    cmd = ["ffmpeg", "-v", "error", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-", "-af"]
    cmd += [f"asetrate={round(RATE * ratio)},aresample={RATE},atempo={1 / ratio:.4f}", "-f", "f32le", "-"]
    return np.frombuffer(subprocess.run(cmd, input=x.astype("<f4").tobytes(), capture_output=True, check=True).stdout, dtype="<f4").copy()


def pieces(x: np.ndarray, count: int) -> list[np.ndarray]:
    """Cuts speech at its longest pauses."""
    step = RATE // 200
    loud = np.flatnonzero(frames_db(x, step) > QUIET_DB)
    gaps = sorted(np.argsort(np.diff(loud))[::-1][: count - 1])
    if any(loud[g + 1] - loud[g] < 16 for g in gaps):
        raise ValueError("no clear pause around the stand-in word")
    cuts = [0, *(int(loud[g] + loud[g + 1]) // 2 * step for g in gaps), len(x)]
    return [trim(x[a:b]) for a, b in zip(cuts, cuts[1:])]


class Speaker:
    def __init__(self) -> None:
        self.gate = asyncio.Semaphore(PARALLEL)
        self.said: dict[tuple[str, str], asyncio.Task] = {}

    def say(self, lang: str, text: str) -> asyncio.Task:
        key = (lang, text)
        if key not in self.said:
            self.said[key] = asyncio.create_task(self._fetch(lang, text))
        return self.said[key]

    async def _fetch(self, lang: str, text: str) -> np.ndarray:
        for attempt in range(4):
            try:
                async with self.gate:
                    talk = edge_tts.Communicate(text, VOICES[lang], rate="-6%")
                    mp3 = b"".join([c["data"] async for c in talk.stream() if c["type"] == "audio"])
                return trim(level(await asyncio.to_thread(decode, mp3)))
            except Exception:
                if attempt == 3:
                    raise
                await asyncio.sleep(1.5 * (attempt + 1))
        raise AssertionError

    async def borrow(self, lang: str, text: str) -> np.ndarray:
        """A sentence in one voice with the Malayalam voice saying the parts in braces."""
        # Every second part is a name. A lone full stop at the end is not a part of its own.
        split = [t.strip() for t in re.split(r"[{}]", text)]
        stop = split.pop() if len(split[-1]) == 1 else ""
        parts = [(i % 2 == 1, t) for i, t in enumerate(split) if t]
        said, *own = await asyncio.gather(
            self.say(lang, ", ".join(STAND_IN[lang] if name else t for name, t in parts) + stop),
            *(self.say("ml", f"{t}.") for name, t in parts if name),
        )
        out: list[np.ndarray] = []
        for i, ((name, _), piece) in enumerate(zip(parts, pieces(said, len(parts)))):
            if i:
                out.append(silence(BEFORE_NAME if name else AFTER_NAME))
            out.append(level(raise_pitch(own.pop(0), BORROWED_PITCH)) if name else piece)
        return np.concatenate(out)

    async def speech(self, lang: str, texts: list[str]) -> np.ndarray:
        said = await asyncio.gather(*(self.borrow(lang, t) if "{" in t else self.say(lang, t) for t in texts))
        return joined(said, SENTENCE)


def with_name(text: str, name: str) -> str:
    # A lone "है" in the Hindi voice sounds odd straight after the Malayalam one, so it is left out
    return (text.replace(" है।", "।") if "{" in name else text).replace("NAME", name)


def silence(sec: float) -> np.ndarray:
    return np.zeros(int(sec * RATE), dtype=np.float32)


def joined(parts: list[np.ndarray], gap: float) -> np.ndarray:
    return np.concatenate([p for i, part in enumerate(parts) for p in ([silence(gap)] if i else []) + [part]])


def write(name: str, x: np.ndarray) -> None:
    out = AUDIO / f"{name}.mp3"
    out.parent.mkdir(parents=True, exist_ok=True)
    cmd = ["ffmpeg", "-y", "-v", "error", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-"]
    cmd += ["-af", "alimiter=limit=0.8:level=false", "-b:a", "48k", str(out)]
    subprocess.run(cmd, input=x.astype("<f4").tobytes(), check=True)


async def announcement(sp: Speaker, name: str, texts: dict[str, list[str]], chime: np.ndarray | None) -> None:
    ml, en, hi = await asyncio.gather(*(sp.speech(lang, texts[lang]) for lang in ("ml", "en", "hi")))
    lead = [] if chime is None else [chime, silence(0.45)]
    for ending, spoken in (("_ml", [ml]), ("_ml_en", [ml, en]), ("", [ml, en, hi])):
        await asyncio.to_thread(write, name + ending, np.concatenate([*lead, joined(spoken, LANGUAGE)]))


async def main(only: list[str]) -> None:
    sp = Speaker()
    chime = decode((AUDIO / "chime.mp3").read_bytes())
    jobs = []
    for code, names in SPOKEN.items():
        if only and code not in only:
            continue
        name = dict(zip(("ml", "en", "hi"), names))
        fill = lambda texts: {k: [with_name(t, name[k]) for t in v] for k, v in texts.items()}
        arrive = {k: [*v, *([LANDMARKS[code][k]] if code in LANDMARKS else []), DOORS_LEFT[k]] for k, v in fill(ARRIVE).items()}
        jobs.append(announcement(sp, f"stations/{code}_next", fill(NEXT), chime))
        jobs.append(announcement(sp, f"stations/{code}_arrive", arrive, chime))
    if not only:
        jobs.append(announcement(sp, "terminal", TERMINAL, None))
        for name, texts in DOORS.items():
            for lang, text in texts.items():
                async def door(name: str = f"{name}_{lang}", lang: str = lang, text: str = text) -> None:
                    await asyncio.to_thread(write, name, await sp.speech(lang, [text]))
                jobs.append(door())
    await asyncio.gather(*jobs)
    print(f"{len(jobs)} announcements written")


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1:]))
