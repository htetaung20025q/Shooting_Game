# VANGUARD — Eastern Bago (`bago_east`) AOI & Building Height Methodology

## 1. Selected Irregular AOI (Medium City Section)
- **Scope:** Eastern urban core of **Bago City, Myanmar** (immediately east of the Bago River — NOT the administrative Bago (East) Region).
- **Validated GeoJSON Files:**
  - WGS 84: `data/gis/bago_east/aoi_bago_east.geojson`
  - Projected (`EPSG:32646`): `data/gis/bago_east/aoi_bago_east_utm46n.geojson`
- **Dimensions:** `2351.0 m` (East–West) × `1735.7 m` (North–South), irregular area `3.604 km²`, surrounded by a `160 m` terrain and waterway continuity buffer.
- **Unified Local Metric Origin (`EPSG:32646`):**
  - Easting: `870852 m`, Northing: `1920011 m` (`17.335263°N, 96.488515°E`).
  - Three.js axis mapping: `+X = East`, `-Z = North`, `+Y = Elevation (meters above local datum 4.37 m)`.
- **Boundary Design Principles:**
  - **West Edge:** Follows the west bank of the real Bago River (`ပဲခူးမြစ်`) so both riverbanks and the Yangon–Mandalay Highway Bago River Bridge remain geographically intact.
  - **North Edge:** Follows the **Bago Historic Moat** (`Bago Historic Moat`) and northern civic corridor (`Bago Region Government Office`).
  - **East Edge:** Encloses **Shwemawdaw Pagoda**, adjacent eastern residential quarters, and **Kanbawzathadi Golden Palace / Bee Throne Hall**.
  - **South Edge:** Follows southern street alignments enclosing **Kanbawzathadi Palace** and **Lake Pyar Kan Quarter**.
  - **Whole-Block Integrity:** Buildings are included if and only if their footprint centroid falls inside the irregular AOI polygon; zero building footprints are sliced across the boundary.

## 2. Cleaned GIS Feature Audit
- **Buildings Retained:** `6763` (repaired invalid geometries: `0`, deduplicated: `0`).
- **Road Segments:** `316` (`81.387 km` total, `8` bridge segments).
- **Water Features:** `18` (Bago River centerline & riverbank polygon, Bago Historic Moat, Lake Pyar Kan, drainage canals).
- **Verified Landmarks:** `7`.

## 3. Building Height Provenance & Estimation Rules
| Height Source | Count | Methodology |
|---|---|---|
| `estimated_category_area` | 6760 | Explicitly documented typology estimate |
| `osm_levels` | 1 | Direct OSM tag |
| `osm_name_stories` | 2 | Explicitly documented typology estimate |

### Explicit Category Estimation Rules (when OSM `height` and `building:levels` are absent)
1. **Verified Landmarks:** Exact architectural/documented heights (`Shwemawdaw Pagoda = 114.0 m`, `Kanbawzathadi Great Audience Hall = 24.0 m`, `Bee Throne Hall = 21.0 m`, `Bago Clock Tower = 18.5 m`, `Myoma Three-story Market = 12.5 m`, `Bago Region Government Office = 15.0 m`).
2. **Shophouse Urban (`55–320 m²`, elongated aspect `>= 1.65`):** 2–3 stories (`7.6–11.5 m`), flat parapet or gable zinc/tile roof.
3. **Commercial / Market:** 2–4 stories (`8.3–16.9 m`) scaled by footprint area.
4. **Civic / Institutional (schools, hospital, courthouses, government):** 2–3 stories (`9.0–14.0 m`), hipped roof.
5. **Pagoda / Religious (`monastery`, `temple`, `mosque`, `pagoda`):** `9.0–25.5 m` with tiered pyatthat/stupa roof silhouette.
6. **Industrial / Warehouse (`>= 650 m²`):** Single high-bay volume (`6.2–8.6 m`), corrugated gable roof.
7. **Residential House:** 1 story (`3.8–5.1 m`) for footprints `< 85 m²`; 1–2 stories (`4.2–8.6 m`) for larger footprints.
