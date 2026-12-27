#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Makes the platform announcements that play behind the first screen: public/audio/platform/*.mp3.

The chime is an original tune in the raga Mohanam, plucked like a veena over a small bell and soft
hand cymbals. It is written for this game and does not reproduce Kochi Metro's own chime.

The voices are the ones used on board (see public/audio/README.md) and need edge-tts:
    python3 scripts/build-platform-pa.py chime      # needs numpy and ffmpeg
    uvx edge-tts --version && python3 scripts/build-platform-pa.py voices
"""
import subprocess
import sys
import tempfile
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "public/audio/platform"
RATE = 32000

VOICES = {"ml": "ml-IN-SobhanaNeural", "en": "en-IN-NeerjaNeural", "hi": "hi-IN-SwaraNeural"}
MESSAGES = {
    "yellow_line": {
        "ml": "യാത്രക്കാരുടെ ശ്രദ്ധയ്ക്ക്. ദയവായി മഞ്ഞ വരയ്ക്ക് പിന്നിൽ നിൽക്കുക.",
        "en": "Attention, passengers. Please stand behind the yellow line.",
        "hi": "यात्रीगण कृपया ध्यान दें। कृपया पीली रेखा के पीछे खड़े रहें।",
    },
    "let_off": {
        "ml": "ദയവായി ഇറങ്ങാനുള്ളവരെ ആദ്യം ഇറങ്ങാൻ അനുവദിക്കുക. അതിനുശേഷം മാത്രം ട്രെയിനിൽ കയറുക.",
        "en": "Please let passengers get off the train before you get on.",
        "hi": "कृपया पहले यात्रियों को उतरने दें, उसके बाद ही ट्रेन में चढ़ें।",
    },
    "mind_gap": {
        "ml": "ട്രെയിനിനും പ്ലാറ്റ്ഫോമിനും ഇടയിലുള്ള വിടവ് ശ്രദ്ധിക്കുക.",
        "en": "Please mind the gap between the train and the platform.",
        "hi": "कृपया ट्रेन और प्लेटफ़ॉर्म के बीच की दूरी का ध्यान रखें।",
    },
    "bags": {
        "ml": "നിങ്ങളുടെ ബാഗുകൾ എപ്പോഴും കൂടെ സൂക്ഷിക്കുക. സംശയം തോന്നുന്ന വസ്തുക്കൾ കണ്ടാൽ സ്റ്റേഷൻ ജീവനക്കാരെ അറിയിക്കുക.",
        "en": "Please keep your bags with you at all times. If you see anything suspicious, tell the station staff.",
        "hi": "कृपया अपना सामान हमेशा अपने साथ रखें। कोई संदिग्ध वस्तु दिखे तो स्टेशन कर्मचारियों को बताएं।",
    },
}


def chime() -> None:
    import numpy as np

    rng = np.random.default_rng(7)
    length = 4.6
    mix = np.zeros(int(RATE * length))

    def add(at: float, sound, level: float) -> None:
        i = int(at * RATE)
        n = min(len(sound), len(mix) - i)
        mix[i : i + n] += sound[:n] * level

    def pluck(freq: float, sec: float):
        """Karplus-Strong string, tuned by reading the loop back at the exact length."""
        n = int(RATE * sec)
        period = RATE / freq - 0.5
        size = int(period)
        frac = period - size
        buf = rng.uniform(-1, 1, size + 1)
        for _ in range(3):  # a softer finger
            buf = 0.5 * (buf + np.roll(buf, 1))
        out = np.zeros(n)
        out[: size + 1] = buf
        for k in range(size + 2, n):
            a = out[k - size] * (1 - frac) + out[k - size - 1] * frac
            b = out[k - size - 1] * (1 - frac) + out[k - size - 2] * frac
            out[k] = 0.9985 * 0.5 * (a + b)
        out *= np.minimum(1, np.arange(n) / (0.002 * RATE)) * np.minimum(1, (n - np.arange(n)) / (0.08 * RATE))
        return out / np.max(np.abs(out))

    def bell(freq: float, sec: float):
        t = np.arange(int(RATE * sec)) / RATE
        parts = [(1, 1, 1.6), (2.01, 0.45, 2.6), (2.76, 0.3, 4), (5.4, 0.12, 7)]
        s = sum(a * np.sin(2 * np.pi * freq * r * t) * np.exp(-d * t) for r, a, d in parts)
        return s * np.minimum(1, t / 0.004)

    def cymbal(sec: float):
        t = np.arange(int(RATE * sec)) / RATE
        parts = [3170, 4210, 5330, 6470, 7610, 9130]
        s = sum(np.sin(2 * np.pi * f * t + i) * np.exp(-(5 + i) * t) for i, f in enumerate(parts))
        return s / len(parts) * np.minimum(1, t / 0.002)

    sa = 293.66  # D
    step = {"S": 1, "R": 9 / 8, "G": 5 / 4, "P": 3 / 2, "D": 5 / 3, "S'": 2, "R'": 9 / 4, "G'": 5 / 2}
    # Falls from the upper octave, turns back on Ga and climbs home
    tune = [(0.0, "D"), (0.17, "S'"), (0.51, "R'"), (0.68, "D"), (1.02, "P"), (1.19, "G"), (1.53, "P"), (1.87, "D"), (2.21, "S'")]
    for at, note in tune:
        f = sa * step[note]
        last = at == tune[-1][0]
        add(at, pluck(f, 2.2 if last else 1.1), 0.5)
        add(at, bell(f * 2, 2.2 if last else 0.9), 0.16)
    for at, note in [(0.0, "S"), (1.02, "P"), (2.21, "S")]:
        add(at, pluck(sa * step[note] / 2, 2.2), 0.42)
    for at, level in [(0.0, 0.16), (0.51, 0.08), (1.02, 0.12), (1.53, 0.08), (2.21, 0.2)]:
        add(at, cymbal(1.2), level)

    mix *= np.minimum(1, (len(mix) - np.arange(len(mix))) / (0.5 * RATE))
    mix *= 0.7 / np.max(np.abs(mix))
    raw = (mix * 32767).astype("<i2").tobytes()
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-f", "s16le", "-ar", str(RATE), "-ac", "1", "-i", "-", "-b:a", "64k", str(OUT / "chime.mp3")],
        input=raw, check=True,
    )


def voices() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        for name, texts in MESSAGES.items():
            for lang, text in texts.items():
                said = Path(tmp) / f"{name}_{lang}.mp3"
                subprocess.run(
                    ["uvx", "edge-tts", "--voice", VOICES[lang], "--rate=-6%", "--text", text, "--write-media", str(said)], check=True
                )
                # Trim the silence at both ends and bring every clip to the same loudness
                edge = "silenceremove=start_periods=1:start_threshold=-45dB"
                subprocess.run(
                    ["ffmpeg", "-y", "-v", "error", "-i", str(said), "-af", f"{edge},areverse,{edge},areverse,loudnorm=I=-18:TP=-2",
                     "-ar", "24000", "-ac", "1", "-b:a", "48k", str(OUT / said.name)], check=True
                )


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for what in sys.argv[1:] or ["chime", "voices"]:
        {"chime": chime, "voices": voices}[what]()
