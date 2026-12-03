#!/usr/bin/env python3
"""
Phase 3 UE5 Asset Pre-Flight & ORM Texture Packager.
Reads existing PBR textures & audio (read-only!) from `frontend/public/assets/`
and stages UE5-ready Albedo (_D), DirectX-flagged Normal (_N), and ORM-packed
(R=AO, G=Roughness, B=Metallic) textures into `unreal/VanguardUE5/ImportStaging/`.
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parents[3]
SRC_TEX_DIR = REPO_ROOT / "frontend" / "public" / "assets" / "textures"
SRC_AUDIO_DIR = REPO_ROOT / "frontend" / "public" / "assets" / "audio"
STAGING_DIR = Path(__file__).resolve().parent.parent / "ImportStaging"
OUT_TEX_DIR = STAGING_DIR / "Textures"

METALLIC_BY_SURFACE: dict[str, int] = {
    "gunmetal": 219,     # ~0.86 metallic
    "corrugated": 133,   # ~0.52 metallic zinc
}


def is_pow2(n: int) -> bool:
    return n > 0 and (n & (n - 1)) == 0


def camel(name: str) -> str:
    return "".join(part.capitalize() for part in name.split("_") if part)


def main() -> None:
    OUT_TEX_DIR.mkdir(parents=True, exist_ok=True)
    texture_entries: list[dict[str, object]] = []
    non_pow2_warnings: list[str] = []

    # Group PBR surface sets (*_albedo.png, *_normal.png, *_roughness.png, *_ao.png)
    surfaces: dict[str, dict[str, Path]] = {}
    standalone: list[Path] = []

    for png in sorted(SRC_TEX_DIR.glob("*.png")):
        stem = png.stem
        matched = False
        for suffix in ("_albedo", "_normal", "_roughness", "_ao"):
            if stem.endswith(suffix):
                surf = stem[: -len(suffix)]
                surfaces.setdefault(surf, {})[suffix[1:]] = png
                matched = True
                break
        if not matched:
            standalone.append(png)

    for surf, maps in sorted(surfaces.items()):
        surf_pascal = camel(surf)

        # 1. Albedo (_D)
        if "albedo" in maps:
            dst = OUT_TEX_DIR / f"T_{surf_pascal}_D.png"
            shutil.copy2(maps["albedo"], dst)
            with Image.open(dst) as im:
                w, h = im.size
            if not (is_pow2(w) and is_pow2(h)):
                non_pow2_warnings.append(f"{dst.name} ({w}x{h})")
            texture_entries.append({
                "surface": surf,
                "kind": "albedo",
                "ue_asset_name": dst.stem,
                "staged_path": f"Textures/{dst.name}",
                "width": w,
                "height": h,
                "srgb": True,
                "flip_green_channel": False,
                "compression": "TC_Default",
            })

        # 2. Normal (_N — flagged for FlipGreenChannel=True on UE5 import!)
        if "normal" in maps:
            dst = OUT_TEX_DIR / f"T_{surf_pascal}_N.png"
            shutil.copy2(maps["normal"], dst)
            with Image.open(dst) as im:
                w, h = im.size
            texture_entries.append({
                "surface": surf,
                "kind": "normal",
                "ue_asset_name": dst.stem,
                "staged_path": f"Textures/{dst.name}",
                "width": w,
                "height": h,
                "srgb": False,
                "flip_green_channel": True,
                "compression": "TC_Normalmap",
            })

        # 3. ORM Packed Map (R=AO, G=Roughness, B=Metallic) — 3x sampler savings on PC & Android
        if "roughness" in maps or "ao" in maps:
            ref_path = maps.get("roughness") or maps.get("ao")
            assert ref_path is not None
            with Image.open(ref_path) as ref_im:
                w, h = ref_im.size
            ao_ch = (
                Image.open(maps["ao"]).convert("L").resize((w, h))
                if "ao" in maps
                else Image.new("L", (w, h), 255)
            )
            rough_ch = (
                Image.open(maps["roughness"]).convert("L").resize((w, h))
                if "roughness" in maps
                else Image.new("L", (w, h), 204)
            )
            metal_val = METALLIC_BY_SURFACE.get(surf, 8)
            metal_ch = Image.new("L", (w, h), metal_val)
            orm_im = Image.merge("RGB", (ao_ch, rough_ch, metal_ch))
            dst = OUT_TEX_DIR / f"T_{surf_pascal}_ORM.png"
            orm_im.save(dst, optimize=True)
            texture_entries.append({
                "surface": surf,
                "kind": "orm",
                "ue_asset_name": dst.stem,
                "staged_path": f"Textures/{dst.name}",
                "width": w,
                "height": h,
                "srgb": False,
                "flip_green_channel": False,
                "compression": "TC_Masks",
                "channels": "R=AO, G=Roughness, B=Metallic",
            })

    # 4. Standalone decals & faction flags
    for png in standalone:
        dst = OUT_TEX_DIR / f"T_{camel(png.stem)}.png"
        shutil.copy2(png, dst)
        with Image.open(dst) as im:
            w, h = im.size
        if not (is_pow2(w) and is_pow2(h)):
            non_pow2_warnings.append(f"{dst.name} ({w}x{h})")
        texture_entries.append({
            "surface": png.stem,
            "kind": "albedo",
            "ue_asset_name": dst.stem,
            "staged_path": f"Textures/{dst.name}",
            "width": w,
            "height": h,
            "srgb": True,
            "flip_green_channel": False,
            "compression": "TC_Default",
        })

    # 5. Audio manifest (31 WAV ready directly; 21 MP3 flagged for 48kHz 16-bit WAV transcode)
    audio_entries: list[dict[str, object]] = []
    for af in sorted(SRC_AUDIO_DIR.rglob("*")):
        if not af.is_file():
            continue
        rel = af.relative_to(SRC_AUDIO_DIR).as_posix()
        ext = af.suffix.lower()
        audio_entries.append({
            "relative_path": rel,
            "format": ext.lstrip("."),
            "bytes": af.stat().st_size,
            "needs_wav_transcode": ext == ".mp3",
            "target_sample_rate_hz": 48000,
        })

    manifest = {
        "schema_version": "1.0.0",
        "source_textures_root": "frontend/public/assets/textures",
        "source_audio_root": "frontend/public/assets/audio",
        "pbr_surface_families": len(surfaces),
        "staged_textures_count": len(texture_entries),
        "audio_assets_count": len(audio_entries),
        "audio_wav_ready": sum(1 for a in audio_entries if not a["needs_wav_transcode"]),
        "audio_mp3_to_transcode": sum(1 for a in audio_entries if a["needs_wav_transcode"]),
        "non_pow2_warnings": non_pow2_warnings,
        "textures": texture_entries,
        "audio": audio_entries,
    }
    (STAGING_DIR / "asset_import_manifest.json").write_text(
        json.dumps(manifest, indent=2), encoding="utf-8"
    )
    print(json.dumps({
        "pbr_surface_families": manifest["pbr_surface_families"],
        "staged_textures_count": manifest["staged_textures_count"],
        "audio_assets_count": manifest["audio_assets_count"],
        "non_pow2_warnings": non_pow2_warnings,
    }, indent=2))


if __name__ == "__main__":
    main()
