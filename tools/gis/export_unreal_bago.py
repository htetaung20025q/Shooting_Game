#!/usr/bin/env python3
"""
Phase 6 — Eastern Bago (`bago_east`) Unreal Engine 5 GIS Export Pipeline.
Preserves ALL existing GIS source datasets (`data/gis/bago_east/`) and browser map scripts
100% untouched while exporting UE5-native assets into `unreal/VanguardUE5/ImportStaging/EasternBago/`:

Outputs:
  1. `BagoEast_Landscape_16bit.png` — 1009x1009 16-bit grayscale UE5 Landscape heightmap
     derived from Copernicus DEM GLO-30 + carved waterways (`heightfield.f32`) with exact
     UE5 Location & Scale parameters (< 1cm vertical precision).
  2. `BagoEast_Roads_UE5.glb` — All 316 verified OSM Eastern Bago roads & 8 bridges.
  3. `BagoEast_Railways_UE5.glb` — All 5 verified OSM Eastern Bago railway tracks.
  4. `BagoEast_Water_UE5.glb` — All 18 verified OSM waterways (Bago River, Mazin Creek,
     15 polygonal lakes & Bago Historic Moat segments) at local basin elevations.
  5. `Buildings/BagoEast_Buildings_Cell_<cx>_<cy>.glb` — All 6,763 verified OSM building
     footprints partitioned into 512m World Partition cells for PC Nanite & Android HLODs.
  6. `BagoEast_Landmarks_UE5.glb` — All 7 verified Eastern Bago hero landmarks.
  7. `BagoEast_CollisionBoxes_UE5.json` — Simplified building collision volumes in UE5 Z-Up cm.
  8. `BagoEast_UE5_Manifest.json` — Coordinate origin (`EPSG:32646`), Landscape transform,
     World Partition cell metadata, and mandatory ODbL 1.0 / Copernicus DEM / MIMU attributions.
"""

from __future__ import annotations

import json
import math
import struct
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image
from scipy.ndimage import zoom

REPO_ROOT = Path(__file__).resolve().parents[2]
GIS_DIR = REPO_ROOT / "data" / "gis" / "bago_east"
HF_MANIFEST_PATH = REPO_ROOT / "frontend" / "public" / "assets" / "maps" / "bago_east" / "v1" / "manifest.json"
HF_BIN_PATH = REPO_ROOT / "frontend" / "public" / "assets" / "maps" / "bago_east" / "v1" / "terrain" / "heightfield.f32"
OUT_DIR = REPO_ROOT / "unreal" / "VanguardUE5" / "ImportStaging" / "EasternBago"

ORIGIN_E = 870852.0
ORIGIN_N = 1920011.0


class HeightfieldSampler:
    def __init__(self, mf: dict[str, Any], f32_path: Path) -> None:
        hf = mf["heightfield"]
        self.cols: int = int(hf["cols"])
        self.rows: int = int(hf["rows"])
        self.cell_m: float = float(hf["cellSizeM"])
        self.min_x: float = float(hf["minX"])
        self.max_x: float = float(hf["maxX"])
        self.min_z: float = float(hf["minZ"])
        self.max_z: float = float(hf["maxZ"])
        self.min_y: float = float(hf["minY"])
        self.max_y: float = float(hf["maxY"])
        self.water_y: float = float(hf["waterSurfaceY"])
        raw = np.fromfile(f32_path, dtype=np.float32)
        self.grid = raw.reshape((self.rows, self.cols))

    def sample(self, x: float, z: float) -> float:
        gx = (x - self.min_x) / self.cell_m
        gz = (z - self.min_z) / self.cell_m
        ix = max(0, min(self.cols - 2, int(math.floor(gx))))
        iz = max(0, min(self.rows - 2, int(math.floor(gz))))
        fx = max(0.0, min(1.0, gx - ix))
        fz = max(0.0, min(1.0, gz - iz))
        h00 = float(self.grid[iz, ix])
        h10 = float(self.grid[iz, ix + 1])
        h01 = float(self.grid[iz + 1, ix])
        h11 = float(self.grid[iz + 1, ix + 1])
        return (h00 * (1 - fx) + h10 * fx) * (1 - fz) + (h01 * (1 - fx) + h11 * fx) * fz


def utm_to_local(e: float, n: float) -> tuple[float, float]:
    return (e - ORIGIN_E, -(n - ORIGIN_N))


def write_simple_glb(
    out_path: Path,
    buckets: dict[str, tuple[list[float], list[float], list[float], tuple[float, float, float, float], float, float]],
) -> dict[str, int]:
    """Writes a valid binary glTF 2.0 (.glb) in standard RH Y-Up meters (auto-converted to LH Z-Up cm by UE5 Interchange)."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    bin_chunks: list[bytes] = []
    bin_len = 0
    buffer_views: list[dict[str, Any]] = []
    accessors: list[dict[str, Any]] = []
    materials: list[dict[str, Any]] = []
    primitives: list[dict[str, Any]] = []
    total_tris = 0

    def push_vec3(vals: list[float]) -> int:
        nonlocal bin_len
        arr = np.asarray(vals, dtype=np.float32)
        raw = arr.tobytes()
        offset = bin_len
        bin_chunks.append(raw)
        bin_len += len(raw)
        bv_idx = len(buffer_views)
        buffer_views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(raw), "target": 34962})
        pts = arr.reshape((-1, 3))
        acc_idx = len(accessors)
        accessors.append({
            "bufferView": bv_idx,
            "componentType": 5126,
            "count": int(pts.shape[0]),
            "type": "VEC3",
            "min": [float(v) for v in pts.min(axis=0)],
            "max": [float(v) for v in pts.max(axis=0)],
        })
        return acc_idx

    for mat_name, (pos, norm, col, rgba, metallic, rough) in buckets.items():
        if not pos:
            continue
        mat_idx = len(materials)
        materials.append({
            "name": mat_name,
            "pbrMetallicRoughness": {
                "baseColorFactor": list(rgba),
                "metallicFactor": metallic,
                "roughnessFactor": rough,
            },
            "doubleSided": mat_name.startswith("M_BagoWater"),
        })
        pos_acc = push_vec3(pos)
        norm_acc = push_vec3(norm)
        attrs: dict[str, int] = {"POSITION": pos_acc, "NORMAL": norm_acc}
        if col:
            attrs["COLOR_0"] = push_vec3(col)
        primitives.append({"attributes": attrs, "material": mat_idx})
        total_tris += len(pos) // 9

    pad_bin = (4 - (bin_len % 4)) % 4
    if pad_bin:
        bin_chunks.append(b"\x00" * pad_bin)
        bin_len += pad_bin
    bin_bytes = b"".join(bin_chunks)

    gltf_doc = {
        "asset": {"version": "2.0", "generator": "Vanguard-Phase6-UE5-Bago-Exporter"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"name": out_path.stem, "mesh": 0}],
        "meshes": [{"name": out_path.stem, "primitives": primitives}],
        "materials": materials,
        "bufferViews": buffer_views,
        "accessors": accessors,
        "buffers": [{"byteLength": bin_len}],
    }
    json_bytes = json.dumps(gltf_doc, separators=(",", ":")).encode("utf-8")
    pad_json = (4 - (len(json_bytes) % 4)) % 4
    if pad_json:
        json_bytes += b" " * pad_json

    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
    header = struct.pack("<III", 0x46546C67, 2, total_len)
    json_hdr = struct.pack("<II", len(json_bytes), 0x4E4F534A)
    bin_hdr = struct.pack("<II", len(bin_bytes), 0x004E4942)
    out_path.write_bytes(header + json_hdr + json_bytes + bin_hdr + bin_bytes)
    return {"triangles": total_tris, "bytes": total_len}


def push_quad(pos: list[float], norm: list[float], col: list[float], p0: tuple[float, float, float], p1: tuple[float, float, float], p2: tuple[float, float, float], p3: tuple[float, float, float], n: tuple[float, float, float], rgb: tuple[float, float, float] | None = None) -> None:
    for tri in ((p0, p1, p2), (p0, p2, p3)):
        for p in tri:
            pos.extend(p)
            norm.extend(n)
            if rgb is not None:
                col.extend(rgb)


def export_landscape_16bit(hf: HeightfieldSampler) -> dict[str, Any]:
    target_res = 1009  # Exact UE5 Landscape 16x16 components * 63 quads + 1
    zoom_y = target_res / hf.rows
    zoom_x = target_res / hf.cols
    resampled = zoom(hf.grid, (zoom_y, zoom_x), order=3)
    resampled = resampled[:target_res, :target_res]

    elev_span = max(0.01, hf.max_y - hf.min_y)
    norm01 = np.clip((resampled - hf.min_y) / elev_span, 0.0, 1.0)
    u16 = np.round(norm01 * 65535.0).astype(np.uint16)

    out_png = OUT_DIR / "BagoEast_Landscape_16bit.png"
    Image.fromarray(u16).save(out_png)

    span_x_m = hf.max_x - hf.min_x
    span_z_m = hf.max_z - hf.min_z
    # UE5 Landscape ZScale=100 spans 512 meters (51200 cm) across 16-bit [0..65535]
    ue_scale_x = (span_x_m / (target_res - 1)) * 100.0
    ue_scale_y = (span_z_m / (target_res - 1)) * 100.0
    ue_scale_z = (elev_span / 512.0) * 100.0
    center_elev_cm = ((hf.min_y + hf.max_y) * 0.5) * 100.0

    return {
        "heightmap_png": out_png.name,
        "resolution": [target_res, target_res],
        "bit_depth": 16,
        "ue5_landscape_location_cm": [hf.min_x * 100.0, hf.min_z * 100.0, round(center_elev_cm, 2)],
        "ue5_landscape_scale": [round(ue_scale_x, 4), round(ue_scale_y, 4), round(ue_scale_z, 4)],
        "dem_min_y_m": hf.min_y,
        "dem_max_y_m": hf.max_y,
        "water_surface_y_m": hf.water_y,
    }


def export_ribbon_layer(
    features: list[dict[str, Any]],
    hf: HeightfieldSampler,
    out_path: Path,
    mat_resolver: Any,
    y_lift_m: float,
    default_width_m: float,
) -> dict[str, int]:
    buckets: dict[str, tuple[list[float], list[float], list[float], tuple[float, float, float, float], float, float]] = {}

    for feat in features:
        props = feat["properties"]
        geom = feat["geometry"]
        lines = [geom["coordinates"]] if geom["type"] == "LineString" else (geom["coordinates"] if geom["type"] == "MultiLineString" else [])
        half_w = float(props.get("width_m") or default_width_m) * 0.5
        mat_name, rgba, met, rough = mat_resolver(props)
        if mat_name not in buckets:
            buckets[mat_name] = ([], [], [], rgba, met, rough)
        pos, norm, col, _, _, _ = buckets[mat_name]

        for line in lines:
            pts = [utm_to_local(c[0], c[1]) for c in line]
            for i in range(len(pts) - 1):
                x0, z0 = pts[i]
                x1, z1 = pts[i + 1]
                dx, dz = x1 - x0, z1 - z0
                seg = math.hypot(dx, dz)
                if seg < 0.15:
                    continue
                px, pz = -dz / seg * half_w, dx / seg * half_w
                y0 = hf.sample(x0, z0) + y_lift_m
                y1 = hf.sample(x1, z1) + y_lift_m
                if props.get("is_bridge"):
                    y0 = max(y0, hf.water_y + 3.2)
                    y1 = max(y1, hf.water_y + 3.2)
                push_quad(
                    pos, norm, col,
                    (x0 - px, y0, z0 - pz),
                    (x0 + px, y0, z0 + pz),
                    (x1 + px, y1, z1 + pz),
                    (x1 - px, y1, z1 - pz),
                    (0.0, 1.0, 0.0),
                )
    return write_simple_glb(out_path, buckets)


def export_water(features: list[dict[str, Any]], hf: HeightfieldSampler) -> dict[str, int]:
    buckets: dict[str, tuple[list[float], list[float], list[float], tuple[float, float, float, float], float, float]] = {
        "M_BagoWater": ([], [], [], (0.12, 0.52, 0.58, 0.92), 0.1, 0.12)
    }
    pos, norm, col, _, _, _ = buckets["M_BagoWater"]

    for feat in features:
        props = feat["properties"]
        geom = feat["geometry"]
        if geom["type"] == "Polygon":
            ring = [utm_to_local(c[0], c[1]) for c in geom["coordinates"][0][:-1]]
            if len(ring) < 3:
                continue
            rim_ys = [hf.sample(x, z) for x, z in ring]
            min_rim = min(rim_ys)
            avg_rim = sum(rim_ys) / len(rim_ys)
            wy = (min_rim + 0.35) if min_rim > hf.water_y + 0.8 else max(hf.water_y + 0.22, min(avg_rim - 0.55, hf.water_y + 1.15))
            cx = sum(x for x, _ in ring) / len(ring)
            cz = sum(z for _, z in ring) / len(ring)
            for i in range(len(ring)):
                x0, z0 = ring[i]
                x1, z1 = ring[(i + 1) % len(ring)]
                for p in ((cx, wy, cz), (x1, wy, z1), (x0, wy, z0)):
                    pos.extend(p)
                    norm.extend((0.0, 1.0, 0.0))
        elif geom["type"] in ("LineString", "MultiLineString"):
            lines = [geom["coordinates"]] if geom["type"] == "LineString" else geom["coordinates"]
            half_w = float(props.get("width_m") or 18.0) * 0.5
            for line in lines:
                pts = [utm_to_local(c[0], c[1]) for c in line]
                for i in range(len(pts) - 1):
                    x0, z0 = pts[i]
                    x1, z1 = pts[i + 1]
                    dx, dz = x1 - x0, z1 - z0
                    seg = math.hypot(dx, dz)
                    if seg < 0.2:
                        continue
                    px, pz = -dz / seg * half_w, dx / seg * half_w
                    wy = hf.water_y + 0.08
                    push_quad(
                        pos, norm, col,
                        (x0 - px, wy, z0 - pz),
                        (x0 + px, wy, z0 + pz),
                        (x1 + px, wy, z1 + pz),
                        (x1 - px, wy, z1 - pz),
                        (0.0, 1.0, 0.0),
                    )
    return write_simple_glb(OUT_DIR / "BagoEast_Water_UE5.glb", buckets)


def export_buildings_cells(features: list[dict[str, Any]], hf: HeightfieldSampler) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    cell_size = 512.0
    cells: dict[tuple[int, int], list[dict[str, Any]]] = {}
    collision_boxes: list[dict[str, Any]] = []

    palette = [
        (0.92, 0.87, 0.76),  # Warm cream stucco
        (0.86, 0.78, 0.65),  # Ochre sand
        (0.76, 0.84, 0.78),  # Pastel Myanmar mint
        (0.88, 0.76, 0.71),  # Dusty coral plaster
        (0.79, 0.83, 0.88),  # Pale sky colonial stucco
    ]

    for feat in features:
        props = feat["properties"]
        lx = float(props["local_x"])
        lz = float(props["local_z"])
        cx = int(math.floor(lx / cell_size))
        cz = int(math.floor(lz / cell_size))
        cells.setdefault((cx, cz), []).append(feat)

    cell_manifest: list[dict[str, Any]] = []
    for (cx, cz), cell_feats in sorted(cells.items()):
        wall_pos: list[float] = []
        wall_norm: list[float] = []
        wall_col: list[float] = []
        roof_pos: list[float] = []
        roof_norm: list[float] = []
        roof_col: list[float] = []

        for feat in cell_feats:
            props = feat["properties"]
            geom = feat["geometry"]
            ring_raw = geom["coordinates"][0] if geom["type"] == "Polygon" else geom["coordinates"][0][0]
            ring = [utm_to_local(c[0], c[1]) for c in ring_raw[:-1]]
            if len(ring) < 3:
                continue

            xs = [p[0] for p in ring]
            zs = [p[1] for p in ring]
            min_x, max_x = min(xs), max(xs)
            min_z, max_z = min(zs), max(zs)
            mid_x, mid_z = (min_x + max_x) * 0.5, (min_z + max_z) * 0.5

            base_y = min(hf.sample(x, z) for x, z in ring) - 0.6
            height_m = max(3.2, float(props.get("height_m") or 6.0))
            top_y = max(hf.sample(mid_x, mid_z), base_y + 0.6) + height_m
            rgb = palette[int(props.get("osm_id") or 0) % len(palette)]
            roof_rgb = (0.52, 0.27, 0.21) if props.get("category") == "shophouse_urban" else (0.48, 0.52, 0.54)

            # Extrude real OSM polygon footprint walls
            for i in range(len(ring)):
                x0, z0 = ring[i]
                x1, z1 = ring[(i + 1) % len(ring)]
                dx, dz = x1 - x0, z1 - z0
                seg = math.hypot(dx, dz)
                if seg < 0.1:
                    continue
                nx, nz = dz / seg, -dx / seg
                push_quad(
                    wall_pos, wall_norm, wall_col,
                    (x0, base_y, z0),
                    (x1, base_y, z1),
                    (x1, top_y, z1),
                    (x0, top_y, z0),
                    (nx, 0.0, nz),
                    rgb,
                )

            # Fan roof cap
            for i in range(len(ring)):
                x0, z0 = ring[i]
                x1, z1 = ring[(i + 1) % len(ring)]
                for p in ((mid_x, top_y, mid_z), (x1, top_y, z1), (x0, top_y, z0)):
                    roof_pos.extend(p)
                    roof_norm.extend((0.0, 1.0, 0.0))
                    roof_col.extend(roof_rgb)

            # Simplified UE5 Z-Up cm collision AABB for physics / navmesh
            collision_boxes.append({
                "osm_id": int(props.get("osm_id") or 0),
                "category": props.get("category") or "residential_house",
                "center_cm": [round(mid_x * 100.0, 1), round(mid_z * 100.0, 1), round(((base_y + top_y) * 0.5) * 100.0, 1)],
                "half_extents_cm": [round((max_x - min_x) * 50.0, 1), round((max_z - min_z) * 50.0, 1), round(((top_y - base_y) * 0.5) * 100.0, 1)],
            })

        rel_file = f"Buildings/BagoEast_Buildings_Cell_{cx}_{cz}.glb"
        stats = write_simple_glb(
            OUT_DIR / rel_file,
            {
                "M_Vanguard_MyanmarStucco": (wall_pos, wall_norm, wall_col, (1.0, 1.0, 1.0, 1.0), 0.06, 0.84),
                "M_Vanguard_MyanmarRoof": (roof_pos, roof_norm, roof_col, (1.0, 1.0, 1.0, 1.0), 0.26, 0.62),
            },
        )
        cell_manifest.append({
            "cell": [cx, cz],
            "glb": rel_file,
            "building_count": len(cell_feats),
            "triangles": stats["triangles"],
            "bytes": stats["bytes"],
            "nanite_eligible": True,
        })

    return cell_manifest, collision_boxes


def export_landmarks(features: list[dict[str, Any]], hf: HeightfieldSampler) -> tuple[dict[str, int], list[dict[str, Any]]]:
    pos: list[float] = []
    norm: list[float] = []
    col: list[float] = []
    landmark_records: list[dict[str, Any]] = []

    for feat in features:
        p = feat["properties"]
        lx = float(p["local_x"])
        lz = float(p["local_z"])
        gy = hf.sample(lx, lz)
        h = float(p["verified_height_m"])
        r = max(4.0, float(p["radius_m"]) * 0.45)
        is_gold = p["category"] in ("pagoda_landmark", "palace_landmark")
        rgb = (0.95, 0.78, 0.24) if is_gold else (0.78, 0.74, 0.68)

        # Tiered stupa/monument massing silhouette at verified geographic coordinates & height
        sides = 12 if is_gold else 4
        tiers = [(r, gy - 0.5, gy + h * 0.35), (r * 0.62, gy + h * 0.35, gy + h * 0.72), (r * 0.22, gy + h * 0.72, gy + h)]
        for rad, y0, y1 in tiers:
            for s in range(sides):
                a0 = (s / sides) * math.tau
                a1 = ((s + 1) / sides) * math.tau
                x0, z0 = lx + math.cos(a0) * rad, lz + math.sin(a0) * rad
                x1, z1 = lx + math.cos(a1) * rad, lz + math.sin(a1) * rad
                nx, nz = math.cos((a0 + a1) * 0.5), math.sin((a0 + a1) * 0.5)
                push_quad(pos, norm, col, (x0, y0, z0), (x1, y0, z1), (x1, y1, z1), (x0, y1, z0), (nx, 0.0, nz), rgb)

        landmark_records.append({
            "id": p["id"],
            "name": p["name"],
            "name_my": p["name_my"],
            "category": p["category"],
            "verified_height_m": h,
            "coord_source": p["coord_source"],
            "ue5_location_cm": [round(lx * 100.0, 1), round(lz * 100.0, 1), round(gy * 100.0, 1)],
        })

    stats = write_simple_glb(
        OUT_DIR / "BagoEast_Landmarks_UE5.glb",
        {"M_Vanguard_LandmarkHero": (pos, norm, col, (1.0, 1.0, 1.0, 1.0), 0.35, 0.38)},
    )
    return stats, landmark_records


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    hf_manifest = json.loads(HF_MANIFEST_PATH.read_text(encoding="utf-8"))
    hf = HeightfieldSampler(hf_manifest, HF_BIN_PATH)

    landscape_info = export_landscape_16bit(hf)

    roads_geo = json.loads((GIS_DIR / "roads_utm46n.geojson").read_text(encoding="utf-8"))
    roads_stats = export_ribbon_layer(
        roads_geo["features"],
        hf,
        OUT_DIR / "BagoEast_Roads_UE5.glb",
        lambda p: (
            ("M_Vanguard_BridgeConcrete", (0.70, 0.68, 0.64, 1.0), 0.05, 0.80)
            if p.get("is_bridge")
            else ("M_Vanguard_AsphaltArterial", (0.28, 0.29, 0.31, 1.0), 0.04, 0.84)
            if p.get("highway") in ("trunk", "primary", "secondary", "tertiary")
            else ("M_Vanguard_AsphaltResidential", (0.42, 0.43, 0.45, 1.0), 0.03, 0.88)
        ),
        y_lift_m=0.14,
        default_width_m=6.0,
    )

    rail_geo = json.loads((GIS_DIR / "railways_utm46n.geojson").read_text(encoding="utf-8"))
    rail_stats = export_ribbon_layer(
        rail_geo["features"],
        hf,
        OUT_DIR / "BagoEast_Railways_UE5.glb",
        lambda _p: ("M_Vanguard_RailwayBallast", (0.36, 0.32, 0.29, 1.0), 0.28, 0.86),
        y_lift_m=0.18,
        default_width_m=3.6,
    )

    water_geo = json.loads((GIS_DIR / "waterways_utm46n.geojson").read_text(encoding="utf-8"))
    water_stats = export_water(water_geo["features"], hf)

    bldg_geo = json.loads((GIS_DIR / "buildings_utm46n.geojson").read_text(encoding="utf-8"))
    bldg_cells, collision_boxes = export_buildings_cells(bldg_geo["features"], hf)

    lm_geo = json.loads((GIS_DIR / "landmarks_utm46n.geojson").read_text(encoding="utf-8"))
    lm_stats, lm_records = export_landmarks(lm_geo["features"], hf)

    (OUT_DIR / "BagoEast_CollisionBoxes_UE5.json").write_text(
        json.dumps({"coordinate_system": "UE5_LH_ZUP_CM", "count": len(collision_boxes), "boxes": collision_boxes}),
        encoding="utf-8",
    )

    ue5_manifest = {
        "map_id": "bago_east",
        "map_version": "1.0.0",
        "crs_projected": "EPSG:32646",
        "origin_utm46n": {"easting": ORIGIN_E, "northing": ORIGIN_N},
        "ue5_coordinate_convention": "Left-Handed Z-Up Centimeters (+X=East, +Y=South, +Z=Up, 100 uu = 1 m)",
        "landscape": landscape_info,
        "layers": {
            "roads": {"glb": "BagoEast_Roads_UE5.glb", "feature_count": len(roads_geo["features"]), **roads_stats},
            "railways": {"glb": "BagoEast_Railways_UE5.glb", "feature_count": len(rail_geo["features"]), **rail_stats},
            "water": {"glb": "BagoEast_Water_UE5.glb", "feature_count": len(water_geo["features"]), **water_stats},
            "landmarks": {"glb": "BagoEast_Landmarks_UE5.glb", "feature_count": len(lm_records), **lm_stats},
            "buildings_world_partition_cells": bldg_cells,
            "collision_bundle": {"json": "BagoEast_CollisionBoxes_UE5.json", "box_count": len(collision_boxes)},
        },
        "verified_landmarks": lm_records,
        "attributions": [
            "© OpenStreetMap contributors (ODbL 1.0)",
            "Copernicus DEM GLO-30 © DLR e.V. & Airbus Defence and Space (ESA / EU)",
            "Geographic reference: Myanmar Information Management Unit (MIMU)",
        ],
    }
    (OUT_DIR / "BagoEast_UE5_Manifest.json").write_text(json.dumps(ue5_manifest, indent=2), encoding="utf-8")

    print(json.dumps({
        "landscape_png": landscape_info["heightmap_png"],
        "landscape_scale": landscape_info["ue5_landscape_scale"],
        "roads_tris": roads_stats["triangles"],
        "railways_tris": rail_stats["triangles"],
        "water_tris": water_stats["triangles"],
        "building_cells": len(bldg_cells),
        "buildings_total": sum(c["building_count"] for c in bldg_cells),
        "collision_boxes": len(collision_boxes),
        "landmarks": len(lm_records),
    }, indent=2))


if __name__ == "__main__":
    main()
