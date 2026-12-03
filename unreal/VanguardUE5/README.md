# VANGUARD — Unreal Engine 5 Graphics-First Client (`VanguardUE5`)

Separate Unreal Engine 5.4+ C++ project preserving all reusable VANGUARD backend, database, GIS, and gameplay specifications while leaving the existing browser game (`frontend/`, `backend/`, `game-server/`) 100% operational.

## Modular C++ Architecture (9 Runtime Modules — Zero Circular Dependencies)
1. **`VanguardCore`** — Shared enums, `FVanguardWeaponSpecRow`, deterministic `VanguardCoords` (`Three.js RH Y-Up Meters <-> UE5 LH Z-Up Centimeters` & Eastern Bago `EPSG:32646` UTM 46N origin), `UVanguardGameInstance`.
2. **`VanguardAudio`** — `UVanguardAudioSubsystem`: constant `1.0x` helicopter rotor loop (cockpit + ground distance-attenuated) and FIM-92 Stinger IR seeker tones.
3. **`VanguardNetworking`** — `UVanguardBackendSubsystem` integrating directly with existing FastAPI `/api/v1/*` (`Bearer JWT` + `Idempotency-Key`, zero duplicated backend business logic).
4. **`VanguardWorld`** — `UVanguardBagoMapSubsystem`: Eastern Bago real OSM roads/lakes DataTables (`SampleNearestBagoRoadName`) and required ODbL / Copernicus DEM / MIMU attributions.
5. **`VanguardWeapons`** — `UVanguardWeaponComponent`: 21 weapons, Position 4 (`120mm Artillery Heavy Mortar`), and FIM-92 Stinger proportional-navigation homing guidance (`ComputeHomingMissileVelocityCm`).
6. **`VanguardVehicles`** — `AVanguardVehicleBase`: Chaos Vehicle foundation for 6×6 Military Truck (8 seats), 4×4 Pickup (6 seats), APC, 105mm Tank, and UH-60 Armed Helicopter (4 seats).
7. **`VanguardCharacters`** — `AVanguardCharacter`: Stand (`176cm`), Crouch (`120cm`), Prone (`78cm`) with overhead clearance sphere-sweep validation, stamina, and Enhanced Input.
8. **`VanguardAI`** — `AVanguardAIController`: Squad orders (`Follow`, `Hold`, `Regroup`) and vehicle boarding/dismounting.
9. **`VanguardUI`** — `UVanguardHudWidget`: UMG/CommonUI C++ base class for Target-Lock reticle state, live Myanmar street names, and automatic Android Mobile Touch HUD toggle.

## Graphics Profiles
- **PC Primary (`Config/DefaultEngine.ini` & `DefaultDeviceProfiles.ini`):** DX12 (Windows) / Vulkan SM6 (Linux), Lumen Global Illumination & Reflections, Nanite, Virtual Shadow Maps, TSR, Volumetric Clouds/Fog, World Partition.
- **Android Secondary (`Config/Android/AndroidEngine.ini` & `DefaultDeviceProfiles.ini`):** Mobile Vulkan + ASTC textures, Lumen/Nanite/VSM explicitly disabled (`=0`), scaled shadow cascades & foliage density (`Android_Low`, `Android_Mid`, `Android_High`), and automatic Touch HUD.

## Regenerating UE5 DataTables from `shared/`
```bash
NODE_OPTIONS="--import ./game-server/node_modules/tsx/dist/loader.mjs" \
  node unreal/VanguardUE5/Tools/sync_shared_data_to_ue5.mjs
```
Import `Content/Data/DT_VanguardWeapons.json` (`FVanguardWeaponSpecRow`), `DT_BagoRealRoads.json` (`FVanguardBagoRoadRow`), and `DT_BagoRealLakes.json` (`FVanguardBagoLakeRow`) inside Unreal Editor.

## Build Commands (Once UE 5.4/5.5 Is Installed)
- **Linux Development:** `"$UE5_ROOT/Engine/Build/BatchFiles/RunUAT.sh" BuildCookRun -project="$PWD/unreal/VanguardUE5/VanguardUE5.uproject" -platform=Linux -clientconfig=Development -build -cook -stage -pak`
- **Windows Shipping:** `"$UE5_ROOT/Engine/Build/BatchFiles/RunUAT.bat" BuildCookRun -project="%CD%\unreal\VanguardUE5\VanguardUE5.uproject" -platform=Win64 -clientconfig=Shipping -build -cook -stage -pak -archive`
- **Android Shipping APK/AAB:** `"$UE5_ROOT/Engine/Build/BatchFiles/RunUAT.sh" BuildCookRun -project="$PWD/unreal/VanguardUE5/VanguardUE5.uproject" -platform=Android -cookflavor=ASTC -clientconfig=Shipping -build -cook -stage -pak -archive`
