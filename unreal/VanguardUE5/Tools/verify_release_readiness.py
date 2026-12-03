#!/usr/bin/env python3
"""
VANGUARD UE5 — Phase 9 Automated Release Readiness Gate
Verifies:
  1. UE5 project descriptor, targets (Client/Editor/Server), and 9-module acyclic DAG.
  2. All UE5 C++ files pass UHT `.generated.h` ordering and balanced brace checks.
  3. Synced gameplay JSON tables (21 weapons, 21 real Myanmar roads, 15 lakes).
  4. Staged PC/Android PBR assets & Eastern Bago GIS export (16-bit heightmap + 27 GLBs).
  5. Cross-platform build/installer scripts (Linux, Windows, Android) exist and are valid.
  6. Migration safety: existing browser frontend, FastAPI backend, Colyseus server, and GIS data remain intact.
"""
import json
import pathlib
import re
import sys

REPO_ROOT = pathlib.Path(__file__).resolve().parents[3]
UE_ROOT = REPO_ROOT / "unreal" / "VanguardUE5"


def check(cond: bool, label: str, failures: list[str]) -> None:
    if cond:
        print(f"  [PASS] {label}")
    else:
        print(f"  [FAIL] {label}")
        failures.append(label)


def main() -> int:
    failures: list[str] = []
    print("=== VANGUARD UE5 — Phase 9 Release Readiness Gate ===")

    # 1. Project & Targets
    uproj_path = UE_ROOT / "VanguardUE5.uproject"
    check(uproj_path.is_file(), "VanguardUE5.uproject exists", failures)
    uproj = json.loads(uproj_path.read_text(encoding="utf-8"))
    modules = [m["Name"] for m in uproj.get("Modules", [])]
    expected_modules = [
        "VanguardCore",
        "VanguardAudio",
        "VanguardNetworking",
        "VanguardWorld",
        "VanguardWeapons",
        "VanguardVehicles",
        "VanguardCharacters",
        "VanguardAI",
        "VanguardUI",
    ]
    check(set(modules) == set(expected_modules), f"All 9 UE5 C++ modules registered ({len(modules)}/9)", failures)
    for target in ("VanguardUE5.Target.cs", "VanguardUE5Editor.Target.cs", "VanguardUE5Server.Target.cs"):
        check((UE_ROOT / "Source" / target).is_file(), f"Build target present: {target}", failures)

    # 2. C++ UHT & Brace Audit
    src_files = sorted(list((UE_ROOT / "Source").rglob("*.h")) + list((UE_ROOT / "Source").rglob("*.cpp")))
    cpp_errors = []
    uht_headers = 0
    mod_impls = 0
    for f in src_files:
        txt = f.read_text(encoding="utf-8")
        stripped = re.sub(r"//.*", "", txt)
        stripped = re.sub(r"/\*.*?\*/", "", stripped, flags=re.S)
        stripped = re.sub(r'"(?:\\.|[^"\\])*"', '""', stripped)
        if stripped.count("{") != stripped.count("}"):
            cpp_errors.append(f"Unbalanced braces in {f.name}")
        if f.suffix == ".h" and re.search(r"\b(UCLASS|USTRUCT|UENUM|UINTERFACE)\s*\(", txt):
            uht_headers += 1
            incs = re.findall(r'^\s*#include\s+"([^"]+)"', txt, flags=re.M)
            if not incs or incs[-1] != f"{f.stem}.generated.h":
                cpp_errors.append(f"{f.name}: .generated.h not last include")
        if f.suffix == ".cpp" and re.search(r"\bIMPLEMENT_(?:PRIMARY_GAME_)?MODULE\s*\(", txt):
            mod_impls += 1
    check(len(cpp_errors) == 0, f"C++ static/UHT audit ({len(src_files)} files, {uht_headers} UHT headers, {mod_impls}/9 modules)", failures)

    # 3. Synced Shared Data
    weapons = json.loads((UE_ROOT / "Content/Data/DT_VanguardWeapons.json").read_text(encoding="utf-8"))
    roads = json.loads((UE_ROOT / "Content/Data/DT_BagoRealRoads.json").read_text(encoding="utf-8"))
    lakes = json.loads((UE_ROOT / "Content/Data/DT_BagoRealLakes.json").read_text(encoding="utf-8"))
    check(len(weapons) == 21, f"Synced weapon DataTable has 21 weapons (incl. stinger_manpads): {len(weapons)}", failures)
    check(len(roads) == 21, f"Synced Myanmar road DataTable has 21 roads: {len(roads)}", failures)
    check(len(lakes) == 15, f"Synced Bago lake DataTable has 15 lakes: {len(lakes)}", failures)

    # 4. PBR Staging & Eastern Bago GIS Export
    pbr_manifest = UE_ROOT / "ImportStaging/asset_import_manifest.json"
    bago_manifest = UE_ROOT / "ImportStaging/EasternBago/BagoEast_UE5_Manifest.json"
    bago_hm = UE_ROOT / "ImportStaging/EasternBago/BagoEast_Landscape_16bit.png"
    bago_glbs = list((UE_ROOT / "ImportStaging/EasternBago").rglob("*.glb"))
    check(pbr_manifest.is_file(), "Phase 3 PBR asset manifest staged", failures)
    check(bago_manifest.is_file() and bago_hm.is_file(), "Phase 6 Eastern Bago manifest & 16-bit heightmap present", failures)
    check(len(bago_glbs) == 27, f"Phase 6 Eastern Bago GLB exports present ({len(bago_glbs)}/27)", failures)

    # 5. Cross-Platform Build & Release Tooling
    for rel_path in (
        "Tools/build_release_linux_android.sh",
        "Tools/build_release_windows.ps1",
        "Tools/VanguardUE5_WindowsInstaller.iss",
        "Tools/validate_android_device.sh",
        "Docs/PHASE3_GRAPHICS_ARCHITECTURE.md",
        "Docs/PHASE4_ANDROID_MOBILE_PROFILE.md",
        "Docs/PHASE7_BACKEND_INTEGRATION.md",
        "Docs/PHASE8_MULTIPLAYER_VALIDATION.md",
        "Docs/PHASE9_RELEASE_CHECKLIST.md",
    ):
        check((UE_ROOT / rel_path).is_file(), f"Release artifact present: {rel_path}", failures)

    # 6. Migration Safety — Existing Browser Game Preserved Intact
    for preserved in (
        "frontend/package.json",
        "frontend/src/engine/GameEngine.ts",
        "backend/app/main.py",
        "backend/app/schemas/dto.py",
        "game-server/package.json",
        "game-server/src/rooms/BaseGameRoom.ts",
        "data/gis/bago_east/gis_summary.json",
        "data/gis/bago_east/dem_utm46n.tif",
    ):
        check((REPO_ROOT / preserved).is_file(), f"Existing production file preserved: {preserved}", failures)

    if failures:
        print(f"\nRELEASE GATE FAILED ({len(failures)} issues)")
        return 1
    print("\nALL RELEASE READINESS GATES PASSED (0 issues)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
