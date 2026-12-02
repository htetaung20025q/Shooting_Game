#!/usr/bin/env python3
"""
Minimal, spec-compliant glTF 2.0 Binary (.glb) builder using pure NumPy.
Supports multi-material meshes, vertex colors (COLOR_0), UVs (TEXCOORD_0),
explicit POSITION min/max bounds for Three.js frustum culling, and flat/smooth normals.
"""
from __future__ import annotations

import json
import pathlib
import struct
from dataclasses import dataclass, field
from typing import Any

import numpy as np


@dataclass
class MaterialSpec:
    name: str
    base_color: tuple[float, float, float, float]
    metallic: float = 0.05
    roughness: float = 0.82
    double_sided: bool = False
    alpha_mode: str = "OPAQUE"  # OPAQUE | BLEND | MASK
    emissive: tuple[float, float, float] | None = None


class MeshAccumulator:
    """Accumulates triangles for a single PBR material into flat arrays."""

    def __init__(self, material_name: str, use_vertex_colors: bool = False) -> None:
        self.material_name = material_name
        self.use_vertex_colors = use_vertex_colors
        self._pos: list[np.ndarray] = []
        self._norm: list[np.ndarray] = []
        self._uv: list[np.ndarray] = []
        self._col: list[np.ndarray] = []
        self._idx: list[np.ndarray] = []
        self._vert_count = 0

    @property
    def empty(self) -> bool:
        return self._vert_count == 0

    def add_indexed(
        self,
        positions: np.ndarray,
        normals: np.ndarray,
        uvs: np.ndarray,
        indices: np.ndarray,
        colors: np.ndarray | None = None,
    ) -> None:
        n = int(positions.shape[0])
        if n == 0 or indices.size == 0:
            return
        self._pos.append(np.asarray(positions, dtype=np.float32))
        self._norm.append(np.asarray(normals, dtype=np.float32))
        self._uv.append(np.asarray(uvs, dtype=np.float32))
        if self.use_vertex_colors:
            if colors is None:
                self._col.append(np.ones((n, 3), dtype=np.float32))
            else:
                self._col.append(np.asarray(colors, dtype=np.float32))
        self._idx.append(np.asarray(indices, dtype=np.uint32) + self._vert_count)
        self._vert_count += n

    def add_quad(
        self,
        p0: tuple[float, float, float],
        p1: tuple[float, float, float],
        p2: tuple[float, float, float],
        p3: tuple[float, float, float],
        uv_scale: float = 0.25,
        color: tuple[float, float, float] | None = None,
        uv_coords: tuple[tuple[float, float], tuple[float, float], tuple[float, float], tuple[float, float]] | None = None,
    ) -> None:
        v0 = np.array(p0, dtype=np.float32)
        v1 = np.array(p1, dtype=np.float32)
        v2 = np.array(p2, dtype=np.float32)
        v3 = np.array(p3, dtype=np.float32)
        e1 = v1 - v0
        e2 = v3 - v0
        n = np.cross(e1, e2)
        nlen = float(np.linalg.norm(n))
        if nlen < 1e-7:
            return
        n /= nlen
        pos = np.stack([v0, v1, v2, v3], axis=0)
        norm = np.tile(n, (4, 1))
        if uv_coords is not None:
            uv = np.array(uv_coords, dtype=np.float32)
        else:
            u_len = float(np.linalg.norm(e1)) * uv_scale
            v_len = float(np.linalg.norm(e2)) * uv_scale
            uv = np.array([[0.0, 0.0], [u_len, 0.0], [u_len, v_len], [0.0, v_len]], dtype=np.float32)
        idx = np.array([0, 1, 2, 0, 2, 3], dtype=np.uint32)
        cols = np.tile(np.array(color, dtype=np.float32), (4, 1)) if (self.use_vertex_colors and color) else None
        self.add_indexed(pos, norm, uv, idx, cols)

    def add_tri(
        self,
        p0: tuple[float, float, float],
        p1: tuple[float, float, float],
        p2: tuple[float, float, float],
        color: tuple[float, float, float] | None = None,
    ) -> None:
        v0 = np.array(p0, dtype=np.float32)
        v1 = np.array(p1, dtype=np.float32)
        v2 = np.array(p2, dtype=np.float32)
        n = np.cross(v1 - v0, v2 - v0)
        nlen = float(np.linalg.norm(n))
        if nlen < 1e-7:
            return
        n /= nlen
        pos = np.stack([v0, v1, v2], axis=0)
        norm = np.tile(n, (3, 1))
        uv = np.array([[0.0, 0.0], [1.0, 0.0], [0.5, 1.0]], dtype=np.float32)
        idx = np.array([0, 1, 2], dtype=np.uint32)
        cols = np.tile(np.array(color, dtype=np.float32), (3, 1)) if (self.use_vertex_colors and color) else None
        self.add_indexed(pos, norm, uv, idx, cols)

    def add_box(
        self,
        cx: float,
        cy: float,
        cz: float,
        sx: float,
        sy: float,
        sz: float,
        yaw: float = 0.0,
        color: tuple[float, float, float] | None = None,
    ) -> None:
        hx, hy, hz = sx * 0.5, sy * 0.5, sz * 0.5
        # 8 local corners
        corners = np.array(
            [
                [-hx, -hy, -hz],
                [hx, -hy, -hz],
                [hx, -hy, hz],
                [-hx, -hy, hz],
                [-hx, hy, -hz],
                [hx, hy, -hz],
                [hx, hy, hz],
                [-hx, hy, hz],
            ],
            dtype=np.float32,
        )
        if abs(yaw) > 1e-6:
            c, s = math.cos(yaw), math.sin(yaw)
            rot = np.array([[c, 0.0, s], [0.0, 1.0, 0.0], [-s, 0.0, c]], dtype=np.float32)
            corners = corners @ rot.T
        corners += np.array([cx, cy, cz], dtype=np.float32)
        # 6 outward CCW faces
        faces = [
            (4, 7, 6, 5),  # +Y top
            (0, 1, 2, 3),  # -Y bottom
            (3, 2, 6, 7),  # +Z front
            (1, 0, 4, 5),  # -Z back
            (2, 1, 5, 6),  # +X right
            (0, 3, 7, 4),  # -X left
        ]
        for a, b, c_i, d in faces:
            self.add_quad(
                tuple(corners[a]),
                tuple(corners[b]),
                tuple(corners[c_i]),
                tuple(corners[d]),
                color=color,
            )

    def add_cylinder_frustum(
        self,
        cx: float,
        y0: float,
        cz: float,
        r_bottom: float,
        r_top: float,
        height: float,
        segments: int = 12,
        color: tuple[float, float, float] | None = None,
        cap_top: bool = True,
    ) -> None:
        y1 = y0 + height
        angles = np.linspace(0.0, 2.0 * np.pi, segments, endpoint=False)
        for i in range(segments):
            a0 = float(angles[i])
            a1 = float(angles[(i + 1) % segments])
            c0, s0 = math.cos(a0), math.sin(a0)
            c1, s1 = math.cos(a1), math.sin(a1)
            b0 = (cx + r_bottom * c0, y0, cz + r_bottom * s0)
            b1 = (cx + r_bottom * c1, y0, cz + r_bottom * s1)
            t1 = (cx + r_top * c1, y1, cz + r_top * s1)
            t0 = (cx + r_top * c0, y1, cz + r_top * s0)
            if r_top > 1e-4:
                self.add_quad(b0, t0, t1, b1, color=color)
            else:
                self.add_tri(b0, (cx, y1, cz), b1, color=color)
        if cap_top and r_top > 1e-4:
            center = (cx, y1, cz)
            for i in range(segments):
                a0 = float(angles[i])
                a1 = float(angles[(i + 1) % segments])
                p0 = (cx + r_top * math.cos(a0), y1, cz + r_top * math.sin(a0))
                p1 = (cx + r_top * math.cos(a1), y1, cz + r_top * math.sin(a1))
                self.add_tri(center, p1, p0, color=color)

    def finalize(self) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray | None]:
        pos = np.concatenate(self._pos, axis=0)
        norm = np.concatenate(self._norm, axis=0)
        uv = np.concatenate(self._uv, axis=0)
        idx = np.concatenate(self._idx, axis=0)
        col = np.concatenate(self._col, axis=0) if self.use_vertex_colors else None
        return pos, norm, uv, idx, col


import math


def write_glb(
    out_path: pathlib.Path,
    materials: list[MaterialSpec],
    accumulators: list[MeshAccumulator],
    scene_name: str = "VanguardGisScene",
) -> dict[str, int]:
    """Packs non-empty MeshAccumulators into a single glTF 2.0 binary (.glb)."""
    non_empty = [acc for acc in accumulators if not acc.empty]
    if not non_empty:
        return {"vertices": 0, "triangles": 0, "primitives": 0, "bytes": 0}

    mat_index_by_name = {m.name: i for i, m in enumerate(materials)}

    gltf_materials: list[dict[str, Any]] = []
    for m in materials:
        md: dict[str, Any] = {
            "name": m.name,
            "pbrMetallicRoughness": {
                "baseColorFactor": [float(c) for c in m.base_color],
                "metallicFactor": float(m.metallic),
                "roughnessFactor": float(m.roughness),
            },
            "doubleSided": bool(m.double_sided),
        }
        if m.alpha_mode != "OPAQUE":
            md["alphaMode"] = m.alpha_mode
        if m.emissive is not None:
            md["emissiveFactor"] = [float(e) for e in m.emissive]
        gltf_materials.append(md)

    bin_chunks: list[bytes] = []
    bin_offset = 0
    buffer_views: list[dict[str, Any]] = []
    accessors: list[dict[str, Any]] = []
    primitives: list[dict[str, Any]] = []

    def append_buffer(raw_bytes: bytes, target: int) -> int:
        nonlocal bin_offset
        # 4-byte align
        pad = (4 - (len(raw_bytes) % 4)) % 4
        aligned = raw_bytes + (b"\x00" * pad)
        bv_idx = len(buffer_views)
        buffer_views.append(
            {
                "buffer": 0,
                "byteOffset": bin_offset,
                "byteLength": len(raw_bytes),
                "target": target,
            }
        )
        bin_chunks.append(aligned)
        bin_offset += len(aligned)
        return bv_idx

    total_verts = 0
    total_tris = 0

    for acc in non_empty:
        pos, norm, uv, idx, col = acc.finalize()
        v_count = int(pos.shape[0])
        i_count = int(idx.shape[0])
        total_verts += v_count
        total_tris += i_count // 3

        # POSITION (ARRAY_BUFFER = 34962, FLOAT = 5126)
        pos_bv = append_buffer(pos.astype("<f4").tobytes(), 34962)
        pos_acc = len(accessors)
        accessors.append(
            {
                "bufferView": pos_bv,
                "componentType": 5126,
                "count": v_count,
                "type": "VEC3",
                "min": [float(v) for v in pos.min(axis=0)],
                "max": [float(v) for v in pos.max(axis=0)],
            }
        )

        # NORMAL
        norm_bv = append_buffer(norm.astype("<f4").tobytes(), 34962)
        norm_acc = len(accessors)
        accessors.append(
            {
                "bufferView": norm_bv,
                "componentType": 5126,
                "count": v_count,
                "type": "VEC3",
            }
        )

        # TEXCOORD_0
        uv_bv = append_buffer(uv.astype("<f4").tobytes(), 34962)
        uv_acc = len(accessors)
        accessors.append(
            {
                "bufferView": uv_bv,
                "componentType": 5126,
                "count": v_count,
                "type": "VEC2",
            }
        )

        attrs: dict[str, int] = {
            "POSITION": pos_acc,
            "NORMAL": norm_acc,
            "TEXCOORD_0": uv_acc,
        }

        if col is not None:
            col_bv = append_buffer(col.astype("<f4").tobytes(), 34962)
            col_acc = len(accessors)
            accessors.append(
                {
                    "bufferView": col_bv,
                    "componentType": 5126,
                    "count": v_count,
                    "type": "VEC3",
                }
            )
            attrs["COLOR_0"] = col_acc

        # INDICES (ELEMENT_ARRAY_BUFFER = 34963; use UINT16=5123 if <65535 else UINT32=5125)
        if v_count < 65535:
            idx_bv = append_buffer(idx.astype("<u2").tobytes(), 34963)
            idx_comp = 5123
        else:
            idx_bv = append_buffer(idx.astype("<u4").tobytes(), 34963)
            idx_comp = 5125
        idx_acc = len(accessors)
        accessors.append(
            {
                "bufferView": idx_bv,
                "componentType": idx_comp,
                "count": i_count,
                "type": "SCALAR",
            }
        )

        primitives.append(
            {
                "attributes": attrs,
                "indices": idx_acc,
                "material": mat_index_by_name[acc.material_name],
                "mode": 4,
            }
        )

    bin_body = b"".join(bin_chunks)
    gltf = {
        "asset": {"version": "2.0", "generator": "VanguardGisGlbBuilder/1.0"},
        "scene": 0,
        "scenes": [{"name": scene_name, "nodes": [0]}],
        "nodes": [{"name": f"{scene_name}_Mesh", "mesh": 0}],
        "meshes": [{"name": f"{scene_name}_Mesh", "primitives": primitives}],
        "materials": gltf_materials,
        "bufferViews": buffer_views,
        "accessors": accessors,
        "buffers": [{"byteLength": len(bin_body)}],
    }
    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    json_pad = (4 - (len(json_bytes) % 4)) % 4
    json_chunk = json_bytes + (b" " * json_pad)

    total_len = 12 + 8 + len(json_chunk) + 8 + len(bin_body)
    header = struct.pack("<III", 0x46546C67, 2, total_len)
    chunk0_hdr = struct.pack("<II", len(json_chunk), 0x4E4F534A)
    chunk1_hdr = struct.pack("<II", len(bin_body), 0x004E4942)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(header + chunk0_hdr + json_chunk + chunk1_hdr + bin_body)
    return {
        "vertices": total_verts,
        "triangles": total_tris,
        "primitives": len(primitives),
        "bytes": total_len,
    }
