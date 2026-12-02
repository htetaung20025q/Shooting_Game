# VANGUARD — Eastern Bago (`bago_east`) Data Sources, Licenses & Attributions

Generated: `2026-12-02T14:35:45.605857+00:00`

## 1. OpenStreetMap (OSM) Vector Data
- **Layers:** Buildings, roads, bridges, railways, waterways (Bago River, Bago Historic Moat, Lake Pyar Kan, canals), and POIs/landmarks.
- **Source:** Live Overpass API queries within provisional envelope `17.310°N–17.365°N, 96.475°E–96.515°E`.
- **Retrieval Timestamp (UTC):** `2026-12-02T13:19:57.475941+00:00`
- **Source CRS:** `EPSG:4326` (WGS 84) -> Verified and transformed to `EPSG:32646` (WGS 84 / UTM Zone 46N).
- **License:** Open Database License (ODbL) 1.0 (https://opendatacommons.org/licenses/odbl/1-0/).
- **Required Attribution:** `© OpenStreetMap contributors`.
- **Known Limitations:**
  - In the Eastern Bago study area, OpenStreetMap provides high-completeness 2D building footprints (6763 buildings inside the selected AOI), **0** explicit `height` tags, and minimal `building:levels` tags. All non-landmark building heights are therefore explicitly estimated using documented Myanmar architectural category/area rules (see `AOI_AND_HEIGHT_METHODOLOGY.md`).
  - Sidewalk geometry is rarely mapped as separate footways in OSM for Bago; curb/sidewalk strips are therefore synthesized only along verified urban arterial classes (`trunk`, `primary`, `secondary`, `tertiary`) where OSM road tags support urban cross-sections.

## 2. Copernicus DEM — GLO-30 (30m Digital Surface Model)
- **Tile:** `Copernicus_DSM_COG_10_N17_00_E096_00_DEM.tif` (AWS Open Data Cloud-Optimized GeoTIFF).
- **Retrieval Timestamp (UTC):** `2026-12-02T13:19:57.475941+00:00`
- **Source CRS:** `EPSG:4326` -> Verified and reprojected to `EPSG:32646` (`dem_utm46n.tif`).
- **License:** Copernicus DEM Free & Open License (ESA / Airbus).
- **Required Attribution:** `© DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under COPERNICUS by the European Union and ESA`.
- **Known Limitations:**
  - Native spatial posting is 1 arc-second (~30 m). Because GLO-30 is a Digital Surface Model (DSM), dense tree canopy and tall structures can slightly elevate raw pixels by 2–5 m; the terrain pipeline applies gentle Gaussian bare-earth smoothing, river-channel carving along OSM Bago River geometry, and road-corridor grading so terrain never intersects paved roads.

## 3. Myanmar Information Management Unit (MIMU) Geographic References
- **Local Reference Maps Inspected:**
  - `Region Map_District_Bago_MIMU764v05_24Apr2020_A4.pdf`
  - `Region Map_District_Bago_MIMU764v05_24Apr2020_A4_MMR.pdf`
  - `Region Map_Tsp_Bago_MIMU182v06_29Jan21_A3.pdf`
  - `Region Map_Tsp_Bago_MIMU182v06_29Jan21_MMR_A3.pdf`
  - `Region Map_Tsp_Bago_MIMU445v01_06Sep2023_A2.pdf`
  - `Region Map_Tsp_Bago_MIMU696v05_29Jan21_ENG_A3.pdf`
  - `Region Map_Tsp_Bago_MIMU696v05_29Jan21_MMR_A3.pdf`
  - `Region Map_Tsp_Bago_MIMU940v02_03Jul2015_Topo_A1.pdf`
  - `Region Map_VL_Bago (East)_MIMU270v10_23Mar2026_36x72 inches.pdf`
  - `Region Map_VL_Bago (East)_MIMU270v10_23Mar2026_36x72 inches_MMR.pdf`
  - `Region Map_VL_Bago (West)_MIMU270v10_23Mar2026_36x48 inches.pdf`
  - `Tsp Map_VL_Minhla_Bago_MIMU154v06_27Feb2026_A1_ENG.pdf`
  - `Tsp Map_VL_Minhla_Bago_MIMU154v06_27Feb2026_A1_MMR.pdf`
  - `Tsp Map_VL_Monyo_Bago_MIMU154v06_27Feb2026_A1_ENG.pdf`
  - `Tsp Map_VL_Monyo_Bago_MIMU154v06_27Feb2026_A1_MMR.pdf`
  - `Tsp Map_VL_Nattalin_Bago_MIMU154v06_28Jul2025_A1_ENG.pdf`
  - `Tsp Map_VL_Nattalin_Bago_MIMU154v06_28Jul2025_A1_MMR.pdf`
  - `Tsp Map_VL_Nyaunglebin_Bago_MIMU154v06_16Feb2024_A1_ENG.pdf`
  - `Tsp Map_VL_Nyaunglebin_Bago_MIMU154v06_16Feb2024_A1_MMR.pdf`
  - `Tsp Map_VL_Okpho_Bago_MIMU154v06_16Feb2024_A1_ENG.pdf`
  - `Tsp Map_VL_Okpho_Bago_MIMU154v06_16Feb2024_A1_MMR.pdf`
  - `Tsp Map_VL_Oktwin_Bago_MIMU154v06_16Feb2024_A1_ENG.pdf`
  - `Tsp Map_VL_Oktwin_Bago_MIMU154v06_16Feb2024_A1_MMR.pdf`
  - `Tsp Map_VL_Padaung_Bago_MIMU154v06_28Jul2025_A1_ENG.pdf`
  - `Tsp Map_VL_Padaung_Bago_MIMU154v06_28Jul2025_A1_MMR.pdf`
  - `Tsp Map_VL_Paukkhaung_Bago_MIMU154v06_28Jul2025_A1_ENG.pdf`
  - `Tsp Map_VL_Paukkhaung_Bago_MIMU154v06_28Jul2025_A1_MMR.pdf`
  - `Tsp Map_VL_Paungde_Bago_MIMU154v06_28Jul2025_A1_ENG.pdf`
  - `Tsp Map_VL_Paungde_Bago_MIMU154v06_28Jul2025_A1_MMR.pdf`
  - `Tsp Map_VL_Phyu_Bago_MIMU154v06_27Feb2026_A1_ENG.pdf`
  - `Tsp Map_VL_Phyu_Bago_MIMU154v06_27Feb2026_A1_MMR.pdf`
  - `Tsp Map_VL_Pyay_Bago_MIMU154v06_16Feb2024_A1_ENG.pdf`
  - `Tsp Map_VL_Pyay_Bago_MIMU154v06_16Feb2024_A1_MMR.pdf`
  - `Tsp Map_VL_Shwedaung_Bago_MIMU154v06_27Feb2026_A1_ENG.pdf`
  - `Tsp Map_VL_Shwedaung_Bago_MIMU154v06_27Feb2026_A1_MMR.pdf`
  - `Tsp Map_VL_Shwegyin_Bago_MIMU154v06_27Feb2026_A1_ENG.pdf`
  - `Tsp Map_VL_Shwegyin_Bago_MIMU154v06_27Feb2026_A1_MMR.pdf`
  - `Tsp Map_VL_Taungoo_Bago_MIMU154v06_27Feb2026_A1_ENG.pdf`
  - `Tsp Map_VL_Taungoo_Bago_MIMU154v06_27Feb2026_A1_MMR.pdf`
  - `Tsp Map_VL_Thanatpin_Bago_MIMU154v06_16Feb2024_A1_ENG.pdf`
  - `Tsp Map_VL_Thanatpin_Bago_MIMU154v06_16Feb2024_A1_MMR.pdf`
  - `Tsp Map_VL_Thayarwady_Bago_MIMU154v06_28Jul2025_A1_ENG.pdf`
  - `Tsp Map_VL_Thayarwady_Bago_MIMU154v06_28Jul2025_A1_MMR.pdf`
  - `Tsp Map_VL_Thegon_Bago_MIMU154v06_28Jul2025_A1_ENG.pdf`
  - `Tsp Map_VL_Thegon_Bago_MIMU154v06_28Jul2025_A1_MMR.pdf`
  - `Tsp Map_VL_Waw_Bago_MIMU154v06_16Feb2024_A1_ENG.pdf`
  - `Tsp Map_VL_Waw_Bago_MIMU154v06_16Feb2024_A1_MMR.pdf`
  - `Tsp Map_VL_Yedashe_Bago_MIMU154v06_27Feb2026_A1_ENG.pdf`
  - `Tsp Map_VL_Yedashe_Bago_MIMU154v06_27Feb2026_A1_MMR.pdf`
  - `Tsp Map_VL_Zigon_Bago_MIMU154v06_27Feb2026_A1_ENG.pdf`
  - `Tsp Map_VL_Zigon_Bago_MIMU154v06_27Feb2026_A1_MMR.pdf`
- **Attribution:** `Myanmar Information Management Unit (MIMU)`.
- **Role:** Used to verify Bago City vs. Bago (East) Region scope, Bago River orientation, highway connectivity, and ward/township context.
