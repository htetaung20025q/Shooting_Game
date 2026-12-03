#!/usr/bin/env python3
"""
Phase 4: Offline Building (LOD0 / LOD1 / LOD2), Dedicated Eastern Bago Landmarks,
Per-Chunk Collision Bundles, Versioned Map Manifest & Compact Colyseus Server Bundle Builder.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import pathlib
import sys
from typing import Any

import geopandas as gpd
import numpy as np
from shapely.affinity import scale as shp_scale
from shapely.affinity import translate as shp_translate
from shapely.geometry import LineString, MultiPolygon, Point, Polygon
from shapely.ops import unary_union

from glb_builder import MaterialSpec, MeshAccumulator, write_glb


# Myanmar Eastern Bago architectural material palette — 5 distinct real Myanmar building facade styles + roof & gold trim
FACADE_MATERIAL_NAMES = (
    "BagoWallStucco",
    "BagoFacadeShophouse",
    "BagoFacadeTimberHouse",
    "BagoFacadeModernRC",
    "BagoFacadeCivicMonastery",
    "BagoFacadeWarehouse",
)

BUILDING_MATERIALS = [
    MaterialSpec("BagoWallStucco", (1.0, 1.0, 1.0, 1.0), metallic=0.03, roughness=0.86),
    MaterialSpec("BagoFacadeShophouse", (1.0, 1.0, 1.0, 1.0), metallic=0.08, roughness=0.80),
    MaterialSpec("BagoFacadeTimberHouse", (1.0, 1.0, 1.0, 1.0), metallic=0.04, roughness=0.88),
    MaterialSpec("BagoFacadeModernRC", (1.0, 1.0, 1.0, 1.0), metallic=0.08, roughness=0.76),
    MaterialSpec("BagoFacadeCivicMonastery", (1.0, 1.0, 1.0, 1.0), metallic=0.08, roughness=0.78),
    MaterialSpec("BagoFacadeWarehouse", (1.0, 1.0, 1.0, 1.0), metallic=0.34, roughness=0.68),
    MaterialSpec("BagoRoofMaterial", (1.0, 1.0, 1.0, 1.0), metallic=0.14, roughness=0.74),
    MaterialSpec("BagoWindowDark", (0.14, 0.19, 0.23, 1.0), metallic=0.35, roughness=0.28),
    MaterialSpec("BagoGoldTrim", (0.91, 0.72, 0.20, 1.0), metallic=0.72, roughness=0.30),
]


def select_facade_material(category: str, levels: int, fvar: int, osm_id: int) -> str:
    """Deterministically routes each Eastern Bago building to authentic real-world Myanmar styles.
    Strictly keeps residential houses as real Myanmar homes (Timber / Modern RC / Stucco) — NEVER shops!
    """
    if category in ("shophouse_urban", "commercial_market"):
        return "BagoFacadeShophouse"
    if category in ("civic_institutional", "pagoda_religious", "palace_historic"):
        return "BagoFacadeCivicMonastery"
    if category == "industrial_warehouse":
        return "BagoFacadeWarehouse"
    # 100% authentic residential Myanmar homes (no repeated shopfront shutters on residential houses!)
    h = (osm_id * 2654435761 + fvar * 37) & 0xFFFFFFFF
    bucket = h % 10
    if levels <= 1:
        return "BagoFacadeTimberHouse" if bucket < 6 else ("BagoWallStucco" if bucket < 8 else "BagoFacadeModernRC")
    if bucket < 3:
        return "BagoFacadeTimberHouse"
    if bucket < 6:
        return "BagoWallStucco"
    return "BagoFacadeModernRC"

LANDMARK_MATERIALS = [
    MaterialSpec("ShweGoldLeaf", (0.95, 0.76, 0.18, 1.0), metallic=0.82, roughness=0.24),
    MaterialSpec("RoyalCrimsonTeak", (0.56, 0.14, 0.11, 1.0), metallic=0.06, roughness=0.72),
    MaterialSpec("MyanmarBrickPlinth", (0.58, 0.30, 0.22, 1.0), metallic=0.03, roughness=0.88),
    MaterialSpec("ColonialCreamPlaster", (0.88, 0.83, 0.71, 1.0), metallic=0.03, roughness=0.84),
    MaterialSpec("CivicTerracottaRoof", (0.64, 0.27, 0.18, 1.0), metallic=0.08, roughness=0.76),
    MaterialSpec("DarkWindowGlass", (0.12, 0.18, 0.24, 1.0), metallic=0.42, roughness=0.22),
    MaterialSpec("WhiteMarbleTerrace", (0.86, 0.85, 0.81, 1.0), metallic=0.04, roughness=0.70),
    MaterialSpec("ClockFaceDial", (0.94, 0.93, 0.87, 1.0), metallic=0.05, roughness=0.55),
]

WALL_PALETTES: dict[str, list[tuple[float, float, float]]] = {
    "residential_house": [
        (0.84, 0.79, 0.69),  # warm limewash cream
        (0.76, 0.66, 0.52),  # aged teak timber
        (0.80, 0.83, 0.76),  # pale tropical sage
        (0.85, 0.76, 0.63),  # ochre stucco
        (0.74, 0.76, 0.79),  # weathered concrete grey
        (0.82, 0.71, 0.62),  # dusty terracotta wash
    ],
    "shophouse_urban": [
        (0.88, 0.82, 0.66),  # Bago colonial yellow-ochre
        (0.78, 0.84, 0.82),  # Burmese mint-teal plaster
        (0.86, 0.78, 0.72),  # pale rose-sandstone
        (0.83, 0.81, 0.76),  # concrete commercial white
        (0.79, 0.74, 0.61),  # warm khaki plaster
        (0.75, 0.81, 0.86),  # pastel sky shophouse
    ],
    "commercial_market": [
        (0.84, 0.78, 0.68),
        (0.80, 0.76, 0.71),
        (0.86, 0.80, 0.66),
        (0.77, 0.78, 0.75),
        (0.83, 0.74, 0.65),
        (0.81, 0.82, 0.78),
    ],
    "civic_institutional": [
        (0.89, 0.85, 0.75),
        (0.86, 0.81, 0.68),
        (0.84, 0.83, 0.78),
        (0.88, 0.84, 0.73),
        (0.85, 0.79, 0.68),
        (0.87, 0.85, 0.77),
    ],
    "industrial_warehouse": [
        (0.65, 0.66, 0.67),
        (0.60, 0.62, 0.64),
        (0.68, 0.65, 0.60),
        (0.58, 0.61, 0.63),
        (0.66, 0.64, 0.59),
        (0.62, 0.64, 0.66),
    ],
    "pagoda_religious": [
        (0.90, 0.86, 0.74),
        (0.86, 0.72, 0.34),
        (0.82, 0.68, 0.44),
        (0.91, 0.88, 0.78),
        (0.84, 0.52, 0.32),
        (0.88, 0.82, 0.66),
    ],
    "palace_historic": [
        (0.68, 0.24, 0.16),
        (0.85, 0.66, 0.22),
        (0.68, 0.24, 0.16),
        (0.85, 0.66, 0.22),
        (0.68, 0.24, 0.16),
        (0.85, 0.66, 0.22),
    ],
}

ROOF_PALETTES: dict[str, list[tuple[float, float, float]]] = {
    "residential_house": [
        (0.52, 0.26, 0.20),  # corrugated rust-red zinc
        (0.32, 0.40, 0.35),  # painted green zinc
        (0.45, 0.47, 0.49),  # galvanized steel
        (0.58, 0.31, 0.22),  # clay terracotta
        (0.28, 0.36, 0.44),  # painted blue-slate zinc
        (0.46, 0.34, 0.26),  # dark brown zinc
    ],
    "shophouse_urban": [
        (0.46, 0.46, 0.45),
        (0.54, 0.29, 0.22),
        (0.34, 0.41, 0.38),
        (0.49, 0.48, 0.44),
        (0.56, 0.33, 0.25),
        (0.42, 0.44, 0.46),
    ],
    "commercial_market": [
        (0.54, 0.30, 0.22),
        (0.42, 0.45, 0.48),
        (0.35, 0.43, 0.38),
        (0.52, 0.34, 0.25),
        (0.46, 0.47, 0.47),
        (0.56, 0.31, 0.23),
    ],
    "civic_institutional": [
        (0.62, 0.25, 0.17),
        (0.58, 0.24, 0.18),
        (0.30, 0.40, 0.34),
        (0.60, 0.26, 0.18),
        (0.55, 0.24, 0.18),
        (0.62, 0.28, 0.19),
    ],
    "industrial_warehouse": [
        (0.48, 0.50, 0.52),
        (0.44, 0.46, 0.49),
        (0.36, 0.44, 0.48),
        (0.52, 0.40, 0.34),
        (0.46, 0.48, 0.50),
        (0.42, 0.44, 0.46),
    ],
    "pagoda_religious": [
        (0.88, 0.68, 0.18),  # golden roof
        (0.62, 0.18, 0.14),  # monastic crimson
        (0.86, 0.66, 0.20),
        (0.58, 0.20, 0.16),
        (0.88, 0.68, 0.18),
        (0.64, 0.22, 0.15),
    ],
    "palace_historic": [
        (0.90, 0.71, 0.19),
        (0.90, 0.71, 0.19),
        (0.90, 0.71, 0.19),
        (0.90, 0.71, 0.19),
        (0.90, 0.71, 0.19),
        (0.90, 0.71, 0.19),
    ],
}


def utm_to_local_geom(geom: Any, ox: float, oy: float) -> Any:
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


def ensure_ccw_ring(coords: list[tuple[float, float]]) -> list[tuple[float, float]]:
    """Ensure 2D ring in (x, z) is counter-clockwise when viewed from +Y (signed area in (x, -z) > 0)."""
    pts = list(coords[:-1]) if len(coords) > 1 and coords[0] == coords[-1] else list(coords)
    if len(pts) < 3:
        return pts
    # In XZ plane looking down from +Y: x right, z down; CCW from +Y means shoelace sum of (x_i * z_{i+1} - x_{i+1} * z_i) < 0
    area2 = 0.0
    n = len(pts)
    for i in range(n):
        x0, z0 = pts[i]
        x1, z1 = pts[(i + 1) % n]
        area2 += x0 * z1 - x1 * z0
    if area2 > 0:
        pts.reverse()
    return pts


def compute_obb(poly: Polygon) -> tuple[float, float, float, float, float]:
    """Returns (cx, cz, half_x, half_z, rot_y) from shapely minimum_rotated_rectangle."""
    mrr = poly.minimum_rotated_rectangle
    coords = list(mrr.exterior.coords)
    if len(coords) < 4:
        b = poly.bounds
        return ((b[0] + b[2]) * 0.5, (b[1] + b[3]) * 0.5, max(0.5, (b[2] - b[0]) * 0.5), max(0.5, (b[3] - b[1]) * 0.5), 0.0)
    p0, p1, p2 = coords[0], coords[1], coords[2]
    dx1, dz1 = p1[0] - p0[0], p1[1] - p0[1]
    dx2, dz2 = p2[0] - p1[0], p2[1] - p1[1]
    len1 = max(0.6, math.hypot(dx1, dz1))
    len2 = max(0.6, math.hypot(dx2, dz2))
    # Three.js rotateY(yaw) maps local +X=(1,0,0) -> (cos yaw, 0, -sin yaw)
    rot_y = -math.atan2(dz1, dx1)
    c = mrr.centroid
    return (float(c.x), float(c.y), len1 * 0.5, len2 * 0.5, float(rot_y))


def extrude_building_lod0(
    wall_acc: MeshAccumulator,
    roof_acc: MeshAccumulator,
    _win_acc: MeshAccumulator,
    gold_acc: MeshAccumulator,
    ring: list[tuple[float, float]],
    base_y: float,
    height_m: float,
    levels: int,
    roof_style: str,
    wall_col: tuple[float, float, float],
    roof_col: tuple[float, float, float],
    cx: float,
    cz: float,
    upper_wall_acc: MeshAccumulator | None = None,
) -> None:
    n = len(ring)
    if n < 3:
        return
    top_y = base_y + height_m
    plinth_col = (wall_col[0] * 0.78, wall_col[1] * 0.76, wall_col[2] * 0.72)
    trim_col = (min(1.0, wall_col[0] * 1.04), min(1.0, wall_col[1] * 1.03), min(1.0, wall_col[2] * 1.00))
    eave_col = (roof_col[0] * 0.86, roof_col[1] * 0.86, roof_col[2] * 0.86)
    steel_col = (0.36, 0.38, 0.41)

    # Exact metric world-space UVs so the 1024x1024 PBR Myanmar Home Facade texture
    # aligns 1 floor = 3.4m vertically and 2 shuttered window bays = 4.6m horizontally
    v_top = max(1.0, round(height_m / 3.4))
    plinth_h = min(0.58, height_m * 0.16)

    for i in range(n):
        x0, z0 = ring[i]
        x1, z1 = ring[(i + 1) % n]
        edge_len = math.hypot(x1 - x0, z1 - z0)
        if edge_len < 0.2:
            continue
        # Outward unit normal in XZ plane (ring is CCW when viewed from +Y)
        nx = -(z1 - z0) / edge_len
        nz = (x1 - x0) / edge_len
        u_span = max(0.5, round(edge_len / 2.3) * 0.5)

        # 1. Main facade wall (for multi-story shophouses, ONLY ground floor uses storefront shutters;
        #    upper stories use clean residential windows & balconies!)
        split_y = base_y + 3.45
        if upper_wall_acc is not None and height_m > 4.2:
            wall_acc.add_quad(
                (x0, base_y, z0),
                (x1, base_y, z1),
                (x1, split_y, z1),
                (x0, split_y, z0),
                color=wall_col,
                uv_coords=((0.0, 0.0), (u_span, 0.0), (u_span, 1.0), (0.0, 1.0)),
            )
            v_upper = max(1.0, round((top_y - split_y) / 3.4))
            upper_wall_acc.add_quad(
                (x0, split_y, z0),
                (x1, split_y, z1),
                (x1, top_y, z1),
                (x0, top_y, z0),
                color=wall_col,
                uv_coords=((0.0, 0.0), (u_span, 0.0), (u_span, v_upper), (0.0, v_upper)),
            )
        else:
            wall_acc.add_quad(
                (x0, base_y, z0),
                (x1, base_y, z1),
                (x1, top_y, z1),
                (x0, top_y, z0),
                color=wall_col,
                uv_coords=((0.0, 0.0), (u_span, 0.0), (u_span, v_top), (0.0, v_top)),
            )

        # 2. 3D Raised Stepped Masonry Plinth Base (+0.11m outward projection)
        if edge_len >= 1.6:
            p_out = 0.11
            px0, pz0 = x0 + nx * p_out, z0 + nz * p_out
            px1, pz1 = x1 + nx * p_out, z1 + nz * p_out
            py_top = base_y + plinth_h
            # Front plinth skirt
            wall_acc.add_quad(
                (px0, base_y - 0.15, pz0),
                (px1, base_y - 0.15, pz1),
                (px1, py_top, pz1),
                (px0, py_top, pz0),
                color=plinth_col,
                uv_coords=((0.0, 0.0), (u_span, 0.0), (u_span, 0.14), (0.0, 0.14)),
            )
            # Top sloped plinth water-table ledge
            wall_acc.add_quad(
                (px0, py_top, pz0),
                (px1, py_top, pz1),
                (x1, py_top + 0.05, z1),
                (x0, py_top + 0.05, z0),
                color=trim_col,
                uv_coords=((0.0, 0.0), (u_span, 0.0), (u_span, 0.06), (0.0, 0.06)),
            )

        # 3. 3D Corner Structural Pilaster Column on buildings >= 4.2m tall
        if height_m >= 4.2 and edge_len >= 2.8:
            wall_acc.add_box(
                x0 + nx * 0.06,
                base_y + height_m * 0.5,
                z0 + nz * 0.06,
                0.28,
                height_m,
                0.28,
                color=trim_col,
            )

        # 4. 3D Extruded Inter-Floor Cornice Ledges + Projecting Window Canopies on multi-story walls
        if levels >= 2 and edge_len >= 3.0:
            c_out = 0.16
            c_thick = 0.22
            for fl in range(1, min(levels, 6)):
                fy = base_y + fl * 3.4
                if fy >= top_y - 0.5:
                    break
                cx0, cz0 = x0 + nx * c_out, z0 + nz * c_out
                cx1, cz1 = x1 + nx * c_out, z1 + nz * c_out
                # Outer fascia face of floor slab cornice
                wall_acc.add_quad(
                    (cx0, fy - c_thick * 0.5, cz0),
                    (cx1, fy - c_thick * 0.5, cz1),
                    (cx1, fy + c_thick * 0.5, cz1),
                    (cx0, fy + c_thick * 0.5, cz0),
                    color=trim_col,
                    uv_coords=((0.0, 0.0), (u_span, 0.0), (u_span, 0.08), (0.0, 0.08)),
                )
                # Top ledge of cornice
                wall_acc.add_quad(
                    (cx0, fy + c_thick * 0.5, cz0),
                    (cx1, fy + c_thick * 0.5, cz1),
                    (x1, fy + c_thick * 0.5, z1),
                    (x0, fy + c_thick * 0.5, z0),
                    color=trim_col,
                    uv_coords=((0.0, 0.0), (u_span, 0.0), (u_span, 0.05), (0.0, 0.05)),
                )
                # Underside shadow soffit of cornice
                wall_acc.add_quad(
                    (x0, fy - c_thick * 0.5, z0),
                    (x1, fy - c_thick * 0.5, z1),
                    (cx1, fy - c_thick * 0.5, cz1),
                    (cx0, fy - c_thick * 0.5, cz0),
                    color=plinth_col,
                    uv_coords=((0.0, 0.0), (u_span, 0.0), (u_span, 0.05), (0.0, 0.05)),
                )

                # Projecting 3D Tropical Concrete Sun-Breaker Window Hood above upper-floor windows
                hood_y = fy + 2.38
                if hood_y < top_y - 0.35 and edge_len >= 4.4 and i % 2 == 0:
                    h_out = 0.34
                    t0, t1 = 0.10, 0.90
                    hx0 = x0 + (x1 - x0) * t0
                    hz0 = z0 + (z1 - z0) * t0
                    hx1 = x0 + (x1 - x0) * t1
                    hz1 = z0 + (z1 - z0) * t1
                    hox0, hoz0 = hx0 + nx * h_out, hz0 + nz * h_out
                    hox1, hoz1 = hx1 + nx * h_out, hz1 + nz * h_out
                    roof_acc.add_quad(
                        (hox0, hood_y - 0.04, hoz0),
                        (hox1, hood_y - 0.04, hoz1),
                        (hx1, hood_y + 0.10, hz1),
                        (hx0, hood_y + 0.10, hz0),
                        uv_scale=0.4,
                        color=trim_col,
                    )

        # 5. Authentic Myanmar Ground-Floor Tropical Shophouse Awning + 3D Steel Support Posts
        if edge_len >= 4.4 and height_m >= 4.6 and i % 2 == 0:
            awning_y_wall = base_y + 3.45
            awning_y_outer = base_y + 3.06
            proj = 0.72
            t0, t1 = 0.06, 0.94
            ax0 = x0 + (x1 - x0) * t0
            az0 = z0 + (z1 - z0) * t0
            ax1 = x0 + (x1 - x0) * t1
            az1 = z0 + (z1 - z0) * t1
            ox0, oz0 = ax0 + nx * proj, az0 + nz * proj
            ox1, oz1 = ax1 + nx * proj, az1 + nz * proj
            # Sloped corrugated awning canopy (+Y upward-outward normal)
            roof_acc.add_quad(
                (ox0, awning_y_outer, oz0),
                (ox1, awning_y_outer, oz1),
                (ax1, awning_y_wall, az1),
                (ax0, awning_y_wall, az0),
                uv_scale=0.35,
                color=eave_col,
            )
            # Front awning fascia drop lip
            roof_acc.add_quad(
                (ox0, awning_y_outer - 0.16, oz0),
                (ox1, awning_y_outer - 0.16, oz1),
                (ox1, awning_y_outer, oz1),
                (ox0, awning_y_outer, oz0),
                uv_scale=0.4,
                color=trim_col,
            )
            # Slender 3D steel veranda support columns at both ends of awning
            post_h = max(2.6, awning_y_outer - base_y)
            wall_acc.add_box(ox0, base_y + post_h * 0.5, oz0, 0.10, post_h, 0.10, color=steel_col)
            wall_acc.add_box(ox1, base_y + post_h * 0.5, oz1, 0.10, post_h, 0.10, color=steel_col)

    # 6. Roof geometry by architectural category (3D coping, ridge caps, water tanks & bulkheads)
    if roof_style == "flat_parapet":
        parapet_h = 0.78
        inner_ring = [(cx + (x - cx) * 0.94, cz + (z - cz) * 0.94) for x, z in ring]
        for i in range(n):
            x0, z0 = ring[i]
            x1, z1 = ring[(i + 1) % n]
            ix0, iz0 = inner_ring[i]
            ix1, iz1 = inner_ring[(i + 1) % n]
            # Outer parapet wall
            wall_acc.add_quad(
                (x0, top_y, z0),
                (x1, top_y, z1),
                (x1, top_y + parapet_h, z1),
                (x0, top_y + parapet_h, z0),
                color=plinth_col,
                uv_coords=((0.0, 0.0), (1.0, 0.0), (1.0, 0.18), (0.0, 0.18)),
            )
            # 3D Top parapet coping cap slab
            wall_acc.add_quad(
                (x0, top_y + parapet_h, z0),
                (x1, top_y + parapet_h, z1),
                (ix1, top_y + parapet_h, iz1),
                (ix0, top_y + parapet_h, iz0),
                color=trim_col,
                uv_coords=((0.0, 0.0), (1.0, 0.0), (1.0, 0.08), (0.0, 0.08)),
            )
            # Inner parapet drop into recessed roof deck
            wall_acc.add_quad(
                (ix1, top_y + 0.14, iz1),
                (ix0, top_y + 0.14, iz0),
                (ix0, top_y + parapet_h, iz0),
                (ix1, top_y + parapet_h, iz1),
                color=plinth_col,
                uv_coords=((0.0, 0.0), (1.0, 0.0), (1.0, 0.14), (0.0, 0.14)),
            )
            roof_acc.add_tri((cx, top_y + 0.14, cz), (ix0, top_y + 0.14, iz0), (ix1, top_y + 0.14, iz1), color=roof_col)
        # Authentic Myanmar urban rooftop water tank on steel stand + stair bulkhead + HVAC box
        if levels >= 2:
            wall_acc.add_box(cx + 0.8, top_y + 0.45, cz - 0.6, 0.85, 0.55, 0.85, color=steel_col)
            roof_acc.add_cylinder_frustum(cx + 0.8, top_y + 0.72, cz - 0.6, 0.62, 0.62, 1.35, segments=8, color=(0.20, 0.42, 0.68))
            wall_acc.add_box(cx - 0.9, top_y + 1.05, cz + 0.7, 2.2, 1.85, 1.9, color=plinth_col)
            roof_acc.add_box(cx - 0.9, top_y + 2.02, cz + 0.7, 2.45, 0.14, 2.15, color=eave_col)
    elif roof_style == "tiered_pyatthat":
        ridge_y1 = top_y + min(2.8, height_m * 0.25)
        ridge_y2 = ridge_y1 + min(2.6, height_m * 0.24)
        mid_ring = [(cx + (x - cx) * 0.58, cz + (z - cz) * 0.58) for x, z in ring]
        eave_ring = [(cx + (x - cx) * 1.10, cz + (z - cz) * 1.10) for x, z in ring]
        for i in range(n):
            ex0, ez0 = eave_ring[i]
            ex1, ez1 = eave_ring[(i + 1) % n]
            mx0, mz0 = mid_ring[i]
            mx1, mz1 = mid_ring[(i + 1) % n]
            roof_acc.add_quad((ex0, top_y - 0.18, ez0), (ex1, top_y - 0.18, ez1), (mx1, ridge_y1, mz1), (mx0, ridge_y1, mz0), uv_scale=0.35, color=roof_col)
            roof_acc.add_quad((ex0, top_y - 0.42, ez0), (ex1, top_y - 0.42, ez1), (ex1, top_y - 0.18, ez1), (ex0, top_y - 0.18, ez0), uv_scale=0.4, color=eave_col)
            roof_acc.add_tri((mx0, ridge_y1 + 0.2, mz0), (mx1, ridge_y1 + 0.2, mz1), (cx, ridge_y2, cz), color=roof_col)
        gold_acc.add_cylinder_frustum(cx, ridge_y2 - 0.2, cz, 0.58, 0.04, 2.4, segments=8)
    else:
        # Pitched hip / gable Myanmar home roof with deep 10% monsoon eave overhang, 3D fascia & ridge finial cap
        pitch_h = min(3.8, max(1.5, height_m * 0.30))
        eave_ring = [(cx + (x - cx) * 1.10, cz + (z - cz) * 1.10) for x, z in ring]
        apex = (cx, top_y + pitch_h, cz)
        for i in range(n):
            ex0, ez0 = eave_ring[i]
            ex1, ez1 = eave_ring[(i + 1) % n]
            roof_acc.add_tri((ex0, top_y - 0.18, ez0), (ex1, top_y - 0.18, ez1), apex, color=roof_col)
            # Crisp 3D fascia eave trim drop
            roof_acc.add_quad(
                (ex0, top_y - 0.44, ez0),
                (ex1, top_y - 0.44, ez1),
                (ex1, top_y - 0.16, ez1),
                (ex0, top_y - 0.16, ez0),
                uv_scale=0.4,
                color=eave_col,
            )
            # Underside eave soffit sealing the 3D overhang cleanly when viewed from street level
            x0, z0 = ring[i]
            x1, z1 = ring[(i + 1) % n]
            wall_acc.add_quad(
                (x0, top_y - 0.42, z0),
                (x1, top_y - 0.42, z1),
                (ex1, top_y - 0.42, ez1),
                (ex0, top_y - 0.42, ez0),
                color=plinth_col,
                uv_coords=((0.0, 0.0), (1.0, 0.0), (1.0, 0.08), (0.0, 0.08)),
            )
        # 3D Apex roof cap ornament
        roof_acc.add_cylinder_frustum(cx, top_y + pitch_h - 0.12, cz, 0.24, 0.08, 0.36, segments=6, color=eave_col)


def add_residential_compound_wall(
    wall_acc: MeshAccumulator,
    cap_acc: MeshAccumulator,
    ring: list[tuple[float, float]],
    ground_y: float,
    cx: float,
    cz: float,
    fvar: int,
) -> None:
    """Adds a 3D Myanmar residential brick/plaster compound fence + concrete coping + corner & gate pillars."""
    n = len(ring)
    if n < 3 or n > 8:
        return
    wall_h = 1.48
    wall_t = 0.24
    # Warm Myanmar terracotta-brick / cream-plaster compound wall tones
    fence_cols = [
        (0.68, 0.38, 0.28),  # exposed red Myanmar brick
        (0.84, 0.79, 0.69),  # cream lime-plaster wall
        (0.76, 0.72, 0.65),  # weathered concrete block
    ]
    fcol = fence_cols[fvar % len(fence_cols)]
    cap_col = (0.78, 0.76, 0.72)
    iron_col = (0.18, 0.22, 0.26)

    # Expand footprint outward by ~1.10m around centroid to form plot compound boundary
    fence_ring: list[tuple[float, float]] = []
    for x, z in ring:
        dx, dz = x - cx, z - cz
        d = max(0.5, math.hypot(dx, dz))
        fence_ring.append((x + (dx / d) * 1.10, z + (dz / d) * 1.10))

    # Pick longest edge for the 2.8m wide front entrance iron gate
    longest_idx = 0
    longest_len = 0.0
    for i in range(n):
        x0, z0 = fence_ring[i]
        x1, z1 = fence_ring[(i + 1) % n]
        el = math.hypot(x1 - x0, z1 - z0)
        if el > longest_len:
            longest_len = el
            longest_idx = i

    y0 = ground_y - 0.35
    y_top = ground_y + wall_h

    for i in range(n):
        x0, z0 = fence_ring[i]
        x1, z1 = fence_ring[(i + 1) % n]
        dx, dz = x1 - x0, z1 - z0
        el = math.hypot(dx, dz)
        if el < 1.2:
            continue
        yaw = -math.atan2(dz, dx)

        # Corner square brick pillar + coping cap
        wall_acc.add_box(x0, y0 + (wall_h + 0.52) * 0.5, z0, 0.38, wall_h + 0.52, 0.38, color=fcol)
        cap_acc.add_box(x0, y_top + 0.22, z0, 0.46, 0.12, 0.46, color=cap_col)

        if i == longest_idx and el >= 5.2:
            # Split front wall around a 2.8m wide entrance gate flanked by twin tall gate pillars + iron bars
            gate_half = 1.4
            side_len = max(0.6, (el - gate_half * 2.0) * 0.5)
            ux, uz = dx / el, dz / el
            # Left wing wall
            lmx, lmz = x0 + ux * (side_len * 0.5), z0 + uz * (side_len * 0.5)
            wall_acc.add_box(lmx, (y0 + y_top) * 0.5, lmz, side_len, y_top - y0, wall_t, yaw=yaw, color=fcol)
            cap_acc.add_box(lmx, y_top + 0.06, lmz, side_len + 0.06, 0.12, wall_t + 0.10, yaw=yaw, color=cap_col)
            # Right wing wall
            rmx, rmz = x1 - ux * (side_len * 0.5), z1 - uz * (side_len * 0.5)
            wall_acc.add_box(rmx, (y0 + y_top) * 0.5, rmz, side_len, y_top - y0, wall_t, yaw=yaw, color=fcol)
            cap_acc.add_box(rmx, y_top + 0.06, rmz, side_len + 0.06, 0.12, wall_t + 0.10, yaw=yaw, color=cap_col)
            # Twin entrance gate pillars
            for gdist in (side_len, el - side_len):
                gx, gz = x0 + ux * gdist, z0 + uz * gdist
                wall_acc.add_box(gx, ground_y + 0.96, gz, 0.44, 2.25, 0.44, yaw=yaw, color=fcol)
                cap_acc.add_box(gx, ground_y + 2.12, gz, 0.54, 0.14, 0.54, yaw=yaw, color=cap_col)
            # Dark wrought-iron low gate top/bottom rail + vertical bars spanning the opening
            gmx, gmz = (x0 + x1) * 0.5, (z0 + z1) * 0.5
            cap_acc.add_box(gmx, ground_y + 1.32, gmz, gate_half * 2.0 - 0.18, 0.08, 0.07, yaw=yaw, color=iron_col)
            cap_acc.add_box(gmx, ground_y + 0.25, gmz, gate_half * 2.0 - 0.18, 0.08, 0.07, yaw=yaw, color=iron_col)
        else:
            mx, mz = (x0 + x1) * 0.5, (z0 + z1) * 0.5
            wall_acc.add_box(mx, (y0 + y_top) * 0.5, mz, el, y_top - y0, wall_t, yaw=yaw, color=fcol)
            cap_acc.add_box(mx, y_top + 0.06, mz, el + 0.06, 0.12, wall_t + 0.10, yaw=yaw, color=cap_col)


def extrude_building_lod1(
    wall_acc: MeshAccumulator,
    roof_acc: MeshAccumulator,
    ring: list[tuple[float, float]],
    base_y: float,
    height_m: float,
    roof_style: str,
    wall_col: tuple[float, float, float],
    roof_col: tuple[float, float, float],
    cx: float,
    cz: float,
) -> None:
    """LOD1: Metric-UV walls + overhanging 3D roof silhouette for clean mid-range 3D look."""
    n = len(ring)
    if n < 3:
        return
    top_y = base_y + height_m
    v_top = max(1.0, round(height_m / 3.4))
    for i in range(n):
        x0, z0 = ring[i]
        x1, z1 = ring[(i + 1) % n]
        edge_len = math.hypot(x1 - x0, z1 - z0)
        u_span = max(0.5, round(edge_len / 2.3) * 0.5)
        wall_acc.add_quad(
            (x0, base_y, z0),
            (x1, base_y, z1),
            (x1, top_y, z1),
            (x0, top_y, z0),
            color=wall_col,
            uv_coords=((0.0, 0.0), (u_span, 0.0), (u_span, v_top), (0.0, v_top)),
        )
    if roof_style == "flat_parapet":
        parapet_h = 0.65
        for i in range(n):
            x0, z0 = ring[i]
            x1, z1 = ring[(i + 1) % n]
            wall_acc.add_quad(
                (x0, top_y, z0),
                (x1, top_y, z1),
                (x1, top_y + parapet_h, z1),
                (x0, top_y + parapet_h, z0),
                color=(wall_col[0] * 0.82, wall_col[1] * 0.80, wall_col[2] * 0.76),
                uv_coords=((0.0, 0.0), (1.0, 0.0), (1.0, 0.14), (0.0, 0.14)),
            )
            roof_acc.add_tri((cx, top_y + 0.15, cz), (x0, top_y + 0.15, z0), (x1, top_y + 0.15, z1), color=roof_col)
    else:
        pitch_h = min(3.2, max(1.2, height_m * 0.26))
        eave_ring = [(cx + (x - cx) * 1.07, cz + (z - cz) * 1.07) for x, z in ring]
        apex = (cx, top_y + pitch_h, cz)
        for i in range(n):
            ex0, ez0 = eave_ring[i]
            ex1, ez1 = eave_ring[(i + 1) % n]
            roof_acc.add_tri((ex0, top_y - 0.12, ez0), (ex1, top_y - 0.12, ez1), apex, color=roof_col)


def extrude_building_lod2(
    wall_acc: MeshAccumulator,
    cx: float,
    cz: float,
    hx: float,
    hz: float,
    rot_y: float,
    base_y: float,
    height_m: float,
    wall_col: tuple[float, float, float],
) -> None:
    """LOD2: Ultra-compact oriented bounding prism silhouette (12 triangles per building, single material)."""
    wall_acc.add_box(cx, base_y + height_m * 0.5, cz, hx * 2.0, height_m, hz * 2.0, yaw=rot_y, color=wall_col)


# ==============================================================================
# DEDICATED HERO LANDMARK BUILDERS (Verified Geographic Placement)
# ==============================================================================

def build_shwemawdaw_pagoda_glb(out_path: pathlib.Path, height_m: float = 114.0) -> dict[str, int]:
    """Builds the iconic 114m golden Shwemawdaw Pagoda (tallest stupa in Myanmar)."""
    accs = {m.name: MeshAccumulator(m.name) for m in LANDMARK_MATERIALS}
    gold = accs["ShweGoldLeaf"]
    marble = accs["WhiteMarbleTerrace"]
    brick = accs["MyanmarBrickPlinth"]
    crimson = accs["RoyalCrimsonTeak"]

    # Raised sacred marble & brick platform terrace
    marble.add_cylinder_frustum(0.0, -2.5, 0.0, 56.0, 54.0, 5.5, segments=8)
    brick.add_cylinder_frustum(0.0, 3.0, 0.0, 44.0, 41.0, 4.2, segments=8)
    marble.add_cylinder_frustum(0.0, 7.2, 0.0, 36.0, 34.0, 3.5, segments=8)

    # 3 stepped octagonal gilded base terraces (Paccaya)
    gold.add_cylinder_frustum(0.0, 10.7, 0.0, 31.0, 26.5, 6.5, segments=8)
    gold.add_cylinder_frustum(0.0, 17.2, 0.0, 25.5, 21.5, 6.8, segments=8)
    gold.add_cylinder_frustum(0.0, 24.0, 0.0, 20.8, 17.2, 6.5, segments=8)

    # Bell-shaped dome (Khaung-Laung) & lotus bands
    gold.add_cylinder_frustum(0.0, 30.5, 0.0, 17.2, 14.5, 11.5, segments=16)
    gold.add_cylinder_frustum(0.0, 42.0, 0.0, 14.5, 11.2, 10.0, segments=16)
    gold.add_cylinder_frustum(0.0, 52.0, 0.0, 11.2, 7.6, 12.0, segments=16)

    # Tapered ringed conical spire (Phaung-Yit) -> Banana Bud (Hngat-Pyaw-Bu) -> Hti Umbrella (total 114m!)
    gold.add_cylinder_frustum(0.0, 64.0, 0.0, 7.6, 4.2, 18.0, segments=14)
    gold.add_cylinder_frustum(0.0, 82.0, 0.0, 4.2, 1.8, 18.0, segments=12)
    gold.add_cylinder_frustum(0.0, 100.0, 0.0, 1.8, 0.25, height_m - 100.0, segments=10)
    # Gilded Hti crown ring
    gold.add_cylinder_frustum(0.0, height_m - 4.5, 0.0, 2.3, 1.4, 2.6, segments=10)

    # 8 surrounding satellite golden stupas (Yan-Zedi) + 4 cardinal covered staircases (Zaungdan)
    for k in range(8):
        ang = (k / 8.0) * 2.0 * math.pi + math.pi / 8.0
        sx, sz = math.cos(ang) * 35.5, math.sin(ang) * 35.5
        gold.add_cylinder_frustum(sx, 7.2, sz, 3.6, 2.5, 4.5, segments=8)
        gold.add_cylinder_frustum(sx, 11.7, sz, 2.4, 0.2, 9.5, segments=8)

    for k in range(4):
        ang = k * (math.pi * 0.5)
        cx = math.cos(ang) * 44.0
        cz = math.sin(ang) * 44.0
        # Cardinal shrine pavilion + stepped pyatthat roof
        crimson.add_box(cx, 7.2, cz, 12.0, 6.0, 12.0, yaw=-ang)
        gold.add_cylinder_frustum(cx, 10.2, cz, 7.6, 4.8, 3.4, segments=4)
        gold.add_cylinder_frustum(cx, 13.6, cz, 4.8, 2.4, 3.0, segments=4)
        gold.add_cylinder_frustum(cx, 16.6, cz, 2.4, 0.15, 4.0, segments=4)

    return write_glb(out_path, LANDMARK_MATERIALS, list(accs.values()), "ShwemawdawPagoda")


def build_palace_pyatthat_glb(
    out_path: pathlib.Path,
    width_m: float,
    depth_m: float,
    height_m: float,
    name: str,
) -> dict[str, int]:
    """Builds Kanbawzathadi Golden Palace Great Audience Hall or Bee Throne Hall with 7-tier Burmese Pyatthat spire."""
    accs = {m.name: MeshAccumulator(m.name) for m in LANDMARK_MATERIALS}
    brick = accs["MyanmarBrickPlinth"]
    crimson = accs["RoyalCrimsonTeak"]
    gold = accs["ShweGoldLeaf"]

    # Elevated Hanthawaddy brick foundation plinth
    brick.add_box(0.0, 0.5, 0.0, width_m + 6.0, 3.8, depth_m + 6.0)
    brick.add_box(0.0, 2.8, 0.0, width_m + 2.4, 1.2, depth_m + 2.4)

    # Main golden-crimson hall & teak colonnade
    hall_h = min(7.5, height_m * 0.34)
    crimson.add_box(0.0, 3.4 + hall_h * 0.5, 0.0, width_m * 0.86, hall_h, depth_m * 0.84)
    gold.add_box(0.0, 3.4 + hall_h * 0.5, 0.0, width_m * 0.90, 0.65, depth_m * 0.88)

    # Perimeter golden teak columns
    nx_cols = max(4, int(width_m // 5.5))
    nz_cols = max(3, int(depth_m // 5.5))
    for ix in range(nx_cols):
        px = -width_m * 0.45 + (ix / max(1, nx_cols - 1)) * (width_m * 0.90)
        for sz_sign in (-1.0, 1.0):
            gold.add_cylinder_frustum(px, 3.4, sz_sign * depth_m * 0.45, 0.38, 0.34, hall_h, segments=8)
    for iz in range(1, nz_cols - 1):
        pz = -depth_m * 0.45 + (iz / max(1, nz_cols - 1)) * (depth_m * 0.90)
        for sx_sign in (-1.0, 1.0):
            gold.add_cylinder_frustum(sx_sign * width_m * 0.45, 3.4, pz, 0.38, 0.34, hall_h, segments=8)

    # Lower sweeping golden double hall roof
    y_roof = 3.4 + hall_h
    gold.add_box(0.0, y_roof + 0.8, 0.0, width_m * 1.06, 1.6, depth_m * 1.06)
    gold.add_box(0.0, y_roof + 2.2, 0.0, width_m * 0.82, 1.5, depth_m * 0.82)

    # Iconic 7-tier tapered Burmese Pyatthat central spire
    spire_y = y_roof + 2.9
    rem_h = max(6.0, height_m - spire_y)
    tiers = 5
    tier_h = rem_h * 0.72 / tiers
    base_r = min(width_m, depth_m) * 0.36
    for t in range(tiers):
        frac = 1.0 - (t / tiers) * 0.78
        r0 = base_r * frac
        r1 = base_r * max(0.15, frac - 0.14)
        gold.add_cylinder_frustum(0.0, spire_y + t * tier_h, 0.0, r0, r1, tier_h * 0.92, segments=4)
        crimson.add_cylinder_frustum(0.0, spire_y + t * tier_h + tier_h * 0.78, 0.0, r1 * 0.88, r1 * 0.85, tier_h * 0.22, segments=4)
    # Finial needle
    gold.add_cylinder_frustum(0.0, spire_y + tiers * tier_h, 0.0, base_r * 0.14, 0.05, rem_h * 0.30, segments=6)

    return write_glb(out_path, LANDMARK_MATERIALS, list(accs.values()), name)


def build_clock_tower_glb(out_path: pathlib.Path, height_m: float = 18.5) -> dict[str, int]:
    accs = {m.name: MeshAccumulator(m.name) for m in LANDMARK_MATERIALS}
    cream = accs["ColonialCreamPlaster"]
    brick = accs["MyanmarBrickPlinth"]
    terracotta = accs["CivicTerracottaRoof"]
    dial = accs["ClockFaceDial"]
    gold = accs["ShweGoldLeaf"]

    # Roundabout masonry island + square pedestal
    brick.add_cylinder_frustum(0.0, -1.5, 0.0, 6.2, 5.8, 2.3, segments=12)
    cream.add_box(0.0, 2.8, 0.0, 4.4, 4.2, 4.4)
    # Main tapered shaft
    cream.add_box(0.0, 8.6, 0.0, 3.4, 7.6, 3.4)
    # Clock chamber with 4 dials
    cream.add_box(0.0, 13.8, 0.0, 3.7, 3.0, 3.7)
    dial.add_box(0.0, 13.8, 1.92, 2.1, 2.1, 0.14)
    dial.add_box(0.0, 13.8, -1.92, 2.1, 2.1, 0.14)
    dial.add_box(1.92, 13.8, 0.0, 0.14, 2.1, 2.1)
    dial.add_box(-1.92, 13.8, 0.0, 0.14, 2.1, 2.1)
    # Dome cupola & finial
    terracotta.add_cylinder_frustum(0.0, 15.3, 0.0, 2.4, 0.4, height_m - 16.0, segments=8)
    gold.add_cylinder_frustum(0.0, height_m - 0.8, 0.0, 0.25, 0.04, 1.5, segments=6)
    return write_glb(out_path, LANDMARK_MATERIALS, list(accs.values()), "BagoClockTower")


def build_civic_or_market_glb(
    out_path: pathlib.Path,
    width_m: float,
    depth_m: float,
    height_m: float,
    name: str,
    is_market: bool = False,
) -> dict[str, int]:
    accs = {m.name: MeshAccumulator(m.name) for m in LANDMARK_MATERIALS}
    cream = accs["ColonialCreamPlaster"]
    brick = accs["MyanmarBrickPlinth"]
    roof = accs["CivicTerracottaRoof"]
    glass = accs["DarkWindowGlass"]
    gold = accs["ShweGoldLeaf"]

    body_h = height_m * 0.76
    brick.add_box(0.0, 0.0, 0.0, width_m + 1.2, 2.4, depth_m + 1.2)
    cream.add_box(0.0, 1.2 + body_h * 0.5, 0.0, width_m, body_h, depth_m)

    # Ribbon window courses per story
    stories = 3
    for s in range(stories):
        wy = 2.6 + s * ((body_h - 1.8) / stories)
        glass.add_box(0.0, wy, depth_m * 0.505, width_m * 0.84, 1.25, 0.12)
        glass.add_box(0.0, wy, -depth_m * 0.505, width_m * 0.84, 1.25, 0.12)
        glass.add_box(width_m * 0.505, wy, 0.0, 0.12, 1.25, depth_m * 0.80)
        glass.add_box(-width_m * 0.505, wy, 0.0, 0.12, 1.25, depth_m * 0.80)

    # Pitched civic / market hipped roof + front portico pediment
    roof_y = 1.2 + body_h
    roof_h = height_m - body_h - 1.2
    roof.add_box(0.0, roof_y + roof_h * 0.35, 0.0, width_m * 1.04, roof_h * 0.7, depth_m * 1.04)
    roof.add_box(0.0, roof_y + roof_h * 0.82, 0.0, width_m * 0.74, roof_h * 0.45, depth_m * 0.74)
    if not is_market:
        cream.add_box(0.0, 1.2 + body_h * 0.52, depth_m * 0.54, width_m * 0.28, body_h * 0.96, 3.6)
        gold.add_cylinder_frustum(0.0, roof_y + roof_h, 0.0, 2.2, 0.12, 3.8, segments=4)

    return write_glb(out_path, LANDMARK_MATERIALS, list(accs.values()), name)


def main() -> int:
    parser = argparse.ArgumentParser(description="Build LOD0/LOD1/LOD2 buildings, landmarks, collision & manifest.")
    parser.add_argument("--section", default="bago_east")
    parser.add_argument("--version", default="v1")
    args = parser.parse_args()

    repo_root = pathlib.Path(__file__).resolve().parents[2]
    data_dir = repo_root / "data" / "gis" / args.section
    out_root = repo_root / "frontend" / "public" / "assets" / "maps" / args.section / args.version
    chunks_dir = out_root / "chunks"
    lm_dir = out_root / "landmarks"
    col_dir = out_root / "collision"
    lm_dir.mkdir(parents=True, exist_ok=True)
    col_dir.mkdir(parents=True, exist_ok=True)

    summary = json.loads((data_dir / "gis_summary.json").read_text(encoding="utf-8"))
    phase3 = json.loads((out_root / "phase3_terrain_roads.json").read_text(encoding="utf-8"))
    hf_meta = phase3["heightfield"]
    ox = float(summary["origin_utm46n"]["easting"])
    oy = float(summary["origin_utm46n"]["northing"])

    cols = int(hf_meta["cols"])
    rows = int(hf_meta["rows"])
    min_x = float(hf_meta["minX"])
    min_z = float(hf_meta["minZ"])
    cell = float(hf_meta["cellSizeM"])
    chunk_size = float(hf_meta["chunkSizeM"])
    water_y = float(hf_meta["waterSurfaceY"])

    terrain_h = np.fromfile(out_root / "terrain" / "heightfield.f32", dtype="<f4").reshape((rows, cols))

    # 1. Build Dedicated Landmarks GLBs at Exact Projected OSM Coordinates
    landmarks_gdf = gpd.read_file(data_dir / "landmarks_utm46n.geojson")
    landmark_exclusion_circles: list[tuple[float, float, float]] = []
    manifest_landmarks: list[dict[str, Any]] = []
    landmark_colliders: list[dict[str, Any]] = []

    for _, row in landmarks_gdf.iterrows():
        lm_id = str(row["id"])
        lx = float(row["local_x"])
        lz = float(row["local_z"])
        ly = bilinear_sample(terrain_h, lx, lz, min_x, min_z, cell)
        vh = float(row["verified_height_m"])
        rad = float(row["radius_m"])

        glb_rel: str | None = None
        if lm_id == "shwemawdaw_pagoda":
            glb_rel = f"landmarks/{lm_id}.glb"
            build_shwemawdaw_pagoda_glb(out_root / glb_rel, vh)
            landmark_exclusion_circles.append((lx, lz, 48.0))
            landmark_colliders.append({"id": f"lm_{lm_id}", "pos": [round(lx, 2), round(ly + 8.0, 2), round(lz, 2)], "halfExtents": [34.0, 12.0, 34.0], "rotY": 0.0, "surfaceType": "concrete"})
        elif lm_id == "kanbawzathadi_palace":
            glb_rel = f"landmarks/{lm_id}.glb"
            build_palace_pyatthat_glb(out_root / glb_rel, 46.0, 24.0, vh, "KanbawzathadiPalace")
            landmark_exclusion_circles.append((lx, lz, 28.0))
            landmark_colliders.append({"id": f"lm_{lm_id}", "pos": [round(lx, 2), round(ly + 6.0, 2), round(lz, 2)], "halfExtents": [23.0, 7.0, 12.0], "rotY": 0.0, "surfaceType": "wood"})
        elif lm_id == "bee_throne_hall":
            glb_rel = f"landmarks/{lm_id}.glb"
            build_palace_pyatthat_glb(out_root / glb_rel, 24.0, 18.0, vh, "BeeThroneHall")
            landmark_exclusion_circles.append((lx, lz, 18.0))
            landmark_colliders.append({"id": f"lm_{lm_id}", "pos": [round(lx, 2), round(ly + 5.0, 2), round(lz, 2)], "halfExtents": [12.0, 6.0, 9.0], "rotY": 0.0, "surfaceType": "wood"})
        elif lm_id == "bago_clock_tower":
            glb_rel = f"landmarks/{lm_id}.glb"
            build_clock_tower_glb(out_root / glb_rel, vh)
            landmark_exclusion_circles.append((lx, lz, 7.5))
            landmark_colliders.append({"id": f"lm_{lm_id}", "pos": [round(lx, 2), round(ly + 7.0, 2), round(lz, 2)], "halfExtents": [2.8, 8.0, 2.8], "rotY": 0.0, "surfaceType": "concrete"})
        elif lm_id == "myoma_market":
            glb_rel = f"landmarks/{lm_id}.glb"
            build_civic_or_market_glb(out_root / glb_rel, 38.0, 24.0, vh, "MyomaMarket", is_market=True)
            landmark_exclusion_circles.append((lx, lz, 22.0))
            landmark_colliders.append({"id": f"lm_{lm_id}", "pos": [round(lx, 2), round(ly + 5.5, 2), round(lz, 2)], "halfExtents": [19.0, 6.2, 12.0], "rotY": 0.0, "surfaceType": "concrete"})
        elif lm_id == "bago_region_govt_office":
            glb_rel = f"landmarks/{lm_id}.glb"
            build_civic_or_market_glb(out_root / glb_rel, 44.0, 22.0, vh, "BagoRegionGovtOffice", is_market=False)
            landmark_exclusion_circles.append((lx, lz, 25.0))
            landmark_colliders.append({"id": f"lm_{lm_id}", "pos": [round(lx, 2), round(ly + 6.5, 2), round(lz, 2)], "halfExtents": [22.0, 7.5, 11.0], "rotY": 0.0, "surfaceType": "concrete"})

        manifest_landmarks.append(
            {
                "id": lm_id,
                "name": str(row["name"]),
                "nameMy": str(row["name_my"]),
                "category": str(row["category"]),
                "position": [round(lx, 2), round(ly, 2), round(lz, 2)],
                "wgs84": [float(row["wgs84_lat"]), float(row["wgs84_lon"])],
                "verifiedHeightM": vh,
                "heightReference": str(row["height_reference"]),
                "coordSource": str(row["coord_source"]),
                "glb": glb_rel,
                "radiusM": rad,
            }
        )

    print(f"[LANDMARKS] Generated {sum(1 for m in manifest_landmarks if m['glb'])} dedicated landmark GLBs", flush=True)

    # 2. Group Cleaned Buildings into 256m × 256m Chunks and Generate True LOD0 / LOD1 / LOD2 + Per-Chunk Collision
    buildings_gdf = gpd.read_file(data_dir / "buildings_utm46n.geojson")
    roads_for_fence_gdf = gpd.read_file(data_dir / "roads_utm46n.geojson")
    road_fence_buffers = []
    for _, rrow in roads_for_fence_gdf.iterrows():
        rlg = utm_to_local_geom(rrow.geometry, ox, oy)
        if not rlg.is_empty:
            rw = float(rrow.get("width_m", 6.5)) * 0.5 + 2.4
            road_fence_buffers.append(rlg.buffer(rw))
    road_fence_union = unary_union(road_fence_buffers) if road_fence_buffers else None

    chunk_buckets: dict[str, list[dict[str, Any]]] = {ck: [] for ck in phase3["chunks"].keys()}
    skipped_landmark_overlap = 0
    compound_walls_built = 0

    for _, row in buildings_gdf.iterrows():
        lg = utm_to_local_geom(row.geometry, ox, oy)
        if not isinstance(lg, Polygon) or lg.is_empty:
            continue
        cent = lg.centroid
        bx, bz = float(cent.x), float(cent.y)

        # Skip generic OSM footprint inside dedicated hero landmark footprint so landmarks never double-render
        overlaps_lm = False
        for lmx, lmz, lmr in landmark_exclusion_circles:
            if math.hypot(bx - lmx, bz - lmz) < lmr:
                overlaps_lm = True
                break
        if overlaps_lm:
            skipped_landmark_overlap += 1
            continue

        cx = int(math.floor(bx / chunk_size))
        cz = int(math.floor(bz / chunk_size))
        ckey = f"{cx}_{cz}"
        if ckey not in chunk_buckets:
            continue

        ring = ensure_ccw_ring(list(lg.exterior.coords))
        if len(ring) < 3:
            continue

        # Base elevation = minimum corner terrain height minus 0.8m foundation skirt so zero slope floating!
        corner_ys = [bilinear_sample(terrain_h, px, pz, min_x, min_z, cell) for px, pz in ring]
        base_y = min(corner_ys) - 0.75
        ground_y = sum(corner_ys) / len(corner_ys)
        h_m = float(row["height_m"])
        levels = int(row["levels_est"])
        cat = str(row["category"])
        roof_style = str(row["roof_style"])
        fvar = int(row["facade_variant"]) % 6
        obb = compute_obb(lg)

        area_sqm = float(lg.area)
        allow_compound_wall = False
        if (
            cat == "residential_house"
            and 42.0 <= area_sqm <= 210.0
            and len(ring) <= 6
            and (int(row["osm_id"]) % 3 == 0)
        ):
            if road_fence_union is None or not lg.buffer(1.45).intersects(road_fence_union):
                allow_compound_wall = True

        chunk_buckets[ckey].append(
            {
                "osm_id": int(row["osm_id"]),
                "ring": ring,
                "cx": bx,
                "cz": bz,
                "base_y": base_y,
                "ground_y": ground_y,
                "height_m": h_m,
                "levels": levels,
                "category": cat,
                "roof_style": roof_style,
                "fvar": fvar,
                "obb": obb,
                "has_compound_wall": allow_compound_wall,
            }
        )

    total_lod0_tris = 0
    total_lod1_tris = 0
    total_lod2_tris = 0
    total_bldg_rendered = 0
    total_colliders = 0
    manifest_chunks: list[dict[str, Any]] = []

    for ckey, cinfo in phase3["chunks"].items():
        bldgs = chunk_buckets.get(ckey, [])
        lod0_rel: str | None = None
        lod1_rel: str | None = None
        lod2_rel: str | None = None
        col_rel: str | None = None
        lod0_t = lod1_t = lod2_t = 0
        chunk_cols: list[dict[str, Any]] = []

        if bldgs:
            vcol_mats = set(FACADE_MATERIAL_NAMES) | {"BagoRoofMaterial"}
            acc0 = {m.name: MeshAccumulator(m.name, use_vertex_colors=(m.name in vcol_mats)) for m in BUILDING_MATERIALS}
            acc1 = {m.name: MeshAccumulator(m.name, use_vertex_colors=(m.name in vcol_mats)) for m in BUILDING_MATERIALS}
            acc2 = MeshAccumulator("BagoWallStucco", use_vertex_colors=True)

            for b in bldgs:
                cat = b["category"]
                fvar = b["fvar"]
                facade_mat = select_facade_material(cat, b["levels"], fvar, int(b["osm_id"]))
                wcol = WALL_PALETTES.get(cat, WALL_PALETTES["residential_house"])[fvar]
                # Slightly enrich timber house warm teak tint and modern RC crisp concrete tone
                if facade_mat == "BagoFacadeTimberHouse":
                    wcol = (min(1.0, wcol[0] * 0.96), min(1.0, wcol[1] * 0.90), min(1.0, wcol[2] * 0.82))
                elif facade_mat == "BagoFacadeModernRC":
                    wcol = (min(1.0, wcol[0] * 1.05), min(1.0, wcol[1] * 1.05), min(1.0, wcol[2] * 1.06))
                rcol = ROOF_PALETTES.get(cat, ROOF_PALETTES["residential_house"])[fvar]
                obb_cx, obb_cz, obb_hx, obb_hz, obb_rot = b["obb"]

                upper_acc = (
                    acc0["BagoFacadeModernRC" if fvar % 2 == 0 else "BagoWallStucco"]
                    if facade_mat == "BagoFacadeShophouse"
                    else None
                )
                extrude_building_lod0(
                    acc0[facade_mat],
                    acc0["BagoRoofMaterial"],
                    acc0["BagoWindowDark"],
                    acc0["BagoGoldTrim"],
                    b["ring"],
                    b["base_y"],
                    b["height_m"] + 0.75,
                    b["levels"],
                    b["roof_style"],
                    wcol,
                    rcol,
                    b["cx"],
                    b["cz"],
                    upper_wall_acc=upper_acc,
                )
                if b.get("has_compound_wall"):
                    add_residential_compound_wall(
                        acc0["BagoWallStucco"],
                        acc0["BagoRoofMaterial"],
                        b["ring"],
                        b["ground_y"],
                        b["cx"],
                        b["cz"],
                        fvar,
                    )
                    compound_walls_built += 1
                extrude_building_lod1(
                    acc1[facade_mat],
                    acc1["BagoRoofMaterial"],
                    b["ring"],
                    b["base_y"],
                    b["height_m"] + 0.75,
                    b["roof_style"],
                    wcol,
                    rcol,
                    b["cx"],
                    b["cz"],
                )
                extrude_building_lod2(
                    acc2,
                    obb_cx,
                    obb_cz,
                    obb_hx,
                    obb_hz,
                    obb_rot,
                    b["base_y"],
                    b["height_m"] + 0.75,
                    wcol,
                )

                surf = "wood" if cat in ("palace_historic",) else ("metal" if cat == "industrial_warehouse" else "concrete")
                col_h = b["height_m"] + 0.75
                chunk_cols.append(
                    {
                        "id": f"bldg_{b['osm_id']}",
                        "pos": [round(obb_cx, 2), round(b["base_y"] + col_h * 0.5, 2), round(obb_cz, 2)],
                        "halfExtents": [round(obb_hx, 2), round(col_h * 0.5, 2), round(obb_hz, 2)],
                        "rotY": round(obb_rot, 4),
                        "surfaceType": surf,
                    }
                )

            lod0_rel = f"chunks/buildings_{ckey}_lod0.glb"
            lod1_rel = f"chunks/buildings_{ckey}_lod1.glb"
            lod2_rel = f"chunks/buildings_{ckey}_lod2.glb"
            s0 = write_glb(out_root / lod0_rel, BUILDING_MATERIALS, list(acc0.values()), f"BagoBldgL0_{ckey}")
            s1 = write_glb(out_root / lod1_rel, BUILDING_MATERIALS, list(acc1.values()), f"BagoBldgL1_{ckey}")
            s2 = write_glb(out_root / lod2_rel, BUILDING_MATERIALS, [acc2], f"BagoBldgL2_{ckey}")
            lod0_t, lod1_t, lod2_t = s0["triangles"], s1["triangles"], s2["triangles"]
            total_lod0_tris += lod0_t
            total_lod1_tris += lod1_t
            total_lod2_tris += lod2_t
            total_bldg_rendered += len(bldgs)

        # Attach any dedicated landmark colliders belonging to this chunk
        bx0, bz0, bx1, bz1 = cinfo["bounds"]
        for lcol in landmark_colliders:
            px, _, pz = lcol["pos"]
            if bx0 <= px < bx1 and bz0 <= pz < bz1:
                chunk_cols.append(lcol)

        if chunk_cols:
            col_rel = f"collision/chunk_{ckey}.col.json"
            (out_root / col_rel).write_text(json.dumps({"chunkKey": ckey, "boxes": chunk_cols}, separators=(",", ":")), encoding="utf-8")
            total_colliders += len(chunk_cols)

        manifest_chunks.append(
            {
                "key": ckey,
                "cx": cinfo["cx"],
                "cz": cinfo["cz"],
                "bounds": cinfo["bounds"],
                "center": cinfo["center"],
                "terrainGlb": cinfo["terrainGlb"],
                "roadsGlb": cinfo["roadsGlb"],
                "buildingsLod0Glb": lod0_rel,
                "buildingsLod1Glb": lod1_rel,
                "buildingsLod2Glb": lod2_rel,
                "collisionJson": col_rel,
                "buildingCount": len(bldgs),
                "colliderCount": len(chunk_cols),
                "hasWater": cinfo["hasWater"],
                "triangles": {
                    "terrain": cinfo["terrainTriangles"],
                    "roads": cinfo["roadTriangles"],
                    "lod0": lod0_t,
                    "lod1": lod1_t,
                    "lod2": lod2_t,
                },
            }
        )

    print(
        f"[BUILDINGS] Built {total_bldg_rendered} buildings across {len(manifest_chunks)} chunks "
        f"(excluded {skipped_landmark_overlap} overlapping landmark footprints, added {compound_walls_built} 3D brick compound walls) | "
        f"LOD0={total_lod0_tris:,} tris -> LOD1={total_lod1_tris:,} tris ({100*(1-total_lod1_tris/max(1,total_lod0_tris)):.1f}% reduction) "
        f"-> LOD2={total_lod2_tris:,} tris ({100*(1-total_lod2_tris/max(1,total_lod0_tris)):.1f}% reduction) | "
        f"Colliders={total_colliders}",
        flush=True,
    )

    # 3. Choose Verified Playable Spawns & Objectives on Open Arterial Road Plazas (Zero Building Intersection!)
    roads_gdf = gpd.read_file(data_dir / "roads_utm46n.geojson")
    water_gdf = gpd.read_file(data_dir / "waterways_utm46n.geojson")

    # Gather all building footprints & landmark circles so spawns are verified clear of structures
    all_bldg_polys = [utm_to_local_geom(g, ox, oy) for g in buildings_gdf.geometry]
    arterial_pts: list[tuple[float, float, str]] = []
    for _, rrow in roads_gdf.iterrows():
        if rrow.get("highway") in ("trunk", "primary", "secondary", "tertiary", "residential") and not rrow.get("is_bridge"):
            lg = utm_to_local_geom(rrow.geometry, ox, oy)
            if isinstance(lg, LineString) and lg.length >= 12.0:
                mid = lg.interpolate(0.5, normalized=True)
                arterial_pts.append((float(mid.x), float(mid.y), str(rrow.get("highway"))))

    def snap_clear_road_spot(target_x: float, target_z: float) -> list[float]:
        best_pt = (target_x, target_z)
        best_d = 1e9
        for px, pz, hw in arterial_pts:
            # Prefer wider arterial/secondary/residential road midpoints inside playable core
            if abs(px) > 1020 or abs(pz) > 760:
                continue
            y = bilinear_sample(terrain_h, px, pz, min_x, min_z, cell)
            if y < water_y + 0.9:
                continue
            d = math.hypot(px - target_x, pz - target_z)
            if d < best_d:
                p = Point(px, pz)
                if not any(poly.distance(p) < 2.2 for poly in all_bldg_polys):
                    best_d = d
                    best_pt = (px, pz)
        ry = bilinear_sample(terrain_h, best_pt[0], best_pt[1], min_x, min_z, cell) + 0.18
        return [round(best_pt[0], 2), round(ry, 2), round(best_pt[1], 2)]

    # West-side Bago River / Clock Tower Plaza vs East-side Shwemawdaw / Kanbawzathadi Corridor
    tat_base = snap_clear_road_spot(-440.0, 20.0)   # Near Bago Clock Tower & Myoma Road
    eao_base = snap_clear_road_spot(560.0, -80.0)   # Shwemawdaw Pagoda West Avenue
    zone_a = snap_clear_road_spot(-460.0, 15.0)     # Clock Tower Square
    zone_b = snap_clear_road_spot(80.0, -30.0)      # Central Eastern Bago Avenue
    zone_c = snap_clear_road_spot(620.0, -140.0)    # Shwemawdaw Pagoda Approach

    # 4. Build Versioned Map Manifest (Zero hardcoded geometry in core renderer!)
    manifest = {
        "schemaVersion": "1.0.0",
        "mapId": args.section,
        "mapVersion": "1.0.0",
        "displayName": "EASTERN BAGO CITY (SHWEMAWDAW — BAGO RIVER)",
        "displayNameMy": "ပဲခူးမြို့ အရှေ့ပိုင်း (ရွှေမော်ဓော — ပဲခူးမြစ်)",
        "generatedAtUtc": dt.datetime.now(dt.timezone.utc).isoformat(),
        "crs": summary["crs"],
        "originUtm46n": summary["origin_utm46n"],
        "originWgs84": summary["origin_wgs84"],
        "playableBounds": {
            "minX": -1080.0,
            "maxX": 1080.0,
            "minZ": -820.0,
            "maxZ": 820.0,
            "halfX": 1080.0,
            "halfZ": 820.0,
        },
        "heightfield": {
            "binaryPath": "terrain/heightfield.f32",
            **hf_meta,
        },
        "streaming": {
            "chunkSizeM": chunk_size,
            "loadRadiusChunks": 3,
            "unloadRadiusChunks": 4,
            "lod0MaxDistM": 240.0,
            "lod1MaxDistM": 560.0,
            "maxConcurrentLoads": 6,
        },
        "landmarks": manifest_landmarks,
        "tacticalPoints": {
            "tatmadawBase": tat_base,
            "eaoBase": eao_base,
            "zones": [
                {"id": "zone_a", "label": "A • BAGO CLOCK TOWER SQUARE", "pos": zone_a, "radius": 18.0},
                {"id": "zone_b", "label": "B • CENTRAL PAGODA AVENUE", "pos": zone_b, "radius": 20.0},
                {"id": "zone_c", "label": "C • SHWEMAWDAW APPROACH", "pos": zone_c, "radius": 20.0},
            ],
        },
        "attributions": [
            "© OpenStreetMap contributors (ODbL 1.0)",
            "Copernicus DEM GLO-30 © DLR e.V. & Airbus Defence and Space (ESA / EU)",
            "Geographic reference: Myanmar Information Management Unit (MIMU)",
        ],
        "chunks": manifest_chunks,
    }
    manifest_path = out_root / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")

    # 5. Export Compact Server & 2D-Tactical-Map Shared Bundle (`shared/generated/bago_east_v1_server.json`)
    # Downsample heightfield by 4x (16m spacing -> 193×161 = 31,073 floats -> quantized centimeters for compact JSON!)
    ds_step = 4
    ds_h = terrain_h[::ds_step, ::ds_step]
    ds_rows, ds_cols = ds_h.shape
    ds_heights_cm = np.round(ds_h * 100.0).astype(np.int32).ravel().tolist()

    # Compact road & water polylines for 2D Minimap & FullScreenTacticalMap rendering
    map_roads: list[dict[str, Any]] = []
    for _, rrow in roads_gdf.iterrows():
        hw = str(rrow.get("highway", "residential"))
        if hw not in ("trunk", "trunk_link", "primary", "secondary", "tertiary", "residential"):
            continue
        lg = utm_to_local_geom(rrow.geometry, ox, oy)
        if not isinstance(lg, LineString) or lg.length < 18.0:
            continue
        simp = lg.simplify(3.5, preserve_topology=True)
        pts = [[round(float(x), 1), round(float(z), 1)] for x, z in simp.coords]
        if len(pts) >= 2:
            map_roads.append({"hw": hw, "bridge": bool(rrow.get("is_bridge", False)), "pts": pts})

    map_water: list[dict[str, Any]] = []
    for _, wrow in water_gdf.iterrows():
        lg = utm_to_local_geom(wrow.geometry, ox, oy)
        if lg.is_empty:
            continue
        if isinstance(lg, (Polygon, MultiPolygon)):
            polys = list(lg.geoms) if isinstance(lg, MultiPolygon) else [lg]
            for p in polys:
                sp = p.simplify(4.0, preserve_topology=True)
                if isinstance(sp, Polygon) and sp.area >= 120.0:
                    pts = [[round(float(x), 1), round(float(z), 1)] for x, z in sp.exterior.coords]
                    map_water.append({"type": "poly", "name": str(wrow.get("name", "")), "pts": pts})
        elif isinstance(lg, LineString) and lg.length >= 25.0:
            sl = lg.simplify(5.0, preserve_topology=True)
            pts = [[round(float(x), 1), round(float(z), 1)] for x, z in sl.coords]
            map_water.append({"type": "line", "name": str(wrow.get("name", "")), "width": float(wrow.get("width_m", 14.0)), "pts": pts})

    # Server authoritative colliders: include all landmarks + major commercial/civic/arterial buildings (top ~650 by footprint/height)
    # so Colyseus 30Hz server tick remains sub-millisecond while enforcing true Bago urban cover!
    all_bldg_cols: list[tuple[float, dict[str, Any]]] = []
    for ch in manifest_chunks:
        if not ch["collisionJson"]:
            continue
        cdata = json.loads((out_root / ch["collisionJson"]).read_text(encoding="utf-8"))
        for b in cdata["boxes"]:
            if b["id"].startswith("lm_"):
                continue
            area_score = b["halfExtents"][0] * b["halfExtents"][2] * 4.0 + b["halfExtents"][1] * 8.0
            all_bldg_cols.append((area_score, b))
    all_bldg_cols.sort(key=lambda item: item[0], reverse=True)
    server_colliders = landmark_colliders + [item[1] for item in all_bldg_cols[:620]]

    shared_gen_dir = repo_root / "shared" / "generated"
    shared_gen_dir.mkdir(parents=True, exist_ok=True)
    server_bundle = {
        "mapId": args.section,
        "mapVersion": "1.0.0",
        "originWgs84": summary["origin_wgs84"],
        "playableBounds": manifest["playableBounds"],
        "heightfield": {
            "cols": int(ds_cols),
            "rows": int(ds_rows),
            "cellSizeM": float(cell * ds_step),
            "minX": min_x,
            "minZ": min_z,
            "waterSurfaceY": water_y,
            "heightsCm": ds_heights_cm,
        },
        "tacticalPoints": manifest["tacticalPoints"],
        "landmarks": [
            {
                "id": lm["id"],
                "name": lm["name"],
                "nameMy": lm["nameMy"],
                "category": lm["category"],
                "pos": lm["position"],
                "heightM": lm["verifiedHeightM"],
            }
            for lm in manifest_landmarks
        ],
        "roads2d": map_roads,
        "water2d": map_water,
        "serverColliders": server_colliders,
        "attributions": manifest["attributions"],
    }
    server_bundle_path = shared_gen_dir / f"{args.section}_{args.version}_server.json"
    bundle_json_str = json.dumps(server_bundle, separators=(",", ":"), ensure_ascii=False)
    server_bundle_path.write_text(bundle_json_str, encoding="utf-8")
    if args.section == "bago_east":
        ts_path = shared_gen_dir / "bagoEastServerData.ts"
        ts_path.write_text(
            "// Auto-generated from approved assets/maps/bago_east/aoi.geojson by tools/gis/build_buildings_landmarks.py\n"
            "// Do not hand-edit; re-run the GIS pipeline to regenerate.\n"
            "import type { GisServerMapBundle } from '../gisMapRegistry.js';\n\n"
            f"export const BAGO_EAST_V1_SERVER_BUNDLE: GisServerMapBundle = {bundle_json_str};\n",
            encoding="utf-8",
        )

    print(
        f"[DONE] Phase 4 complete! Manifest -> {manifest_path.relative_to(repo_root)} "
        f"| Server/2D bundle -> {server_bundle_path.relative_to(repo_root)} ({server_bundle_path.stat().st_size/1024:.1f} KB, "
        f"{len(server_colliders)} server colliders, {len(map_roads)} 2D roads, {len(map_water)} 2D water features)",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
