# Phase 4 — Android Scalable Mobile Graphics & Device Profile

## 1. Core Architectural Rule
Android is a **secondary scalable platform** that NEVER inherits desktop PC Lumen, Nanite, Virtual Shadow Maps, or Volumetric Fog. All mobile rendering runs through dedicated **Mobile Vulkan (primary) / OpenGL ES 3.1 (fallback)** with `ASTC` texture cooking (`-cookflavor=ASTC`).

## 2. Scalable Android Tiers (`DefaultDeviceProfiles.ini` + `UVanguardMobilePerformanceSubsystem`)

| Tier | Auto-Selection Rule | Content Scale | Texture Pool | Shadow Cascades / Res | Foliage Scale | Max FPS |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **`Android_Low`** | `< 5 GB` RAM or Thermal `Critical` | `0.68` (`0.60` thermal emergency) | `512 MB` (`448 MB` emergency) | `1` / `512px` | `0.18` | `30 FPS` |
| **`Android_Mid`** | `5–7.5 GB` RAM or Thermal `Serious` | `0.80` | `768 MB` | `2` / `1024px` | `0.35` | `45 FPS` |
| **`Android_High`** | `>= 7.5 GB` RAM & Thermal `Nominal/Fair` | `0.92` | `1024 MB` | `2` / `1536px` | `0.55` | `60 FPS` |

## 3. Mobile Asset & Shader Requirements
- **Texture Formats:** ASTC (`6×6` albedo, `4×4` normals/UI) via `-cookflavor=ASTC`; `ETC2` fallback variant supported for older GPUs. Non-PoT flags (`T_EaoFlag`, `T_MyanmarFlag`) padded via `configure_ue5_android_assets.py`.
- **Non-Nanite LODs:** All Eastern Bago static building/prop chunks build 3-tier static LODs (`100%` → `45%` → `18%` triangles) + HLODs and distance culling (`r.ViewDistanceScale = 0.50–0.82`).
- **ORM Channel Packing:** Uses the exact same Phase 3 `T_*_ORM` (`R=AO, G=Roughness, B=Metallic`) textures to keep mobile fragment shader sampler count minimal.
- **Touch Controls & Mobile HUD:** Driven by `UVanguardMobileTouchWidget` (left virtual thumbstick with auto-sprint threshold `<= -0.82`, right touch-look pad, Slots `1–4` including 120mm Artillery & Stinger MANPADS, Tactical Map `[M]`, Vehicle `[E]`, Helicopter Ascend/Descend, Squad `[T]`).

## 4. Physical Android Device Validation Gate
Run `Tools/validate_android_device.sh <path_to_apk>` on a physical `arm64-v8a` Android 9+ (API 28+) device to verify:
- Clean launch & zero Vulkan shader compilation crash
- Total PSS RAM `< 2.5 GB` (`dumpsys meminfo`)
- 95th-percentile frame time `< 33 ms` (Low/30 FPS) or `< 16.7 ms` (High/60 FPS) via `dumpsys gfxinfo`
- Zero thermal shutdown after 15-minute Eastern Bago roaming + combat test
