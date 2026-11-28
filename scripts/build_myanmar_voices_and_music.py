#!/usr/bin/env python3
"""
Local Asset Builder for:
  1. Separate Myanmar-Language Faction Voice Libraries (TATMADAW vs EAO)
     across 5 distinct character voice profiles (Soldier, Squad Leader,
     Radio Operator, Commander, Mission Briefing).
     Uses Neural Burmese TTS (edge-tts my-MM-ThihaNeural / my-MM-NilarNeural)
     when available, with automatic deterministic offline fallback via
     /usr/bin/espeak-ng -v my + ffmpeg formant/EQ/timbre mastering.
  2. Original Multi-Layered Cinematic Mission Music Soundtracks (8 categories
     + Victory Transition Stinger + VHF Radio PTT Squelch & Weapon Handling SFX).
All generated files are packaged locally as compact MP3s under
frontend/public/assets/audio/{voices,music,sfx}/ for 100% offline playback.
"""
from __future__ import annotations

import asyncio
import math
import os
import subprocess
import tempfile
import wave
import numpy as np

SAMPLE_RATE = 44100
ROOT_AUDIO = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "../frontend/public/assets/audio")
)
MUSIC_DIR = os.path.join(ROOT_AUDIO, "music")

os.makedirs(MUSIC_DIR, exist_ok=True)


# ============================================================================
# 1. Fictionalized Myanmar-Language Dialogue Scripts (Strictly Separate Libraries!)
# ============================================================================
# Format: (filename, role, burmese_text)
TATMADAW_VOICE_LINES: list[tuple[str, str, str]] = [
    # Mission Briefing (BRIEFING)
    ("briefing_01.mp3", "BRIEFING", "စစ်ဆင်ရေး အမိန့်ထုတ်ပြန်သည်။ ရည်မှန်းချက် နယ်မြေကို စနစ်တကျ ချီတက်ထိန်းချုပ်ပါ။"),
    ("briefing_02.mp3", "BRIEFING", "တပ်စိတ်အားလုံး သတိပြုပါ။ ရန်သူ့စခန်းအား သတ်မှတ်ချိန်အတွင်း သိမ်းပိုက်ရမည်။"),
    # Enemy Detected (SOLDIER & SQUAD_LEADER)
    ("enemy_detected_01.mp3", "SOLDIER", "ရန်သူတွေ့ပြီ။ ရှေ့တည့်တည့်မှာ ရန်သူရှိသည်။"),
    ("enemy_detected_02.mp3", "SOLDIER", "သစ်တောထဲမှာ ရန်သူလှုပ်ရှားနေသည်။ သတိထားပစ်ခတ်ပါ။"),
    ("enemy_detected_03.mp3", "SQUAD_LEADER", "ပစ်မှတ်တွေ့ပြီ။ တပ်စိတ်အားလုံး စုပြုံပစ်ခတ်ချေမှုန်းပါ။"),
    # Squad Alerted / Orders (SQUAD_LEADER & RADIO_OPERATOR)
    ("squad_alert_01.mp3", "SQUAD_LEADER", "တပ်စိတ် သတိထား။ အကာအကွယ်ယူပြီး ရှေ့သို့ချီတက်မည်။"),
    ("squad_alert_02.mp3", "RADIO_OPERATOR", "ဆက်သွယ်ရေးစခန်းမှ သတင်းပို့သည်။ ရန်သူ့တပ်ဖွဲ့ ချဉ်းကပ်လာနေသည်။"),
    ("squad_order_follow.mp3", "SQUAD_LEADER", "အမိန့်နာခံပါသည်။ တပ်စိတ် ခေါင်းဆောင်နောက်သို့ လိုက်ပါချီတက်မည်။"),
    ("squad_order_hold.mp3", "SQUAD_LEADER", "ဤနေရာတွင် ခံစစ်ယူပြီး အခိုင်အမာ စောင့်ကြပ်ထားမည်။"),
    ("squad_order_regroup.mp3", "SQUAD_LEADER", "တပ်စိတ်အားလုံး ခေါင်းဆောင်ထံ အမြန်ဆုံး ပြန်လည်စုဖွဲ့ပါ။"),
    # Player Reloading (SOLDIER)
    ("reloading_01.mp3", "SOLDIER", "ကျည်ကပ်လဲနေသည်။ ခဏ ကာပစ်ပေးထားပါ။"),
    ("reloading_02.mp3", "SOLDIER", "ကျည်ဖြည့်နေသည်၊ အကာအကွယ်ပေးထားပါ။"),
    # Squad Member Down (SQUAD_LEADER & SOLDIER)
    ("squad_down_01.mp3", "SOLDIER", "တပ်ဖွဲ့ဝင်တစ်ဦး ကျဆုံးသွားပြီ။ ဆေးတပ်သား အမြန်လာပါ။"),
    ("squad_down_02.mp3", "SQUAD_LEADER", "ရဲဘော်တစ်ဦး ထိမှန်သွားပြီ။ ခံစစ်စည်းကို မပျက်စေနှင့်။"),
    # Objective Completed (RADIO_OPERATOR & COMMANDER)
    ("objective_sec_01.mp3", "RADIO_OPERATOR", "ဌာနချုပ်သို့ သတင်းပို့သည်။ သတ်မှတ်ရည်မှန်းချက်ကို သိမ်းပိုက်ထိန်းချုပ်ပြီးပါပြီ။"),
    ("objective_sec_02.mp3", "COMMANDER", "အလွန်ကောင်းသည်။ တပ်ဖွဲ့အခြေအနေ အတည်ပြုပြီး၊ နောက်ရည်မှန်းချက်သို့ ဆက်လက်ချီတက်ပါ။"),
    # Mission Completed (COMMANDER)
    ("mission_win_01.mp3", "COMMANDER", "စစ်ဆင်ရေး အောင်မြင်စွာ ပြီးဆုံးပါသည်။ တပ်ဖွဲ့အားလုံး ဌာနချုပ်သို့ ပြန်လည်သတင်းပို့ပါ။"),
    ("mission_win_02.mp3", "COMMANDER", "ရည်မှန်းချက်အားလုံး အပြည့်အဝ အောင်မြင်သည်။ တပ်မတော် စစ်ကြောင်း ဂုဏ်ယူပါသည်။"),
    # Mission Failed & Return (COMMANDER)
    ("mission_fail_01.mp3", "COMMANDER", "စစ်ဆင်ရေး မအောင်မြင်ပါ။ တပ်ဖွဲ့အားလုံး နောက်တန်းစခန်းသို့ ဆုတ်ခွာပြီး ပြန်လည်စုဖွဲ့ပါ။"),
    ("mission_fail_02.mp3", "RADIO_OPERATOR", "ဆက်သွယ်ရေး ပြတ်တောက်သွားပြီ။ စစ်ဆင်ရေး ရွေးချယ်မှုသို့ ပြန်လည်ဆုတ်ခွာပါ။"),
]

EAO_VOICE_LINES: list[tuple[str, str, str]] = [
    # Mission Briefing (BRIEFING)
    ("briefing_01.mp3", "BRIEFING", "ညီနောင်ရဲဘော်တို့၊ ဒီနေ့ စစ်ဆင်ရေး စတင်ပြီ။ တောတွင်းလမ်းကြောင်းကနေ တိတ်တဆိတ် ချဉ်းကပ်ပါ။"),
    ("briefing_02.mp3", "BRIEFING", "ရှေ့တန်းစခန်းကို အမြန်ဆုံး ဝင်ရောက်စီးနင်းပြီး ပြည်သူ့နယ်မြေကို ကာကွယ်ကြမယ်။"),
    # Enemy Detected (SOLDIER & SQUAD_LEADER)
    ("enemy_detected_01.mp3", "SOLDIER", "ရှေ့မှာ ရန်သူစစ်ကြောင်း တွေ့တယ်။ အားလုံး သတိထားကြ။"),
    ("enemy_detected_02.mp3", "SOLDIER", "တံတားအနီးမှာ ရန်သူတွေ ရှိနေတယ်။ လက်ဦးမှုယူပြီး ပစ်မယ်။"),
    ("enemy_detected_03.mp3", "SQUAD_LEADER", "ရန်သူတွေ့ပြီ ရဲဘော်တို့။ ဘေးနှစ်ဖက်ကနေ ဝိုင်းပတ်တိုက်ခိုက်မယ်။"),
    # Squad Alerted / Orders (SQUAD_LEADER & RADIO_OPERATOR)
    ("squad_alert_01.mp3", "SQUAD_LEADER", "တိုက်ပွဲစပြီ။ သစ်ပင်နဲ့ ကတုတ်ကျင်းတွေနောက်မှာ နေရာယူထားကြ။"),
    ("squad_alert_02.mp3", "RADIO_OPERATOR", "ကင်းထောက်ဒရုန်းမှ သတင်းပို့တယ်။ ရန်သူ့စစ်ကူတွေ ချီတက်လာနေတယ်။"),
    ("squad_order_follow.mp3", "SQUAD_LEADER", "ဟုတ်ကဲ့ ခေါင်းဆောင်၊ ရဲဘော်အားလုံး အနောက်ကနေ အသင့်လိုက်ပါမယ်။"),
    ("squad_order_hold.mp3", "SQUAD_LEADER", "နားလည်ပြီ။ ဒီနေရာကို အသေအချာ စောင့်ထိန်းထားမယ်။"),
    ("squad_order_regroup.mp3", "SQUAD_LEADER", "ရဲဘော်အားလုံး ခေါင်းဆောင်ဆီ အမြန်ပြန်စုကြမယ်။"),
    # Player Reloading (SOLDIER)
    ("reloading_01.mp3", "SOLDIER", "ကျည်ကပ်လဲနေတယ် ရဲဘော်တို့၊ ခဏ ကာပေးထား။"),
    ("reloading_02.mp3", "SOLDIER", "ကျည်ကုန်သွားလို့ ကျည်ပြန်ဖြည့်နေတယ်။"),
    # Squad Member Down (SQUAD_LEADER & SOLDIER)
    ("squad_down_01.mp3", "SOLDIER", "ငါတို့ရဲဘော်တစ်ယောက် ကျသွားပြီ။ အားတင်းထားကြဟေ့။"),
    ("squad_down_02.mp3", "SQUAD_LEADER", "ရဲဘော်တစ်ဦး ဒဏ်ရာရသွားပြီ။ ရန်သူကို ပြန်လည်ချေမှုန်းကြ။"),
    # Objective Completed (RADIO_OPERATOR & COMMANDER)
    ("objective_sec_01.mp3", "RADIO_OPERATOR", "ဗဟိုကွပ်ကဲရေးသို့ သတင်းပို့တယ်။ အဓိကစခန်းကုန်းကို သိမ်းပိုက်ပြီးပါပြီ။"),
    ("objective_sec_02.mp3", "COMMANDER", "အရမ်းတော်တယ် ရဲဘော်တို့။ အောင်မြင်မှုအတည်ပြုပြီး၊ နောက်တစ်ဆင့် ဆက်ချီတက်ပါ။"),
    # Mission Completed (COMMANDER)
    ("mission_win_01.mp3", "COMMANDER", "စစ်ဆင်ရေး အပြည့်အဝ အောင်မြင်ပြီ။ ရဲဘော်အားလုံး ဘေးကင်းစွာ စခန်းပြန်နိုင်ပြီ။"),
    ("mission_win_02.mp3", "COMMANDER", "အောင်ပွဲရပြီ ညီနောင်တို့။ တပ်ဖွဲ့အခြေအနေ အတည်ပြုပြီး အောင်မြင်စွာ ပြီးဆုံးပါသည်။"),
    # Mission Failed & Return (COMMANDER)
    ("mission_fail_01.mp3", "COMMANDER", "စစ်ဆင်ရေး မအောင်မြင်သေးပါ။ အင်အားပြန်စုပြီး နောက်တစ်ကြိမ် ပြန်လည်တိုက်ပွဲဝင်မယ်။"),
    ("mission_fail_02.mp3", "RADIO_OPERATOR", "အဆက်အသွယ် ပြတ်တောက်သွားပြီ။ စစ်ဆင်ရေး ရွေးချယ်မှုစခန်းသို့ ပြန်ဆုတ်ပါ။"),
]

# Distinct vocal profiles (espeak-ng variant, speed_wpm, pitch, ffmpeg_filter, neural_voice, neural_pitch, neural_rate)
VOICE_PROFILES: dict[tuple[str, str], tuple[str, int, int, str, str, str, str]] = {
    # Myanmar Army (Formal, crisp cadence, deeper baritone command voices)
    ("TATMADAW", "SOLDIER"): (
        "my+m3", 148, 44,
        "asetrate=44100*0.97,aresample=44100,atempo=1.03,equalizer=f=190:width_type=o:width=1.2:g=3.5,equalizer=f=2800:width_type=o:width=1.0:g=2.5,acompressor=threshold=-16dB:ratio=3:makeup=4dB",
        "my-MM-ThihaNeural", "-2Hz", "+4%",
    ),
    ("TATMADAW", "SQUAD_LEADER"): (
        "my+m4", 142, 38,
        "asetrate=44100*0.92,aresample=44100,atempo=1.08,equalizer=f=160:width_type=o:width=1.2:g=4.5,equalizer=f=2500:width_type=o:width=1.0:g=3.0,acompressor=threshold=-15dB:ratio=3.5:makeup=4dB",
        "my-MM-ThihaNeural", "-6Hz", "+0%",
    ),
    ("TATMADAW", "RADIO_OPERATOR"): (
        "my+m1", 152, 48,
        "highpass=f=320,lowpass=f=3500,equalizer=f=1600:width_type=o:width=1.0:g=4.0,acompressor=threshold=-18dB:ratio=4:makeup=5dB",
        "my-MM-ThihaNeural", "+3Hz", "+6%",
    ),
    ("TATMADAW", "COMMANDER"): (
        "my+m7", 132, 32,
        "asetrate=44100*0.88,aresample=44100,atempo=1.12,equalizer=f=145:width_type=o:width=1.2:g=5.0,aecho=0.8:0.7:22:0.15,acompressor=threshold=-14dB:ratio=3.5:makeup=4dB",
        "my-MM-ThihaNeural", "-10Hz", "-4%",
    ),
    ("TATMADAW", "BRIEFING"): (
        "my+m2", 136, 35,
        "asetrate=44100*0.91,aresample=44100,atempo=1.09,equalizer=f=170:width_type=o:width=1.1:g=4.0,aecho=0.8:0.75:28:0.18,acompressor=threshold=-15dB:ratio=3:makeup=4dB",
        "my-MM-ThihaNeural", "-8Hz", "-2%",
    ),
    # EAO Forces (Energetic jungle resistance cadence, distinct timbre + female comms specialist!)
    ("EAO", "SOLDIER"): (
        "my+m2", 156, 54,
        "asetrate=44100*1.04,aresample=44100,atempo=0.98,equalizer=f=240:width_type=o:width=1.1:g=3.0,equalizer=f=3100:width_type=o:width=1.0:g=3.2,acompressor=threshold=-16dB:ratio=3:makeup=4dB",
        "my-MM-ThihaNeural", "+5Hz", "+8%",
    ),
    ("EAO", "SQUAD_LEADER"): (
        "my+m1", 150, 49,
        "asetrate=44100*1.01,aresample=44100,atempo=1.01,equalizer=f=215:width_type=o:width=1.2:g=3.8,equalizer=f=2950:width_type=o:width=1.0:g=3.0,acompressor=threshold=-15dB:ratio=3.2:makeup=4dB",
        "my-MM-ThihaNeural", "+2Hz", "+5%",
    ),
    ("EAO", "RADIO_OPERATOR"): (
        "my+f3", 152, 64,
        "asetrate=44100*1.08,aresample=44100,atempo=0.95,highpass=f=340,lowpass=f=3600,equalizer=f=1850:width_type=o:width=1.0:g=3.8,acompressor=threshold=-17dB:ratio=4:makeup=5dB",
        "my-MM-NilarNeural", "+2Hz", "+4%",
    ),
    ("EAO", "COMMANDER"): (
        "my+f4", 138, 58,
        "asetrate=44100*1.03,aresample=44100,atempo=0.98,equalizer=f=220:width_type=o:width=1.1:g=3.5,aecho=0.8:0.75:24:0.14,acompressor=threshold=-15dB:ratio=3.5:makeup=4dB",
        "my-MM-NilarNeural", "-3Hz", "+0%",
    ),
    ("EAO", "BRIEFING"): (
        "my+m3", 142, 46,
        "asetrate=44100*0.99,aresample=44100,atempo=1.01,equalizer=f=200:width_type=o:width=1.1:g=3.5,aecho=0.8:0.7:20:0.12,acompressor=threshold=-15dB:ratio=3:makeup=4dB",
        "my-MM-NilarNeural", "-1Hz", "+2%",
    ),
}


def try_neural_tts(text: str, voice: str, pitch: str, rate: str, out_raw_mp3: str) -> bool:
    try:
        import edge_tts  # type: ignore

        async def _run() -> None:
            comm = edge_tts.Communicate(text=text, voice=voice, pitch=pitch, rate=rate)
            await comm.save(out_raw_mp3)

        asyncio.run(_run())
        return os.path.exists(out_raw_mp3) and os.path.getsize(out_raw_mp3) > 1024
    except Exception:
        return False


def compile_voice_line(faction: str, out_dir: str, filename: str, role: str, text: str) -> None:
    variant, wpm, pitch, ff_filter, n_voice, n_pitch, n_rate = VOICE_PROFILES[(faction, role)]
    dest_path = os.path.join(out_dir, filename)

    with tempfile.TemporaryDirectory() as tmp:
        raw_neural = os.path.join(tmp, "neural.mp3")
        raw_wav = os.path.join(tmp, "espeak.wav")

        if try_neural_tts(text, n_voice, n_pitch, n_rate, raw_neural):
            subprocess.run(
                [
                    "ffmpeg", "-y", "-i", raw_neural,
                    "-af", "acompressor=threshold=-16dB:ratio=3:makeup=3dB,loudnorm=I=-16:TP=-1.5:LRA=9",
                    "-ar", "44100", "-ac", "1", "-codec:a", "libmp3lame", "-b:a", "96k",
                    dest_path,
                ],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            return

        # Offline Local Burmese Speech Synthesis via espeak-ng -v my + ffmpeg formant/timbre mastering
        subprocess.run(
            [
                "espeak-ng",
                "-v", variant,
                "-s", str(wpm),
                "-p", str(pitch),
                "-g", "4",
                "-w", raw_wav,
                text,
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        subprocess.run(
            [
                "ffmpeg", "-y", "-i", raw_wav,
                "-af", ff_filter,
                "-ar", "44100", "-ac", "1", "-codec:a", "libmp3lame", "-b:a", "96k",
                dest_path,
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )


# ============================================================================
# 2. Original Multi-Layered Cinematic Music & Radio/Weapon SFX Synthesizer
# ============================================================================
def midi_to_hz(midi_note: float) -> float:
    return 440.0 * (2.0 ** ((midi_note - 69.0) / 12.0))


def save_stereo_mp3(dest_path: str, left: np.ndarray, right: np.ndarray, bitrate: str = "128k") -> None:
    peak = max(float(np.max(np.abs(left))), float(np.max(np.abs(right))), 1e-6)
    gain = 0.88 / peak if peak > 0.88 else 0.88 / max(peak, 0.25)
    stereo = np.empty((left.size * 2,), dtype=np.int16)
    stereo[0::2] = np.clip(left * gain * 32767.0, -32767, 32767).astype(np.int16)
    stereo[1::2] = np.clip(right * gain * 32767.0, -32767, 32767).astype(np.int16)

    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        wav_path = tf.name
    try:
        with wave.open(wav_path, "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(SAMPLE_RATE)
            wf.writeframes(stereo.tobytes())
        subprocess.run(
            [
                "ffmpeg", "-y", "-i", wav_path,
                "-codec:a", "libmp3lame", "-b:a", bitrate,
                dest_path,
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    finally:
        if os.path.exists(wav_path):
            os.remove(wav_path)


def synth_pad_chord(t: np.ndarray, notes: list[int], amp: float, brightness: float = 0.35) -> tuple[np.ndarray, np.ndarray]:
    l = np.zeros_like(t)
    r = np.zeros_like(t)
    for idx, n in enumerate(notes):
        f = midi_to_hz(n)
        detune = 1.0025 if idx % 2 == 0 else 0.9975
        sigL = (
            np.sin(2 * np.pi * f * t) * 0.62
            + np.sin(2 * np.pi * f * 2.0 * t) * brightness * 0.5
            + np.sin(2 * np.pi * f * 3.0 * t) * brightness * 0.22
        )
        sigR = (
            np.sin(2 * np.pi * f * detune * t + 0.35) * 0.62
            + np.sin(2 * np.pi * f * detune * 2.0 * t + 0.2) * brightness * 0.5
            + np.sin(2 * np.pi * f * 3.0 * t) * brightness * 0.22
        )
        l += sigL
        r += sigR
    scale = amp / max(1, len(notes))
    return l * scale, r * scale


def add_war_drum(buf_l: np.ndarray, buf_r: np.ndarray, onset_sec: float, f0: float, decay: float, amp: float, pan: float = 0.0) -> None:
    i0 = int(onset_sec * SAMPLE_RATE)
    span = min(int(0.55 * SAMPLE_RATE), buf_l.size - i0)
    if span <= 0 or i0 < 0:
        return
    dt = np.arange(span, dtype=np.float64) / SAMPLE_RATE
    freq_env = f0 * np.exp(-dt * 18.0) + f0 * 0.42
    phase = 2.0 * np.pi * np.cumsum(freq_env) / SAMPLE_RATE
    body = np.sin(phase) * np.exp(-dt * decay)
    attack = np.sin(2.0 * np.pi * (f0 * 3.4) * dt) * np.exp(-dt * 65.0) * 0.35
    hit = np.tanh((body + attack) * 1.4) * amp
    buf_l[i0 : i0 + span] += hit * (0.5 * (1.0 - pan) + 0.5)
    buf_r[i0 : i0 + span] += hit * (0.5 * (1.0 + pan) + 0.5)


def add_horn_note(buf_l: np.ndarray, buf_r: np.ndarray, onset_sec: float, dur_sec: float, midi_note: int, amp: float) -> None:
    i0 = int(onset_sec * SAMPLE_RATE)
    span = min(int(dur_sec * SAMPLE_RATE), buf_l.size - i0)
    if span <= 10 or i0 < 0:
        return
    dt = np.arange(span, dtype=np.float64) / SAMPLE_RATE
    f = midi_to_hz(midi_note)
    env = np.minimum(1.0, dt / 0.08) * np.minimum(1.0, (dur_sec - dt) / 0.14)
    vibrato = 1.0 + 0.003 * np.sin(2 * np.pi * 5.2 * dt)
    ph = 2 * np.pi * np.cumsum(f * vibrato) / SAMPLE_RATE
    brass = (
        np.sin(ph) * 0.52
        + np.sin(ph * 2.0) * 0.34
        + np.sin(ph * 3.0) * 0.19
        + np.sin(ph * 4.0) * 0.09
    ) * env * amp
    buf_l[i0 : i0 + span] += brass * 0.96
    buf_r[i0 : i0 + span] += np.roll(brass, 14) * 0.96


def apply_loop_edges(l: np.ndarray, r: np.ndarray, fade_sec: float = 0.35) -> tuple[np.ndarray, np.ndarray]:
    fade_n = min(int(fade_sec * SAMPLE_RATE), l.size // 4)
    ramp = np.linspace(0.0, 1.0, fade_n)
    l[:fade_n] *= ramp
    r[:fade_n] *= ramp
    l[-fade_n:] *= ramp[::-1]
    r[-fade_n:] *= ramp[::-1]
    return l, r


def build_all_cinematic_music_and_sfx() -> None:
    # 1. MAIN_MENU (16s brooding D-minor tactical orchestral brass & highland pulse)
    dur = 16.0
    t = np.arange(int(dur * SAMPLE_RATE), dtype=np.float64) / SAMPLE_RATE
    l, r = synth_pad_chord(t[: len(t) // 2], [38, 45, 50, 53, 57], 0.36, 0.32)
    l2, r2 = synth_pad_chord(t[len(t) // 2 :] - 8.0, [34, 41, 46, 50, 57], 0.36, 0.35)
    L = np.concatenate([l, l2])
    R = np.concatenate([r, r2])
    for beat in range(16):
        add_war_drum(L, R, beat * 1.0, 62.0, 6.5, 0.38 if beat % 4 == 0 else 0.18)
    for onset, d, note in [(0.5, 2.8, 62), (3.5, 3.2, 65), (8.5, 2.8, 60), (11.5, 3.5, 57)]:
        add_horn_note(L, R, onset, d, note, 0.24)
    L, R = apply_loop_edges(L, R)
    save_stereo_mp3(os.path.join(MUSIC_DIR, "main_menu.mp3"), L, R)

    # 2. MISSION_BRIEFING (14s tense command-tent sonar pulse & planning strings)
    dur = 14.0
    t = np.arange(int(dur * SAMPLE_RATE), dtype=np.float64) / SAMPLE_RATE
    L, R = synth_pad_chord(t, [36, 43, 48, 55], 0.28, 0.22)
    for k in range(28):
        add_war_drum(L, R, k * 0.5, 84.0 if k % 4 == 0 else 132.0, 14.0, 0.16, pan=-0.2 if k % 2 == 0 else 0.2)
    for s_ping in [1.0, 4.5, 8.0, 11.5]:
        add_horn_note(L, R, s_ping, 0.45, 72, 0.14)
    L, R = apply_loop_edges(L, R)
    save_stereo_mp3(os.path.join(MUSIC_DIR, "mission_briefing.mp3"), L, R)

    # 3. EXPLORATION (16s atmospheric jungle stealth tension pad & wooden percussion)
    dur = 16.0
    t = np.arange(int(dur * SAMPLE_RATE), dtype=np.float64) / SAMPLE_RATE
    L, R = synth_pad_chord(t, [40, 47, 52, 55], 0.24, 0.18)
    shimmer = np.sin(2 * np.pi * midi_to_hz(64) * t) * (0.04 + 0.03 * np.sin(2 * np.pi * 0.18 * t))
    L += shimmer
    R += shimmer * 0.9
    for k in [2.0, 2.35, 6.5, 10.0, 10.35, 14.0]:
        add_war_drum(L, R, k, 185.0, 18.0, 0.14, pan=0.3)
    L, R = apply_loop_edges(L, R)
    save_stereo_mp3(os.path.join(MUSIC_DIR, "exploration.mp3"), L, R)

    # 4. COMBAT (12s driving 130-BPM war drums, low-string ostinato & brass stabs)
    beat_sec = 60.0 / 130.0
    bars = 6
    dur = bars * 4 * beat_sec
    t = np.arange(int(dur * SAMPLE_RATE), dtype=np.float64) / SAMPLE_RATE
    L, R = synth_pad_chord(t, [38, 45, 50], 0.25, 0.48)
    total_16ths = bars * 16
    step16 = beat_sec * 0.25
    for s16 in range(total_16ths):
        onset = s16 * step16
        if s16 % 4 == 0:
            add_war_drum(L, R, onset, 66.0, 8.5, 0.52)
        elif s16 % 4 == 2:
            add_war_drum(L, R, onset, 118.0, 13.0, 0.34, pan=0.25)
        elif s16 % 2 == 1:
            add_war_drum(L, R, onset, 210.0, 22.0, 0.18, pan=-0.25)
        if s16 % 16 in (0, 6, 12):
            add_horn_note(L, R, onset, step16 * 2.5, 50 if s16 % 32 < 16 else 53, 0.32)
    L, R = apply_loop_edges(L, R, 0.12)
    save_stereo_mp3(os.path.join(MUSIC_DIR, "combat.mp3"), L, R)

    # 5. VICTORY TRANSITION STINGER (2.2s crisp heroic brass & timpani hit)
    dur = 2.2
    t = np.arange(int(dur * SAMPLE_RATE), dtype=np.float64) / SAMPLE_RATE
    L = np.zeros_like(t)
    R = np.zeros_like(t)
    add_war_drum(L, R, 0.02, 58.0, 4.5, 0.65)
    add_war_drum(L, R, 0.38, 76.0, 5.5, 0.55)
    add_horn_note(L, R, 0.02, 0.36, 57, 0.42)
    add_horn_note(L, R, 0.38, 1.7, 62, 0.48)
    add_horn_note(L, R, 0.38, 1.7, 66, 0.36)
    add_horn_note(L, R, 0.38, 1.7, 69, 0.38)
    save_stereo_mp3(os.path.join(MUSIC_DIR, "victory_stinger.mp3"), L, R)

    # 6. VICTORY SOUNDTRACK (16s heroic D-major orchestral brass & strings)
    dur = 16.0
    t = np.arange(int(dur * SAMPLE_RATE), dtype=np.float64) / SAMPLE_RATE
    l1, r1 = synth_pad_chord(t[: len(t) // 2], [38, 50, 54, 57, 62], 0.38, 0.45)
    l2, r2 = synth_pad_chord(t[len(t) // 2 :] - 8.0, [43, 50, 55, 59, 62], 0.38, 0.45)
    L = np.concatenate([l1, l2])
    R = np.concatenate([r1, r2])
    for beat in range(16):
        if beat % 2 == 0:
            add_war_drum(L, R, beat * 1.0, 65.0, 6.0, 0.36)
    for onset, d, n in [(0.0, 2.0, 62), (2.0, 2.0, 66), (4.0, 3.8, 69), (8.0, 2.0, 67), (10.0, 2.0, 66), (12.0, 3.8, 62)]:
        add_horn_note(L, R, onset, d, n, 0.32)
    L, R = apply_loop_edges(L, R)
    save_stereo_mp3(os.path.join(MUSIC_DIR, "victory.mp3"), L, R)

    # 7. DEFEAT SOUNDTRACK (14s somber D-minor cello/horn elegy)
    dur = 14.0
    t = np.arange(int(dur * SAMPLE_RATE), dtype=np.float64) / SAMPLE_RATE
    L, R = synth_pad_chord(t, [38, 45, 50, 53], 0.32, 0.16)
    add_war_drum(L, R, 0.1, 52.0, 3.2, 0.45)
    add_war_drum(L, R, 7.0, 48.0, 3.2, 0.42)
    for onset, d, n in [(0.5, 3.2, 57), (3.8, 3.0, 55), (7.2, 3.2, 53), (10.5, 3.2, 50)]:
        add_horn_note(L, R, onset, d, n, 0.24)
    L, R = apply_loop_edges(L, R)
    save_stereo_mp3(os.path.join(MUSIC_DIR, "defeat.mp3"), L, R)

    # 8. RESCUE_SUCCESS SOUNDTRACK (16s uplifting F-major warm extraction theme)
    dur = 16.0
    t = np.arange(int(dur * SAMPLE_RATE), dtype=np.float64) / SAMPLE_RATE
    L, R = synth_pad_chord(t, [41, 48, 53, 57, 60], 0.36, 0.4)
    for onset, d, n in [(0.0, 2.5, 65), (2.5, 2.5, 69), (5.0, 3.0, 72), (8.0, 3.5, 69), (11.5, 4.2, 65)]:
        add_horn_note(L, R, onset, d, n, 0.28)
    L, R = apply_loop_edges(L, R)
    save_stereo_mp3(os.path.join(MUSIC_DIR, "rescue_success.mp3"), L, R)

    # 9. CAMPAIGN_FINALE SOUNDTRACK (18s grand sweeping full-orchestra & war-drum anthem)
    dur = 18.0
    t = np.arange(int(dur * SAMPLE_RATE), dtype=np.float64) / SAMPLE_RATE
    l1, r1 = synth_pad_chord(t[: len(t) // 3], [38, 50, 54, 57, 62], 0.42, 0.52)
    l2, r2 = synth_pad_chord(t[len(t) // 3 : 2 * len(t) // 3] - 6.0, [45, 52, 57, 61, 64], 0.42, 0.52)
    l3, r3 = synth_pad_chord(t[2 * len(t) // 3 :] - 12.0, [38, 50, 57, 62, 66], 0.45, 0.55)
    L = np.concatenate([l1, l2, l3])
    R = np.concatenate([r1, r2, r3])
    for beat in range(36):
        add_war_drum(L, R, beat * 0.5, 62.0 if beat % 2 == 0 else 110.0, 7.0, 0.42 if beat % 4 == 0 else 0.22)
    for onset, d, n in [
        (0.0, 2.0, 62), (2.0, 2.0, 66), (4.0, 2.0, 69),
        (6.0, 3.0, 73), (9.0, 3.0, 74), (12.0, 5.6, 74),
    ]:
        add_horn_note(L, R, onset, d, n, 0.36)
    L, R = apply_loop_edges(L, R)
    save_stereo_mp3(os.path.join(MUSIC_DIR, "campaign_finale.mp3"), L, R)

    # 10. VHF Radio PTT Squelch Start/End, Static Loop & Weapon Handling Foley MP3s
    # PTT Start Chirp (0.09s)
    t_ptt = np.arange(int(0.09 * SAMPLE_RATE), dtype=np.float64) / SAMPLE_RATE
    rng = np.random.default_rng(901)
    ptt_start = (
        np.sin(2 * np.pi * 1580.0 * t_ptt) * (t_ptt < 0.045) * 0.45
        + np.sin(2 * np.pi * 2120.0 * t_ptt) * (t_ptt >= 0.045) * 0.45
        + rng.uniform(-0.35, 0.35, t_ptt.size) * np.exp(-t_ptt * 35.0)
    )
    save_stereo_mp3(os.path.join(ROOT_AUDIO, "radio_ptt_start.mp3"), ptt_start, ptt_start, "96k")

    # PTT End Squelch Tail (0.11s)
    t_end = np.arange(int(0.11 * SAMPLE_RATE), dtype=np.float64) / SAMPLE_RATE
    ptt_end = (
        rng.uniform(-0.55, 0.55, t_end.size) * np.exp(-t_end * 26.0)
        + np.sin(2 * np.pi * 1240.0 * t_end) * np.exp(-t_end * 55.0) * 0.35
    )
    save_stereo_mp3(os.path.join(ROOT_AUDIO, "radio_ptt_end.mp3"), ptt_end, ptt_end, "96k")

    # VHF Static Carrier Bed Loop (2.0s)
    t_stat = np.arange(int(2.0 * SAMPLE_RATE), dtype=np.float64) / SAMPLE_RATE
    noise = rng.uniform(-0.25, 0.25, t_stat.size)
    hum = np.sin(2 * np.pi * 120.0 * t_stat) * 0.04
    stat_sig = noise + hum
    save_stereo_mp3(os.path.join(ROOT_AUDIO, "radio_static_loop.mp3"), stat_sig, stat_sig, "96k")

    # Weapon Switch Draw & Inspect Cloth/Metal Rustle Foley
    t_sw = np.arange(int(0.22 * SAMPLE_RATE), dtype=np.float64) / SAMPLE_RATE
    sw_sig = (
        rng.uniform(-0.4, 0.4, t_sw.size) * np.sin(np.pi * t_sw / 0.22) * 0.45
        + np.sin(2 * np.pi * 920.0 * t_sw) * np.exp(-np.abs(t_sw - 0.12) * 90.0) * 0.35
    )
    save_stereo_mp3(os.path.join(ROOT_AUDIO, "weapon_switch.mp3"), sw_sig, sw_sig, "96k")


def main() -> None:
    print("[MusicAndSfxCompiler] Synthesizing 8 cinematic music scores, stingers & VHF radio PTT SFX (zero soldier voice audio)...")
    build_all_cinematic_music_and_sfx()
    print("[MusicAndSfxCompiler] Completed all local offline music and SFX assets successfully.")


if __name__ == "__main__":
    main()
