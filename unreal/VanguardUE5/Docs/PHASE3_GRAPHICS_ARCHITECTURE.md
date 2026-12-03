# Phase 3 — VANGUARD PC Graphics Architecture & Profiling Specification

## 1. Primary Platform Rendering Pipeline (Windows DX12 SM6 / Linux Vulkan SM6)

| Feature | PC High / Ultra Configuration | Engineering Guardrails (Zero Indiscriminate Cost) |
| :--- | :--- | :--- |
| **Global Illumination** | **Lumen Software Ray Tracing** (`r.DynamicGlobalIlluminationMethod=1`, `r.Lumen.HardwareRayTracing=0`) | Software SDF tracing gives realistic bounced daylight in Eastern Bago alleys & interiors without requiring RTX-only hardware; auto-disabled on `PC Low` and `AndroidMobile`. |
| **Reflections** | **Lumen Reflections** (`r.ReflectionMethod=1`, `r.Lumen.Reflections.Allow=1`) | Used for Bago River, Lake Pyar Kan, Okktha Lake, Historic Moat, metallic zinc roofs, and window glass. Falls back to SSR (`2`) on `PC Low` and Reflection Captures (`0`) on Android. |
| **Virtual Geometry** | **Nanite** (`r.Nanite=1`) | Enabled **strictly** on opaque static architecture (`6,763` Eastern Bago buildings, `7` hero landmarks, bridges, concrete props). **Excluded** on alpha-masked foliage cards, translucent water, and skeletal characters/vehicles. |
| **Shadows** | **Virtual Shadow Maps (VSM)** (`r.Shadow.Virtual.Enable=1`) | Crisp high-resolution shadows for Shwemawdaw Pagoda (114m) and dense shophouse streets on PC High/Ultra; disabled on `PC Low` & `Android` (uses 1–2 CSM cascades). |
| **Anti-Aliasing & Upscaling** | **TSR** (`r.AntiAliasingMethod=4`, `r.TemporalAA.Upsampling=1`) | `100%` native on High/Ultra, `85%` on Medium, `80%` on Low. |
| **Atmosphere & Weather** | **SkyAtmosphere + Volumetric Clouds + Exponential Height Fog** | Matched to Eastern Bago tropical daylight visibility; Volumetric Fog enabled on High/Ultra only. |
| **Texture Streaming & PBR** | **ORM Channel-Packed PBR** (`R=AO, G=Roughness, B=Metallic`) | `prepare_ue5_assets.py` packs all 11 existing PBR surface families into 33 UE5-ready textures (`_D`, `_N` with `FlipGreenChannel=true`, `_ORM`), reducing sampler overhead by 3×. Pool size scales from `1536 MB` (Low) to `4096 MB` (Ultra). |
| **World Streaming** | **World Partition (`256m` Grid Cells + HLODs)** | Matches Eastern Bago's existing `256m` GIS chunk grid (`3.6044 km²`). |

---

## 2. Target Performance Budgets (PC High — 1440p @ 60 FPS = `16.67 ms`)

| Pass / Subsystem | Frame-Time Budget | Profiling Command / Tool |
| :--- | :---: | :--- |
| **Game Thread (CPU: Gameplay, AI, Chaos Vehicles, Audio)** | `<= 5.0 ms` | `stat game` / Unreal Insights CPU Track |
| **Render Thread (CPU)** | `<= 4.5 ms` | `stat scenerendering` |
| **Nanite Visibility + BasePass (GPU)** | `<= 4.5 ms` | `stat gpu` / `r.Nanite.Visualize` |
| **Lumen GI + Reflections (GPU)** | `<= 3.2 ms` | `stat Lumen` |
| **Virtual Shadow Maps (GPU)** | `<= 2.4 ms` | `r.Shadow.Virtual.Visualize` |
| **Bago River/Lake Water + Translucency + Niagara VFX (GPU)** | `<= 1.4 ms` | `stat gpu` |
| **SkyAtmosphere + Volumetric Clouds + TSR Post (GPU)** | `<= 1.6 ms` | `stat gpu` |
| **Total GPU Frame Time** | **`<= 14.5 ms` (Headroom >= `2.1 ms`)** | `UVanguardGraphicsSubsystem::CaptureFrameMetrics()` |
| **VRAM Texture Pool Budget** | `<= 3.0 GB` (High) / `<= 4.0 GB` (Ultra) | `stat streaming` |

---

## 3. Automated Asset Audit Results (`prepare_ue5_assets.py`)
- **PBR Surface Families Staged & ORM-Packed:** `11` (`asphalt`, `brick`, `concrete`, `corrugated`, `eao_camo`, `forest_floor`, `gunmetal`, `human_warface`, `laterite`, `tatmadaw_camo`, `timber`) → `38` staged textures in `ImportStaging/Textures/`.
- **Normal Map Convention Verified:** All `11` normal maps flagged `flip_green_channel = True` in `ImportStaging/asset_import_manifest.json` so `setup_ue5_pc_materials.py` converts OpenGL `+Y` → DirectX `-Y` automatically on import.
- **Audio Assets Audited:** `52` files (`31` `.wav` ready directly, `21` `.mp3` flagged for 48 kHz 16-bit WAV transcoding).
- **Power-of-Two Warning Caught:** `T_EaoFlag.png (256x170)` and `T_MyanmarFlag.png (256x170)` are non-PoT — set `PowerOfTwoMode = PadToPowerOfTwo` (or resize to `256×256` with UV crop) on UE5 import so mipmaps & Android ASTC block compression work cleanly.

## 4. Benchmark & Profiling Execution Workflow
1. Run `Tools/prepare_ue5_assets.py` (already executed cleanly).
2. Inside UE5 Editor, execute `Tools/setup_ue5_pc_materials.py` to import textures, flip normal green channels, create `M_Vanguard_MasterSurface` & `M_Vanguard_MyanmarStucco`, and enable Nanite on architecture meshes.
3. Run camera flythrough across Shwemawdaw Pagoda, Bago River Bridge, Lake Pyar Kan, and downtown shophouses while calling `UVanguardGraphicsSubsystem::AppendMetricsToBenchmarkCsv()` and recording an Unreal Insights trace (`-trace=cpu,gpu,frame,memory`) across `Low`, `Medium`, `High`, and `Ultra`.
