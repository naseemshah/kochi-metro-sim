#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Makes the voices on the driver's intercom in Coach 2 Calling.

The words come from src/challenges/rules/coach2.ts, so what is heard is what is shown. Each caller has
a voice of their own and speaks from a moving coach; control and the station speak from a quiet room.
All of them go through the narrow band of an intercom.

The voice service reads everything evenly, so the callers are acted afterwards: each is spoken phrase by
phrase, and every phrase gets its own melody, tremble, breath and force (see ACTED).

Needs ffmpeg and node:
    uv run --with edge-tts --with numpy --with pyworld --with 'setuptools<81' scripts/build-intercom.py              # everything
    uv run --with edge-tts --with numpy --with pyworld --with 'setuptools<81' scripts/build-intercom.py chest smoke  # only these calls
"""
import asyncio
import json
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

import edge_tts
import numpy as np
import pyworld

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public/audio/intercom"
RATE = 24000
LEVEL_DB = -17.0
QUIET_DB = -42.0
PARALLEL = 6

# Voice, speed and pitch
CAST = {
    "scarf": ("hi-IN-SwaraNeural", 22, 20),
    "chest": ("ml-IN-SobhanaNeural", 24, 14),
    "fight": ("ml-IN-MidhunNeural", 22, 24),
    "ramp": ("en-IN-PrabhatNeural", 4, 14),
    "girl": ("ml-IN-SobhanaNeural", -6, 20),
    "smoke": ("hi-IN-MadhurNeural", 24, 22),
    "control": ("en-IN-PrabhatNeural", 2, -8),
    "station": ("en-IN-NeerjaNeural", 6, 0),
}


@dataclass
class Act:
    """One phrase of a caller."""
    words: int  # how many words of the line; 0 takes the rest
    speed: int = 0  # per cent on top of the voice's own
    lift: float = 1.0  # the whole phrase higher
    swing: float = 1.5  # how far the melody rises and falls; 1 is as read
    climb: float = 0.0  # how much higher it ends than it began
    shake: float = 0.0  # tremble
    air: float = 0.0  # breath in the voice
    force: float = 0.0  # shouting
    loud: float = 1.0
    breath: float = 0.0  # seconds of breath drawn before it
    sob: bool = False  # drawn in gulps
    wait: float = 0.08


ACTED = {
    "scarf": [
        Act(7, 4, 1.1, 1.7, 0.1, 0.018, 0.1, 0.5, breath=0.22),
        Act(0, 8, 1.24, 1.9, 0.16, 0.03, 0.16, 0.6, breath=0.26),
    ],
    "chest": [
        Act(3, 0, 1.04, 1.7, 0.06, 0.03, 0.26, 0.2, breath=0.32),
        Act(1, 6, 1.26, 1.8, 0.1, 0.02, 0.14, 0.8, 1.15, breath=0.28),
        Act(0, 10, 1.2, 1.9, 0.12, 0.032, 0.18, 0.7, 1.1),
    ],
    "fight": [
        Act(5, 4, 1.2, 1.8, 0.1, 0.008, 0.05, 1.0, 1.1, breath=0.2),
        Act(1, 0, 1.42, 1.6, 0.12, 0.0, 0.04, 1.3, 1.25, wait=0.04),
        Act(0, 8, 1.34, 1.9, 0.08, 0.01, 0.06, 1.2, 1.2, breath=0.2),
    ],
    "ramp": [
        Act(4, 0, 1.0, 1.4, 0.0, 0.01, 0.12, 0.0, breath=0.28),
        Act(6, 4, 1.06, 1.6, -0.04, 0.016, 0.14, 0.1, wait=0.1),
        Act(0, 6, 1.14, 1.8, 0.04, 0.018, 0.12, 0.45, 1.08, breath=0.26),
    ],
    "girl": [
        Act(2, 0, 1.12, 1.9, -0.06, 0.05, 0.3, 0.1, breath=0.4, sob=True),
        Act(2, -6, 1.02, 1.7, -0.1, 0.06, 0.36, 0.0, 0.9, breath=0.42, sob=True),
        Act(0, -10, 1.06, 1.7, -0.14, 0.075, 0.42, 0.0, 0.85, breath=0.48, sob=True),
    ],
    "girl_follow": [Act(0, -8, 1.06, 1.9, 0.14, 0.06, 0.38, 0.0, 0.9, breath=0.45, sob=True)],
    "smoke": [
        Act(4, 2, 1.26, 1.9, 0.1, 0.014, 0.1, 1.0, 1.15, breath=0.2),
        Act(0, 10, 1.14, 1.7, 0.1, 0.024, 0.2, 0.6, breath=0.3),
    ],
}
# A child is smaller, so all of the voice sits higher, not only its melody
SMALL = {"girl": 1.17}
# The English voice gets this name wrong from its spelling
SPOKEN = {"Padamughal": "Padda mugal"}


def ffmpeg(data: bytes, *args: str) -> bytes:
    return subprocess.run(["ffmpeg", "-v", "error", *args], input=data, capture_output=True, check=True).stdout


def raw(x: np.ndarray, filters: str) -> np.ndarray:
    pcm = ["-f", "f32le", "-ar", str(RATE), "-ac", "1"]
    return np.frombuffer(ffmpeg(x.astype("<f4").tobytes(), *pcm, "-i", "-", "-af", filters, *pcm, "-"), dtype="<f4").copy()


def frames_db(x: np.ndarray, step: int) -> np.ndarray:
    n = len(x) // step
    return 10 * np.log10(np.mean(x[: n * step].reshape(n, step) ** 2, axis=1) + 1e-12)


def trim(x: np.ndarray) -> np.ndarray:
    step = RATE // 200
    loud = np.flatnonzero(frames_db(x, step) > QUIET_DB)
    if not len(loud):
        raise ValueError("a line came out silent")
    return x[max(0, loud[0] * step - step * 4) : (loud[-1] + 1) * step + step * 6]


def level(x: np.ndarray) -> np.ndarray:
    db = frames_db(x, RATE // 50)
    speech = 10 * np.log10(np.mean(10 ** (db[db > QUIET_DB] / 10)))
    return x * 10 ** ((LEVEL_DB - speech) / 20)


def line(x: np.ndarray, aboard: bool, seed: int) -> np.ndarray:
    """The handset: a click, the room behind the speaker, the narrow band, and a click again."""
    rng = np.random.default_rng(seed)
    before, after = int(0.16 * RATE), int(0.2 * RATE)
    x = np.concatenate([np.zeros(before), x, np.zeros(after)])
    hiss = rng.standard_normal(len(x))
    # A coach: the roar of the wheels, swelling a little as it sways
    roar = np.cumsum(hiss)
    roar -= np.convolve(roar, np.ones(600) / 600, mode="same")
    roar /= np.std(roar)
    t = np.arange(len(x)) / RATE
    sway = 1 + 0.25 * np.sin(2 * np.pi * 0.9 * t + rng.uniform(0, 6))
    x = x + (roar * sway * 0.03 + hiss * 0.0035 if aboard else hiss * 0.0035)
    # Driven a little too hard, as small microphones are
    x = np.tanh(x * 2.4) / 2.4
    x = raw(x, "highpass=f=330:p=2,highpass=f=330:p=2,lowpass=f=3300:p=2,lowpass=f=3300:p=2,equalizer=f=1700:t=q:w=1.1:g=4")
    x = level(x)
    for at in (0, len(x) - int(0.03 * RATE)):
        n = int(0.012 * RATE)
        x[at : at + n] += rng.standard_normal(n) * np.exp(-np.arange(n) / (n / 5)) * 0.16
    ramp = np.linspace(0, 1, RATE // 250)
    x[: len(ramp)] *= ramp
    x[-len(ramp) :] *= ramp[::-1]
    return x


def act(x: np.ndarray, how: Act, small: float, rng: np.random.Generator) -> np.ndarray:
    """Takes the voice apart into melody, colour and breath, and puts it together as somebody in trouble."""
    x = x.astype(np.float64)
    f0, t = pyworld.harvest(x, RATE, f0_floor=70, f0_ceil=600)
    colour, rough = pyworld.cheaptrick(x, f0, t, RATE), pyworld.d4c(x, f0, t, RATE)
    voiced = f0 > 0
    middle = np.exp(np.mean(np.log(f0[voiced])))
    along = np.linspace(-0.5, 0.5, len(t))
    # A tremble is never quite regular
    wander = np.cumsum(rng.normal(0, 0.05, len(t)))
    tremble = np.sin(2 * np.pi * 6.2 * t + wander)
    tune = np.zeros_like(f0)
    bent = how.swing * np.log(f0[voiced] / middle)
    tune[voiced] = middle * small * how.lift * np.exp(np.clip(bent, -0.55, 0.6) + how.climb * along[voiced] + how.shake * tremble[voiced])
    hz = np.linspace(0, RATE / 2, colour.shape[1])
    if small != 1:
        colour = np.array([np.interp(hz / small, hz, row) for row in colour])
    # Shouting lifts the middle of the voice far more than the bottom
    colour = colour * 10 ** (how.force * 9 * np.clip((hz - 500) / 1500, 0, 1) / 10)
    rough = np.clip(rough + how.air * (1 - rough) * np.clip(hz / 2200, 0.1, 1), 0, 1)
    y = pyworld.synthesize(tune, colour.copy(order="C"), rough.copy(order="C"), RATE)
    swell = 1 + how.shake * 4 * np.interp(np.arange(len(y)) / RATE, t, tremble)
    y = level(y * swell) * how.loud
    return np.tanh(y * (1 + how.force)) / (1 + how.force * 0.6)


def breath_in(sec: float, sob: bool, rng: np.random.Generator) -> np.ndarray:
    n = int(sec * RATE)
    k = np.linspace(0, 1, n)
    shape = np.sin(np.pi * k**1.5) ** 1.3
    if sob:
        shape = shape * (0.25 + 0.75 * np.abs(np.sin(np.pi * 2.6 * k)) ** 0.8)
    noise = raw(rng.standard_normal(n + RATE // 10), "highpass=f=700,equalizer=f=1500:t=q:w=1.4:g=9,equalizer=f=2700:t=q:w=1.6:g=7,lowpass=f=5000")[:n]
    return noise / np.std(noise) * shape * 0.05


async def read(gate: asyncio.Semaphore, text: str, voice: str, speed: int, pitch: int) -> np.ndarray:
    for attempt in range(4):
        try:
            async with gate:
                talk = edge_tts.Communicate(text, voice, rate=f"{speed:+d}%", pitch=f"{pitch:+d}Hz")
                mp3 = b"".join([c["data"] async for c in talk.stream() if c["type"] == "audio"])
            return level(trim(np.frombuffer(ffmpeg(mp3, "-i", "-", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-"), dtype="<f4").copy()))
        except Exception:
            if attempt == 3:
                raise
            await asyncio.sleep(1.5 * (attempt + 1))
    raise AssertionError


async def perform(gate: asyncio.Semaphore, name: str, text: str, cast: tuple[str, int, int], rng: np.random.Generator) -> np.ndarray:
    voice, speed, pitch = cast
    words, phrases = text.split(), []
    for how in ACTED[name]:
        n = how.words or len(words)
        phrases.append(" ".join(words[:n]))
        words = words[n:]
    if words:
        raise ValueError(f"{name}: no phrase takes {' '.join(words)}")
    said = await asyncio.gather(*(read(gate, t, voice, speed + how.speed, pitch) for t, how in zip(phrases, ACTED[name])))
    out: list[np.ndarray] = []
    for x, how in zip(said, ACTED[name]):
        if out:
            out.append(np.zeros(int(how.wait * RATE)))
        if how.breath:
            out += [breath_in(how.breath, how.sob, rng), np.zeros(int(0.03 * RATE))]
        out.append(act(x, how, SMALL.get(name.split("_")[0], 1.0), rng))
    return np.concatenate(out)


async def speak(gate: asyncio.Semaphore, part: dict, seed: int) -> str:
    text, rng = part["text"], np.random.default_rng(seed)
    if part["lang"] == "en":
        for written, said in SPOKEN.items():
            text = text.replace(written, said)
    caller = part["who"] == "caller"
    if caller:
        x = await perform(gate, part["id"], text, CAST[part["id"].split("_")[0]], rng)
    else:
        x = await read(gate, text, *CAST[part["who"]])
    x = line(x, caller, seed)
    OUT.mkdir(parents=True, exist_ok=True)
    pcm = ["-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-"]
    ffmpeg(x.astype("<f4").tobytes(), "-y", *pcm, "-af", "alimiter=limit=0.8:level=false", "-b:a", "40k", str(OUT / f"{part['id']}.mp3"))
    return f"{part['id']:<16}{len(x) / RATE:5.1f} s  {part['text']}"


async def main() -> None:
    listed = subprocess.run(["npx", "--no-install", "tsx", "scripts/intercom-lines.ts"], cwd=ROOT, capture_output=True, check=True)
    only = set(sys.argv[1:])
    parts = [(i, p) for i, p in enumerate(json.loads(listed.stdout)) if not only or p["id"].split("_")[0] in only]
    gate = asyncio.Semaphore(PARALLEL)
    print("\n".join(await asyncio.gather(*(speak(gate, p, i) for i, p in parts))))


asyncio.run(main())
