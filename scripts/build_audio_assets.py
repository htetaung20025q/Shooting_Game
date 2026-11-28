#!/usr/bin/env python3
"""
Deterministic 44.1kHz PCM WAV Spatial Audio Asset Compiler.
Synthesizes physically-layered firearm transients, mechanical reload foley,
surface-specific footsteps, impacts, explosions, and urban combat ambience.
"""
import math
import os
import random
import struct
import wave

SAMPLE_RATE = 44100
OUT_DIR = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "../frontend/public/assets/audio")
)
os.makedirs(OUT_DIR, exist_ok=True)


def write_wav(filename: str, samples: list[float]) -> None:
    path = os.path.join(OUT_DIR, filename)
    peak = max((abs(s) for s in samples), default=1.0)
    scale = 0.92 / max(peak, 1e-6) if peak > 0.92 else 1.0
    pcm = bytearray()
    for s in samples:
        v = max(-1.0, min(1.0, s * scale))
        pcm.extend(struct.pack("<h", int(v * 32767)))
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(bytes(pcm))


def synthesize_gunshot(
    duration: float,
    punch_freq: float,
    punch_decay: float,
    crack_decay: float,
    tail_decay: float,
    seed: int,
    lowpass_alpha: float = 0.55,
) -> list[float]:
    rng = random.Random(seed)
    n = int(SAMPLE_RATE * duration)
    out: list[float] = []
    lp = 0.0
    hp_prev = 0.0
    phase = 0.0
    for i in range(n):
        t = i / SAMPLE_RATE
        # 1. Mechanical striker & supersonic snap (first 8 ms)
        snap = rng.uniform(-1.0, 1.0) * math.exp(-t * 320.0) * 0.85
        # 2. Sub-bass chamber pressure wave (pitch-swept sine)
        freq = punch_freq * math.exp(-t * 18.0) + 36.0
        phase += 2.0 * math.pi * freq / SAMPLE_RATE
        punch = math.sin(phase) * math.exp(-t * punch_decay) * 1.15
        # 3. Propellant blast & street echo tail (filtered noise)
        wn = rng.uniform(-1.0, 1.0)
        lp = lp + lowpass_alpha * (wn - lp)
        crack = (wn - hp_prev * 0.4) * math.exp(-t * crack_decay) * 0.95
        hp_prev = wn
        tail = lp * math.exp(-t * tail_decay) * (0.42 + 0.12 * math.sin(t * 43.0))
        raw = snap + punch + crack + tail
        # Soft saturation for chest-thump warmth
        out.append(math.tanh(raw * 1.45))
    return out


def synthesize_click_clack(events: list[tuple[float, float, float, float]], duration: float, seed: int) -> list[float]:
    """events: (time_sec, freq_hz, decay_rate, noise_mix)"""
    rng = random.Random(seed)
    n = int(SAMPLE_RATE * duration)
    out = [0.0] * n
    for t0, freq, decay, nmix in events:
        start = int(t0 * SAMPLE_RATE)
        span = min(n - start, int(SAMPLE_RATE * 0.25))
        for k in range(max(0, span)):
            dt = k / SAMPLE_RATE
            env = math.exp(-dt * decay)
            tone = (
                math.sin(2.0 * math.pi * freq * dt) * 0.65
                + math.sin(2.0 * math.pi * freq * 2.37 * dt) * 0.35
            )
            noise = rng.uniform(-1.0, 1.0)
            out[start + k] += (tone * (1.0 - nmix) + noise * nmix) * env * 0.85
    return out


def synthesize_footstep(seed: int, metallic: bool = False, dirt: bool = False) -> list[float]:
    rng = random.Random(seed)
    n = int(SAMPLE_RATE * 0.22)
    out: list[float] = []
    lp = 0.0
    alpha = 0.68 if metallic else (0.35 if dirt else 0.48)
    base_f = 195.0 if metallic else (78.0 if dirt else 112.0)
    for i in range(n):
        t = i / SAMPLE_RATE
        heel = math.sin(2.0 * math.pi * base_f * t) * math.exp(-t * 55.0) * 0.65
        wn = rng.uniform(-1.0, 1.0)
        lp += alpha * (wn - lp)
        sole = lp * math.exp(-t * (28.0 if dirt else 42.0)) * 0.75
        ring = math.sin(2.0 * math.pi * 640.0 * t) * math.exp(-t * 48.0) * (0.32 if metallic else 0.0)
        out.append(math.tanh((heel + sole + ring) * 1.2))
    return out


def build_all_audio() -> None:
    # Distinct Weapon Firing Signatures (including AKM 7.62mm, MA-1, M249 LMG & RPG-7 Rocket Launch!)
    write_wav("ar_fire.wav", synthesize_gunshot(0.58, 155.0, 32.0, 26.0, 7.2, 101, 0.56))
    write_wav("ma1_fire.wav", synthesize_gunshot(0.56, 162.0, 30.0, 24.0, 7.0, 106, 0.58))
    write_wav("ak_fire.wav", synthesize_gunshot(0.68, 126.0, 24.0, 21.0, 5.8, 107, 0.48))
    write_wav("lmg_fire.wav", synthesize_gunshot(0.62, 142.0, 28.0, 23.0, 6.4, 108, 0.52))
    write_wav("pkm_fire.wav", synthesize_gunshot(0.74, 114.0, 22.0, 19.0, 5.2, 110, 0.45))
    write_wav("glock_fire.wav", synthesize_gunshot(0.41, 188.0, 42.0, 36.0, 10.2, 111, 0.65))
    write_wav("svd_fire.wav", synthesize_gunshot(0.92, 118.0, 18.0, 16.0, 4.1, 112, 0.48))
    write_wav("m79_thump.wav", synthesize_gunshot(0.66, 86.0, 14.0, 28.0, 6.2, 113, 0.28))
    write_wav("rpg_launch.wav", synthesize_gunshot(1.35, 78.0, 9.5, 11.0, 2.8, 109, 0.34))
    write_wav("smg_fire.wav", synthesize_gunshot(0.42, 190.0, 44.0, 38.0, 10.5, 102, 0.68))
    write_wav("sniper_fire.wav", synthesize_gunshot(1.15, 108.0, 16.0, 14.0, 3.4, 103, 0.46))
    write_wav("shotgun_fire.wav", synthesize_gunshot(0.78, 92.0, 20.0, 18.0, 5.2, 104, 0.42))
    write_wav("pistol_fire.wav", synthesize_gunshot(0.45, 175.0, 38.0, 34.0, 9.5, 105, 0.62))

    # Mechanical Reload & Shell Foley
    write_wav(
        "reload_mag_out.wav",
        synthesize_click_clack([(0.01, 980.0, 75.0, 0.35), (0.07, 420.0, 38.0, 0.65)], 0.32, 201),
    )
    write_wav(
        "reload_mag_in.wav",
        synthesize_click_clack([(0.01, 310.0, 42.0, 0.55), (0.085, 1240.0, 80.0, 0.28)], 0.34, 202),
    )
    write_wav(
        "reload_bolt.wav",
        synthesize_click_clack([(0.01, 760.0, 52.0, 0.45), (0.14, 1120.0, 62.0, 0.35)], 0.38, 203),
    )
    write_wav("dry_fire.wav", synthesize_click_clack([(0.005, 1680.0, 120.0, 0.25)], 0.14, 204))
    write_wav(
        "shell_casing.wav",
        synthesize_click_clack(
            [(0.01, 4150.0, 65.0, 0.12), (0.09, 4380.0, 80.0, 0.1), (0.15, 4260.0, 95.0, 0.1)],
            0.28,
            205,
        ),
    )

    # Multi-surface Footsteps
    write_wav("step_concrete_1.wav", synthesize_footstep(301))
    write_wav("step_concrete_2.wav", synthesize_footstep(302))
    write_wav("step_metal_1.wav", synthesize_footstep(303, metallic=True))
    write_wav("step_dirt_1.wav", synthesize_footstep(304, dirt=True))

    # Bullet Impacts & Combat Confirmations
    write_wav(
        "impact_concrete.wav",
        synthesize_click_clack([(0.002, 280.0, 55.0, 0.78), (0.03, 920.0, 70.0, 0.6)], 0.24, 401),
    )
    write_wav(
        "impact_metal.wav",
        synthesize_click_clack([(0.002, 1840.0, 28.0, 0.22), (0.01, 2920.0, 36.0, 0.18)], 0.35, 402),
    )
    write_wav(
        "impact_flesh.wav",
        synthesize_click_clack([(0.002, 135.0, 48.0, 0.55)], 0.18, 403),
    )
    write_wav("hitmarker.wav", synthesize_click_clack([(0.002, 2350.0, 130.0, 0.18)], 0.1, 404))
    write_wav(
        "headshot.wav",
        synthesize_click_clack([(0.002, 1950.0, 55.0, 0.15), (0.035, 3120.0, 42.0, 0.08)], 0.26, 405),
    )

    # Explosive Barrel / Ordnance Detonation + Drone Rotor Buzz & Falling Bomb Whistle
    write_wav("explosion.wav", synthesize_gunshot(1.85, 62.0, 6.5, 9.0, 2.2, 501, 0.26))

    # Quadcopter 4-Rotor Harmonic Buzz (0.9s)
    drone_n = int(SAMPLE_RATE * 0.9)
    drone_samples: list[float] = []
    for i in range(drone_n):
        t = i / SAMPLE_RATE
        env = min(1.0, i / 1800.0, (drone_n - 1 - i) / 1800.0)
        buzz = (
            math.sin(2.0 * math.pi * 168.0 * t) * 0.42
            + math.sin(2.0 * math.pi * 336.0 * t + 0.4) * 0.28
            + math.sin(2.0 * math.pi * 508.0 * t) * 0.18
            + math.sin(2.0 * math.pi * 173.0 * t) * 0.24
        )
        drone_samples.append(math.tanh(buzz * 1.3) * env * 0.55)
    write_wav("drone_buzz.wav", drone_samples)

    # Descending Aerial Mortar Bomb Whistle (0.75s)
    whistle_n = int(SAMPLE_RATE * 0.75)
    whistle_samples: list[float] = []
    w_phase = 0.0
    for i in range(whistle_n):
        t = i / SAMPLE_RATE
        freq = 1480.0 - 820.0 * (t / 0.75)
        w_phase += 2.0 * math.pi * freq / SAMPLE_RATE
        env = math.sin(math.pi * (t / 0.75))
        whistle_samples.append(math.sin(w_phase) * env * 0.48)
    write_wav("bomb_whistle.wav", whistle_samples)

    # Seamless Urban Wind & Distant Battlefield Ambience Loop (4.0s)
    rng = random.Random(601)
    amb_n = SAMPLE_RATE * 4
    amb: list[float] = []
    lp1 = 0.0
    lp2 = 0.0
    for i in range(amb_n):
        t = i / SAMPLE_RATE
        wn = rng.uniform(-1.0, 1.0)
        lp1 += 0.018 * (wn - lp1)
        lp2 += 0.004 * (lp1 - lp2)
        gust = 0.55 + 0.35 * math.sin(2.0 * math.pi * 0.25 * t)
        hum = math.sin(2.0 * math.pi * 55.0 * t) * 0.035
        # Smooth cross-fade envelope at loop edges
        edge = min(1.0, i / 2205.0, (amb_n - 1 - i) / 2205.0)
        amb.append((lp2 * 0.85 * gust + hum) * edge * 0.38)
    write_wav("ambience_urban.wav", amb)


if __name__ == "__main__":
    print("[AudioCompiler] Synthesizing 44.1kHz spatial WAV audio assets...")
    build_all_audio()
    print("[AudioCompiler] Completed successfully.")
