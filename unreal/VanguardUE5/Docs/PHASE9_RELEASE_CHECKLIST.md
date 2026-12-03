# VANGUARD UE5 — Phase 9: Cross-Platform Build, Packaging & Release Validation

## 1. Platform Build Matrix & Commands

All builds are driven by deterministic Unreal Automation Tool (`RunUAT`) scripts located in `unreal/VanguardUE5/Tools/`:

### Windows x64 (Primary Graphics Platform — DX12 SM6, Lumen/Nanite/VSM)
```powershell
# Development + Shipping + Portable Win64 ZIP (+ Inno Setup EXE if ISCC.exe installed)
.\Tools\build_release_windows.ps1 -Config All -UeRoot "C:\Program Files\Epic Games\UE_5.4" -VersionTag "0.9.0"

# Preflight dry-run check
.\Tools\build_release_windows.ps1 -Config Shipping -DryRun
```
Outputs under `unreal/VanguardUE5/Dist/`:
- `Windows_Development/` — Unstripped debug symbols, `stat unit` / `stat gpu` / CSV profiler enabled.
- `Windows_Shipping/` — Optimized Shipping binary.
- `VANGUARD-UE5-0.9.0-Win64.zip` (+ `.sha256`) and `VANGUARD-UE5-0.9.0-Win64-Setup.exe` (via `Tools/VanguardUE5_WindowsInstaller.iss`).

### Linux x64 (Primary Graphics Client + Authoritative Dedicated Server)
```bash
# Client (Vulkan SM6) + Dedicated Server (VanguardUE5Server 60Hz UDP) — Development & Shipping
UE_ROOT=/opt/UnrealEngine/UE_5.4 ./Tools/build_release_linux_android.sh --target all --config all --version 0.9.0

# Client only / Server only
UE_ROOT=/opt/UnrealEngine/UE_5.4 ./Tools/build_release_linux_android.sh --target linux --config shipping
UE_ROOT=/opt/UnrealEngine/UE_5.4 ./Tools/build_release_linux_android.sh --target linux-server --config shipping
```
Outputs under `unreal/VanguardUE5/Dist/`:
- `LinuxClient_Development/`, `LinuxClient_Shipping/`, `VANGUARD-UE5-0.9.0-Linux-x64.tar.gz` (+ SHA-256).
- `LinuxDedicatedServer_Development/`, `LinuxDedicatedServer_Shipping/`, `VANGUARD-UE5-Server-0.9.0-Linux-x64.tar.gz` (+ SHA-256).

### Android ARM64 (Secondary Platform — Mobile Vulkan + ASTC Scalable Profile)
```bash
# Development APK (debuggable) + Shipping APK & Android App Bundle (.aab)
UE_ROOT=/opt/UnrealEngine/UE_5.4 ./Tools/build_release_linux_android.sh --target android --config all --version 0.9.0

# Physical device install, thermal & frame-time validation
./Tools/validate_android_device.sh Dist/Android_Shipping/Android_ASTC/VanguardUE5-arm64.apk
```
> **Android Signing Security Rule:** Never commit `.keystore` files or signing passwords to Git. Inject `UE_ANDROID_KEYSTORE`, `UE_ANDROID_KEYALIAS`, and password environment variables strictly inside CI/CD secrets or local `~/.gradle` prior to `-distribution -AndroidPackageAAB` Shipping builds.

---

## 2. Section 13 Master Plan Acceptance Criteria Verification Matrix

| # | Acceptance Criterion | Current Status | Verification Evidence / Target Runner |
|---|---|---|---|
| 1 | Unreal project builds cleanly (9 modular C++ modules, 0-cycle DAG) | **Code & UHT Ready** (Compile on UE 5.4 build node) | `verify_release_readiness.py` (`35` C++ files, `19` UHT headers, `9/9` modules, `0` errors) |
| 2 | Windows & Linux builds launch | **Automated Scripts Ready** | `Tools/build_release_windows.ps1` + `Tools/build_release_linux_android.sh` (dry-run verified) |
| 3 | Android test build launches on physical device | **Mobile Profile & ADB Harness Ready** | `AndroidEngine.ini`, `DefaultDeviceProfiles.ini`, `UVanguardMobilePerformanceSubsystem`, `Tools/validate_android_device.sh` |
| 4 | Core FPS gameplay works (movement, crouch/prone, weapons, Stinger, 120mm artillery, squad AI) | **Implemented in C++** | `VanguardCharacters`, `VanguardWeapons`, `VanguardAI` (`21` synced weapons in `DT_VanguardWeapons.json`) |
| 5 | Vehicle ground contact is stable (5 vehicle classes + constant helicopter rotor audio) | **Implemented in C++** | `AVanguardVehicleBase` wheel-raycast suspension + `VanguardAudio` constant `1.0x` rotor loop |
| 6 | Road & building geometry loads correctly | **Exported & Validated Live** | `27/27` valid glTF 2.0 `.glb` files (`316` roads, `8` bridges, `6,763` buildings across `23` World Partition cells) |
| 7 | Eastern Bago GIS data is geographically aligned | **Verified (`0.0 cm` drift)** | `BagoEast_Landscape_16bit.png` (`1009x1009 I;16`), `7` landmarks verified at `0.0 cm` drift, ODbL/Copernicus/MIMU provenance preserved |
| 8 | Existing backend authentication works | **Verified Live** | `UVanguardBackendSubsystem` 1:1 `StrictSchema` match + FastAPI `7/7` tests passing |
| 9 | Multiplayer protocol is validated | **Verified Live** | `UVanguardColyseusClientSubsystem` 1:1 wire match + `game-server/` `25/25` tests passing + `PHASE8_MULTIPLAYER_VALIDATION.md` |
| 10 | No duplicate authoritative match simulation exists | **Enforced in Runtime C++** | `CanActivateColyseusBridge()` guard + `AVanguardDedicatedGameMode::InitGame()` disconnects Colyseus |
| 11 | Existing browser game remains operational | **Verified Live** | `frontend/` (`96/96` tests), `backend/` (`7/7` tests), `game-server/` (`25/25` tests) — zero production files deleted or broken |
| 12 | Graphics & performance are measured | **Telemetry Instrumentation Built** | `UVanguardGraphicsSubsystem` (CPU/Render/GPU/VRAM CSV), `UVanguardMobilePerformanceSubsystem` (Android thermal/RAM), `UVanguardColyseusClientSubsystem` (RTT/jitter/kbps CSV) |
| 13 | No existing production features silently removed | **Verified Live** | All 21 weapons (incl. `stinger_manpads`), Position 4 120mm artillery in 1v1, constant helicopter rotor SFX, real Myanmar road names & lakes preserved |

---

## 3. Release Sign-Off Sequence (On UE 5.4 Build Machine)

1. Run `python3 unreal/VanguardUE5/Tools/verify_release_readiness.py` — must exit `0`.
2. Run `node unreal/VanguardUE5/Tools/sync_shared_data_to_ue5.mjs` and `python3 unreal/VanguardUE5/Tools/prepare_ue5_assets.py`.
3. Import Eastern Bago & PBR materials inside UE 5.4 Editor Python (`setup_ue5_pc_materials.py`, `configure_ue5_android_assets.py`, `import_eastern_bago_ue5.py`).
4. Build Windows x64 (`build_release_windows.ps1 -Config All`), Linux Client + Dedicated Server (`build_release_linux_android.sh --target all --config all`), and Android ASTC APK/AAB.
5. Capture PC GPU/VRAM frame-time CSV (`Saved/Profiling/`) and run `Tools/validate_android_device.sh` on a physical ARM64 Android device.
6. Verify SHA-256 checksums for all published archives before distribution.
