#!/usr/bin/env python3
"""
Phase 3: Offline DEM Terrain, Bago River Waterways, Bridges, Railways & Graded Road Network Builder.
Generates watertight 256m × 256m chunk GLBs and a float32 DEM heightfield binary with:
  - Verified EPSG:32646 Copernicus GLO-30 terrain relief
  - Excavated Bago River channel, Historic Moat, Lake Pyar Kan & canal beds
  - Road-corridor terrain grading guaranteeing positive clearance (zero terrain-road clipping)
  - Real OSM road alignment, class-appropriate widths, intersections, arterial sidewalks & bridges
"""
from __future__ import annotations

import argparse
import json
import math
import pathlib
import sys
from typing import Any

import geopandas as gpd
import numpy as np
import rasterio
from rasterio.features import rasterize
from scipy.ndimage import distance_transform_edt, gaussian_filter, gaussian_filter1d
from shapely.affinity import scale as shp_scale
from shapely.affinity import translate as shp_translate
from shapely.geometry import LineString, MultiPolygon, Polygon, box

from glb_builder import MaterialSpec, MeshAccumulator, write_glb


CHUNK_SIZE_M = 256.0
GRID_CELL_M = 4.0  # 64 quads per 256m chunk (watertight chunk seams)
QUADS_PER_CHUNK = int(CHUNK_SIZE_M // GRID_CELL_M)

TERRAIN_MATERIALS = [
    MaterialSpec("BagoTerrainGround", (1.0, 1.0, 1.0, 1.0), metallic=0.02, roughness=0.92),
    MaterialSpec("BagoRiverWater", (0.13, 0.31, 0.36, 0.86), metallic=0.18, roughness=0.16, double_sided=True, alpha_mode="BLEND"),
]

ROAD_MATERIALS = [
    MaterialSpec("AsphaltArterial", (0.21, 0.22, 0.24, 1.0), metallic=0.04, roughness=0.86),
    MaterialSpec("AsphaltResidential", (0.31, 0.32, 0.33, 1.0), metallic=0.03, roughness=0.90),
    MaterialSpec("LateriteTrack", (0.52, 0.36, 0.24, 1.0), metallic=0.02, roughness=0.94),
    MaterialSpec("SidewalkConcrete", (0.64, 0.63, 0.59, 1.0), metallic=0.03, roughness=0.84),
    MaterialSpec("RoadCurbConcrete", (0.76, 0.74, 0.70, 1.0), metallic=0.04, roughness=0.78),
    MaterialSpec("RoadMedianPlanter", (0.28, 0.42, 0.24, 1.0), metallic=0.02, roughness=0.92),
    MaterialSpec("RoadMarkingWhite", (0.90, 0.89, 0.82, 1.0), metallic=0.02, roughness=0.68),
    MaterialSpec("RoadMarkingYellow", (0.93, 0.72, 0.14, 1.0), metallic=0.04, roughness=0.64),
    MaterialSpec("BridgeConcrete", (0.58, 0.57, 0.54, 1.0), metallic=0.05, roughness=0.80),
    MaterialSpec("RailSteelTimber", (0.30, 0.26, 0.22, 1.0), metallic=0.35, roughness=0.68),
]


def utm_to_local_geom(geom: Any, ox: float, oy: float) -> Any:
    """Maps EPSG:32646 (easting, northing) -> local (x = east - ox, z = -(north - oy))."""
    shifted = shp_translate(geom, xoff=-ox, yoff=-oy)
    return shp_scale(shifted, xfact=1.0, yfact=-1.0, origin=(0.0, 0.0))


def bilinear_sample(grid: np.ndarray, x: float, z: float, min_x: float, min_z: float, cell: float) -> float:
    rows, cols = grid.shape
    fx = max(0.0, min(cols - 1.0001, (x - min_x) / cell))
    fz = max(0.0, min(rows - 1.0001, (z - min_z) / cell))
    ix = int(fx)
    iz = int(fz)
    tx = fx - ix
    tz = fz - iz
    h00 = float(grid[iz, ix])
    h10 = float(grid[iz, ix + 1])
    h01 = float(grid[iz + 1, ix])
    h11 = float(grid[iz + 1, ix + 1])
    return (h00 * (1.0 - tx) + h10 * tx) * (1.0 - tz) + (h01 * (1.0 - tx) + h11 * tx) * tz


def resample_polyline(coords: list[tuple[float, float]], step_m: float = 6.0) -> list[tuple[float, float]]:
    if len(coords) < 2:
        return coords
    line = LineString(coords)
    total = line.length
    if total < 1e-3:
        return coords
    n_steps = max(2, int(math.ceil(total / step_m)) + 1)
    pts: list[tuple[float, float]] = []
    for i in range(n_steps):
        p = line.interpolate((i / (n_steps - 1)) * total)
        pts.append((float(p.x), float(p.y)))
    return pts


def add_ribbon(
    acc: MeshAccumulator,
    pts_xyz: list[tuple[float, float, float]],
    half_width: float,
    thickness_skirt: float = 0.0,
    lateral_offset: float = 0.0,
    uv_scale: float = 0.2,
) -> None:
    n = len(pts_xyz)
    if n < 2:
        return
    left_pts: list[tuple[float, float, float]] = []
    right_pts: list[tuple[float, float, float]] = []
    for i in range(n):
        x, y, z = pts_xyz[i]
        if i == 0:
            dx = pts_xyz[1][0] - x
            dz = pts_xyz[1][2] - z
        elif i == n - 1:
            dx = x - pts_xyz[i - 1][0]
            dz = z - pts_xyz[i - 1][2]
        else:
            dx = pts_xyz[i + 1][0] - pts_xyz[i - 1][0]
            dz = pts_xyz[i + 1][2] - pts_xyz[i - 1][2]
        seg_len = math.hypot(dx, dz)
        if seg_len < 1e-5:
            nx, nz = 0.0, 1.0
        else:
            # Right perpendicular in XZ plane (+X east, +Z south)
            nx, nz = -dz / seg_len, dx / seg_len
        cx = x + nx * lateral_offset
        cz = z + nz * lateral_offset
        left_pts.append((cx - nx * half_width, y, cz - nz * half_width))
        right_pts.append((cx + nx * half_width, y, cz + nz * half_width))

    for i in range(n - 1):
        l0, r0 = left_pts[i], right_pts[i]
        l1, r1 = left_pts[i + 1], right_pts[i + 1]
        # Top upward-facing quad (+Y normal in right-handed Three.js space)
        acc.add_quad(l0, r0, r1, l1, uv_scale=uv_scale)
        if thickness_skirt > 0.001:
            lb0 = (l0[0], l0[1] - thickness_skirt, l0[2])
            lb1 = (l1[0], l1[1] - thickness_skirt, l1[2])
            rb0 = (r0[0], r0[1] - thickness_skirt, r0[2])
            rb1 = (r1[0], r1[1] - thickness_skirt, r1[2])
            # Outward-facing left (-nx, -nz) and right (+nx, +nz) vertical skirts
            acc.add_quad(lb0, l0, l1, lb1, uv_scale=uv_scale)
            acc.add_quad(r0, rb0, rb1, r1, uv_scale=uv_scale)


def main() -> int:
    parser = argparse.ArgumentParser(description="Build DEM terrain chunks, water, bridges & graded roads.")
    parser.add_argument("--section", default="bago_east")
    parser.add_argument("--version", default="v1")
    args = parser.parse_args()

    repo_root = pathlib.Path(__file__).resolve().parents[2]
    data_dir = repo_root / "data" / "gis" / args.section
    out_root = repo_root / "frontend" / "public" / "assets" / "maps" / args.section / args.version
    terrain_dir = out_root / "terrain"
    chunks_dir = out_root / "chunks"
    terrain_dir.mkdir(parents=True, exist_ok=True)
    chunks_dir.mkdir(parents=True, exist_ok=True)

    summary = json.loads((data_dir / "gis_summary.json").read_text(encoding="utf-8"))
    ox = float(summary["origin_utm46n"]["easting"])
    oy = float(summary["origin_utm46n"]["northing"])
    datum_base = float(summary["dem"]["datum_base_m"])

    # Determine integer 256m chunk grid covering the AOI + buffer
    bx0, bx1 = summary["aoi_core"]["local_bounds_x"]
    bz0, bz1 = summary["aoi_core"]["local_bounds_z"]
    buf = float(summary["aoi_core"]["buffer_m"])
    cmin_x = int(math.floor((bx0 - buf) / CHUNK_SIZE_M))
    cmax_x = int(math.ceil((bx1 + buf) / CHUNK_SIZE_M)) - 1
    cmin_z = int(math.floor((bz0 - buf) / CHUNK_SIZE_M))
    cmax_z = int(math.ceil((bz1 + buf) / CHUNK_SIZE_M)) - 1

    n_chunks_x = cmax_x - cmin_x + 1
    n_chunks_z = cmax_z - cmin_z + 1
    min_x = cmin_x * CHUNK_SIZE_M
    max_x = (cmax_x + 1) * CHUNK_SIZE_M
    min_z = cmin_z * CHUNK_SIZE_M
    max_z = (cmax_z + 1) * CHUNK_SIZE_M
    cols = n_chunks_x * QUADS_PER_CHUNK + 1
    rows = n_chunks_z * QUADS_PER_CHUNK + 1

    print(
        f"[GRID] {n_chunks_x}×{n_chunks_z} chunks ({n_chunks_x*n_chunks_z} total @ {CHUNK_SIZE_M:.0f}m) | "
        f"X:[{min_x:.0f}..{max_x:.0f}] Z:[{min_z:.0f}..{max_z:.0f}] | Heightfield {cols}×{rows} @ {GRID_CELL_M}m",
        flush=True,
    )

    # 1. Sample Copernicus GLO-30 projected DEM onto the metric heightfield grid
    xs = min_x + np.arange(cols, dtype=np.float64) * GRID_CELL_M
    zs = min_z + np.arange(rows, dtype=np.float64) * GRID_CELL_M
    xx, zz = np.meshgrid(xs, zs)
    utm_e = xx + ox
    utm_n = oy - zz

    dem_path = data_dir / "dem_utm46n.tif"
    with rasterio.open(dem_path) as src:
        dem_arr = src.read(1)
        inv_tf = ~src.transform
        c_idx, r_idx = inv_tf * (utm_e, utm_n)
        c_clamped = np.clip(c_idx, 0, src.width - 1.001)
        r_clamped = np.clip(r_idx, 0, src.height - 1.001)
        ci = c_clamped.astype(np.int32)
        ri = r_clamped.astype(np.int32)
        tc = (c_clamped - ci).astype(np.float32)
        tr = (r_clamped - ri).astype(np.float32)
        h00 = dem_arr[ri, ci]
        h10 = dem_arr[ri, ci + 1]
        h01 = dem_arr[ri + 1, ci]
        h11 = dem_arr[ri + 1, ci + 1]
        raw_h = (h00 * (1.0 - tc) + h10 * tc) * (1.0 - tr) + (h01 * (1.0 - tc) + h11 * tc) * tr

    # Shift to local vertical datum & gently remove 30m DSM canopy jitter while preserving real macro topography
    base_h = gaussian_filter(raw_h - datum_base, sigma=1.8).astype(np.float32)

    # 2. Load cleaned waterways, roads, railways in local coords
    water_gdf = gpd.read_file(data_dir / "waterways_utm46n.geojson")
    roads_gdf = gpd.read_file(data_dir / "roads_utm46n.geojson")
    rails_gdf = gpd.read_file(data_dir / "railways_utm46n.geojson")

    # Raster affine mapping local (x, z) -> grid (col, row)
    grid_tf = rasterio.transform.from_origin(min_x - GRID_CELL_M * 0.5, min_z - GRID_CELL_M * 0.5, GRID_CELL_M, -GRID_CELL_M)

    water_shapes: list[tuple[Any, int]] = []
    local_water_polys: list[Polygon] = []
    for _, row in water_gdf.iterrows():
        lg = utm_to_local_geom(row.geometry, ox, oy)
        if lg.is_empty:
            continue
        if isinstance(lg, (Polygon, MultiPolygon)):
            poly = lg
        else:
            half_w = float(row.get("width_m", 12.0)) * 0.5
            poly = lg.buffer(half_w, cap_style=2)
        if not poly.is_empty:
            water_shapes.append((poly, 1))
            if isinstance(poly, Polygon):
                local_water_polys.append(poly)
            elif isinstance(poly, MultiPolygon):
                local_water_polys.extend(list(poly.geoms))

    if water_shapes:
        water_mask = rasterize(water_shapes, out_shape=(rows, cols), transform=grid_tf, fill=0, dtype=np.uint8)
    else:
        water_mask = np.zeros((rows, cols), dtype=np.uint8)

    # Compute local water surface datum from 20th-percentile elevation along water pixels
    if water_mask.any():
        water_surface_y = round(float(np.percentile(base_h[water_mask > 0], 20)) - 0.65, 2)
    else:
        water_surface_y = 2.0
    water_surface_y = max(0.5, water_surface_y)

    # Carve Bago River, Historic Moat, Lake Pyar Kan & canal channels smoothly below water_surface_y
    dist_outside_water = distance_transform_edt(water_mask == 0) * GRID_CELL_M
    dist_inside_water = distance_transform_edt(water_mask > 0) * GRID_CELL_M
    bank_t = np.clip(1.0 - dist_outside_water / 14.0, 0.0, 1.0)
    bank_t = bank_t * bank_t * (3.0 - 2.0 * bank_t)
    # Inside water: carve to water_surface_y - 2.2m (deeper in center of Bago River)
    riverbed_y = water_surface_y - 1.15 - np.clip(dist_inside_water / 18.0, 0.0, 1.0) * 1.85
    terrain_h = base_h.copy()
    # Gently bring immediate banks down toward water_surface_y + 1.1m where DEM DSM overestimated riverbank trees
    bank_target = np.minimum(terrain_h, water_surface_y + 1.85)
    terrain_h = terrain_h * (1.0 - bank_t * 0.65) + bank_target * (bank_t * 0.65)
    terrain_h = np.where(water_mask > 0, riverbed_y, terrain_h).astype(np.float32)

    # 3. Road-Corridor Grading & Longitudinal Profile Extraction
    # First compute smooth road profiles on terrain_h, then grade terrain underneath every non-bridge road
    road_entries: list[dict[str, Any]] = []
    road_grade_sum = np.zeros((rows, cols), dtype=np.float32)
    road_grade_wt = np.zeros((rows, cols), dtype=np.float32)
    road_mask_all = np.zeros((rows, cols), dtype=np.uint8)

    for idx_r, row in roads_gdf.iterrows():
        lg = utm_to_local_geom(row.geometry, ox, oy)
        if not isinstance(lg, LineString) or lg.length < 2.0:
            continue
        is_bridge = bool(row.get("is_bridge", False))
        hw = str(row.get("highway", "residential"))
        width_m = float(row.get("width_m", 6.0))
        has_sidewalk = bool(row.get("has_sidewalk", False))

        pts2d = resample_polyline(list(lg.coords), step_m=5.0)
        raw_ys = np.array(
            [bilinear_sample(terrain_h, px, pz, min_x, min_z, GRID_CELL_M) for px, pz in pts2d],
            dtype=np.float32,
        )
        # Check if any point crosses water (auto-elevate as bridge if tagged bridge OR crossing water)
        crosses_water = False
        for px, pz in pts2d:
            ci = int(max(0, min(cols - 1, round((px - min_x) / GRID_CELL_M))))
            ri = int(max(0, min(rows - 1, round((pz - min_z) / GRID_CELL_M))))
            if water_mask[ri, ci] > 0:
                crosses_water = True
                break

        if is_bridge or crosses_water:
            # Smoothly span between abutment elevations above water_surface_y + 2.4m
            y_start = max(float(raw_ys[0]), water_surface_y + 1.8)
            y_end = max(float(raw_ys[-1]), water_surface_y + 1.8)
            y_peak = max(y_start, y_end, water_surface_y + 2.75)
            n = len(pts2d)
            smooth_ys = np.zeros(n, dtype=np.float32)
            for k in range(n):
                t = k / max(1, n - 1)
                arch = math.sin(t * math.pi) * 0.45
                smooth_ys[k] = y_start * (1.0 - t) + y_end * t + arch
                if water_mask[
                    int(max(0, min(rows - 1, round((pts2d[k][1] - min_z) / GRID_CELL_M)))),
                    int(max(0, min(cols - 1, round((pts2d[k][0] - min_x) / GRID_CELL_M)))),
                ] > 0:
                    smooth_ys[k] = max(smooth_ys[k], y_peak)
            is_bridge = True
        else:
            smooth_ys = gaussian_filter1d(raw_ys, sigma=2.0, mode="nearest") if len(raw_ys) >= 4 else raw_ys
            # Ensure road profile never drops below water surface + 0.55m
            smooth_ys = np.maximum(smooth_ys, water_surface_y + 0.55)

            # Grade terrain cells under & adjacent to this road to smooth_ys - 0.12m
            half_w = width_m * 0.5
            grade_rad = half_w + 5.5
            for k, (px, pz) in enumerate(pts2d):
                py = float(smooth_ys[k])
                c0 = max(0, int(math.floor((px - grade_rad - min_x) / GRID_CELL_M)))
                c1 = min(cols - 1, int(math.ceil((px + grade_rad - min_x) / GRID_CELL_M)))
                r0 = max(0, int(math.floor((pz - grade_rad - min_z) / GRID_CELL_M)))
                r1 = min(rows - 1, int(math.ceil((pz + grade_rad - min_z) / GRID_CELL_M)))
                if c1 < c0 or r1 < r0:
                    continue
                sub_x = xs[c0 : c1 + 1][None, :]
                sub_z = zs[r0 : r1 + 1][:, None]
                dist = np.hypot(sub_x - px, sub_z - pz)
                w = np.clip(1.0 - np.maximum(0.0, dist - (half_w + 1.5)) / 4.5, 0.0, 1.0)
                w = w * w * (3.0 - 2.0 * w)
                # Never overwrite excavated river channel
                w = np.where(water_mask[r0 : r1 + 1, c0 : c1 + 1] > 0, 0.0, w)
                road_grade_sum[r0 : r1 + 1, c0 : c1 + 1] += (py - 0.14) * w
                road_grade_wt[r0 : r1 + 1, c0 : c1 + 1] += w
                road_mask_all[r0 : r1 + 1, c0 : c1 + 1] = np.where(
                    dist <= half_w + 2.5, 1, road_mask_all[r0 : r1 + 1, c0 : c1 + 1]
                )

        road_entries.append(
            {
                "osm_id": int(row["osm_id"]),
                "highway": hw,
                "name": str(row.get("name", "")),
                "width_m": width_m,
                "has_sidewalk": has_sidewalk,
                "is_bridge": is_bridge,
                "pts2d": pts2d,
                "ys": smooth_ys,
            }
        )

    # Apply weighted road grading smoothly to terrain_h
    has_grade = road_grade_wt > 1e-4
    target_grade = np.where(has_grade, road_grade_sum / np.maximum(road_grade_wt, 1e-4), terrain_h)
    blend = np.clip(road_grade_wt, 0.0, 1.0)
    terrain_h = (terrain_h * (1.0 - blend) + target_grade * blend).astype(np.float32)

    # Re-sample every non-bridge road point against final graded terrain_h and enforce >= 0.08m deck clearance
    # so even where two roads intersect at slightly different elevations, road deck ALWAYS clears terrain!
    min_clearance_m = 999.0
    for entry in road_entries:
        pts2d = entry["pts2d"]
        ys = entry["ys"]
        pts_xyz: list[tuple[float, float, float]] = []
        hw = entry["highway"]
        # Hierarchy offset prevents Z-fighting at intersections (trunk highest, residential slightly lower)
        tier_offset = (
            0.16 if hw in ("trunk", "primary") else (0.13 if hw in ("secondary", "tertiary") else 0.10)
        )
        for k, (px, pz) in enumerate(pts2d):
            if entry["is_bridge"]:
                ry = float(ys[k]) + 0.20
            else:
                # Sample max terrain height across road width at this station
                th_c = bilinear_sample(terrain_h, px, pz, min_x, min_z, GRID_CELL_M)
                hw_half = entry["width_m"] * 0.5
                th_max = max(
                    th_c,
                    bilinear_sample(terrain_h, px + hw_half * 0.6, pz, min_x, min_z, GRID_CELL_M),
                    bilinear_sample(terrain_h, px - hw_half * 0.6, pz, min_x, min_z, GRID_CELL_M),
                    bilinear_sample(terrain_h, px, pz + hw_half * 0.6, min_x, min_z, GRID_CELL_M),
                    bilinear_sample(terrain_h, px, pz - hw_half * 0.6, min_x, min_z, GRID_CELL_M),
                )
                ry = max(float(ys[k]), th_max + tier_offset)
                min_clearance_m = min(min_clearance_m, ry - th_max)
            pts_xyz.append((px, ry, pz))
        entry["pts_xyz"] = pts_xyz

    # Save binary heightfield (Float32 little-endian, row-major [iz * cols + ix])
    hf_path = terrain_dir / "heightfield.f32"
    terrain_h.astype("<f4").tofile(hf_path)

    # Also build exact 4m walkable_surface.f32 matching EVERY paved road & bridge deck elevation
    # so vehicles, players, motorcycles, and pedestrians sit 100% flush on roads & bridges (zero sinking!)
    walkable_h = terrain_h.copy()
    for entry in road_entries:
        pts_xyz = entry["pts_xyz"]
        hw_pad = entry["width_m"] * 0.5 + 2.2
        r_cells = max(1, int(math.ceil(hw_pad / GRID_CELL_M)))
        for k in range(len(pts_xyz) - 1):
            x0, y0, z0 = pts_xyz[k]
            x1, y1, z1 = pts_xyz[k + 1]
            seg_len = math.hypot(x1 - x0, z1 - z0)
            steps = max(1, int(math.ceil(seg_len / (GRID_CELL_M * 0.5))))
            for s in range(steps + 1):
                t = s / steps
                px = x0 + (x1 - x0) * t
                py = y0 + (y1 - y0) * t
                pz = z0 + (z1 - z0) * t
                cx_i = int(round((px - min_x) / GRID_CELL_M))
                cz_i = int(round((pz - min_z) / GRID_CELL_M))
                ix0 = max(0, cx_i - r_cells)
                ix1 = min(cols - 1, cx_i + r_cells)
                iz0 = max(0, cz_i - r_cells)
                iz1 = min(rows - 1, cz_i + r_cells)
                if ix0 <= ix1 and iz0 <= iz1:
                    sub = walkable_h[iz0 : iz1 + 1, ix0 : ix1 + 1]
                    np.maximum(sub, py, out=sub)

    walk_path = terrain_dir / "walkable_surface.f32"
    walkable_h.astype("<f4").tofile(walk_path)
    hf_meta = {
        "cols": cols,
        "rows": rows,
        "cellSizeM": GRID_CELL_M,
        "chunkSizeM": CHUNK_SIZE_M,
        "chunkRangeX": [cmin_x, cmax_x],
        "chunkRangeZ": [cmin_z, cmax_z],
        "minX": min_x,
        "maxX": max_x,
        "minZ": min_z,
        "maxZ": max_z,
        "minY": round(float(terrain_h.min()), 3),
        "maxY": round(float(terrain_h.max()), 3),
        "waterSurfaceY": water_surface_y,
        "minRoadTerrainClearanceM": round(float(min_clearance_m), 4),
    }
    (terrain_dir / "heightfield_meta.json").write_text(json.dumps(hf_meta, indent=2), encoding="utf-8")
    print(
        f"[TERRAIN] Saved heightfield.f32 ({cols}×{rows}, {hf_path.stat().st_size/1024:.1f} KB) | "
        f"Y:[{hf_meta['minY']}..{hf_meta['maxY']}]m | WaterY={water_surface_y}m | MinRoadClearance={min_clearance_m:.3f}m",
        flush=True,
    )

    # 4. Precompute smooth terrain vertex normals & vertex colors across full grid (guarantees seamless chunk edges!)
    gy, gx = np.gradient(terrain_h, GRID_CELL_M)
    nx_grid = -gx
    ny_grid = np.ones_like(terrain_h)
    nz_grid = -gy
    n_len = np.sqrt(nx_grid * nx_grid + ny_grid * ny_grid + nz_grid * nz_grid) + 1e-6
    nx_grid /= n_len
    ny_grid /= n_len
    nz_grid /= n_len

    # Subtle urban/tropical ground color splatting + cavity AO
    lap = (
        np.roll(terrain_h, 1, axis=0)
        + np.roll(terrain_h, -1, axis=0)
        + np.roll(terrain_h, 1, axis=1)
        + np.roll(terrain_h, -1, axis=1)
    ) * 0.25 - terrain_h
    ao = np.clip(1.0 - np.maximum(0.0, lap * 0.35), 0.72, 1.05)

    # Base Myanmar delta urban tropical grass/earth palette
    patch = 0.5 + 0.5 * np.sin(xx * 0.031 + 0.7) * np.cos(zz * 0.029 - 0.4)
    col_r = (0.34 + 0.08 * patch).astype(np.float32)
    col_g = (0.43 + 0.10 * patch).astype(np.float32)
    col_b = (0.26 + 0.05 * patch).astype(np.float32)

    # Road shoulders & dense urban gravel tint
    road_soft = gaussian_filter(road_mask_all.astype(np.float32), sigma=1.4)
    road_w = np.clip(road_soft * 1.25, 0.0, 0.85)
    col_r = col_r * (1.0 - road_w) + 0.47 * road_w
    col_g = col_g * (1.0 - road_w) + 0.45 * road_w
    col_b = col_b * (1.0 - road_w) + 0.39 * road_w

    # Wet muddy riverbanks & riverbed silt
    river_bank_w = np.clip(1.0 - dist_outside_water / 11.0, 0.0, 1.0)
    col_r = col_r * (1.0 - river_bank_w) + 0.31 * river_bank_w
    col_g = col_g * (1.0 - river_bank_w) + 0.26 * river_bank_w
    col_b = col_b * (1.0 - river_bank_w) + 0.19 * river_bank_w

    col_r = np.clip(col_r * ao, 0.05, 0.95)
    col_g = np.clip(col_g * ao, 0.05, 0.95)
    col_b = np.clip(col_b * ao, 0.05, 0.95)

    # 5. Export per-chunk Terrain + Water GLBs and Road + Bridge + Rail GLBs
    rail_entries: list[list[tuple[float, float, float]]] = []
    for _, rrow in rails_gdf.iterrows():
        lg = utm_to_local_geom(rrow.geometry, ox, oy)
        if not isinstance(lg, LineString) or lg.length < 2.0:
            continue
        pts2d = resample_polyline(list(lg.coords), step_m=6.0)
        pts3d = [
            (px, max(bilinear_sample(terrain_h, px, pz, min_x, min_z, GRID_CELL_M) + 0.14, water_surface_y + 1.2), pz)
            for px, pz in pts2d
        ]
        rail_entries.append(pts3d)

    chunk_index: dict[str, dict[str, Any]] = {}
    total_terrain_tris = 0
    total_road_tris = 0

    for cz in range(cmin_z, cmax_z + 1):
        for cx in range(cmin_x, cmax_x + 1):
            ckey = f"{cx}_{cz}"
            x0 = cx * CHUNK_SIZE_M
            x1 = x0 + CHUNK_SIZE_M
            z0 = cz * CHUNK_SIZE_M
            z1 = z0 + CHUNK_SIZE_M
            ix0 = (cx - cmin_x) * QUADS_PER_CHUNK
            iz0 = (cz - cmin_z) * QUADS_PER_CHUNK
            v_per_side = QUADS_PER_CHUNK + 1

            # --- A. Terrain & Water Chunk GLB ---
            sub_x = xx[iz0 : iz0 + v_per_side, ix0 : ix0 + v_per_side]
            sub_y = terrain_h[iz0 : iz0 + v_per_side, ix0 : ix0 + v_per_side]
            sub_z = zz[iz0 : iz0 + v_per_side, ix0 : ix0 + v_per_side]
            sub_nx = nx_grid[iz0 : iz0 + v_per_side, ix0 : ix0 + v_per_side]
            sub_ny = ny_grid[iz0 : iz0 + v_per_side, ix0 : ix0 + v_per_side]
            sub_nz = nz_grid[iz0 : iz0 + v_per_side, ix0 : ix0 + v_per_side]
            sub_cr = col_r[iz0 : iz0 + v_per_side, ix0 : ix0 + v_per_side]
            sub_cg = col_g[iz0 : iz0 + v_per_side, ix0 : ix0 + v_per_side]
            sub_cb = col_b[iz0 : iz0 + v_per_side, ix0 : ix0 + v_per_side]

            pos = np.stack([sub_x.ravel(), sub_y.ravel(), sub_z.ravel()], axis=1).astype(np.float32)
            norm = np.stack([sub_nx.ravel(), sub_ny.ravel(), sub_nz.ravel()], axis=1).astype(np.float32)
            uv = np.stack([(sub_x.ravel() - x0) / 16.0, (sub_z.ravel() - z0) / 16.0], axis=1).astype(np.float32)
            vcol = np.stack([sub_cr.ravel(), sub_cg.ravel(), sub_cb.ravel()], axis=1).astype(np.float32)

            # Build triangle indices (CCW upward-facing in right-handed +X east, +Z south, +Y up)
            qi = np.arange(QUADS_PER_CHUNK, dtype=np.uint32)
            qix, qiz = np.meshgrid(qi, qi)
            a = (qiz * v_per_side + qix).ravel()
            b = a + 1
            c = a + v_per_side
            d = c + 1
            t_idx = np.empty(QUADS_PER_CHUNK * QUADS_PER_CHUNK * 6, dtype=np.uint32)
            t_idx[0::6] = a
            t_idx[1::6] = c
            t_idx[2::6] = b
            t_idx[3::6] = b
            t_idx[4::6] = c
            t_idx[5::6] = d

            ground_acc = MeshAccumulator("BagoTerrainGround", use_vertex_colors=True)
            ground_acc.add_indexed(pos, norm, uv, t_idx, vcol)

            water_acc = MeshAccumulator("BagoRiverWater", use_vertex_colors=False)
            sub_wmask = water_mask[iz0 : iz0 + v_per_side, ix0 : ix0 + v_per_side]
            # Emit water quads wherever any corner of a terrain quad is inside water or submerged below water_surface_y
            if sub_wmask.any() or (sub_y < water_surface_y - 0.05).any():
                for qz in range(QUADS_PER_CHUNK):
                    for qx in range(QUADS_PER_CHUNK):
                        is_w = (
                            sub_wmask[qz, qx]
                            or sub_wmask[qz, qx + 1]
                            or sub_wmask[qz + 1, qx]
                            or sub_wmask[qz + 1, qx + 1]
                            or sub_y[qz, qx] < water_surface_y - 0.1
                        )
                        if is_w:
                            wx0 = float(sub_x[qz, qx])
                            wx1 = float(sub_x[qz, qx + 1])
                            wz0 = float(sub_z[qz, qx])
                            wz1 = float(sub_z[qz + 1, qx])
                            water_acc.add_quad(
                                (wx0, water_surface_y, wz0),
                                (wx0, water_surface_y, wz1),
                                (wx1, water_surface_y, wz1),
                                (wx1, water_surface_y, wz0),
                                uv_scale=0.1,
                            )

            t_glb_rel = f"chunks/terrain_{ckey}.glb"
            t_stats = write_glb(
                out_root / t_glb_rel,
                TERRAIN_MATERIALS,
                [ground_acc, water_acc],
                scene_name=f"BagoTerrain_{ckey}",
            )
            total_terrain_tris += t_stats["triangles"]

            # --- B. Roads, Sidewalks, Markings, Bridges & Railways Chunk GLB ---
            cbox = box(x0 - 8.0, z0 - 8.0, x1 + 8.0, z1 + 8.0)
            accs = {m.name: MeshAccumulator(m.name) for m in ROAD_MATERIALS}
            chunk_road_count = 0

            for entry in road_entries:
                pts_xyz = entry["pts_xyz"]
                # Segment filter by chunk box (preserve segments whose midpoint falls in this chunk)
                seg_pts: list[tuple[float, float, float]] = []
                segments_in_chunk: list[list[tuple[float, float, float]]] = []
                for k in range(len(pts_xyz) - 1):
                    p0, p1 = pts_xyz[k], pts_xyz[k + 1]
                    mx, mz = (p0[0] + p1[0]) * 0.5, (p0[2] + p1[2]) * 0.5
                    in_chunk = (x0 <= mx < x1) and (z0 <= mz < z1)
                    if in_chunk:
                        if not seg_pts:
                            seg_pts.append(p0)
                        seg_pts.append(p1)
                    else:
                        if len(seg_pts) >= 2:
                            segments_in_chunk.append(seg_pts)
                        seg_pts = []
                if len(seg_pts) >= 2:
                    segments_in_chunk.append(seg_pts)

                if not segments_in_chunk:
                    continue
                chunk_road_count += 1
                hw = entry["highway"]
                half_w = entry["width_m"] * 0.5

                if entry["is_bridge"]:
                    mat_name = "BridgeConcrete"
                elif hw in ("trunk", "trunk_link", "primary", "primary_link", "secondary", "secondary_link", "tertiary"):
                    mat_name = "AsphaltArterial"
                elif hw in ("track", "path", "footway"):
                    mat_name = "LateriteTrack"
                else:
                    mat_name = "AsphaltResidential"

                for seg in segments_in_chunk:
                    if entry["is_bridge"]:
                        # Bridge road deck + thick structural slab + concrete parapets + top coping rail + piers
                        add_ribbon(accs["AsphaltArterial"], seg, half_w - 0.55, thickness_skirt=0.14)
                        add_ribbon(accs["BridgeConcrete"], seg, half_w + 0.42, thickness_skirt=0.72)
                        # Centerline double yellow on bridge
                        b_line = [(p[0], p[1] + 0.03, p[2]) for p in seg]
                        add_ribbon(accs["RoadMarkingYellow"], b_line, 0.09, thickness_skirt=0.0, lateral_offset=0.14)
                        add_ribbon(accs["RoadMarkingYellow"], b_line, 0.09, thickness_skirt=0.0, lateral_offset=-0.14)
                        # Left & right raised concrete bridge guardrails + coping cap
                        parapet_seg = [(p[0], p[1] + 0.98, p[2]) for p in seg]
                        coping_seg = [(p[0], p[1] + 1.06, p[2]) for p in seg]
                        add_ribbon(accs["BridgeConcrete"], parapet_seg, 0.26, thickness_skirt=0.98, lateral_offset=half_w + 0.16)
                        add_ribbon(accs["BridgeConcrete"], parapet_seg, 0.26, thickness_skirt=0.98, lateral_offset=-(half_w + 0.16))
                        add_ribbon(accs["RoadCurbConcrete"], coping_seg, 0.30, thickness_skirt=0.10, lateral_offset=half_w + 0.16)
                        add_ribbon(accs["RoadCurbConcrete"], coping_seg, 0.30, thickness_skirt=0.10, lateral_offset=-(half_w + 0.16))
                        # Support piers + structural handrail stanchions every ~18m
                        for p in seg[1::3]:
                            pier_h = max(1.5, p[1] - (water_surface_y - 2.6))
                            accs["BridgeConcrete"].add_box(p[0], p[1] - pier_h * 0.5 - 0.35, p[2], 1.7, pier_h, 1.7)
                    else:
                        is_major_hwy = hw in ("trunk", "trunk_link", "primary", "primary_link")
                        is_collector = hw in ("secondary", "secondary_link", "tertiary")
                        add_ribbon(accs[mat_name], seg, half_w, thickness_skirt=0.18)

                        # 3D Stepped Concrete Curbs on ALL paved urban roads (arterial, collector & residential)
                        if mat_name in ("AsphaltArterial", "AsphaltResidential"):
                            curb_seg = [(p[0], p[1] + 0.15, p[2]) for p in seg]
                            curb_half = 0.14 if (is_major_hwy or is_collector) else 0.10
                            add_ribbon(accs["RoadCurbConcrete"], curb_seg, curb_half, thickness_skirt=0.22, lateral_offset=half_w + curb_half)
                            add_ribbon(accs["RoadCurbConcrete"], curb_seg, curb_half, thickness_skirt=0.22, lateral_offset=-(half_w + curb_half))

                        if entry["has_sidewalk"]:
                            sw_seg = [(p[0], p[1] + 0.13, p[2]) for p in seg]
                            curb_w = 0.28
                            add_ribbon(accs["SidewalkConcrete"], sw_seg, 0.92, thickness_skirt=0.24, lateral_offset=half_w + curb_w + 0.92)
                            add_ribbon(accs["SidewalkConcrete"], sw_seg, 0.92, thickness_skirt=0.24, lateral_offset=-(half_w + curb_w + 0.92))

                            # Shoulder crisp white edge stripes
                            edge_seg = [(p[0], p[1] + 0.025, p[2]) for p in seg]
                            edge_off = max(0.8, half_w - 0.28)
                            add_ribbon(accs["RoadMarkingWhite"], edge_seg, 0.08, thickness_skirt=0.0, lateral_offset=edge_off)
                            add_ribbon(accs["RoadMarkingWhite"], edge_seg, 0.08, thickness_skirt=0.0, lateral_offset=-edge_off)

                            # Wide Trunk/Primary Highways: 3D Raised Center Median Island + Planter Crown + Double Yellow
                            if is_major_hwy and half_w >= 4.4:
                                med_curb_seg = [(p[0], p[1] + 0.22, p[2]) for p in seg]
                                med_crown_seg = [(p[0], p[1] + 0.27, p[2]) for p in seg]
                                add_ribbon(accs["RoadCurbConcrete"], med_curb_seg, 0.38, thickness_skirt=0.26)
                                add_ribbon(accs["RoadMedianPlanter"], med_crown_seg, 0.22, thickness_skirt=0.06)
                                add_ribbon(accs["RoadMarkingYellow"], edge_seg, 0.08, thickness_skirt=0.0, lateral_offset=0.52)
                                add_ribbon(accs["RoadMarkingYellow"], edge_seg, 0.08, thickness_skirt=0.0, lateral_offset=-0.52)
                                # Dashed lane dividers in each carriageway
                                lane_off = (half_w + 0.52) * 0.5
                                for di in range(0, len(seg) - 1, 2):
                                    dash = [edge_seg[di], edge_seg[di + 1]]
                                    add_ribbon(accs["RoadMarkingWhite"], dash, 0.09, thickness_skirt=0.0, lateral_offset=lane_off)
                                    add_ribbon(accs["RoadMarkingWhite"], dash, 0.09, thickness_skirt=0.0, lateral_offset=-lane_off)
                            else:
                                # Collector / Secondary: Yellow centerline + dashed lane ticks
                                add_ribbon(accs["RoadMarkingYellow"], edge_seg, 0.09, thickness_skirt=0.0)

                            # 3D Zebra Pedestrian Crosswalk bars near start of long arterial segments
                            if len(seg) >= 3 and half_w >= 3.2:
                                p0, p1 = seg[1], seg[2]
                                ddx, ddz = p1[0] - p0[0], p1[2] - p0[2]
                                dlen = math.hypot(ddx, ddz)
                                if dlen > 1.0:
                                    yaw = -math.atan2(ddz, ddx)
                                    rn_x, rn_z = -ddz / dlen, ddx / dlen
                                    n_bars = max(3, int((half_w * 1.7) // 0.9))
                                    for bi in range(n_bars):
                                        lat = -half_w * 0.72 + (bi / max(1, n_bars - 1)) * (half_w * 1.44)
                                        if is_major_hwy and half_w >= 4.4 and abs(lat) < 0.6:
                                            continue
                                        accs["RoadMarkingWhite"].add_box(
                                            p0[0] + rn_x * lat,
                                            p0[1] + 0.025,
                                            p0[2] + rn_z * lat,
                                            2.1,
                                            0.03,
                                            0.42,
                                            yaw=yaw,
                                        )

            # Railways in this chunk: 3D ballast embankment + twin raised Myanmar metre-gauge steel rails
            for rpts in rail_entries:
                seg_pts = []
                for k in range(len(rpts) - 1):
                    p0, p1 = rpts[k], rpts[k + 1]
                    mx, mz = (p0[0] + p1[0]) * 0.5, (p0[2] + p1[2]) * 0.5
                    if (x0 <= mx < x1) and (z0 <= mz < z1):
                        if not seg_pts:
                            seg_pts.append(p0)
                        seg_pts.append(p1)
                    elif len(seg_pts) >= 2:
                        add_ribbon(accs["LateriteTrack"], seg_pts, 1.65, thickness_skirt=0.28)
                        rail_top = [(rp[0], rp[1] + 0.14, rp[2]) for rp in seg_pts]
                        add_ribbon(accs["RailSteelTimber"], rail_top, 0.09, thickness_skirt=0.14, lateral_offset=0.52)
                        add_ribbon(accs["RailSteelTimber"], rail_top, 0.09, thickness_skirt=0.14, lateral_offset=-0.52)
                        seg_pts = []
                if len(seg_pts) >= 2:
                    add_ribbon(accs["LateriteTrack"], seg_pts, 1.65, thickness_skirt=0.28)
                    rail_top = [(rp[0], rp[1] + 0.14, rp[2]) for rp in seg_pts]
                    add_ribbon(accs["RailSteelTimber"], rail_top, 0.09, thickness_skirt=0.14, lateral_offset=0.52)
                    add_ribbon(accs["RailSteelTimber"], rail_top, 0.09, thickness_skirt=0.14, lateral_offset=-0.52)

            r_glb_rel: str | None = None
            r_stats = {"vertices": 0, "triangles": 0, "primitives": 0, "bytes": 0}
            if any(not a.empty for a in accs.values()):
                r_glb_rel = f"chunks/roads_{ckey}.glb"
                r_stats = write_glb(
                    out_root / r_glb_rel,
                    ROAD_MATERIALS,
                    list(accs.values()),
                    scene_name=f"BagoRoads_{ckey}",
                )
                total_road_tris += r_stats["triangles"]

            chunk_index[ckey] = {
                "cx": cx,
                "cz": cz,
                "bounds": [x0, z0, x1, z1],
                "center": [(x0 + x1) * 0.5, (z0 + z1) * 0.5],
                "terrainGlb": t_glb_rel,
                "roadsGlb": r_glb_rel,
                "terrainTriangles": t_stats["triangles"],
                "roadTriangles": r_stats["triangles"],
                "roadFeatureCount": chunk_road_count,
                "hasWater": bool(not water_acc.empty),
            }

    phase3_report = {
        "section_id": args.section,
        "version": args.version,
        "heightfield": hf_meta,
        "totalChunks": len(chunk_index),
        "totalTerrainTriangles": total_terrain_tris,
        "totalRoadTriangles": total_road_tris,
        "chunks": chunk_index,
    }
    (out_root / "phase3_terrain_roads.json").write_text(json.dumps(phase3_report, indent=2), encoding="utf-8")
    print(
        f"[DONE] Phase 3 generated {len(chunk_index)} chunks: "
        f"terrain={total_terrain_tris:,} tris, roads/bridges={total_road_tris:,} tris | "
        f"Min road clearance above terrain = {min_clearance_m:.3f}m",
        flush=True,
    )
    if min_clearance_m < 0.02:
        raise RuntimeError(f"Road-terrain clearance audit FAILED: {min_clearance_m:.4f}m < 0.02m")
    return 0


if __name__ == "__main__":
    sys.exit(main())
