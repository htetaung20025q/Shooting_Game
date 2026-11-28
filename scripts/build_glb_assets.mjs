#!/usr/bin/env node
/**
 * Deterministic Offline CAD Binary GLTF 2.0 (.glb) & PBR Texture Map Compiler
 * Generates articulated multi-node 3D weapon models, rigged tactical operator,
 * battlefield vehicles/props, and tileable Albedo/Normal/Roughness PNG textures.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MODELS_DIR = path.resolve(__dirname, '../frontend/public/assets/models');
const TEXTURES_DIR = path.resolve(__dirname, '../frontend/public/assets/textures');

fs.mkdirSync(MODELS_DIR, { recursive: true });
fs.mkdirSync(TEXTURES_DIR, { recursive: true });

// ============================================================================
// 1. Geometry & Parametric CAD Mesh Primitives (Beveled, Smooth-Normal, UVed)
// ============================================================================
class MeshPartBuilder {
  constructor() {
    this.positions = [];
    this.normals = [];
    this.uvs = [];
    this.indices = [];
  }

  pushVertex(px, py, pz, nx, ny, nz, u, v) {
    const idx = this.positions.length / 3;
    this.positions.push(px, py, pz);
    const len = Math.hypot(nx, ny, nz) || 1;
    this.normals.push(nx / len, ny / len, nz / len);
    this.uvs.push(u, v);
    return idx;
  }

  /**
   * Emits a triangle guaranteed to wind Counter-Clockwise (CCW) along the vertex outward normal!
   * Prevents inside-out backface culling on any lofted limb, cylinder, or ellipsoid.
   */
  pushAlignedTriangle(i0, i1, i2) {
    const p0x = this.positions[i0 * 3], p0y = this.positions[i0 * 3 + 1], p0z = this.positions[i0 * 3 + 2];
    const p1x = this.positions[i1 * 3], p1y = this.positions[i1 * 3 + 1], p1z = this.positions[i1 * 3 + 2];
    const p2x = this.positions[i2 * 3], p2y = this.positions[i2 * 3 + 1], p2z = this.positions[i2 * 3 + 2];
    const ax = p1x - p0x, ay = p1y - p0y, az = p1z - p0z;
    const bx = p2x - p0x, by = p2y - p0y, bz = p2z - p0z;
    const fnx = ay * bz - az * by;
    const fny = az * bx - ax * bz;
    const fnz = ax * by - ay * bx;
    const avNx = this.normals[i0 * 3] + this.normals[i1 * 3] + this.normals[i2 * 3];
    const avNy = this.normals[i0 * 3 + 1] + this.normals[i1 * 3 + 1] + this.normals[i2 * 3 + 1];
    const avNz = this.normals[i0 * 3 + 2] + this.normals[i1 * 3 + 2] + this.normals[i2 * 3 + 2];
    if (fnx * avNx + fny * avNy + fnz * avNz < 0) {
      this.indices.push(i0, i2, i1);
    } else {
      this.indices.push(i0, i1, i2);
    }
  }

  addQuad(v0, v1, v2, v3, uScale = 1, vScale = 1) {
    const ax = v1[0] - v0[0], ay = v1[1] - v0[1], az = v1[2] - v0[2];
    const bx = v2[0] - v0[0], by = v2[1] - v0[1], bz = v2[2] - v0[2];
    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;
    const i0 = this.pushVertex(v0[0], v0[1], v0[2], nx, ny, nz, 0, 0);
    const i1 = this.pushVertex(v1[0], v1[1], v1[2], nx, ny, nz, uScale, 0);
    const i2 = this.pushVertex(v2[0], v2[1], v2[2], nx, ny, nz, uScale, vScale);
    const i3 = this.pushVertex(v3[0], v3[1], v3[2], nx, ny, nz, 0, vScale);
    this.pushAlignedTriangle(i0, i1, i2);
    this.pushAlignedTriangle(i0, i2, i3);
  }

  /**
   * Chamfered / Beveled Tactical Box (avoids sharp placeholder cubes)
   */
  addChamferBox(cx, cy, cz, sx, sy, sz, bevel = 0.004, rotX = 0, rotY = 0, rotZ = 0) {
    const hx = sx * 0.5;
    const hy = sy * 0.5;
    const hz = sz * 0.5;
    const b = Math.min(bevel, hx * 0.35, hy * 0.35, hz * 0.35);
    const ix = hx - b;
    const iy = hy - b;
    const iz = hz - b;

    const xform = (x, y, z) => {
      let rx = x, ry = y, rz = z;
      if (rotX !== 0) {
        const c = Math.cos(rotX), s = Math.sin(rotX);
        const ny = ry * c - rz * s, nz = ry * s + rz * c;
        ry = ny; rz = nz;
      }
      if (rotY !== 0) {
        const c = Math.cos(rotY), s = Math.sin(rotY);
        const nx = rx * c + rz * s, nz = -rx * s + rz * c;
        rx = nx; rz = nz;
      }
      if (rotZ !== 0) {
        const c = Math.cos(rotZ), s = Math.sin(rotZ);
        const nx = rx * c - ry * s, ny = rx * s + ry * c;
        rx = nx; ry = ny;
      }
      return [cx + rx, cy + ry, cz + rz];
    };

    // 6 Primary Faces
    // Front (+Z) & Back (-Z)
    this.addQuad(xform(-ix, -iy, hz), xform(ix, -iy, hz), xform(ix, iy, hz), xform(-ix, iy, hz), sx * 4, sy * 4);
    this.addQuad(xform(ix, -iy, -hz), xform(-ix, -iy, -hz), xform(-ix, iy, -hz), xform(ix, iy, -hz), sx * 4, sy * 4);
    // Right (+X) & Left (-X)
    this.addQuad(xform(hx, -iy, iz), xform(hx, -iy, -iz), xform(hx, iy, -iz), xform(hx, iy, iz), sz * 4, sy * 4);
    this.addQuad(xform(-hx, -iy, -iz), xform(-hx, -iy, iz), xform(-hx, iy, iz), xform(-hx, iy, -iz), sz * 4, sy * 4);
    // Top (+Y) & Bottom (-Y)
    this.addQuad(xform(-ix, hy, iz), xform(ix, hy, iz), xform(ix, hy, -iz), xform(-ix, hy, -iz), sx * 4, sz * 4);
    this.addQuad(xform(-ix, -hy, -iz), xform(ix, -hy, -iz), xform(ix, -hy, iz), xform(-ix, -hy, iz), sx * 4, sz * 4);

    if (b > 0.0002) {
      // 12 Bevel Edge Strips
      // Top edges
      this.addQuad(xform(-ix, iy, hz), xform(ix, iy, hz), xform(ix, hy, iz), xform(-ix, hy, iz));
      this.addQuad(xform(ix, iy, -hz), xform(-ix, iy, -hz), xform(-ix, hy, -iz), xform(ix, hy, -iz));
      this.addQuad(xform(hx, iy, iz), xform(hx, iy, -iz), xform(ix, hy, -iz), xform(ix, hy, iz));
      this.addQuad(xform(-hx, iy, -iz), xform(-hx, iy, iz), xform(-ix, hy, iz), xform(-ix, hy, -iz));
      // Bottom edges
      this.addQuad(xform(-ix, -hy, iz), xform(ix, -hy, iz), xform(ix, -iy, hz), xform(-ix, -iy, hz));
      this.addQuad(xform(ix, -hy, -iz), xform(-ix, -hy, -iz), xform(-ix, -iy, -hz), xform(ix, -iy, -hz));
      this.addQuad(xform(ix, -hy, iz), xform(ix, -hy, -iz), xform(hx, -iy, -iz), xform(hx, -iy, iz));
      this.addQuad(xform(-ix, -hy, -iz), xform(-ix, -hy, iz), xform(-hx, -iy, iz), xform(-hx, -iy, -iz));
      // Vertical edges
      this.addQuad(xform(ix, -iy, hz), xform(hx, -iy, iz), xform(hx, iy, iz), xform(ix, iy, hz));
      this.addQuad(xform(hx, -iy, -iz), xform(ix, -iy, -hz), xform(ix, iy, -hz), xform(hx, iy, -iz));
      this.addQuad(xform(-ix, -iy, -hz), xform(-hx, -iy, -iz), xform(-hx, iy, -iz), xform(-ix, iy, -hz));
      this.addQuad(xform(-hx, -iy, iz), xform(-ix, -iy, hz), xform(-ix, iy, hz), xform(-hx, iy, iz));

      // 8 Corner Triangles
      const corners = [
        [[ix, hy, iz], [ix, iy, hz], [hx, iy, iz]],
        [[-ix, hy, iz], [-hx, iy, iz], [-ix, iy, hz]],
        [[ix, hy, -iz], [hx, iy, -iz], [ix, iy, -hz]],
        [[-ix, hy, -iz], [-ix, iy, -hz], [-hx, iy, -iz]],
        [[ix, -hy, iz], [hx, -iy, iz], [ix, -iy, hz]],
        [[-ix, -hy, iz], [-ix, -iy, hz], [-hx, -iy, iz]],
        [[ix, -hy, -iz], [ix, -iy, -hz], [hx, -iy, -iz]],
        [[-ix, -hy, -iz], [-hx, -iy, -iz], [-ix, -iy, -hz]],
      ];
      for (const [c0, c1, c2] of corners) {
        const p0 = xform(...c0), p1 = xform(...c1), p2 = xform(...c2);
        const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
        const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
        const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        const i0 = this.pushVertex(p0[0], p0[1], p0[2], nx, ny, nz, 0, 0);
        const i1 = this.pushVertex(p1[0], p1[1], p1[2], nx, ny, nz, 1, 0);
        const i2 = this.pushVertex(p2[0], p2[1], p2[2], nx, ny, nz, 0.5, 1);
        this.indices.push(i0, i1, i2);
      }
    }
  }

  /**
   * Smooth Cylindrical / Tapered Barrel or Tube along Z, Y, or X axis
   */
  addCylinder(cx, cy, cz, r0, r1, length, segments = 20, axis = 'z', hollowRatio = 0) {
    const half = length * 0.5;
    const mapAxis = (u, v, w) => {
      if (axis === 'z') return [cx + u, cy + v, cz + w];
      if (axis === 'y') return [cx + u, cy + w, cz - v];
      return [cx + w, cy + v, cz - u];
    };
    const mapNorm = (u, v, w) => {
      if (axis === 'z') return [u, v, w];
      if (axis === 'y') return [u, w, -v];
      return [w, v, -u];
    };

    const ring0 = [];
    const ring1 = [];
    const slope = (r0 - r1) / (length || 1);
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const p0 = mapAxis(ca * r0, sa * r0, -half);
      const p1 = mapAxis(ca * r1, sa * r1, half);
      const n = mapNorm(ca, sa, slope);
      ring0.push(this.pushVertex(p0[0], p0[1], p0[2], n[0], n[1], n[2], i / segments, 0));
      ring1.push(this.pushVertex(p1[0], p1[1], p1[2], n[0], n[1], n[2], i / segments, 1));
    }
    for (let i = 0; i < segments; i++) {
      this.pushAlignedTriangle(ring0[i], ring1[i], ring1[i + 1]);
      this.pushAlignedTriangle(ring0[i], ring1[i + 1], ring0[i + 1]);
    }

    // End caps (or hollow bore ring for barrels/scopes)
    const ir0 = r0 * hollowRatio;
    const ir1 = r1 * hollowRatio;
    for (const [zOff, rOut, rIn, dir] of [[-half, r0, ir0, -1], [half, r1, ir1, 1]]) {
      const nCap = mapNorm(0, 0, dir);
      if (rIn <= 0.0001) {
        const cPos = mapAxis(0, 0, zOff);
        const cIdx = this.pushVertex(cPos[0], cPos[1], cPos[2], nCap[0], nCap[1], nCap[2], 0.5, 0.5);
        const capVerts = [];
        for (let i = 0; i <= segments; i++) {
          const a = (i / segments) * Math.PI * 2;
          const p = mapAxis(Math.cos(a) * rOut, Math.sin(a) * rOut, zOff);
          capVerts.push(this.pushVertex(p[0], p[1], p[2], nCap[0], nCap[1], nCap[2], 0.5 + 0.5 * Math.cos(a), 0.5 + 0.5 * Math.sin(a)));
        }
        for (let i = 0; i < segments; i++) {
          this.pushAlignedTriangle(cIdx, capVerts[i], capVerts[i + 1]);
        }
      } else {
        const outRing = [], inRing = [];
        for (let i = 0; i <= segments; i++) {
          const a = (i / segments) * Math.PI * 2;
          const ca = Math.cos(a), sa = Math.sin(a);
          const po = mapAxis(ca * rOut, sa * rOut, zOff);
          const pi = mapAxis(ca * rIn, sa * rIn, zOff);
          outRing.push(this.pushVertex(po[0], po[1], po[2], nCap[0], nCap[1], nCap[2], 0, 0));
          inRing.push(this.pushVertex(pi[0], pi[1], pi[2], nCap[0], nCap[1], nCap[2], 1, 1));
        }
        for (let i = 0; i < segments; i++) {
          this.pushAlignedTriangle(inRing[i], outRing[i], outRing[i + 1]);
          this.pushAlignedTriangle(inRing[i], outRing[i + 1], inRing[i + 1]);
        }
      }
    }
  }

  /**
   * Machined Picatinny Rail Lugs along Z
   */
  addPicatinnyRail(cx, cy, czStart, czEnd, width = 0.021) {
    const len = Math.abs(czEnd - czStart);
    const midZ = (czStart + czEnd) * 0.5;
    this.addChamferBox(cx, cy, midZ, width, 0.005, len, 0.001);
    const step = 0.01;
    const minZ = Math.min(czStart, czEnd) + 0.004;
    const maxZ = Math.max(czStart, czEnd) - 0.004;
    for (let z = minZ; z <= maxZ; z += step) {
      this.addChamferBox(cx, cy + 0.004, z, width * 1.08, 0.004, 0.0052, 0.0008);
    }
  }

  /**
   * Curved STANAG Rifle Magazine
   */
  addCurvedMagazine(cx, cyTop, czTop, width, depth, length, curveAngle = 0.26) {
    const slices = 7;
    let curY = cyTop;
    let curZ = czTop;
    const segLen = length / slices;
    for (let i = 0; i < slices; i++) {
      const t = (i + 0.5) / slices;
      const pitch = curveAngle * t;
      curY -= Math.cos(pitch) * segLen;
      curZ -= Math.sin(pitch) * segLen;
      this.addChamferBox(cx, curY + segLen * 0.5, curZ, width, segLen * 1.08, depth, 0.002, pitch, 0, 0);
      // Reinforcing rib
      this.addChamferBox(cx, curY + segLen * 0.5, curZ, width * 1.06, 0.003, depth * 0.75, 0.0008, pitch, 0, 0);
    }
  }

  /**
   * Sphere / Dome (for ballistic helmets, joints, grenades)
   */
  addEllipsoid(cx, cy, cz, rx, ry, rz, latSeg = 12, lonSeg = 18, yMinRatio = -1, yMaxRatio = 1) {
    const rings = [];
    for (let i = 0; i <= latSeg; i++) {
      const v = i / latSeg;
      const sinPhi = yMinRatio + (yMaxRatio - yMinRatio) * v;
      const phi = Math.asin(Math.max(-1, Math.min(1, sinPhi)));
      const cosPhi = Math.cos(phi);
      const row = [];
      for (let j = 0; j <= lonSeg; j++) {
        const u = j / lonSeg;
        const theta = u * Math.PI * 2;
        const nx = cosPhi * Math.cos(theta);
        const ny = Math.sin(phi);
        const nz = cosPhi * Math.sin(theta);
        row.push(this.pushVertex(cx + nx * rx, cy + ny * ry, cz + nz * rz, nx / rx, ny / ry, nz / rz, u, v));
      }
      rings.push(row);
    }
    for (let i = 0; i < latSeg; i++) {
      for (let j = 0; j < lonSeg; j++) {
        const a = rings[i][j], b = rings[i][j + 1];
        const c = rings[i + 1][j + 1], d = rings[i + 1][j];
        this.pushAlignedTriangle(a, b, c);
        this.pushAlignedTriangle(a, c, d);
      }
    }
  }

  /**
   * UV-Mapped Embroidered Military Flag / Insignia Patch Card (u: 0..1 left-to-right, v: 0..1 bottom-to-top)
   */
  addFlagPatchCard(cx, cy, cz, facing, width, height) {
    const hw = width * 0.5;
    const hh = height * 0.5;
    if (facing === '-x') {
      const a = this.pushVertex(cx, cy - hh, cz - hw, -1, 0, 0, 0, 0);
      const b = this.pushVertex(cx, cy - hh, cz + hw, -1, 0, 0, 1, 0);
      const c = this.pushVertex(cx, cy + hh, cz + hw, -1, 0, 0, 1, 1);
      const d = this.pushVertex(cx, cy + hh, cz - hw, -1, 0, 0, 0, 1);
      this.pushAlignedTriangle(a, b, c);
      this.pushAlignedTriangle(a, c, d);
    } else if (facing === '+x') {
      const a = this.pushVertex(cx, cy - hh, cz + hw, 1, 0, 0, 0, 0);
      const b = this.pushVertex(cx, cy - hh, cz - hw, 1, 0, 0, 1, 0);
      const c = this.pushVertex(cx, cy + hh, cz - hw, 1, 0, 0, 1, 1);
      const d = this.pushVertex(cx, cy + hh, cz + hw, 1, 0, 0, 0, 1);
      this.pushAlignedTriangle(a, b, c);
      this.pushAlignedTriangle(a, c, d);
    } else {
      // '-z' forward-facing helmet / chest plate patch
      const a = this.pushVertex(cx + hw, cy - hh, cz, 0, 0, -1, 0, 0);
      const b = this.pushVertex(cx - hw, cy - hh, cz, 0, 0, -1, 1, 0);
      const c = this.pushVertex(cx - hw, cy + hh, cz, 0, 0, -1, 1, 1);
      const d = this.pushVertex(cx + hw, cy + hh, cz, 0, 0, -1, 0, 1);
      this.pushAlignedTriangle(a, b, c);
      this.pushAlignedTriangle(a, c, d);
    }
  }

  /**
   * Subdivided Two-Sided Waving Flag Banner Mesh (u: 0 at pole -> 1 at fly tip, v: 0 bottom -> 1 top)
   */
  addSubdividedBanner(poleX, bottomY, zCenter, width, height, segsU = 14, segsV = 6) {
    for (const sideSign of [1, -1]) {
      const grid = [];
      for (let iv = 0; iv <= segsV; iv++) {
        const v = iv / segsV;
        const py = bottomY + v * height;
        const row = [];
        for (let iu = 0; iu <= segsU; iu++) {
          const u = iu / segsU;
          const px = poleX + u * width;
          const pz = zCenter + sideSign * 0.0025;
          const uTex = sideSign > 0 ? u : 1 - u;
          row.push(this.pushVertex(px, py, pz, 0, 0, sideSign, uTex, v));
        }
        grid.push(row);
      }
      for (let iv = 0; iv < segsV; iv++) {
        for (let iu = 0; iu < segsU; iu++) {
          const a = grid[iv][iu];
          const b = grid[iv][iu + 1];
          const c = grid[iv + 1][iu + 1];
          const d = grid[iv + 1][iu];
          this.pushAlignedTriangle(a, b, c);
          this.pushAlignedTriangle(a, c, d);
        }
      }
    }
  }

  /**
   * Continuous Smooth-Normal Organic Lofted Mesh along Cross-Section Rings!
   * Used for anatomical 3D human torsos, shoulders, muscular limbs, and tapered warheads.
   * sections: Array of { x, y, z, rx, rz, uScale?, vCoord? }
   */
  addLoftedLimb(sections, radialSegs = 16, capEnds = true) {
    if (sections.length < 2) return;
    const rings = [];
    for (let s = 0; s < sections.length; s++) {
      const sec = sections[s];
      const prev = sections[Math.max(0, s - 1)];
      const next = sections[Math.min(sections.length - 1, s + 1)];
      const dy = (next.y - prev.y) || 0.001;
      const drx = (prev.rx - next.rx) / dy;
      const drz = (prev.rz - next.rz) / dy;
      const v = sec.vCoord !== undefined ? sec.vCoord : s / (sections.length - 1);
      const row = [];
      for (let j = 0; j <= radialSegs; j++) {
        const u = j / radialSegs;
        const theta = u * Math.PI * 2;
        const ct = Math.cos(theta);
        const st = Math.sin(theta);
        const px = sec.x + ct * sec.rx;
        const py = sec.y + (sec.ryOffset ? st * sec.ryOffset : 0);
        const pz = sec.z + st * sec.rz;
        const nx = ct / Math.max(0.01, sec.rx);
        const nz = st / Math.max(0.01, sec.rz);
        const ny = (ct * drx + st * drz) * 0.5;
        row.push(this.pushVertex(px, py, pz, nx, ny, nz, u * 2.0, v * 2.0));
      }
      rings.push(row);
    }
    for (let s = 0; s < sections.length - 1; s++) {
      for (let j = 0; j < radialSegs; j++) {
        const a = rings[s][j], b = rings[s][j + 1];
        const c = rings[s + 1][j + 1], d = rings[s + 1][j];
        this.pushAlignedTriangle(a, d, c);
        this.pushAlignedTriangle(a, c, b);
      }
    }
    if (capEnds) {
      const yAscending = sections[sections.length - 1].y >= sections[0].y;
      for (const [sec, ring, dir] of [
        [sections[0], rings[0], yAscending ? -1 : 1],
        [sections[sections.length - 1], rings[rings.length - 1], yAscending ? 1 : -1],
      ]) {
        const cIdx = this.pushVertex(sec.x, sec.y, sec.z, 0, dir, 0, 0.5, 0.5);
        for (let j = 0; j < radialSegs; j++) {
          this.pushAlignedTriangle(cIdx, ring[j], ring[j + 1]);
        }
      }
    }
  }

  /**
   * Smooth Organic Lofted Forearm/Barrel along Z-axis!
   */
  addLoftedZ(sections, radialSegs = 14, capEnds = true) {
    if (sections.length < 2) return;
    const rings = [];
    for (let s = 0; s < sections.length; s++) {
      const sec = sections[s];
      const v = s / (sections.length - 1);
      const row = [];
      for (let j = 0; j <= radialSegs; j++) {
        const u = j / radialSegs;
        const theta = u * Math.PI * 2;
        const ct = Math.cos(theta);
        const st = Math.sin(theta);
        const px = sec.x + ct * sec.rx;
        const py = sec.y + st * sec.ry;
        const pz = sec.z;
        row.push(this.pushVertex(px, py, pz, ct / Math.max(0.01, sec.rx), st / Math.max(0.01, sec.ry), 0, u * 2.0, v * 2.0));
      }
      rings.push(row);
    }
    for (let s = 0; s < sections.length - 1; s++) {
      for (let j = 0; j < radialSegs; j++) {
        const a = rings[s][j], b = rings[s][j + 1];
        const c = rings[s + 1][j + 1], d = rings[s + 1][j];
        this.pushAlignedTriangle(a, d, c);
        this.pushAlignedTriangle(a, c, b);
      }
    }
    if (capEnds) {
      const zAscending = sections[sections.length - 1].z >= sections[0].z;
      for (const [sec, ring, dir] of [
        [sections[0], rings[0], zAscending ? -1 : 1],
        [sections[sections.length - 1], rings[rings.length - 1], zAscending ? 1 : -1],
      ]) {
        const cIdx = this.pushVertex(sec.x, sec.y, sec.z, 0, 0, dir, 0.5, 0.5);
        for (let j = 0; j < radialSegs; j++) {
          this.pushAlignedTriangle(cIdx, ring[j], ring[j + 1]);
        }
      }
    }
  }
}

// ============================================================================
// 2. Binary GLB (GLTF 2.0) Serializer
// ============================================================================
class GlbSceneBuilder {
  constructor() {
    this.materials = [];
    this.nodes = [];
    this.meshes = [];
    this.rootNodes = [];
  }

  addMaterial(name, baseColor, metallic = 0.2, roughness = 0.5, emissive = [0, 0, 0], alphaBlend = false) {
    const idx = this.materials.length;
    const mat = {
      name,
      pbrMetallicRoughness: {
        baseColorFactor: baseColor,
        metallicFactor: metallic,
        roughnessFactor: roughness,
      },
      emissiveFactor: emissive,
    };
    if (alphaBlend) {
      mat.alphaMode = 'BLEND';
      mat.doubleSided = true;
    }
    this.materials.push(mat);
    return idx;
  }

  /**
   * Adds a named node with optional mesh primitives ([{ part, material }]) and transform
   */
  addNode(name, primitives = [], options = {}) {
    const nodeIdx = this.nodes.length;
    const node = { name };
    if (options.translation) node.translation = options.translation;
    if (options.rotation) node.rotation = options.rotation;
    if (options.scale) node.scale = options.scale;
    if (options.children && options.children.length > 0) node.children = options.children;

    if (primitives.length > 0) {
      const meshIdx = this.meshes.length;
      this.meshes.push({ name: `${name}_Mesh`, _primitives: primitives });
      node.mesh = meshIdx;
    }

    this.nodes.push(node);
    if (options.isRoot !== false) {
      this.rootNodes.push(nodeIdx);
    }
    return nodeIdx;
  }

  writeGlb(filePath) {
    const bufferViews = [];
    const accessors = [];
    const binChunks = [];
    let byteOffset = 0;

    const appendBuffer = (typedArray, target) => {
      const raw = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
      const pad = (4 - (raw.length % 4)) % 4;
      const padded = pad > 0 ? Buffer.concat([raw, Buffer.alloc(pad)]) : raw;
      const viewIdx = bufferViews.length;
      bufferViews.push({
        buffer: 0,
        byteOffset,
        byteLength: raw.length,
        target,
      });
      binChunks.push(padded);
      byteOffset += padded.length;
      return viewIdx;
    };

    const gltfMeshes = this.meshes.map((m) => {
      const gltfPrims = m._primitives.map(({ part, material }) => {
        const posArr = new Float32Array(part.positions);
        const normArr = new Float32Array(part.normals);
        const uvArr = new Float32Array(part.uvs);
        const useU32 = part.positions.length / 3 > 65535;
        const idxArr = useU32 ? new Uint32Array(part.indices) : new Uint16Array(part.indices);

        // Compile-time mathematical verification: 0 inside-out triangles allowed!
        for (let t = 0; t < idxArr.length; t += 3) {
          const i0 = idxArr[t], i1 = idxArr[t + 1], i2 = idxArr[t + 2];
          const ax = posArr[i1 * 3] - posArr[i0 * 3];
          const ay = posArr[i1 * 3 + 1] - posArr[i0 * 3 + 1];
          const az = posArr[i1 * 3 + 2] - posArr[i0 * 3 + 2];
          const bx = posArr[i2 * 3] - posArr[i0 * 3];
          const by = posArr[i2 * 3 + 1] - posArr[i0 * 3 + 1];
          const bz = posArr[i2 * 3 + 2] - posArr[i0 * 3 + 2];
          const fnx = ay * bz - az * by;
          const fny = az * bx - ax * bz;
          const fnz = ax * by - ay * bx;
          if (Math.hypot(fnx, fny, fnz) < 1e-9) continue;
          const vnx = normArr[i0 * 3] + normArr[i1 * 3] + normArr[i2 * 3];
          const vny = normArr[i0 * 3 + 1] + normArr[i1 * 3 + 1] + normArr[i2 * 3 + 1];
          const vnz = normArr[i0 * 3 + 2] + normArr[i1 * 3 + 2] + normArr[i2 * 3 + 2];
          if (fnx * vnx + fny * vny + fnz * vnz < -1e-6) {
            throw new Error(`Inverted triangle detected in ${filePath} (${m.name})`);
          }
        }

        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
        for (let i = 0; i < posArr.length; i += 3) {
          if (posArr[i] < minX) minX = posArr[i];
          if (posArr[i + 1] < minY) minY = posArr[i + 1];
          if (posArr[i + 2] < minZ) minZ = posArr[i + 2];
          if (posArr[i] > maxX) maxX = posArr[i];
          if (posArr[i + 1] > maxY) maxY = posArr[i + 1];
          if (posArr[i + 2] > maxZ) maxZ = posArr[i + 2];
        }

        const posView = appendBuffer(posArr, 34962);
        const normView = appendBuffer(normArr, 34962);
        const uvView = appendBuffer(uvArr, 34962);
        const idxView = appendBuffer(idxArr, 34963);

        const posAcc = accessors.length;
        accessors.push({
          bufferView: posView,
          componentType: 5126,
          count: posArr.length / 3,
          type: 'VEC3',
          min: [minX, minY, minZ],
          max: [maxX, maxY, maxZ],
        });
        const normAcc = accessors.length;
        accessors.push({
          bufferView: normView,
          componentType: 5126,
          count: normArr.length / 3,
          type: 'VEC3',
        });
        const uvAcc = accessors.length;
        accessors.push({
          bufferView: uvView,
          componentType: 5126,
          count: uvArr.length / 2,
          type: 'VEC2',
        });
        const idxAcc = accessors.length;
        accessors.push({
          bufferView: idxView,
          componentType: useU32 ? 5125 : 5123,
          count: idxArr.length,
          type: 'SCALAR',
        });

        return {
          attributes: { POSITION: posAcc, NORMAL: normAcc, TEXCOORD_0: uvAcc },
          indices: idxAcc,
          material,
        };
      });
      return { name: m.name, primitives: gltfPrims };
    });

    const gltf = {
      asset: { version: '2.0', generator: 'Vanguard-CAD-GLB-Compiler-1.0' },
      scene: 0,
      scenes: [{ name: 'RootScene', nodes: this.rootNodes }],
      nodes: this.nodes,
      meshes: gltfMeshes,
      materials: this.materials,
      accessors,
      bufferViews,
      buffers: [{ byteLength: byteOffset }],
    };

    const jsonRaw = Buffer.from(JSON.stringify(gltf), 'utf8');
    const jsonPad = (4 - (jsonRaw.length % 4)) % 4;
    const jsonChunk = jsonPad > 0
      ? Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)])
      : jsonRaw;

    const binBuffer = Buffer.concat(binChunks);
    const totalLength = 12 + 8 + jsonChunk.length + 8 + binBuffer.length;

    const header = Buffer.alloc(12);
    header.writeUInt32LE(0x46546c67, 0); // "glTF"
    header.writeUInt32LE(2, 4);          // version 2
    header.writeUInt32LE(totalLength, 8);

    const jsonHeader = Buffer.alloc(8);
    jsonHeader.writeUInt32LE(jsonChunk.length, 0);
    jsonHeader.writeUInt32LE(0x4e4f534a, 4); // "JSON"

    const binHeader = Buffer.alloc(8);
    binHeader.writeUInt32LE(binBuffer.length, 0);
    binHeader.writeUInt32LE(0x004e4942, 4); // "BIN\0"

    fs.writeFileSync(filePath, Buffer.concat([header, jsonHeader, jsonChunk, binHeader, binBuffer]));
  }
}

// ============================================================================
// 3. Weapon Models (Right-handed view convention: -Z forward muzzle, +Y up)
// ============================================================================
function createWeaponMaterials(scene) {
  return {
    gunmetal: scene.addMaterial('ParkerizedGunmetal', [0.16, 0.175, 0.19, 1.0], 0.88, 0.34),
    darkSteel: scene.addMaterial('ForgedBarrelSteel', [0.1, 0.11, 0.125, 1.0], 0.94, 0.26),
    polymer: scene.addMaterial('MatteTacticalPolymer', [0.09, 0.095, 0.1, 1.0], 0.08, 0.74),
    fdeTan: scene.addMaterial('CoyoteFDEPolymer', [0.38, 0.32, 0.23, 1.0], 0.12, 0.68),
    chromeBolt: scene.addMaterial('NitrideBoltCarrier', [0.42, 0.44, 0.47, 1.0], 0.95, 0.18),
    brass: scene.addMaterial('CartridgeBrass', [0.78, 0.61, 0.24, 1.0], 0.92, 0.24),
    opticGlass: scene.addMaterial('CollimatorLens', [0.08, 0.35, 0.42, 0.28], 0.1, 0.06, [0.0, 0.08, 0.1], true),
    reticleGlow: scene.addMaterial('ReticleEmitter', [1.0, 0.22, 0.12, 0.95], 0.0, 0.1, [2.4, 0.35, 0.15], true),
    tritium: scene.addMaterial('TritiumSightDot', [0.2, 1.0, 0.45, 1.0], 0.0, 0.15, [0.35, 1.8, 0.55]),
  };
}

function buildM4A1() {
  const s = new GlbSceneBuilder();
  const m = createWeaponMaterials(s);

  // Receiver + M-LOK Handguard + Barrel + SOPMOD Stock + Holographic Sight Housing
  const metal = new MeshPartBuilder();
  const poly = new MeshPartBuilder();
  const fde = new MeshPartBuilder();
  const steel = new MeshPartBuilder();
  const glass = new MeshPartBuilder();
  const reticle = new MeshPartBuilder();

  // Upper & Lower Receiver
  metal.addChamferBox(0, 0.015, 0.0, 0.044, 0.048, 0.21, 0.005);
  metal.addChamferBox(0, -0.022, 0.02, 0.042, 0.038, 0.15, 0.004);
  // Magwell flared lip
  metal.addChamferBox(0, -0.045, -0.032, 0.046, 0.02, 0.072, 0.003);
  // Brass deflector & forward assist
  metal.addChamferBox(0.025, 0.02, 0.045, 0.012, 0.016, 0.028, 0.002);
  // M-LOK Octagonal Handguard + Cooling Slots
  fde.addChamferBox(0, 0.018, -0.225, 0.045, 0.046, 0.25, 0.007);
  // Top Picatinny Rail (Receiver to Front Sight)
  metal.addPicatinnyRail(0, 0.043, 0.095, -0.34, 0.022);
  // Free-float 14.5" Barrel + Gas Block + Birdcage Compensator
  steel.addCylinder(0, 0.018, -0.36, 0.0105, 0.0105, 0.34, 20, 'z', 0.55);
  steel.addCylinder(0, 0.018, -0.545, 0.013, 0.013, 0.042, 18, 'z', 0.62);
  // Angled Tactical Pistol Grip & Trigger Guard
  poly.addChamferBox(0, -0.082, 0.068, 0.034, 0.098, 0.044, 0.005, 0.28, 0, 0);
  poly.addChamferBox(0, -0.048, 0.022, 0.014, 0.006, 0.048, 0.0015);
  // Angled Foregrip under handguard
  poly.addChamferBox(0, -0.02, -0.22, 0.03, 0.036, 0.085, 0.004, -0.22, 0, 0);
  // Buffer tube & SOPMOD Collapsible Stock
  steel.addCylinder(0, 0.015, 0.19, 0.016, 0.016, 0.17, 16, 'z');
  fde.addChamferBox(0, 0.005, 0.235, 0.046, 0.095, 0.135, 0.006);
  poly.addChamferBox(0, -0.01, 0.306, 0.048, 0.118, 0.018, 0.004); // Rubber buttpad

  // EOTech Holographic Sight Hood + Base
  metal.addChamferBox(0, 0.056, -0.02, 0.038, 0.018, 0.078, 0.003);
  metal.addChamferBox(-0.019, 0.078, -0.015, 0.005, 0.034, 0.058, 0.0015);
  metal.addChamferBox(0.019, 0.078, -0.015, 0.005, 0.034, 0.058, 0.0015);
  metal.addChamferBox(0, 0.096, -0.015, 0.042, 0.005, 0.058, 0.0015);
  // Backup folding front sight
  metal.addChamferBox(0, 0.054, -0.33, 0.024, 0.018, 0.018, 0.002);
  // Holographic Glass & Glowing Reticle Ring/Dot (at Y = 0.077)
  glass.addChamferBox(0, 0.077, -0.015, 0.032, 0.026, 0.002, 0.0003);
  reticle.addCylinder(0, 0.077, -0.017, 0.0065, 0.0065, 0.0008, 20, 'z', 0.82);
  reticle.addCylinder(0, 0.077, -0.017, 0.0011, 0.0011, 0.001, 10, 'z');

  // Bolt Carrier & Charging Handle (Animated on fire/reload)
  const bolt = new MeshPartBuilder();
  bolt.addChamferBox(0.019, 0.022, 0.01, 0.008, 0.016, 0.058, 0.001);
  bolt.addChamferBox(0, 0.038, 0.098, 0.042, 0.01, 0.022, 0.002);

  // Detachable STANAG Magazine (Animated on reload)
  const mag = new MeshPartBuilder();
  mag.addCurvedMagazine(0, -0.04, -0.032, 0.026, 0.062, 0.155, 0.24);
  const brass = new MeshPartBuilder();
  brass.addCylinder(0, -0.038, -0.032, 0.005, 0.005, 0.042, 10, 'z');

  // Trigger
  const trig = new MeshPartBuilder();
  trig.addChamferBox(0, -0.034, 0.025, 0.006, 0.022, 0.008, 0.001, 0.25, 0, 0);

  const boltIdx = s.addNode('SlideOrBolt', [{ part: bolt, material: m.chromeBolt }], { isRoot: false });
  const magIdx = s.addNode('Magazine', [
    { part: mag, material: m.fdeTan },
    { part: brass, material: m.brass },
  ], { isRoot: false });
  const trigIdx = s.addNode('Trigger', [{ part: trig, material: m.darkSteel }], { isRoot: false });
  const muzzleIdx = s.addNode('Muzzle', [], { translation: [0, 0.018, -0.57], isRoot: false });
  const adsIdx = s.addNode('ADS_Anchor', [], { translation: [0, 0.077, 0.12], isRoot: false });

  s.addNode('Receiver', [
    { part: metal, material: m.gunmetal },
    { part: fde, material: m.fdeTan },
    { part: poly, material: m.polymer },
    { part: steel, material: m.darkSteel },
    { part: glass, material: m.opticGlass },
    { part: reticle, material: m.reticleGlow },
  ], { children: [boltIdx, magIdx, trigIdx, muzzleIdx, adsIdx] });

  s.writeGlb(path.join(MODELS_DIR, 'm4a1_tactical.glb'));
}

function buildMP7() {
  const s = new GlbSceneBuilder();
  const m = createWeaponMaterials(s);

  const poly = new MeshPartBuilder();
  const metal = new MeshPartBuilder();
  const steel = new MeshPartBuilder();
  const glass = new MeshPartBuilder();
  const reticle = new MeshPartBuilder();

  // Compact MP7 Monolithic Polymer Body
  poly.addChamferBox(0, 0.016, -0.03, 0.04, 0.052, 0.28, 0.006);
  // Grip-integrated magwell (signature MP7 center-grip layout)
  poly.addChamferBox(0, -0.068, 0.02, 0.034, 0.115, 0.048, 0.005, 0.12, 0, 0);
  // Folding Vertical Foregrip
  poly.addChamferBox(0, -0.045, -0.135, 0.024, 0.078, 0.028, 0.004, -0.05, 0, 0);
  // Collapsible Wire Stock Rails + Buttpad
  steel.addCylinder(-0.021, 0.018, 0.16, 0.0035, 0.0035, 0.16, 10, 'z');
  steel.addCylinder(0.021, 0.018, 0.16, 0.0035, 0.0035, 0.16, 10, 'z');
  poly.addChamferBox(0, 0.005, 0.24, 0.042, 0.095, 0.02, 0.004);
  // Top Picatinny Rail & Side Accessory Rails
  metal.addPicatinnyRail(0, 0.044, 0.1, -0.165, 0.02);
  metal.addChamferBox(0.023, 0.014, -0.11, 0.005, 0.016, 0.09, 0.001);
  // Stubby Flash Suppressor / Compensator
  steel.addCylinder(0, 0.014, -0.215, 0.014, 0.014, 0.095, 18, 'z', 0.58);

  // Micro Red-Dot Reflex Sight
  metal.addChamferBox(0, 0.056, -0.01, 0.028, 0.014, 0.046, 0.002);
  metal.addCylinder(0, 0.072, -0.01, 0.014, 0.014, 0.038, 18, 'z', 0.84);
  glass.addCylinder(0, 0.072, -0.01, 0.0115, 0.0115, 0.002, 16, 'z');
  reticle.addCylinder(0, 0.072, -0.012, 0.0014, 0.0014, 0.001, 10, 'z');

  const bolt = new MeshPartBuilder();
  bolt.addChamferBox(0.018, 0.024, 0.02, 0.007, 0.013, 0.044, 0.001);

  const mag = new MeshPartBuilder();
  mag.addChamferBox(0, -0.135, 0.025, 0.024, 0.12, 0.036, 0.002, 0.12, 0, 0);
  mag.addChamferBox(0, -0.195, 0.032, 0.028, 0.012, 0.042, 0.002, 0.12, 0, 0);

  const trig = new MeshPartBuilder();
  trig.addChamferBox(0, -0.026, -0.015, 0.006, 0.02, 0.008, 0.001, 0.2, 0, 0);

  const boltIdx = s.addNode('SlideOrBolt', [{ part: bolt, material: m.chromeBolt }], { isRoot: false });
  const magIdx = s.addNode('Magazine', [{ part: mag, material: m.darkSteel }], { isRoot: false });
  const trigIdx = s.addNode('Trigger', [{ part: trig, material: m.darkSteel }], { isRoot: false });
  const muzzleIdx = s.addNode('Muzzle', [], { translation: [0, 0.014, -0.268], isRoot: false });
  const adsIdx = s.addNode('ADS_Anchor', [], { translation: [0, 0.072, 0.11], isRoot: false });

  s.addNode('Receiver', [
    { part: poly, material: m.polymer },
    { part: metal, material: m.gunmetal },
    { part: steel, material: m.darkSteel },
    { part: glass, material: m.opticGlass },
    { part: reticle, material: m.reticleGlow },
  ], { children: [boltIdx, magIdx, trigIdx, muzzleIdx, adsIdx] });

  s.writeGlb(path.join(MODELS_DIR, 'mp7_pdw.glb'));
}

function buildAWMSniper() {
  const s = new GlbSceneBuilder();
  const m = createWeaponMaterials(s);
  const odGreen = s.addMaterial('AccuracyODChassis', [0.19, 0.24, 0.17, 1.0], 0.14, 0.66);

  const chassis = new MeshPartBuilder();
  const metal = new MeshPartBuilder();
  const steel = new MeshPartBuilder();
  const poly = new MeshPartBuilder();
  const glass = new MeshPartBuilder();
  const reticle = new MeshPartBuilder();

  // Accuracy International Style Thumbhole Polymer Chassis
  chassis.addChamferBox(0, -0.012, -0.08, 0.046, 0.044, 0.44, 0.006);
  chassis.addChamferBox(0, -0.024, 0.24, 0.044, 0.088, 0.24, 0.006); // Rear stock
  poly.addChamferBox(0, 0.028, 0.22, 0.042, 0.026, 0.12, 0.005);     // Adjustable cheekpiece
  poly.addChamferBox(0, -0.026, 0.368, 0.046, 0.105, 0.022, 0.004);  // Recoil pad
  poly.addChamferBox(0, -0.074, 0.085, 0.036, 0.09, 0.044, 0.005, 0.2, 0, 0); // Grip

  // Heavy Precision Action + Long Fluted Free-Float Barrel + Dual-Baffle Muzzle Brake
  metal.addChamferBox(0, 0.024, 0.01, 0.042, 0.038, 0.22, 0.005);
  metal.addPicatinnyRail(0, 0.045, 0.1, -0.1, 0.022);
  steel.addCylinder(0, 0.024, -0.39, 0.014, 0.0115, 0.58, 22, 'z', 0.5);
  // Dual-chamber tank-style muzzle brake
  metal.addChamferBox(0, 0.024, -0.705, 0.034, 0.026, 0.068, 0.003);

  // Folding Front Bipod Legs
  steel.addCylinder(-0.024, -0.038, -0.28, 0.005, 0.005, 0.14, 10, 'z');
  steel.addCylinder(0.024, -0.038, -0.28, 0.005, 0.005, 0.14, 10, 'z');

  // 8-24x56 Ballistic Telescopic Scope + Scope Rings + Turrets
  metal.addChamferBox(0, 0.062, 0.04, 0.034, 0.028, 0.022, 0.002);
  metal.addChamferBox(0, 0.062, -0.05, 0.034, 0.028, 0.022, 0.002);
  metal.addCylinder(0, 0.082, -0.01, 0.016, 0.016, 0.2, 20, 'z', 0.85);   // Main tube
  metal.addCylinder(0, 0.082, -0.145, 0.016, 0.028, 0.08, 24, 'z', 0.88); // 56mm Objective bell
  metal.addCylinder(0, 0.082, 0.115, 0.021, 0.016, 0.06, 22, 'z', 0.86);  // Ocular bell
  metal.addCylinder(0, 0.106, -0.005, 0.011, 0.011, 0.02, 14, 'y');       // Elevation turret
  metal.addCylinder(0.024, 0.082, -0.005, 0.011, 0.011, 0.02, 14, 'x');   // Windage turret

  // Scope Lens + Mil-Dot Crosshair Reticle (at Y = 0.082)
  glass.addCylinder(0, 0.082, 0.14, 0.018, 0.018, 0.002, 20, 'z');
  reticle.addChamferBox(0, 0.082, 0.138, 0.03, 0.0005, 0.0005, 0);
  reticle.addChamferBox(0, 0.082, 0.138, 0.0005, 0.03, 0.0005, 0);
  reticle.addCylinder(0, 0.082, 0.1375, 0.001, 0.001, 0.0006, 8, 'z');

  // Bolt Handle & Bolt Body
  const bolt = new MeshPartBuilder();
  bolt.addCylinder(0, 0.024, 0.04, 0.01, 0.01, 0.12, 14, 'z');
  bolt.addCylinder(0.028, 0.014, 0.08, 0.0045, 0.0045, 0.048, 10, 'x');
  bolt.addEllipsoid(0.052, 0.01, 0.08, 0.01, 0.01, 0.01, 8, 12);

  // .338 Lapua Box Magazine
  const mag = new MeshPartBuilder();
  mag.addChamferBox(0, -0.062, -0.02, 0.028, 0.078, 0.095, 0.003);

  const trig = new MeshPartBuilder();
  trig.addChamferBox(0, -0.044, 0.052, 0.006, 0.022, 0.008, 0.001, 0.2, 0, 0);

  const boltIdx = s.addNode('SlideOrBolt', [{ part: bolt, material: m.chromeBolt }], { isRoot: false });
  const magIdx = s.addNode('Magazine', [{ part: mag, material: m.darkSteel }], { isRoot: false });
  const trigIdx = s.addNode('Trigger', [{ part: trig, material: m.darkSteel }], { isRoot: false });
  const muzzleIdx = s.addNode('Muzzle', [], { translation: [0, 0.024, -0.745], isRoot: false });
  const adsIdx = s.addNode('ADS_Anchor', [], { translation: [0, 0.082, 0.21], isRoot: false });

  s.addNode('Receiver', [
    { part: chassis, material: odGreen },
    { part: metal, material: m.gunmetal },
    { part: steel, material: m.darkSteel },
    { part: poly, material: m.polymer },
    { part: glass, material: m.opticGlass },
    { part: reticle, material: m.reticleGlow },
  ], { children: [boltIdx, magIdx, trigIdx, muzzleIdx, adsIdx] });

  s.writeGlb(path.join(MODELS_DIR, 'awm_sniper.glb'));
}

function buildM1014Shotgun() {
  const s = new GlbSceneBuilder();
  const m = createWeaponMaterials(s);

  const metal = new MeshPartBuilder();
  const steel = new MeshPartBuilder();
  const poly = new MeshPartBuilder();
  const trit = new MeshPartBuilder();

  // M1014 Receiver
  metal.addChamferBox(0, 0.018, 0.01, 0.042, 0.05, 0.22, 0.006);
  metal.addPicatinnyRail(0, 0.045, 0.09, -0.06, 0.02);
  // 18.5" Smoothbore Barrel + Full-length Underbarrel Magazine Tube
  steel.addCylinder(0, 0.03, -0.32, 0.0125, 0.0125, 0.46, 20, 'z', 0.68);
  metal.addCylinder(0, 0.002, -0.305, 0.012, 0.012, 0.43, 18, 'z');
  metal.addChamferBox(0, 0.016, -0.47, 0.028, 0.042, 0.022, 0.002); // Barrel clamp
  // Ribbed Polymer Forend + Pistol Grip + Tactical Collapsible Stock
  poly.addChamferBox(0, -0.002, -0.22, 0.044, 0.038, 0.2, 0.006);
  poly.addChamferBox(0, -0.072, 0.1, 0.034, 0.092, 0.042, 0.005, 0.26, 0, 0);
  steel.addCylinder(0, 0.01, 0.21, 0.013, 0.013, 0.19, 14, 'z');
  poly.addChamferBox(0, -0.008, 0.28, 0.042, 0.108, 0.11, 0.006);

  // Ghost-Ring Rear Sight + Tritium Front Post (Aligned at Y = 0.058)
  metal.addCylinder(0, 0.058, 0.085, 0.009, 0.009, 0.006, 18, 'z', 0.72);
  metal.addChamferBox(-0.012, 0.056, -0.52, 0.003, 0.014, 0.014, 0.0005);
  metal.addChamferBox(0.012, 0.056, -0.52, 0.003, 0.014, 0.014, 0.0005);
  trit.addChamferBox(0, 0.058, -0.52, 0.0028, 0.008, 0.004, 0.0003);

  // Side Shell Saddle (4 extra 12-gauge shells mounted on left side!)
  const shellRed = s.addMaterial('ShotgunHullRed', [0.68, 0.12, 0.12, 1.0], 0.15, 0.45);
  const shells = new MeshPartBuilder();
  const brass = new MeshPartBuilder();
  for (let i = 0; i < 4; i++) {
    const z = -0.045 + i * 0.026;
    shells.addCylinder(-0.025, 0.018, z, 0.0095, 0.0095, 0.046, 12, 'y');
    brass.addCylinder(-0.025, -0.009, z, 0.01, 0.01, 0.012, 12, 'y');
  }

  const bolt = new MeshPartBuilder();
  bolt.addChamferBox(0.021, 0.024, -0.01, 0.012, 0.014, 0.068, 0.0015);
  bolt.addCylinder(0.032, 0.024, -0.03, 0.005, 0.005, 0.018, 10, 'x');

  const trig = new MeshPartBuilder();
  trig.addChamferBox(0, -0.036, 0.072, 0.006, 0.02, 0.008, 0.001, 0.2, 0, 0);

  const boltIdx = s.addNode('SlideOrBolt', [{ part: bolt, material: m.chromeBolt }], { isRoot: false });
  const magIdx = s.addNode('Magazine', [
    { part: shells, material: shellRed },
    { part: brass, material: m.brass },
  ], { isRoot: false });
  const trigIdx = s.addNode('Trigger', [{ part: trig, material: m.darkSteel }], { isRoot: false });
  const muzzleIdx = s.addNode('Muzzle', [], { translation: [0, 0.03, -0.555], isRoot: false });
  const adsIdx = s.addNode('ADS_Anchor', [], { translation: [0, 0.058, 0.16], isRoot: false });

  s.addNode('Receiver', [
    { part: metal, material: m.gunmetal },
    { part: steel, material: m.darkSteel },
    { part: poly, material: m.polymer },
    { part: trit, material: m.tritium },
  ], { children: [boltIdx, magIdx, trigIdx, muzzleIdx, adsIdx] });

  s.writeGlb(path.join(MODELS_DIR, 'm1014_shotgun.glb'));
}

function buildUSP45Pistol() {
  const s = new GlbSceneBuilder();
  const m = createWeaponMaterials(s);

  const poly = new MeshPartBuilder();
  const steel = new MeshPartBuilder();
  const slide = new MeshPartBuilder();
  const trit = new MeshPartBuilder();

  // Polymer Frame + Underbarrel Tactical Light/Accessory Rail + Trigger Guard
  poly.addChamferBox(0, -0.002, -0.035, 0.03, 0.022, 0.175, 0.003);
  poly.addChamferBox(0, -0.062, 0.028, 0.031, 0.105, 0.046, 0.005, 0.22, 0, 0); // Checkered grip
  poly.addChamferBox(0, -0.028, -0.02, 0.014, 0.005, 0.052, 0.001); // Trigger guard bottom
  poly.addChamferBox(0, -0.017, -0.045, 0.014, 0.024, 0.006, 0.001); // Trigger guard front
  // Threaded Match Barrel extending slightly past slide
  steel.addCylinder(0, 0.019, -0.06, 0.0082, 0.0082, 0.16, 16, 'z', 0.6);

  // Reciprocating Machined Steel Slide + Rear Serrations + 3-Dot Tritium Sights
  slide.addChamferBox(0, 0.02, -0.032, 0.032, 0.028, 0.182, 0.004);
  for (let i = 0; i < 6; i++) {
    slide.addChamferBox(0, 0.02, 0.025 + i * 0.006, 0.0335, 0.022, 0.0025, 0.0005);
  }
  // Rear notch sights + Front blade (Aligned at Y = 0.039)
  slide.addChamferBox(-0.0065, 0.038, 0.048, 0.005, 0.009, 0.012, 0.0008);
  slide.addChamferBox(0.0065, 0.038, 0.048, 0.005, 0.009, 0.012, 0.0008);
  slide.addChamferBox(0, 0.038, -0.112, 0.0035, 0.009, 0.012, 0.0006);
  trit.addCylinder(-0.0065, 0.039, 0.0545, 0.0014, 0.0014, 0.001, 8, 'z');
  trit.addCylinder(0.0065, 0.039, 0.0545, 0.0014, 0.0014, 0.001, 8, 'z');
  trit.addCylinder(0, 0.039, -0.106, 0.0016, 0.0016, 0.001, 8, 'z');

  // Detachable .45 ACP Magazine
  const mag = new MeshPartBuilder();
  mag.addChamferBox(0, -0.064, 0.029, 0.022, 0.105, 0.034, 0.002, 0.22, 0, 0);
  mag.addChamferBox(0, -0.118, 0.041, 0.032, 0.01, 0.048, 0.002, 0.22, 0, 0);

  const trig = new MeshPartBuilder();
  trig.addChamferBox(0, -0.016, -0.012, 0.005, 0.018, 0.007, 0.0008, 0.22, 0, 0);

  const slideIdx = s.addNode('SlideOrBolt', [
    { part: slide, material: m.gunmetal },
    { part: trit, material: m.tritium },
  ], { isRoot: false });
  const magIdx = s.addNode('Magazine', [{ part: mag, material: m.darkSteel }], { isRoot: false });
  const trigIdx = s.addNode('Trigger', [{ part: trig, material: m.darkSteel }], { isRoot: false });
  const muzzleIdx = s.addNode('Muzzle', [], { translation: [0, 0.019, -0.145], isRoot: false });
  const adsIdx = s.addNode('ADS_Anchor', [], { translation: [0, 0.039, 0.14], isRoot: false });

  s.addNode('Receiver', [
    { part: poly, material: m.polymer },
    { part: steel, material: m.chromeBolt },
  ], { children: [slideIdx, magIdx, trigIdx, muzzleIdx, adsIdx] });

  s.writeGlb(path.join(MODELS_DIR, 'usp45_pistol.glb'));
}

function buildMA1Carbine() {
  // Authentic Myanmar Conflict Standard-Issue MA-1 Mk II 5.56mm Assault Rifle
  const s = new GlbSceneBuilder();
  const m = createWeaponMaterials(s);
  const maBrownOlive = s.addMaterial('MA1PolymerFurniture', [0.22, 0.19, 0.14, 1.0], 0.12, 0.68);

  const metal = new MeshPartBuilder();
  const steel = new MeshPartBuilder();
  const furn = new MeshPartBuilder();
  const trit = new MeshPartBuilder();

  // Milled/Stamped Receiver + Dust Cover
  metal.addChamferBox(0, 0.014, 0.01, 0.04, 0.046, 0.24, 0.005);
  metal.addEllipsoid(0, 0.036, 0.01, 0.019, 0.012, 0.118, 8, 14, 0, 1);
  // Ribbed MA-1 Polymer Handguard + Gas Tube above Barrel
  furn.addChamferBox(0, 0.012, -0.215, 0.044, 0.044, 0.21, 0.008);
  for (let i = 0; i < 6; i++) {
    furn.addChamferBox(0, 0.012, -0.14 - i * 0.028, 0.047, 0.038, 0.012, 0.002);
  }
  steel.addCylinder(0, 0.034, -0.215, 0.0085, 0.0085, 0.2, 14, 'z'); // Gas tube
  steel.addCylinder(0, 0.014, -0.41, 0.01, 0.01, 0.36, 18, 'z', 0.58); // Barrel
  steel.addCylinder(0, 0.014, -0.595, 0.013, 0.013, 0.045, 16, 'z', 0.62); // Flash hider

  // Tubular Galil/MA-style Skeleton Buttstock + Cheek Rest + Pistol Grip
  furn.addChamferBox(0, -0.075, 0.078, 0.033, 0.098, 0.044, 0.005, 0.24, 0, 0);
  steel.addCylinder(0, 0.018, 0.225, 0.009, 0.009, 0.21, 12, 'z');
  steel.addCylinder(0, -0.022, 0.225, 0.008, 0.008, 0.21, 12, 'z');
  furn.addChamferBox(0, -0.004, 0.33, 0.038, 0.105, 0.024, 0.004);

  // Rear Aperture Sight + Hooded Front Sight Post (Aligned at Y = 0.056)
  metal.addChamferBox(-0.007, 0.053, 0.105, 0.004, 0.012, 0.014, 0.0008);
  metal.addChamferBox(0.007, 0.053, 0.105, 0.004, 0.012, 0.014, 0.0008);
  metal.addCylinder(0, 0.054, -0.51, 0.011, 0.011, 0.018, 16, 'z', 0.82); // Front hood
  trit.addChamferBox(0, 0.055, -0.51, 0.0024, 0.009, 0.004, 0.0003);

  // Upturned Galil/MA Bolt Carrier Handle
  const bolt = new MeshPartBuilder();
  bolt.addChamferBox(0.019, 0.022, -0.01, 0.008, 0.014, 0.068, 0.001);
  bolt.addCylinder(0.028, 0.038, -0.03, 0.005, 0.005, 0.032, 10, 'y');

  // 35-Round Curved Steel Magazine
  const mag = new MeshPartBuilder();
  mag.addCurvedMagazine(0, -0.032, -0.045, 0.025, 0.064, 0.175, 0.28);

  const trig = new MeshPartBuilder();
  trig.addChamferBox(0, -0.03, 0.04, 0.006, 0.02, 0.008, 0.001, 0.24, 0, 0);

  const boltIdx = s.addNode('SlideOrBolt', [{ part: bolt, material: m.chromeBolt }], { isRoot: false });
  const magIdx = s.addNode('Magazine', [{ part: mag, material: m.darkSteel }], { isRoot: false });
  const trigIdx = s.addNode('Trigger', [{ part: trig, material: m.darkSteel }], { isRoot: false });
  const muzzleIdx = s.addNode('Muzzle', [], { translation: [0, 0.014, -0.62], isRoot: false });
  const adsIdx = s.addNode('ADS_Anchor', [], { translation: [0, 0.055, 0.16], isRoot: false });

  s.addNode('Receiver', [
    { part: metal, material: m.gunmetal },
    { part: steel, material: m.darkSteel },
    { part: furn, material: maBrownOlive },
    { part: trit, material: m.tritium },
  ], { children: [boltIdx, magIdx, trigIdx, muzzleIdx, adsIdx] });

  s.writeGlb(path.join(MODELS_DIR, 'ma1_carbine.glb'));
}

function buildAK47Kalashnikov() {
  // Iconic AKM / Type-81 7.62x39mm Assault Rifle with Laminated Teak/Redwood Furniture
  const s = new GlbSceneBuilder();
  const m = createWeaponMaterials(s);
  const redwood = s.addMaterial('LaminatedRedwood', [0.44, 0.19, 0.09, 1.0], 0.08, 0.52);
  const bakelite = s.addMaterial('BakeliteGrip', [0.36, 0.14, 0.08, 1.0], 0.12, 0.58);

  const metal = new MeshPartBuilder();
  const steel = new MeshPartBuilder();
  const wood = new MeshPartBuilder();
  const grip = new MeshPartBuilder();
  const trit = new MeshPartBuilder();

  // Stamped Steel AK Receiver + Ribbed Top Dust Cover
  metal.addChamferBox(0, 0.012, 0.01, 0.039, 0.044, 0.245, 0.004);
  metal.addEllipsoid(0, 0.034, 0.01, 0.019, 0.014, 0.12, 8, 14, 0, 1);
  // Laminated Redwood Upper & Lower Handguard + Fixed Angled Wood Stock
  wood.addChamferBox(0, 0.008, -0.2, 0.043, 0.036, 0.175, 0.008);
  wood.addChamferBox(0, 0.032, -0.19, 0.034, 0.022, 0.145, 0.006);
  wood.addChamferBox(0, -0.014, 0.235, 0.038, 0.082, 0.215, 0.008, -0.12, 0, 0);
  grip.addChamferBox(0, -0.074, 0.078, 0.032, 0.096, 0.042, 0.005, 0.26, 0, 0);

  // Barrel + Gas Block + Slanted AKM Compensator
  steel.addCylinder(0, 0.012, -0.4, 0.0105, 0.0105, 0.36, 18, 'z', 0.58);
  steel.addCylinder(0, 0.03, -0.305, 0.009, 0.009, 0.09, 12, 'z');
  metal.addChamferBox(0, 0.022, -0.34, 0.02, 0.036, 0.028, 0.003); // 45-deg gas block
  steel.addCylinder(0, 0.012, -0.59, 0.012, 0.012, 0.032, 14, 'z', 0.65);

  // Tangent Rear Notch Sight + AK Winged Front Sight Post (Aligned at Y = 0.052)
  metal.addChamferBox(0, 0.046, -0.085, 0.022, 0.012, 0.048, 0.002);
  metal.addChamferBox(-0.006, 0.052, -0.065, 0.004, 0.007, 0.008, 0.0005);
  metal.addChamferBox(0.006, 0.052, -0.065, 0.004, 0.007, 0.008, 0.0005);
  metal.addChamferBox(0, 0.035, -0.555, 0.016, 0.042, 0.02, 0.002);
  trit.addChamferBox(0, 0.052, -0.555, 0.0024, 0.008, 0.004, 0.0003);

  const bolt = new MeshPartBuilder();
  bolt.addChamferBox(0.019, 0.022, -0.015, 0.008, 0.014, 0.075, 0.001);
  bolt.addCylinder(0.032, 0.022, -0.035, 0.0045, 0.0045, 0.022, 10, 'x');

  // Deep-Curved 7.62x39mm Ribbed Steel Magazine
  const mag = new MeshPartBuilder();
  mag.addCurvedMagazine(0, -0.028, -0.048, 0.027, 0.068, 0.185, 0.38);

  const trig = new MeshPartBuilder();
  trig.addChamferBox(0, -0.028, 0.04, 0.006, 0.02, 0.008, 0.001, 0.24, 0, 0);

  const boltIdx = s.addNode('SlideOrBolt', [{ part: bolt, material: m.chromeBolt }], { isRoot: false });
  const magIdx = s.addNode('Magazine', [{ part: mag, material: m.darkSteel }], { isRoot: false });
  const trigIdx = s.addNode('Trigger', [{ part: trig, material: m.darkSteel }], { isRoot: false });
  const muzzleIdx = s.addNode('Muzzle', [], { translation: [0, 0.012, -0.61], isRoot: false });
  const adsIdx = s.addNode('ADS_Anchor', [], { translation: [0, 0.052, 0.15], isRoot: false });

  s.addNode('Receiver', [
    { part: metal, material: m.gunmetal },
    { part: steel, material: m.darkSteel },
    { part: wood, material: redwood },
    { part: grip, material: bakelite },
    { part: trit, material: m.tritium },
  ], { children: [boltIdx, magIdx, trigIdx, muzzleIdx, adsIdx] });

  s.writeGlb(path.join(MODELS_DIR, 'ak47_kalashnikov.glb'));
}

function buildM249SAW() {
  // Belt-Fed 100-Round Squad Automatic Light Machine Gun
  const s = new GlbSceneBuilder();
  const m = createWeaponMaterials(s);
  const boxOlive = s.addMaterial('AmmoBoxOlive', [0.2, 0.28, 0.18, 1.0], 0.15, 0.68);

  const metal = new MeshPartBuilder();
  const steel = new MeshPartBuilder();
  const poly = new MeshPartBuilder();
  const glass = new MeshPartBuilder();
  const reticle = new MeshPartBuilder();

  // Heavy LMG Receiver + Top Feed Tray Cover + Perforated Barrel Shroud
  metal.addChamferBox(0, 0.018, 0.0, 0.056, 0.062, 0.28, 0.006);
  metal.addChamferBox(0, 0.052, -0.01, 0.05, 0.016, 0.21, 0.004); // Feed cover
  metal.addPicatinnyRail(0, 0.062, 0.08, -0.09, 0.022);
  metal.addChamferBox(0, 0.022, -0.25, 0.052, 0.048, 0.24, 0.006); // Heat shield shroud
  steel.addCylinder(0, 0.024, -0.45, 0.013, 0.013, 0.34, 18, 'z', 0.55);
  // Folding Bipod + Heavy Polymer Buttstock & Grip
  steel.addCylinder(-0.028, -0.032, -0.32, 0.006, 0.006, 0.18, 10, 'z');
  steel.addCylinder(0.028, -0.032, -0.32, 0.006, 0.006, 0.18, 10, 'z');
  poly.addChamferBox(0, -0.078, 0.08, 0.036, 0.096, 0.046, 0.005, 0.22, 0, 0);
  poly.addChamferBox(0, 0.004, 0.245, 0.048, 0.105, 0.21, 0.008);

  // Holographic Optic on Top Feed Cover (Aligned at Y = 0.088)
  metal.addChamferBox(0, 0.074, 0.01, 0.036, 0.016, 0.065, 0.002);
  metal.addChamferBox(-0.018, 0.09, 0.01, 0.005, 0.028, 0.05, 0.001);
  metal.addChamferBox(0.018, 0.09, 0.01, 0.005, 0.028, 0.05, 0.001);
  metal.addChamferBox(0, 0.104, 0.01, 0.04, 0.005, 0.05, 0.001);
  glass.addChamferBox(0, 0.088, 0.01, 0.03, 0.022, 0.002, 0.0003);
  reticle.addCylinder(0, 0.088, 0.008, 0.0055, 0.0055, 0.0008, 18, 'z', 0.8);

  const bolt = new MeshPartBuilder();
  bolt.addChamferBox(0.03, 0.022, -0.02, 0.012, 0.016, 0.065, 0.002);

  // 100-Round Olive Belt Box Magazine + Visible Brass 5.56mm Cartridge Belt!
  const box = new MeshPartBuilder();
  const belt = new MeshPartBuilder();
  box.addChamferBox(-0.012, -0.078, -0.045, 0.098, 0.115, 0.125, 0.008);
  for (let b = 0; b < 6; b++) {
    belt.addCylinder(-0.042 + b * 0.005, -0.015 + b * 0.008, -0.045, 0.0042, 0.0042, 0.044, 8, 'z');
  }

  const trig = new MeshPartBuilder();
  trig.addChamferBox(0, -0.034, 0.04, 0.006, 0.02, 0.008, 0.001, 0.2, 0, 0);

  const boltIdx = s.addNode('SlideOrBolt', [{ part: bolt, material: m.chromeBolt }], { isRoot: false });
  const magIdx = s.addNode('Magazine', [
    { part: box, material: boxOlive },
    { part: belt, material: m.brass },
  ], { isRoot: false });
  const trigIdx = s.addNode('Trigger', [{ part: trig, material: m.darkSteel }], { isRoot: false });
  const muzzleIdx = s.addNode('Muzzle', [], { translation: [0, 0.024, -0.625], isRoot: false });
  const adsIdx = s.addNode('ADS_Anchor', [], { translation: [0, 0.088, 0.16], isRoot: false });

  s.addNode('Receiver', [
    { part: metal, material: m.gunmetal },
    { part: steel, material: m.darkSteel },
    { part: poly, material: m.polymer },
    { part: glass, material: m.opticGlass },
    { part: reticle, material: m.reticleGlow },
  ], { children: [boltIdx, magIdx, trigIdx, muzzleIdx, adsIdx] });

  s.writeGlb(path.join(MODELS_DIR, 'm249_saw.glb'));
}

function buildRPG7LauncherAndRocket() {
  // 1. RPG-7V2 Anti-Armor Launcher + Protruding PG-7V HEAT Warhead (Magazine node)
  {
    const s = new GlbSceneBuilder();
    const m = createWeaponMaterials(s);
    const woodWrap = s.addMaterial('RPGWoodShield', [0.42, 0.18, 0.09, 1.0], 0.08, 0.56);
    const warheadOlive = s.addMaterial('PG7WarheadOlive', [0.24, 0.31, 0.18, 1.0], 0.28, 0.52);

    const steel = new MeshPartBuilder();
    const wood = new MeshPartBuilder();
    const trit = new MeshPartBuilder();

    // 40mm Steel Launch Tube + Rear Venturi Blast Cone
    steel.addCylinder(0, 0.022, -0.02, 0.024, 0.024, 0.68, 20, 'z', 0.78);
    wood.addCylinder(0, 0.022, 0.14, 0.032, 0.03, 0.28, 20, 'z'); // Wooden shoulder heat-shield
    steel.addCylinder(0, 0.022, 0.38, 0.024, 0.048, 0.14, 20, 'z', 0.82); // Flared rear blast cone
    steel.addCylinder(0, 0.022, -0.355, 0.03, 0.025, 0.03, 20, 'z', 0.78); // Front muzzle collar

    // Twin RPG Pistol Grips (Front fire control grip + Rear support grip)
    wood.addChamferBox(0, -0.062, -0.14, 0.03, 0.098, 0.038, 0.005, 0.18, 0, 0);
    steel.addChamferBox(0, -0.028, -0.175, 0.014, 0.032, 0.045, 0.002);
    wood.addChamferBox(0, -0.058, 0.04, 0.028, 0.09, 0.036, 0.005, 0.12, 0, 0);

    // Ladder Front Iron Sight + Rear Sight Frame + PGO-7 Optical Scope (Matching Reference Image 3!)
    steel.addChamferBox(-0.012, 0.062, -0.31, 0.003, 0.032, 0.014, 0.0005);
    steel.addChamferBox(0.012, 0.062, -0.31, 0.003, 0.032, 0.014, 0.0005);
    trit.addChamferBox(0, 0.072, -0.31, 0.003, 0.008, 0.004, 0.0003);
    // PGO-7 Dovetail Mount & Optical Sight Housing above grips
    steel.addChamferBox(-0.018, 0.056, -0.04, 0.012, 0.048, 0.055, 0.002);
    steel.addCylinder(0, 0.082, -0.04, 0.015, 0.015, 0.115, 16, 'z', 0.82);
    steel.addCylinder(0, 0.082, 0.028, 0.019, 0.015, 0.032, 16, 'z', 0.84); // Rubber eyecup
    // Steel retaining bands on wood heat-shield
    steel.addCylinder(0, 0.022, 0.02, 0.0335, 0.0335, 0.014, 18, 'z');
    steel.addCylinder(0, 0.022, 0.25, 0.032, 0.032, 0.014, 18, 'z');

    // Protruding Conical PG-7V HEAT Rocket Warhead (Magazine node — hidden when fired, inserted on reload!)
    const rocket = new MeshPartBuilder();
    const piezoTip = new MeshPartBuilder();
    rocket.addCylinder(0, 0.022, -0.39, 0.02, 0.058, 0.11, 20, 'z');  // Rear taper cone
    rocket.addCylinder(0, 0.022, -0.495, 0.058, 0.014, 0.12, 20, 'z'); // Front ballistic ogive cone
    piezoTip.addCylinder(0, 0.022, -0.57, 0.014, 0.006, 0.035, 14, 'z'); // Piezo fuse tip

    const trig = new MeshPartBuilder();
    trig.addChamferBox(0, -0.024, -0.165, 0.006, 0.02, 0.008, 0.001, 0.2, 0, 0);

    const magIdx = s.addNode('Magazine', [
      { part: rocket, material: warheadOlive },
      { part: piezoTip, material: m.brass },
    ], { isRoot: false });
    const trigIdx = s.addNode('Trigger', [{ part: trig, material: m.darkSteel }], { isRoot: false });
    const muzzleIdx = s.addNode('Muzzle', [], { translation: [0, 0.022, -0.58], isRoot: false });
    const adsIdx = s.addNode('ADS_Anchor', [], { translation: [0, 0.082, 0.15], isRoot: false });

    s.addNode('Receiver', [
      { part: steel, material: m.gunmetal },
      { part: wood, material: woodWrap },
      { part: trit, material: m.tritium },
    ], { children: [magIdx, trigIdx, muzzleIdx, adsIdx] });

    s.writeGlb(path.join(MODELS_DIR, 'rpg7_launcher.glb'));
  }

  // 2. Standalone In-Flight Fin-Stabilized PG-7V Rocket Projectile (-Z nose forward)
  {
    const s = new GlbSceneBuilder();
    const warheadOlive = s.addMaterial('PG7Body', [0.24, 0.31, 0.18, 1.0], 0.3, 0.5);
    const steel = s.addMaterial('PG7Fins', [0.18, 0.2, 0.22, 1.0], 0.85, 0.35);
    const exhaust = s.addMaterial('RocketPlume', [1.0, 0.55, 0.12, 1.0], 0.0, 0.1, [3.2, 1.4, 0.2]);

    const body = new MeshPartBuilder();
    const fins = new MeshPartBuilder();
    const flame = new MeshPartBuilder();

    body.addCylinder(0, 0, -0.22, 0.062, 0.01, 0.22, 18, 'z');
    body.addCylinder(0, 0, -0.04, 0.022, 0.062, 0.14, 18, 'z');
    fins.addCylinder(0, 0, 0.18, 0.018, 0.018, 0.32, 12, 'z');
    // 4 Stabilizer Tail Fins
    fins.addChamferBox(0, 0, 0.3, 0.22, 0.004, 0.09, 0.0005);
    fins.addChamferBox(0, 0, 0.3, 0.004, 0.22, 0.09, 0.0005);
    flame.addCylinder(0, 0, 0.44, 0.045, 0.005, 0.24, 12, 'z');

    s.addNode('PG7Rocket', [
      { part: body, material: warheadOlive },
      { part: fins, material: steel },
      { part: flame, material: exhaust },
    ]);
    s.writeGlb(path.join(MODELS_DIR, 'pg7_rocket.glb'));
  }
}

function buildPKMMachineGun() {
  // PKM 7.62x54mmR General Purpose Belt-Fed Machine Gun
  const s = new GlbSceneBuilder();
  const m = createWeaponMaterials(s);
  const walnut = s.addMaterial('PKMLaminatedStock', [0.45, 0.2, 0.09, 1.0], 0.08, 0.54);
  const boxGreen = s.addMaterial('PKMSteelAmmoBox', [0.19, 0.26, 0.17, 1.0], 0.45, 0.52);

  const metal = new MeshPartBuilder();
  const steel = new MeshPartBuilder();
  const wood = new MeshPartBuilder();
  const trit = new MeshPartBuilder();

  metal.addChamferBox(0, 0.018, 0.0, 0.052, 0.058, 0.3, 0.005);
  metal.addChamferBox(0, 0.05, 0.0, 0.046, 0.014, 0.24, 0.004); // Top feed cover
  // Skeletonized PKM Wooden Buttstock & Pistol Grip + Top Carry Handle
  wood.addChamferBox(0, 0.01, 0.27, 0.036, 0.034, 0.25, 0.006, -0.06, 0, 0);
  wood.addChamferBox(0, -0.045, 0.27, 0.034, 0.028, 0.24, 0.006, 0.12, 0, 0);
  wood.addChamferBox(0, -0.015, 0.385, 0.04, 0.115, 0.028, 0.005);
  wood.addChamferBox(0, -0.075, 0.09, 0.032, 0.092, 0.042, 0.005, 0.22, 0, 0);
  wood.addCylinder(0.02, 0.072, -0.14, 0.009, 0.009, 0.075, 10, 'z'); // Carry handle

  // Long Fluted Heavy Barrel + Gas Regulator + SlottedPKM Flash Hider + Bipod
  steel.addCylinder(0, 0.024, -0.39, 0.0135, 0.012, 0.5, 20, 'z', 0.55);
  steel.addCylinder(0, 0.002, -0.28, 0.01, 0.01, 0.28, 14, 'z');
  steel.addCylinder(0, 0.024, -0.66, 0.015, 0.013, 0.055, 16, 'z', 0.65);
  steel.addCylinder(-0.026, -0.035, -0.45, 0.0055, 0.0055, 0.22, 10, 'z');
  steel.addCylinder(0.026, -0.035, -0.45, 0.0055, 0.0055, 0.22, 10, 'z');

  // Iron Sights (Aligned at Y = 0.066)
  metal.addChamferBox(-0.007, 0.064, 0.08, 0.004, 0.012, 0.014, 0.0005);
  metal.addChamferBox(0.007, 0.064, 0.08, 0.004, 0.012, 0.014, 0.0005);
  metal.addChamferBox(0, 0.048, -0.6, 0.016, 0.036, 0.018, 0.002);
  trit.addChamferBox(0, 0.066, -0.6, 0.0025, 0.008, 0.004, 0.0003);

  const bolt = new MeshPartBuilder();
  bolt.addChamferBox(0.028, 0.022, -0.02, 0.012, 0.016, 0.07, 0.002);

  const box = new MeshPartBuilder();
  const belt = new MeshPartBuilder();
  box.addChamferBox(0, -0.086, -0.05, 0.105, 0.125, 0.13, 0.01);
  for (let b = 0; b < 6; b++) {
    belt.addCylinder(0.042 - b * 0.005, -0.02 + b * 0.008, -0.05, 0.0048, 0.0048, 0.054, 8, 'z');
  }

  const trig = new MeshPartBuilder();
  trig.addChamferBox(0, -0.032, 0.05, 0.006, 0.02, 0.008, 0.001, 0.2, 0, 0);

  const boltIdx = s.addNode('SlideOrBolt', [{ part: bolt, material: m.chromeBolt }], { isRoot: false });
  const magIdx = s.addNode('Magazine', [
    { part: box, material: boxGreen },
    { part: belt, material: m.brass },
  ], { isRoot: false });
  const trigIdx = s.addNode('Trigger', [{ part: trig, material: m.darkSteel }], { isRoot: false });
  const muzzleIdx = s.addNode('Muzzle', [], { translation: [0, 0.024, -0.69], isRoot: false });
  const adsIdx = s.addNode('ADS_Anchor', [], { translation: [0, 0.066, 0.15], isRoot: false });

  s.addNode('Receiver', [
    { part: metal, material: m.gunmetal },
    { part: steel, material: m.darkSteel },
    { part: wood, material: walnut },
    { part: trit, material: m.tritium },
  ], { children: [boltIdx, magIdx, trigIdx, muzzleIdx, adsIdx] });

  s.writeGlb(path.join(MODELS_DIR, 'pkm_mg.glb'));
}

function buildGlock19Pistol() {
  // Glock-19 Style Striker-Fired 9x19mm Pistol (Matching Reference Image 3!)
  const s = new GlbSceneBuilder();
  const m = createWeaponMaterials(s);

  const poly = new MeshPartBuilder();
  const slide = new MeshPartBuilder();
  const barrel = new MeshPartBuilder();
  const trit = new MeshPartBuilder();

  // Polymer Frame + Accessory Rail + Squared Glock Trigger Guard + Stippled Grip
  poly.addChamferBox(0, -0.002, -0.032, 0.029, 0.019, 0.168, 0.0025);
  poly.addChamferBox(0, -0.06, 0.028, 0.03, 0.102, 0.046, 0.005, 0.26, 0, 0);
  poly.addChamferBox(0, -0.027, -0.018, 0.014, 0.005, 0.048, 0.001);
  poly.addChamferBox(0, -0.016, -0.041, 0.014, 0.023, 0.006, 0.001);
  barrel.addCylinder(0, 0.018, -0.038, 0.0075, 0.0075, 0.162, 16, 'z', 0.62);

  // Squared Matte-Nitride Slide with Front & Rear Serrations
  slide.addChamferBox(0, 0.019, -0.032, 0.03, 0.026, 0.172, 0.003);
  for (let i = 0; i < 6; i++) {
    slide.addChamferBox(0, 0.019, 0.018 + i * 0.0055, 0.0312, 0.021, 0.0022, 0.0004);
    slide.addChamferBox(0, 0.019, -0.095 + i * 0.0055, 0.0312, 0.021, 0.0022, 0.0004);
  }
  // Glock U-Notch Rear + White/Tritium Front Dot (Aligned at Y = 0.036)
  slide.addChamferBox(-0.006, 0.035, 0.044, 0.0045, 0.008, 0.01, 0.0005);
  slide.addChamferBox(0.006, 0.035, 0.044, 0.0045, 0.008, 0.01, 0.0005);
  slide.addChamferBox(0, 0.035, -0.108, 0.0035, 0.008, 0.01, 0.0005);
  trit.addCylinder(0, 0.036, -0.103, 0.0016, 0.0016, 0.001, 8, 'z');

  const mag = new MeshPartBuilder();
  mag.addChamferBox(0, -0.062, 0.029, 0.022, 0.102, 0.034, 0.002, 0.26, 0, 0);
  mag.addChamferBox(0, -0.114, 0.042, 0.031, 0.009, 0.048, 0.002, 0.26, 0, 0);

  const trig = new MeshPartBuilder();
  trig.addChamferBox(0, -0.015, -0.012, 0.005, 0.018, 0.007, 0.0008, 0.22, 0, 0);

  const slideIdx = s.addNode('SlideOrBolt', [
    { part: slide, material: m.darkSteel },
    { part: trit, material: m.tritium },
  ], { isRoot: false });
  const magIdx = s.addNode('Magazine', [{ part: mag, material: m.polymer }], { isRoot: false });
  const trigIdx = s.addNode('Trigger', [{ part: trig, material: m.polymer }], { isRoot: false });
  const muzzleIdx = s.addNode('Muzzle', [], { translation: [0, 0.018, -0.122], isRoot: false });
  const adsIdx = s.addNode('ADS_Anchor', [], { translation: [0, 0.036, 0.14], isRoot: false });

  s.addNode('Receiver', [
    { part: poly, material: m.polymer },
    { part: barrel, material: m.gunmetal },
  ], { children: [slideIdx, magIdx, trigIdx, muzzleIdx, adsIdx] });

  s.writeGlb(path.join(MODELS_DIR, 'glock19_pistol.glb'));
}

function buildSVDMarksman() {
  // Semi-Automatic SVD / Designated Marksman Sniper Rifle with PSO-1 Telescopic Optic
  const s = new GlbSceneBuilder();
  const m = createWeaponMaterials(s);
  const wood = s.addMaterial('SVDLaminatedWood', [0.42, 0.18, 0.09, 1.0], 0.08, 0.55);

  const metal = new MeshPartBuilder();
  const steel = new MeshPartBuilder();
  const furn = new MeshPartBuilder();
  const glass = new MeshPartBuilder();
  const reticle = new MeshPartBuilder();

  metal.addChamferBox(0, 0.015, 0.02, 0.038, 0.044, 0.25, 0.004);
  furn.addChamferBox(0, 0.014, -0.24, 0.04, 0.042, 0.28, 0.006); // Long vented handguard
  // Skeletonized Thumbhole Stock + Cheek Pad
  furn.addChamferBox(0, 0.008, 0.25, 0.034, 0.028, 0.24, 0.005);
  furn.addChamferBox(0, -0.055, 0.25, 0.034, 0.028, 0.24, 0.005, 0.08, 0, 0);
  furn.addChamferBox(0, -0.022, 0.365, 0.038, 0.105, 0.024, 0.004);
  furn.addChamferBox(0, -0.068, 0.11, 0.032, 0.088, 0.04, 0.005, 0.18, 0, 0);
  furn.addChamferBox(0, 0.032, 0.24, 0.038, 0.024, 0.09, 0.004); // Cheek riser

  steel.addCylinder(0, 0.016, -0.52, 0.011, 0.0095, 0.48, 20, 'z', 0.55);
  steel.addCylinder(0, 0.016, -0.78, 0.013, 0.013, 0.065, 16, 'z', 0.65); // Long SVD slotted flash hider

  // PSO-1 Telescopic Scope (Aligned at Y = 0.076)
  metal.addChamferBox(-0.016, 0.048, 0.02, 0.01, 0.046, 0.065, 0.002);
  metal.addCylinder(0, 0.076, 0.01, 0.015, 0.015, 0.22, 20, 'z', 0.85);
  metal.addCylinder(0, 0.076, -0.115, 0.015, 0.022, 0.055, 20, 'z', 0.86);
  metal.addCylinder(0, 0.076, 0.135, 0.019, 0.015, 0.045, 18, 'z', 0.85);
  glass.addCylinder(0, 0.076, 0.15, 0.016, 0.016, 0.002, 18, 'z');
  reticle.addChamferBox(0, 0.076, 0.148, 0.024, 0.0005, 0.0005, 0);
  reticle.addChamferBox(0, 0.076, 0.148, 0.0005, 0.024, 0.0005, 0);

  const bolt = new MeshPartBuilder();
  bolt.addChamferBox(0.02, 0.022, 0.01, 0.009, 0.015, 0.072, 0.001);

  const mag = new MeshPartBuilder();
  mag.addChamferBox(0, -0.052, -0.045, 0.026, 0.078, 0.088, 0.003, 0.12, 0, 0);

  const trig = new MeshPartBuilder();
  trig.addChamferBox(0, -0.032, 0.065, 0.006, 0.02, 0.008, 0.001, 0.2, 0, 0);

  const boltIdx = s.addNode('SlideOrBolt', [{ part: bolt, material: m.chromeBolt }], { isRoot: false });
  const magIdx = s.addNode('Magazine', [{ part: mag, material: m.darkSteel }], { isRoot: false });
  const trigIdx = s.addNode('Trigger', [{ part: trig, material: m.darkSteel }], { isRoot: false });
  const muzzleIdx = s.addNode('Muzzle', [], { translation: [0, 0.016, -0.815], isRoot: false });
  const adsIdx = s.addNode('ADS_Anchor', [], { translation: [0, 0.076, 0.21], isRoot: false });

  s.addNode('Receiver', [
    { part: metal, material: m.gunmetal },
    { part: steel, material: m.darkSteel },
    { part: furn, material: wood },
    { part: glass, material: m.opticGlass },
    { part: reticle, material: m.reticleGlow },
  ], { children: [boltIdx, magIdx, trigIdx, muzzleIdx, adsIdx] });

  s.writeGlb(path.join(MODELS_DIR, 'svd_marksman.glb'));
}

function buildM79GrenadeLauncher() {
  // Classic 40mm Break-Action Jungle Grenade Launcher ("Thumper") + 40mm HE Round
  {
    const s = new GlbSceneBuilder();
    const m = createWeaponMaterials(s);
    const walnut = s.addMaterial('M79WalnutStock', [0.39, 0.19, 0.1, 1.0], 0.08, 0.56);
    const goldDome = s.addMaterial('40mmHEDome', [0.84, 0.66, 0.2, 1.0], 0.88, 0.24);

    const wood = new MeshPartBuilder();
    const receiver = new MeshPartBuilder();
    const barrel = new MeshPartBuilder();
    const trit = new MeshPartBuilder();

    receiver.addChamferBox(0, 0.008, 0.02, 0.048, 0.052, 0.095, 0.006);
    wood.addChamferBox(0, -0.032, 0.175, 0.044, 0.092, 0.24, 0.012, -0.18, 0, 0);
    wood.addChamferBox(0, -0.008, -0.145, 0.052, 0.038, 0.18, 0.01); // Forend

    // Wide-bore 40mm Break-Action Aluminum Barrel + Ladder Leaf Sight (Aligned at Y = 0.072)
    barrel.addCylinder(0, 0.024, -0.185, 0.025, 0.025, 0.34, 22, 'z', 0.82);
    barrel.addChamferBox(0, 0.058, -0.12, 0.022, 0.034, 0.008, 0.001);
    trit.addChamferBox(0, 0.072, -0.33, 0.003, 0.009, 0.004, 0.0003);

    const shellCasing = new MeshPartBuilder();
    const shellNose = new MeshPartBuilder();
    shellCasing.addCylinder(0, 0.024, -0.04, 0.02, 0.02, 0.055, 16, 'z');
    shellNose.addEllipsoid(0, 0.024, -0.075, 0.0195, 0.0195, 0.032, 10, 16);

    const trig = new MeshPartBuilder();
    trig.addChamferBox(0, -0.028, 0.035, 0.006, 0.02, 0.008, 0.001, 0.2, 0, 0);

    const boltIdx = s.addNode('SlideOrBolt', [
      { part: barrel, material: m.gunmetal },
      { part: trit, material: m.tritium },
    ], { isRoot: false });
    const magIdx = s.addNode('Magazine', [
      { part: shellCasing, material: m.polymer },
      { part: shellNose, material: goldDome },
    ], { isRoot: false });
    const trigIdx = s.addNode('Trigger', [{ part: trig, material: m.darkSteel }], { isRoot: false });
    const muzzleIdx = s.addNode('Muzzle', [], { translation: [0, 0.024, -0.36], isRoot: false });
    const adsIdx = s.addNode('ADS_Anchor', [], { translation: [0, 0.072, 0.14], isRoot: false });

    s.addNode('Receiver', [
      { part: receiver, material: m.darkSteel },
      { part: wood, material: walnut },
    ], { children: [boltIdx, magIdx, trigIdx, muzzleIdx, adsIdx] });

    s.writeGlb(path.join(MODELS_DIR, 'm79_launcher.glb'));
  }

  // Standalone 40mm Arcing HE Grenade Projectile
  {
    const s = new GlbSceneBuilder();
    const olive = s.addMaterial('40mmBody', [0.22, 0.29, 0.18, 1.0], 0.4, 0.45);
    const gold = s.addMaterial('40mmOgive', [0.86, 0.68, 0.2, 1.0], 0.9, 0.22);
    const b = new MeshPartBuilder();
    const g = new MeshPartBuilder();
    b.addCylinder(0, 0, 0.03, 0.022, 0.022, 0.06, 14, 'z');
    g.addEllipsoid(0, 0, -0.015, 0.022, 0.022, 0.042, 10, 14);
    s.addNode('M79Grenade', [
      { part: b, material: olive },
      { part: g, material: gold },
    ]);
    s.writeGlb(path.join(MODELS_DIR, 'm79_grenade.glb'));
  }
}

// ============================================================================
// 4. Organic Smooth-Normal 3D Human Soldiers (Myanmar Army & EAO)
//    + Articulated First-Person Human Arms & Hands Rig
// ============================================================================
function buildHumanHeadParts(headSkin, headHair, headEye, headSclera, headWarPaint) {
  // Muscular sternocleidomastoid neck lofted smoothly into clenched jaw & 3D human cranium
  headSkin.addLoftedLimb([
    { x: 0, y: -0.025, z: 0.015, rx: 0.068, rz: 0.068 },
    { x: 0, y: 0.028, z: 0.01, rx: 0.058, rz: 0.059 },
    { x: 0, y: 0.068, z: -0.012, rx: 0.08, rz: 0.092 },
    { x: 0, y: 0.115, z: -0.008, rx: 0.096, rz: 0.108 },
    { x: 0, y: 0.165, z: 0.0, rx: 0.098, rz: 0.11 },
    { x: 0, y: 0.215, z: 0.008, rx: 0.078, rz: 0.088 },
    { x: 0, y: 0.246, z: 0.012, rx: 0.036, rz: 0.04 },
  ], 20, true);

  // Intense Real War-Face Anatomy: Heavy furrowed brow scowl, recessed eye sockets, sharp jaw & cheekbones
  headSkin.addChamferBox(-0.032, 0.157, -0.098, 0.046, 0.014, 0.024, 0.004, 0.08, 0.12, -0.18); // Scowling brow L
  headSkin.addChamferBox(0.032, 0.157, -0.098, 0.046, 0.014, 0.024, 0.004, 0.08, -0.12, 0.18);  // Scowling brow R
  headSkin.addEllipsoid(0, 0.065, -0.086, 0.04, 0.027, 0.032, 8, 12);   // Strong clenched chin
  headSkin.addEllipsoid(-0.058, 0.084, -0.052, 0.028, 0.026, 0.034, 8, 12); // Masseter jaw muscle L
  headSkin.addEllipsoid(0.058, 0.084, -0.052, 0.028, 0.026, 0.034, 8, 12);  // Masseter jaw muscle R
  headSkin.addEllipsoid(-0.056, 0.116, -0.08, 0.035, 0.028, 0.028, 8, 12);  // High cheekbone L
  headSkin.addEllipsoid(0.056, 0.116, -0.08, 0.035, 0.028, 0.028, 8, 12);   // High cheekbone R
  headSkin.addChamferBox(0, 0.128, -0.109, 0.022, 0.045, 0.029, 0.008, -0.22, 0, 0); // Sharp nose bridge
  headSkin.addEllipsoid(0, 0.109, -0.119, 0.019, 0.014, 0.016, 8, 12);  // Nose tip & flared nostrils
  headSkin.addChamferBox(0, 0.088, -0.103, 0.038, 0.011, 0.016, 0.004); // Grimacing set mouth/lips
  headSkin.addEllipsoid(-0.098, 0.128, 0.004, 0.018, 0.032, 0.022, 8, 12); // Human Ear L
  headSkin.addEllipsoid(0.098, 0.128, 0.004, 0.018, 0.032, 0.022, 8, 12);  // Human Ear R

  // Tactical Combat Camo War-Paint Stripes (Cheekbone slashes, nose anti-glare & jaw grit!)
  if (headWarPaint) {
    headWarPaint.addChamferBox(-0.054, 0.118, -0.096, 0.044, 0.009, 0.012, 0.002, 0.12, 0.42, -0.22);
    headWarPaint.addChamferBox(-0.052, 0.103, -0.094, 0.04, 0.008, 0.012, 0.002, 0.12, 0.42, -0.22);
    headWarPaint.addChamferBox(0.054, 0.118, -0.096, 0.044, 0.009, 0.012, 0.002, 0.12, -0.42, 0.22);
    headWarPaint.addChamferBox(0.052, 0.103, -0.094, 0.04, 0.008, 0.012, 0.002, 0.12, -0.42, 0.22);
    headWarPaint.addChamferBox(0, 0.126, -0.118, 0.024, 0.012, 0.008, 0.002, -0.2, 0, 0); // Nose anti-glare stripe
    headWarPaint.addEllipsoid(0, 0.068, -0.088, 0.041, 0.022, 0.028, 8, 12, -1, 0.3);     // Combat stubble / jaw grit
  }

  // Intense Piercing Eyes + Angled Furrowed Eyebrows + Hairline
  headSclera.addEllipsoid(-0.035, 0.143, -0.099, 0.015, 0.0085, 0.009, 8, 12);
  headSclera.addEllipsoid(0.035, 0.143, -0.099, 0.015, 0.0085, 0.009, 8, 12);
  headEye.addEllipsoid(-0.035, 0.143, -0.105, 0.008, 0.008, 0.005, 8, 10);
  headEye.addEllipsoid(0.035, 0.143, -0.105, 0.008, 0.008, 0.005, 8, 10);
  headHair.addChamferBox(-0.034, 0.159, -0.106, 0.038, 0.008, 0.012, 0.002, 0, 0.08, -0.19);
  headHair.addChamferBox(0.034, 0.159, -0.106, 0.038, 0.008, 0.012, 0.002, 0, -0.08, 0.19);
  headHair.addEllipsoid(0, 0.158, 0.018, 0.101, 0.104, 0.108, 12, 18, 0.02, 1.0);
}

/**
 * Multi-Joint 11-Bone Rigged 3D Human Character Builder with 4 Distinct Role Variations per Faction!
 * Roles: 'RIFLEMAN' | 'HEAVY' | 'SQUAD_LEADER' | 'SUPPORT'
 * Hierarchy:
 *   Pelvis (y=0.94)
 *     ├─ Torso (+ Role Backpack, Tactical Vest, Belt, Pouches)
 *     │   ├─ Head (Southeast Asian face + Role Helmet/Cap/Boonie + Comms/Glasses)
 *     │   ├─ LeftArm (Shoulder) -> LeftForeArm (Elbow + Gloved Hand)
 *     │   └─ RightArm (Shoulder) -> RightForeArm (Elbow + Gloved Hand + Role Weapon)
 *     ├─ LeftLeg (Hip) -> LeftShin (Knee + Calf + Boot)
 *     └─ RightLeg (Hip) -> RightShin (Knee + Calf + Boot)
 */
function buildHumanSoldierRole(faction, role, outFile) {
  const isTatmadaw = faction === 'TATMADAW';
  const s = new GlbSceneBuilder();

  // Slight Southeast Asian natural skin tone variation across roles
  const skinShift = role === 'SQUAD_LEADER' ? -0.025 : role === 'SUPPORT' ? 0.02 : 0;
  const skinMat = s.addMaterial(
    'HumanSkin',
    [0.7 + skinShift, 0.51 + skinShift * 0.8, 0.37 + skinShift * 0.6, 1.0],
    0.03,
    0.58
  );
  const isAirForce = !isTatmadaw && role === 'AIR_FORCE';
  const darkHairMat = s.addMaterial('HairAndEyes', [0.07, 0.06, 0.06, 1.0], 0.08, 0.78);
  const eyeWhiteMat = s.addMaterial('EyeSclera', [0.92, 0.91, 0.89, 1.0], 0.05, 0.32);
  const warPaintMat = s.addMaterial(
    'CombatWarPaint',
    isTatmadaw ? [0.12, 0.17, 0.1, 1.0] : [0.09, 0.12, 0.09, 1.0],
    0.04,
    0.88
  );
  const fpvVisorMat = s.addMaterial(
    'FPVDroneVisor',
    [0.08, 0.32, 0.44, 1.0],
    0.75,
    0.15,
    [0.06, 0.42, 0.58]
  );
  const uniformMat = s.addMaterial(
    isAirForce
      ? 'EAOAirWingSuit'
      : isTatmadaw
        ? 'TatmadawCamoUniform'
        : 'EAOCamoUniform',
    isAirForce ? [0.16, 0.23, 0.31, 1.0] : [0.88, 0.9, 0.86, 1.0],
    0.06,
    0.8
  );
  const vestMat = s.addMaterial(
    isTatmadaw ? 'OliveWebbingRig' : 'EAOTacticalRig',
    isTatmadaw
      ? [0.19, 0.28, 0.15, 1.0]
      : isAirForce
        ? [0.14, 0.18, 0.22, 1.0]
        : role === 'RIFLEMAN' || role === 'SUPPORT'
          ? [0.42, 0.36, 0.25, 1.0]
          : [0.18, 0.2, 0.17, 1.0],
    0.08,
    0.74
  );
  const packMat = s.addMaterial(
    'TacticalBackpack',
    isTatmadaw ? [0.17, 0.25, 0.14, 1.0] : isAirForce ? [0.18, 0.24, 0.28, 1.0] : [0.34, 0.3, 0.21, 1.0],
    0.06,
    0.82
  );
  const gloveMat = s.addMaterial(
    'TacticalGloves',
    isTatmadaw ? [0.16, 0.2, 0.14, 1.0] : isAirForce ? [0.15, 0.18, 0.22, 1.0] : [0.52, 0.44, 0.32, 1.0],
    0.05,
    0.76
  );
  const headgearMat = s.addMaterial(
    isTatmadaw ? 'PASGTOliveHelmet' : isAirForce ? 'EAOAirFlightHelmet' : 'JungleBoonieHat',
    isTatmadaw
      ? [0.2, 0.29, 0.16, 1.0]
      : isAirForce
        ? [0.17, 0.25, 0.34, 1.0]
        : role === 'SUPPORT'
          ? [0.54, 0.48, 0.36, 1.0]
          : [0.85, 0.88, 0.84, 1.0],
    isTatmadaw || role === 'SUPPORT' || isAirForce ? 0.28 : 0.04,
    0.52
  );
  const badgeMat = s.addMaterial(
    isTatmadaw ? 'MyanmarFlagPatch' : 'EaoFlagPatch',
    [1.0, 1.0, 1.0, 1.0],
    0.08,
    0.58
  );
  const bootMat = s.addMaterial('JungleBoots', [0.11, 0.11, 0.115, 1.0], 0.18, 0.6);
  const gunSteelMat = s.addMaterial('RifleSteel', [0.12, 0.13, 0.15, 1.0], 0.88, 0.34);
  const rifleFurnitureMat = s.addMaterial(
    'RifleHandguard',
    isTatmadaw ? [0.25, 0.2, 0.14, 1.0] : [0.42, 0.19, 0.1, 1.0],
    0.1,
    0.64
  );

  // 1. Head + Real War-Face Paint + Role-Specific Headgear (including EAO-Exclusive Air Force Flight/FPV Helmet!)
  const hSkin = new MeshPartBuilder();
  const hHair = new MeshPartBuilder();
  const hEye = new MeshPartBuilder();
  const hSclera = new MeshPartBuilder();
  const hWarPaint = new MeshPartBuilder();
  const hHat = new MeshPartBuilder();
  const hGear = new MeshPartBuilder();
  const hVisor = new MeshPartBuilder();
  buildHumanHeadParts(hSkin, hHair, hEye, hSclera, hWarPaint);

  if (isTatmadaw) {
    if (role === 'SQUAD_LEADER') {
      // Tactical Patrol Cap + Comms Headset & Boom Mic
      hHat.addCylinder(0, 0.195, 0.005, 0.102, 0.1, 0.065, 18, 'y');
      hHat.addChamferBox(0, 0.172, -0.115, 0.135, 0.012, 0.068, 0.004, 0.15, 0, 0);
      hGear.addCylinder(-0.106, 0.13, 0.004, 0.028, 0.028, 0.026, 12, 'x');
      hGear.addCylinder(0.106, 0.13, 0.004, 0.028, 0.028, 0.026, 12, 'x');
      hGear.addChamferBox(-0.065, 0.095, -0.075, 0.008, 0.008, 0.09, 0.002, 0.15, -0.45, 0);
    } else {
      // PASGT Military Helmet + Chinstrap (+ Ballistic Goggles on Heavy!)
      hHat.addEllipsoid(0, 0.178, 0.008, 0.118, 0.098, 0.126, 14, 20, -0.1, 1.0);
      hHat.addChamferBox(0, 0.168, -0.112, 0.18, 0.02, 0.035, 0.006, -0.2, 0, 0);
      hGear.addChamferBox(-0.088, 0.096, -0.025, 0.009, 0.095, 0.013, 0.002, 0.25, 0, -0.18);
      hGear.addChamferBox(0.088, 0.096, -0.025, 0.009, 0.095, 0.013, 0.002, 0.25, 0, 0.18);
      if (role === 'HEAVY') {
        hGear.addChamferBox(0, 0.195, -0.115, 0.155, 0.038, 0.032, 0.008);
      }
    }
  } else {
    if (isAirForce) {
      // EAO-ONLY Air Force / UAV Bomber Specialist Flight Helmet + Illuminated FPV Drone Goggles + Dual Antennas!
      hHat.addEllipsoid(0, 0.18, 0.008, 0.118, 0.098, 0.125, 14, 20, -0.12, 1.0);
      hGear.addChamferBox(0, 0.146, -0.114, 0.152, 0.044, 0.042, 0.008); // FPV Goggle Housing
      hVisor.addChamferBox(0, 0.146, -0.136, 0.138, 0.03, 0.008, 0.003);  // Glowing Cyan FPV Telemetry Visor
      hGear.addCylinder(-0.055, 0.23, -0.11, 0.004, 0.003, 0.11, 8, 'y'); // Left FPV Patch/Cloverleaf Antenna
      hGear.addCylinder(0.055, 0.23, -0.11, 0.004, 0.003, 0.11, 8, 'y');  // Right FPV Antenna
      hGear.addCylinder(-0.11, 0.13, 0.004, 0.032, 0.032, 0.028, 12, 'x'); // Flight Ear-Cups
      hGear.addCylinder(0.11, 0.13, 0.004, 0.032, 0.032, 0.028, 12, 'x');
      hGear.addCylinder(0, 0.068, -0.105, 0.038, 0.032, 0.045, 12, 'z');  // Aviator Oxygen/Comms Mask
    } else if (role === 'SQUAD_LEADER') {
      // Curved-Brim Camo Cap + Over-Ear Peltor Headset + Boom Mic + Neck Gaiter
      hHat.addEllipsoid(0, 0.185, 0.006, 0.103, 0.082, 0.108, 12, 18, -0.05, 1.0);
      hHat.addChamferBox(0, 0.166, -0.122, 0.132, 0.01, 0.075, 0.004, 0.18, 0, 0);
      hGear.addCylinder(-0.108, 0.13, 0.004, 0.03, 0.03, 0.028, 12, 'x');
      hGear.addCylinder(0.108, 0.13, 0.004, 0.03, 0.03, 0.028, 12, 'x');
      hGear.addChamferBox(-0.06, 0.092, -0.08, 0.007, 0.007, 0.095, 0.002, 0.15, -0.45, 0);
      hGear.addCylinder(0, 0.032, 0.005, 0.078, 0.068, 0.048, 16, 'y');
    } else if (role === 'SUPPORT') {
      // High-Cut FAST Bump Helmet + NVG Mount + Tactical Sunglasses + Ear-Pro
      hHat.addEllipsoid(0, 0.182, 0.006, 0.112, 0.088, 0.12, 12, 18, 0.02, 1.0);
      hGear.addChamferBox(0, 0.205, -0.116, 0.038, 0.032, 0.028, 0.004);
      hGear.addChamferBox(0, 0.144, -0.102, 0.132, 0.026, 0.022, 0.006);
      hGear.addCylinder(-0.106, 0.13, 0.004, 0.028, 0.028, 0.026, 12, 'x');
      hGear.addCylinder(0.106, 0.13, 0.004, 0.028, 0.028, 0.026, 12, 'x');
    } else {
      // Wide-Brim Jungle Boonie Hat + Neck Scarf
      hHat.addCylinder(0, 0.184, 0.004, 0.178, 0.168, 0.016, 22, 'y');
      hHat.addCylinder(0, 0.22, 0.004, 0.104, 0.094, 0.068, 18, 'y');
      hGear.addCylinder(0, 0.032, 0.005, 0.074, 0.065, 0.038, 16, 'y');
    }
  }

  const hFlag = new MeshPartBuilder();
  if (isTatmadaw) {
    // Crisp front Myanmar Flag insignia flash on PASGT helmet / officer patrol cap!
    hGear.addChamferBox(0, 0.196, -0.122, 0.048, 0.032, 0.006, 0.001);
    hFlag.addFlagPatchCard(0, 0.196, -0.126, '-z', 0.044, 0.028);
  }

  const headPrims = [
    { part: hSkin, material: skinMat },
    { part: hWarPaint, material: warPaintMat },
    { part: hHair, material: darkHairMat },
    { part: hSclera, material: eyeWhiteMat },
    { part: hEye, material: darkHairMat },
    { part: hHat, material: headgearMat },
    { part: hGear, material: bootMat },
  ];
  if (isTatmadaw) headPrims.push({ part: hFlag, material: badgeMat });
  if (isAirForce) headPrims.push({ part: hVisor, material: fpvVisorMat });

  const headIdx = s.addNode('Head', headPrims, { translation: [0, 0.5, 0], isRoot: false });

  // 2. Two-Segment Articulated Muscular 3D Human Arms: UpperArm (Deltoid + Rolled Sleeve + Faction Flag Brassard) -> ForeArm
  const makeArticulatedArm = (side, withWeapon) => {
    const upperSleeve = new MeshPartBuilder();
    const patch = new MeshPartBuilder();
    const velcroBacking = new MeshPartBuilder();
    // Rounded 3D deltoid shoulder cap + bicep sleeve + rolled ripstop cuff ring!
    upperSleeve.addEllipsoid(0, 0.015, 0, 0.076, 0.078, 0.078, 10, 14);
    upperSleeve.addLoftedLimb([
      { x: 0, y: 0.02, z: 0, rx: 0.072, rz: 0.074 },
      { x: side * 0.008, y: -0.08, z: 0, rx: 0.068, rz: 0.07 },
      { x: side * 0.005, y: -0.2, z: 0, rx: 0.062, rz: 0.064 },
      { x: 0, y: -0.24, z: 0, rx: 0.068, rz: 0.07 },  // Rolled sleeve cuff flare!
      { x: 0, y: -0.265, z: 0, rx: 0.056, rz: 0.058 },
    ], 16, true);

    // Raised Velcro brassard + UV-mapped Flag Patch on BOTH shoulders (Myanmar Flag for TATMADAW, EAO Flag for EAO)
    velcroBacking.addChamferBox(side * 0.071, -0.085, 0, 0.008, 0.048, 0.068, 0.002);
    patch.addFlagPatchCard(side * 0.0765, -0.085, 0, side < 0 ? '-x' : '+x', 0.064, 0.044);

    // ForeArm node (Pivot at Elbow: y = -0.26, muscular forearm tapering to wrist + 5-finger tactical glove)
    const foreSkin = new MeshPartBuilder();
    const foreGlove = new MeshPartBuilder();
    const foreGear = new MeshPartBuilder();
    foreSkin.addEllipsoid(0, 0, 0, 0.052, 0.052, 0.052, 8, 12); // Smooth elbow joint ball
    foreSkin.addLoftedZ([
      { x: 0, y: 0, z: 0.01, rx: 0.052, ry: 0.054 },
      { x: 0, y: -0.002, z: -0.07, rx: 0.055, ry: 0.056 }, // Brachioradialis forearm muscle belly
      { x: 0, y: -0.004, z: -0.16, rx: 0.042, ry: 0.04 },
      { x: 0, y: -0.004, z: -0.205, rx: 0.038, ry: 0.034 }, // Wrist
    ], 14, true);

    if (side < 0) {
      foreGear.addCylinder(0, -0.004, -0.185, 0.042, 0.042, 0.022, 14, 'z'); // Tactical field watch
    }

    // Sculpted combat glove palm, hard knuckle guard, finger block & opposable thumb
    foreGlove.addChamferBox(0, -0.004, -0.235, 0.054, 0.046, 0.078, 0.014);
    foreGear.addChamferBox(0, 0.018, -0.235, 0.048, 0.012, 0.024, 0.004); // Hard knuckle armor
    foreGlove.addChamferBox(-side * 0.028, 0.008, -0.228, 0.02, 0.022, 0.044, 0.008, 0, side * 0.35, 0); // Thumb

    const forePrims = [
      { part: foreSkin, material: skinMat },
      { part: foreGlove, material: gloveMat },
      { part: foreGear, material: bootMat },
    ];

    if (withWeapon) {
      const wSteel = new MeshPartBuilder();
      const wFurn = new MeshPartBuilder();
      if (role === 'HEAVY') {
        // Carry RPG-7 Launcher + PG-7V Warhead!
        wSteel.addCylinder(-0.04, 0.04, -0.32, 0.024, 0.024, 0.68, 14, 'z');
        wFurn.addCylinder(-0.04, 0.04, -0.72, 0.056, 0.012, 0.22, 14, 'z');
      } else if (role === 'SUPPORT') {
        // Carry PKM / M249 Squad Machine Gun with Box Mag!
        wSteel.addChamferBox(-0.04, 0.02, -0.34, 0.048, 0.065, 0.56, 0.006);
        wSteel.addCylinder(-0.04, 0.03, -0.74, 0.013, 0.013, 0.28, 12, 'z');
        wFurn.addChamferBox(-0.04, -0.07, -0.36, 0.095, 0.11, 0.12, 0.008);
      } else {
        // Carry MA-1 / AKM / HK416 Rifle
        wSteel.addChamferBox(-0.04, 0.02, -0.32, 0.038, 0.058, 0.44, 0.005);
        wFurn.addChamferBox(-0.04, 0.02, -0.46, 0.042, 0.048, 0.18, 0.006);
        wFurn.addChamferBox(-0.04, 0.0, -0.08, 0.036, 0.082, 0.16, 0.006);
        wSteel.addCylinder(-0.04, 0.028, -0.66, 0.011, 0.011, 0.26, 12, 'z');
        wFurn.addCurvedMagazine(-0.04, -0.01, -0.34, 0.024, 0.056, 0.15, 0.28);
      }
      forePrims.push(
        { part: wSteel, material: gunSteelMat },
        { part: wFurn, material: rifleFurnitureMat }
      );
    }

    const foreIdx = s.addNode(side > 0 ? 'RightForeArm' : 'LeftForeArm', forePrims, {
      translation: [0, -0.26, 0],
      isRoot: false,
    });

    const upperPrims = [
      { part: upperSleeve, material: uniformMat },
      { part: velcroBacking, material: bootMat },
      { part: patch, material: badgeMat },
    ];

    return s.addNode(side > 0 ? 'RightArm' : 'LeftArm', upperPrims, {
      translation: [side * 0.205, 0.42, 0],
      children: [foreIdx],
      isRoot: false,
    });
  };
  const leftArmIdx = makeArticulatedArm(-1, false);
  const rightArmIdx = makeArticulatedArm(1, true);

  // 3. Two-Segment Articulated 3D Human Legs: Muscular Thigh (Cargo Pocket + Drop Holster) -> Shin (3D Kneepad + Bloused Calf + Treaded Boot)
  const makeArticulatedLeg = (side) => {
    const thigh = new MeshPartBuilder();
    const thighGear = new MeshPartBuilder();
    thigh.addEllipsoid(0, 0.01, 0, 0.098, 0.092, 0.1, 8, 12); // Hip joint volume
    thigh.addLoftedLimb([
      { x: 0, y: 0.02, z: 0, rx: 0.102, rz: 0.106 },
      { x: 0, y: -0.14, z: -0.004, rx: 0.098, rz: 0.104 },
      { x: 0, y: -0.29, z: -0.006, rx: 0.088, rz: 0.092 },
      { x: 0, y: -0.43, z: -0.008, rx: 0.076, rz: 0.08 },
    ], 16, true);
    // Bellowed 3D cargo pocket on outer thigh
    thigh.addChamferBox(side * 0.086, -0.22, 0, 0.038, 0.155, 0.125, 0.01);
    if (side > 0) {
      // Tactical drop-leg sidearm holster & thigh strap on right leg!
      thighGear.addChamferBox(0.098, -0.18, -0.01, 0.046, 0.15, 0.095, 0.01);
      thighGear.addCylinder(0, -0.18, 0, 0.102, 0.101, 0.028, 14, 'y');
    }

    const shinPants = new MeshPartBuilder();
    const shinBoots = new MeshPartBuilder();
    const shinPad = new MeshPartBuilder();

    shinPants.addLoftedLimb([
      { x: 0, y: 0.02, z: 0, rx: 0.076, rz: 0.078 },
      { x: 0, y: -0.14, z: 0.008, rx: 0.082, rz: 0.086 }, // Muscular gastrocnemius calf curve
      { x: 0, y: -0.29, z: 0.002, rx: 0.072, rz: 0.074 }, // Bloused trouser cuff over boot top
      { x: 0, y: -0.34, z: 0, rx: 0.06, rz: 0.062 },
    ], 16, true);

    // Molded 3D Hard-Shell Tactical Kneepad + Retention Strap
    shinPad.addEllipsoid(0, -0.01, -0.074, 0.058, 0.064, 0.034, 10, 14);
    shinPad.addCylinder(0, -0.01, 0, 0.079, 0.078, 0.032, 14, 'y');

    // Chunky 3D Jungle Combat Boot (Ankle shaft, instep vamp, rounded toe box & thick lugged sole)
    shinBoots.addLoftedLimb([
      { x: 0, y: -0.32, z: 0, rx: 0.062, rz: 0.064 },
      { x: 0, y: -0.43, z: -0.01, rx: 0.058, rz: 0.07 },
      { x: 0, y: -0.495, z: -0.02, rx: 0.062, rz: 0.076 },
    ], 14, true);
    shinBoots.addChamferBox(0, -0.468, -0.055, 0.102, 0.074, 0.238, 0.026);
    shinBoots.addChamferBox(0, -0.496, -0.055, 0.108, 0.024, 0.248, 0.008); // Heavy rubber tread sole

    const shinIdx = s.addNode(
      side > 0 ? 'RightShin' : 'LeftShin',
      [
        { part: shinPants, material: uniformMat },
        { part: shinPad, material: vestMat },
        { part: shinBoots, material: bootMat },
      ],
      { translation: [0, -0.43, 0], isRoot: false }
    );

    const thighPrims = [{ part: thigh, material: uniformMat }];
    if (side > 0) thighPrims.push({ part: thighGear, material: bootMat });

    return s.addNode(
      side > 0 ? 'RightLeg' : 'LeftLeg',
      thighPrims,
      { translation: [side * 0.108, 0, 0], children: [shinIdx], isRoot: false }
    );
  };
  const leftLegIdx = makeArticulatedLeg(-1);
  const rightLegIdx = makeArticulatedLeg(1);

  // 4. Torso + Tactical Vest + Role-Specific Backpack (Assault Pack / RPG Quiver / Radio / Frame Pack)
  const tunic = new MeshPartBuilder();
  const rig = new MeshPartBuilder();
  const pack = new MeshPartBuilder();
  const torsoSkin = new MeshPartBuilder();

  const shoulderWidth = role === 'HEAVY' ? 0.22 : 0.202;
  tunic.addLoftedLimb([
    { x: 0, y: -0.02, z: 0, rx: 0.154, rz: 0.104 },
    { x: 0, y: 0.12, z: 0, rx: 0.162, rz: 0.112 },
    { x: 0, y: 0.28, z: -0.005, rx: 0.184, rz: 0.126 },
    { x: 0, y: 0.43, z: 0, rx: shoulderWidth, rz: 0.122 },
    { x: 0, y: 0.5, z: 0.005, rx: 0.122, rz: 0.088 },
  ], 18, true);

  torsoSkin.addCylinder(0, 0.49, -0.02, 0.06, 0.068, 0.055, 14, 'y');
  // 3D Ballistic Plate Carrier + Padded Shoulder Straps + Cummerbund + 4 Mag Pouches + Chest Admin/Radio
  rig.addChamferBox(0, 0.27, -0.105, 0.26, 0.31, 0.055, 0.014); // Front SAPI plate bag
  rig.addChamferBox(0, 0.28, 0.095, 0.25, 0.31, 0.05, 0.014);   // Rear SAPI plate bag
  rig.addChamferBox(-0.11, 0.445, -0.01, 0.062, 0.036, 0.22, 0.01); // Padded shoulder strap L
  rig.addChamferBox(0.11, 0.445, -0.01, 0.062, 0.036, 0.22, 0.01);  // Padded shoulder strap R
  rig.addCylinder(0, 0.16, 0, 0.188, 0.182, 0.11, 18, 'y');         // Cummerbund wrap

  for (const xOff of [-0.098, -0.033, 0.033, 0.098]) {
    rig.addChamferBox(xOff, 0.185, -0.148, 0.056, 0.13, 0.048, 0.008);
    pack.addChamferBox(xOff, 0.265, -0.148, 0.046, 0.045, 0.026, 0.004); // Exposed rifle mag top!
  }
  rig.addChamferBox(-0.085, 0.34, -0.138, 0.06, 0.085, 0.038, 0.006); // Chest PTT Radio pouch
  rig.addChamferBox(0.055, 0.34, -0.136, 0.095, 0.068, 0.028, 0.006); // Chest admin patch panel
  const chestFlag = new MeshPartBuilder();
  chestFlag.addFlagPatchCard(0.055, 0.34, -0.1515, '-z', 0.064, 0.042); // Front chest flag identification patch!
  rig.addCylinder(0, 0.025, 0, 0.174, 0.17, 0.064, 18, 'y');          // Heavy battle belt
  rig.addChamferBox(-0.168, 0.025, 0.02, 0.055, 0.11, 0.085, 0.01);   // Dump/IFAK belt pouch L

  // Role-Distinctive Backpacks!
  if (isAirForce) {
    // EAO Air-Wing Drone & Aerial Mortar-Bomb Carrier Pack + Chest FPV Tablet!
    pack.addChamferBox(0, 0.28, 0.18, 0.29, 0.36, 0.16, 0.026);
    // Folded Quadcopter Arms + Twin 60mm Aerial Drop-Bombs strapped to pack!
    rig.addCylinder(-0.12, 0.52, 0.18, 0.036, 0.014, 0.24, 12, 'y');
    rig.addCylinder(0.12, 0.52, 0.18, 0.036, 0.014, 0.24, 12, 'y');
    rig.addCylinder(0, 0.62, 0.16, 0.005, 0.003, 0.42, 8, 'y'); // Long-range UAV telemetry mast
    rig.addChamferBox(0, 0.31, -0.165, 0.15, 0.1, 0.025, 0.006, -0.35, 0, 0); // Chest fold-out FPV Drone Tablet
  } else if (role === 'HEAVY') {
    pack.addChamferBox(0, 0.27, 0.175, 0.28, 0.34, 0.15, 0.028);
    // Spare RPG Warheads protruding out top of backpack!
    pack.addCylinder(-0.065, 0.52, 0.175, 0.032, 0.012, 0.22, 10, 'y');
    pack.addCylinder(0.065, 0.52, 0.175, 0.032, 0.012, 0.22, 10, 'y');
  } else if (role === 'SUPPORT') {
    pack.addChamferBox(0, 0.29, 0.185, 0.31, 0.42, 0.17, 0.032);
    pack.addCylinder(0, 0.06, 0.175, 0.065, 0.065, 0.32, 12, 'x');
  } else if (role === 'SQUAD_LEADER') {
    pack.addChamferBox(0, 0.27, 0.16, 0.24, 0.3, 0.12, 0.024);
    rig.addCylinder(0.095, 0.58, 0.16, 0.004, 0.002, 0.36, 6, 'y');
  } else {
    pack.addChamferBox(0, 0.27, 0.165, 0.25, 0.31, 0.135, 0.028);
  }

  const torsoPrims = [
    { part: tunic, material: uniformMat },
    { part: torsoSkin, material: skinMat },
    { part: rig, material: vestMat },
    { part: pack, material: packMat },
  ];
  if (!isAirForce) torsoPrims.push({ part: chestFlag, material: badgeMat });

  const torsoIdx = s.addNode(
    'Torso',
    torsoPrims,
    { children: [headIdx, leftArmIdx, rightArmIdx], isRoot: false }
  );

  const pelvisPart = new MeshPartBuilder();
  pelvisPart.addLoftedLimb([
    { x: 0, y: -0.11, z: 0, rx: 0.156, rz: 0.104 },
    { x: 0, y: -0.03, z: 0, rx: 0.162, rz: 0.11 },
    { x: 0, y: 0.03, z: 0, rx: 0.154, rz: 0.105 },
  ], 16, true);

  s.addNode('Pelvis', [{ part: pelvisPart, material: uniformMat }], {
    translation: [0, 0.94, 0],
    children: [torsoIdx, leftLegIdx, rightLegIdx],
  });

  s.writeGlb(path.join(MODELS_DIR, outFile));
}

function buildFirstPersonHumanArms() {
  const s = new GlbSceneBuilder();
  const skinMat = s.addMaterial('FPSkinMaterial', [0.71, 0.51, 0.37, 1.0], 0.03, 0.56);
  const sleeveMat = s.addMaterial('FPSleeveFabric', [0.88, 0.9, 0.86, 1.0], 0.04, 0.84);
  const gloveMat = s.addMaterial('FPGloveMaterial', [0.11, 0.115, 0.12, 1.0], 0.18, 0.65);
  const watchMat = s.addMaterial('TacticalWatch', [0.06, 0.07, 0.08, 1.0], 0.75, 0.25);

  const makeFPArm = (side, name) => {
    const skin = new MeshPartBuilder();
    const sleeve = new MeshPartBuilder();
    const glove = new MeshPartBuilder();
    const watch = new MeshPartBuilder();

    // Sculpted Half-Finger Tactical Combat Glove Palm + Hard Knuckle Guard + 5 Articulated Fingers at (0,0,0)
    glove.addChamferBox(0, -0.002, 0.018, 0.05, 0.028, 0.068, 0.01);
    watch.addChamferBox(0, 0.014, 0.006, 0.044, 0.008, 0.02, 0.003); // Carbon knuckle protector
    for (let i = 0; i < 4; i++) {
      const fx = -0.017 + i * 0.0113;
      glove.addChamferBox(fx, 0.001, -0.018, 0.01, 0.013, 0.022, 0.003, 0.18, 0, 0);
      skin.addChamferBox(fx, 0.008, -0.036, 0.0095, 0.0115, 0.024, 0.004, 0.58, 0, 0);
      skin.addChamferBox(fx, 0.019, -0.048, 0.0088, 0.0105, 0.018, 0.0035, 0.96, 0, 0);
    }
    // Opposable Human Thumb wrapping side of grip/handguard cleanly without clipping receiver
    glove.addChamferBox(-side * 0.026, 0.01, 0.002, 0.014, 0.014, 0.028, 0.004, 0.14, side * 0.36, 0);
    skin.addChamferBox(-side * 0.02, 0.019, -0.024, 0.0115, 0.0115, 0.024, 0.004, 0.28, side * 0.2, 0);

    // Continuous Organic Lofted Human Forearm + Rolled Ripstop Camo Sleeve (zero boxy seams!)
    skin.addLoftedZ([
      { x: 0, y: -0.003, z: 0.044, rx: 0.025, ry: 0.019 },
      { x: side * 0.008, y: -0.008, z: 0.095, rx: 0.028, ry: 0.025 },
      { x: side * 0.02, y: -0.016, z: 0.165, rx: 0.033, ry: 0.031 },
      { x: side * 0.028, y: -0.022, z: 0.205, rx: 0.031, ry: 0.03 },
    ], 14, true);

    if (side < 0) {
      watch.addCylinder(-0.004, -0.006, 0.062, 0.028, 0.028, 0.02, 14, 'z');
    }

    sleeve.addLoftedZ([
      { x: side * 0.027, y: -0.022, z: 0.195, rx: 0.036, ry: 0.035 }, // Rolled cuff ring
      { x: side * 0.034, y: -0.027, z: 0.23, rx: 0.038, ry: 0.037 },
      { x: side * 0.056, y: -0.044, z: 0.34, rx: 0.041, ry: 0.04 },
      { x: side * 0.078, y: -0.062, z: 0.46, rx: 0.044, ry: 0.043 },
    ], 14, true);

    const prims = [
      { part: skin, material: skinMat },
      { part: glove, material: gloveMat },
      { part: sleeve, material: sleeveMat },
      { part: watch, material: watchMat },
    ];

    s.addNode(name, prims);
  };

  makeFPArm(-1, 'LeftArm');
  makeFPArm(1, 'RightArm');
  s.writeGlb(path.join(MODELS_DIR, 'fp_human_arms.glb'));
}

// ============================================================================
// 5. Urban Battlefield Vehicles & Destructible/Cover Props
// ============================================================================
function buildAPCVehicle() {
  const s = new GlbSceneBuilder();
  const armor = s.addMaterial('NATOArmorGreen', [0.2, 0.23, 0.18, 1.0], 0.38, 0.58);
  const darkMetal = s.addMaterial('UndercarriageSteel', [0.1, 0.11, 0.12, 1.0], 0.82, 0.42);
  const rubber = s.addMaterial('OffroadTireRubber', [0.07, 0.075, 0.08, 1.0], 0.05, 0.88);
  const lamp = s.addMaterial('HeadlightGlow', [1.0, 0.92, 0.72, 1.0], 0.2, 0.1, [1.8, 1.5, 1.0]);

  const hull = new MeshPartBuilder();
  const steel = new MeshPartBuilder();
  const tires = new MeshPartBuilder();
  const lights = new MeshPartBuilder();

  // Lower & Upper Sloped 8x8 Armored Hull (~6.8m long x 2.7m wide x 2.4m tall)
  hull.addChamferBox(0, 1.05, 0, 2.65, 1.15, 6.4, 0.18);
  hull.addChamferBox(0, 1.55, 0.25, 2.35, 0.65, 5.2, 0.16);
  hull.addChamferBox(0, 1.12, -3.22, 2.45, 0.72, 0.85, 0.12, 0.38, 0, 0); // Sloped glacis plate
  // Unmanned 30mm Turret + Autocannon
  hull.addChamferBox(0, 2.15, -0.35, 1.35, 0.58, 1.65, 0.12);
  steel.addCylinder(0, 2.18, -2.15, 0.065, 0.05, 2.2, 16, 'z');
  steel.addChamferBox(-0.75, 2.16, -0.85, 0.22, 0.22, 0.35, 0.03); // Smoke dischargers
  steel.addChamferBox(0.75, 2.16, -0.85, 0.22, 0.22, 0.35, 0.03);
  // 8 Heavy Armored Wheels (4 axles)
  for (const zOff of [-2.25, -0.78, 0.78, 2.25]) {
    for (const side of [-1, 1]) {
      tires.addCylinder(side * 1.28, 0.56, zOff, 0.56, 0.56, 0.42, 20, 'x');
      steel.addCylinder(side * 1.32, 0.56, zOff, 0.3, 0.3, 0.45, 14, 'x');
    }
  }
  lights.addChamferBox(-0.92, 1.25, -3.52, 0.22, 0.12, 0.06, 0.01);
  lights.addChamferBox(0.92, 1.25, -3.52, 0.22, 0.12, 0.06, 0.01);

  s.addNode('APC_Root', [
    { part: hull, material: armor },
    { part: steel, material: darkMetal },
    { part: tires, material: rubber },
    { part: lights, material: lamp },
  ]);
  s.writeGlb(path.join(MODELS_DIR, 'apc_vehicle.glb'));
}

function buildProps() {
  // 1. Corrugated Shipping Container (2.44m x 2.59m x 6.06m)
  {
    const s = new GlbSceneBuilder();
    const paint = s.addMaterial('CargoRustBlue', [0.14, 0.24, 0.34, 1.0], 0.48, 0.62);
    const frameMat = s.addMaterial('ContainerFrame', [0.1, 0.15, 0.2, 1.0], 0.7, 0.48);
    const body = new MeshPartBuilder();
    const frame = new MeshPartBuilder();
    body.addChamferBox(0, 1.3, 0, 2.38, 2.52, 5.98, 0.03);
    for (let z = -2.7; z <= 2.7; z += 0.36) {
      body.addChamferBox(-1.2, 1.3, z, 0.04, 2.38, 0.16, 0.008);
      body.addChamferBox(1.2, 1.3, z, 0.04, 2.38, 0.16, 0.008);
    }
    // Locking vertical door bars
    for (const x of [-0.75, -0.25, 0.25, 0.75]) {
      frame.addCylinder(x, 1.3, 3.01, 0.022, 0.022, 2.35, 8, 'y');
      frame.addCylinder(x, 1.3, -3.01, 0.022, 0.022, 2.35, 8, 'y');
    }
    s.addNode('ShippingContainer', [
      { part: body, material: paint },
      { part: frame, material: frameMat },
    ]);
    s.writeGlb(path.join(MODELS_DIR, 'shipping_container.glb'));
  }

  // 2. Concrete Jersey Barrier (2.8m wide x 1.05m tall x 0.65m base)
  {
    const s = new GlbSceneBuilder();
    const conc = s.addMaterial('WeatheredConcrete', [0.46, 0.47, 0.45, 1.0], 0.05, 0.9);
    const rebar = s.addMaterial('RustyRebar', [0.34, 0.19, 0.12, 1.0], 0.75, 0.65);
    const b = new MeshPartBuilder();
    const r = new MeshPartBuilder();
    b.addChamferBox(0, 0.16, 0, 2.8, 0.32, 0.66, 0.03);
    b.addChamferBox(0, 0.56, 0, 2.8, 0.52, 0.42, 0.04);
    b.addChamferBox(0, 0.92, 0, 2.8, 0.26, 0.26, 0.03);
    r.addCylinder(-0.85, 1.08, 0, 0.018, 0.018, 0.14, 8, 'y');
    r.addCylinder(0.85, 1.08, 0, 0.018, 0.018, 0.14, 8, 'y');
    s.addNode('JerseyBarrier', [
      { part: b, material: conc },
      { part: r, material: rebar },
    ]);
    s.writeGlb(path.join(MODELS_DIR, 'jersey_barrier.glb'));
  }

  // 3. Destructible Tactical Supply Crate (1.0m x 0.9m x 1.0m)
  {
    const s = new GlbSceneBuilder();
    const wood = s.addMaterial('TacticalCrateOlive', [0.31, 0.28, 0.19, 1.0], 0.12, 0.78);
    const steel = s.addMaterial('CrateCornerSteel', [0.14, 0.15, 0.16, 1.0], 0.85, 0.38);
    const c = new MeshPartBuilder();
    const f = new MeshPartBuilder();
    c.addChamferBox(0, 0.45, 0, 0.96, 0.88, 0.96, 0.02);
    f.addChamferBox(0, 0.88, 0, 1.0, 0.06, 1.0, 0.01);
    f.addChamferBox(0, 0.04, 0, 1.0, 0.06, 1.0, 0.01);
    for (const sx of [-0.48, 0.48]) {
      for (const sz of [-0.48, 0.48]) {
        f.addChamferBox(sx, 0.45, sz, 0.07, 0.9, 0.07, 0.008);
      }
    }
    s.addNode('DestructibleCrate', [
      { part: c, material: wood },
      { part: f, material: steel },
    ]);
    s.writeGlb(path.join(MODELS_DIR, 'destructible_crate.glb'));
  }

  // 4. Explosive Fuel Barrel (0.62m dia x 0.94m tall)
  {
    const s = new GlbSceneBuilder();
    const red = s.addMaterial('HazardDrumRed', [0.68, 0.13, 0.1, 1.0], 0.55, 0.44);
    const stripe = s.addMaterial('HazardStripeYellow', [0.86, 0.66, 0.14, 1.0], 0.35, 0.48);
    const drum = new MeshPartBuilder();
    const band = new MeshPartBuilder();
    drum.addCylinder(0, 0.47, 0, 0.29, 0.29, 0.92, 22, 'y');
    band.addCylinder(0, 0.47, 0, 0.302, 0.302, 0.16, 22, 'y');
    drum.addCylinder(0, 0.74, 0, 0.305, 0.305, 0.035, 22, 'y');
    drum.addCylinder(0, 0.2, 0, 0.305, 0.305, 0.035, 22, 'y');
    s.addNode('ExplosiveBarrel', [
      { part: drum, material: red },
      { part: band, material: stripe },
    ]);
    s.writeGlb(path.join(MODELS_DIR, 'explosive_barrel.glb'));
  }

  // 5. Local War Sandbag Bunker Emplacement (2.9m wide x 1.05m tall x 0.95m deep)
  {
    const s = new GlbSceneBuilder();
    const burlap = s.addMaterial('SandbagBurlap', [0.54, 0.46, 0.32, 1.0], 0.04, 0.92);
    const timber = s.addMaterial('BunkerTimber', [0.32, 0.22, 0.14, 1.0], 0.06, 0.85);
    const bags = new MeshPartBuilder();
    const wood = new MeshPartBuilder();
    for (let row = 0; row < 4; row++) {
      const y = 0.13 + row * 0.24;
      const count = row % 2 === 0 ? 4 : 3;
      const startX = -((count - 1) * 0.64) * 0.5;
      for (let i = 0; i < count; i++) {
        const x = startX + i * 0.64;
        const z = Math.abs(x) > 0.7 ? 0.16 : 0;
        bags.addEllipsoid(x, y, z, 0.35, 0.14, 0.24, 8, 12);
      }
    }
    wood.addCylinder(-1.25, 0.55, 0.22, 0.055, 0.055, 1.1, 8, 'y');
    wood.addCylinder(1.25, 0.55, 0.22, 0.055, 0.055, 1.1, 8, 'y');
    s.addNode('SandbagBunker', [
      { part: bags, material: burlap },
      { part: wood, material: timber },
    ]);
    s.writeGlb(path.join(MODELS_DIR, 'sandbag_bunker.glb'));
  }

  // 6. 6x6 Olive Military Troop Transport Truck (2.55m wide x 2.95m tall x 6.4m long)
  {
    const s = new GlbSceneBuilder();
    const olive = s.addMaterial('TruckOlivePaint', [0.21, 0.27, 0.17, 1.0], 0.32, 0.62);
    const canvas = s.addMaterial('TroopCanopyKhaki', [0.36, 0.33, 0.24, 1.0], 0.05, 0.88);
    const steel = s.addMaterial('TruckChassisSteel', [0.11, 0.12, 0.13, 1.0], 0.78, 0.45);
    const tire = s.addMaterial('TruckRubber', [0.07, 0.075, 0.08, 1.0], 0.05, 0.9);
    const glass = s.addMaterial('Windshield', [0.15, 0.28, 0.34, 0.55], 0.2, 0.08, [0, 0, 0], true);

    const pBody = new MeshPartBuilder();
    const pCanopy = new MeshPartBuilder();
    const pSteel = new MeshPartBuilder();
    const pTire = new MeshPartBuilder();
    const pGlass = new MeshPartBuilder();

    pSteel.addChamferBox(0, 0.82, 0, 2.25, 0.36, 6.2, 0.04);             // Chassis frame
    pBody.addChamferBox(0, 1.65, -2.05, 2.38, 1.45, 1.95, 0.1);          // Cab
    pBody.addChamferBox(0, 1.25, -2.85, 2.28, 0.78, 0.85, 0.08);         // Engine hood
    pGlass.addChamferBox(0, 1.95, -3.02, 2.05, 0.58, 0.06, 0.01, -0.18, 0, 0); // Windshield
    pBody.addChamferBox(0, 1.32, 1.05, 2.48, 0.72, 3.95, 0.05);          // Rear troop bed sides
    pCanopy.addChamferBox(0, 2.25, 1.05, 2.44, 1.28, 3.9, 0.28);         // Arched canvas canopy

    for (const zOff of [-2.15, 0.85, 2.15]) {
      for (const side of [-1, 1]) {
        pTire.addCylinder(side * 1.18, 0.54, zOff, 0.54, 0.54, 0.38, 18, 'x');
        pSteel.addCylinder(side * 1.21, 0.54, zOff, 0.26, 0.26, 0.41, 12, 'x');
      }
    }

    s.addNode('MilitaryTruck', [
      { part: pBody, material: olive },
      { part: pCanopy, material: canvas },
      { part: pSteel, material: steel },
      { part: pTire, material: tire },
      { part: pGlass, material: glass },
    ]);
    s.writeGlb(path.join(MODELS_DIR, 'military_truck.glb'));
  }

  // 7. Realistic Multi-Limb Buttress-Rooted Dipterocarp Rainforest Tree & Arching Pinnate Coconut Palm
  {
    const s = new GlbSceneBuilder();
    const barkMat = s.addMaterial('TropicalBark', [0.3, 0.23, 0.16, 1.0], 0.03, 0.94);
    const vineMat = s.addMaterial('JungleLianaVines', [0.22, 0.31, 0.14, 1.0], 0.03, 0.88);
    const leafDark = s.addMaterial('JungleCanopyDeep', [0.1, 0.25, 0.09, 1.0], 0.03, 0.82);
    const leafMid = s.addMaterial('JungleCanopyMid', [0.15, 0.34, 0.12, 1.0], 0.04, 0.76);
    const leafBright = s.addMaterial('JungleCanopySunlit', [0.23, 0.44, 0.15, 1.0], 0.05, 0.7);

    const trunk = new MeshPartBuilder();
    const vines = new MeshPartBuilder();
    const cDeep = new MeshPartBuilder();
    const cMid = new MeshPartBuilder();
    const cSun = new MeshPartBuilder();

    // Organic lofted Dipterocarp trunk with flared base & slight natural S-bend
    trunk.addLoftedLimb([
      { x: 0, y: -0.15, z: 0, rx: 0.68, rz: 0.65 },
      { x: 0.02, y: 0.65, z: -0.02, rx: 0.44, rz: 0.42 },
      { x: 0.05, y: 2.1, z: 0.03, rx: 0.34, rz: 0.33 },
      { x: 0.02, y: 3.8, z: 0.05, rx: 0.28, rz: 0.27 },
      { x: -0.03, y: 5.4, z: 0.02, rx: 0.2, rz: 0.2 },
      { x: 0.0, y: 6.7, z: 0.0, rx: 0.11, rz: 0.11 },
    ], 14, true);

    // 5 Flared Tropical Buttress Plank-Roots radiating around base
    for (let r = 0; r < 5; r++) {
      const ang = (r / 5) * Math.PI * 2 + 0.25;
      const rx = Math.cos(ang) * 0.56;
      const rz = Math.sin(ang) * 0.56;
      trunk.addChamferBox(rx, 0.52, rz, 0.13, 1.35, 0.78, 0.03, -0.36, -ang + Math.PI * 0.5, 0);
    }

    // 5 Forked Primary & Secondary Canopy Boughs + Hanging Jungle Liana Vines
    const boughs = [
      [-0.85, 4.85, 0.55, 0.48, -0.58, 2.3],
      [0.92, 5.05, -0.48, -0.45, 0.62, 2.4],
      [-0.45, 5.55, -0.88, -0.56, -0.32, 2.1],
      [0.52, 5.35, 0.86, 0.54, 0.36, 2.2],
      [0.12, 6.25, -0.18, -0.18, 0.22, 1.8],
    ];
    for (const [bx, by, bz, pitchX, rollZ, len] of boughs) {
      trunk.addChamferBox(bx, by, bz, 0.2, len, 0.2, 0.05, pitchX, 0, rollZ);
      // Hanging liana vine from outer bough
      vines.addCylinder(bx * 1.45, by - 0.85, bz * 1.45, 0.022, 0.015, 2.1, 6, 'y');
    }

    // Multi-tiered sub-crown foliage clusters (deep shaded underside -> mid foliage -> sunlit upper crown)
    cDeep.addEllipsoid(0, 5.35, 0, 2.85, 1.25, 2.75, 10, 14);
    cDeep.addEllipsoid(-1.75, 4.95, 0.95, 1.85, 1.05, 1.75, 9, 12);
    cDeep.addEllipsoid(1.8, 5.1, -0.85, 1.9, 1.08, 1.8, 9, 12);

    cMid.addEllipsoid(-0.95, 5.95, -1.35, 2.05, 1.22, 1.95, 9, 13);
    cMid.addEllipsoid(1.05, 5.85, 1.3, 2.0, 1.18, 1.9, 9, 13);
    cMid.addEllipsoid(-1.55, 5.7, -0.2, 1.65, 1.1, 1.65, 8, 12);

    cSun.addEllipsoid(0.15, 6.95, 0.1, 2.25, 1.28, 2.15, 10, 14);
    cSun.addEllipsoid(-0.95, 6.55, 0.75, 1.55, 0.98, 1.5, 8, 12);
    cSun.addEllipsoid(1.1, 6.6, -0.65, 1.6, 1.02, 1.55, 8, 12);

    s.addNode('JungleTree', [
      { part: trunk, material: barkMat },
      { part: vines, material: vineMat },
      { part: cDeep, material: leafDark },
      { part: cMid, material: leafMid },
      { part: cSun, material: leafBright },
    ]);
    s.writeGlb(path.join(MODELS_DIR, 'jungle_tree.glb'));
  }

  {
    const s = new GlbSceneBuilder();
    const trunkMat = s.addMaterial('PalmTrunk', [0.36, 0.29, 0.21, 1.0], 0.03, 0.92);
    const nutMat = s.addMaterial('CoconutCluster', [0.28, 0.34, 0.14, 1.0], 0.05, 0.65);
    const frondMat = s.addMaterial('PalmFronds', [0.15, 0.39, 0.12, 1.0], 0.06, 0.64);
    const trunk = new MeshPartBuilder();
    const nuts = new MeshPartBuilder();
    const fronds = new MeshPartBuilder();

    for (let seg = 0; seg < 10; seg++) {
      const y = 0.35 + seg * 0.68;
      const leanX = Math.sin(seg * 0.16) * 0.46;
      const leanZ = Math.cos(seg * 0.12) * 0.14 - 0.14;
      const r = 0.25 - seg * 0.013;
      trunk.addCylinder(leanX, y, leanZ, r, r * 0.91, 0.72, 10, 'y');
    }
    const topX = Math.sin(9 * 0.16) * 0.46;
    const topZ = Math.cos(9 * 0.12) * 0.14 - 0.14;
    const topY = 7.05;

    // Green coconut cluster beneath crownshaft
    for (let c = 0; c < 5; c++) {
      const ca = (c / 5) * Math.PI * 2;
      nuts.addEllipsoid(topX + Math.cos(ca) * 0.18, topY - 0.22, topZ + Math.sin(ca) * 0.18, 0.11, 0.13, 0.11, 7, 9);
    }

    // 11 Multi-Segment Arching Pinnate Fronds (drooping gracefully from crown)
    for (let f = 0; f < 11; f++) {
      const ang = (f / 11) * Math.PI * 2 + (f % 2) * 0.12;
      const tierLift = f % 2 === 0 ? 0.18 : -0.06;
      const yaw = -ang + Math.PI * 0.5;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      // Inner rising rachis + mid arching blade + drooping outer leaflet tip
      fronds.addChamferBox(topX + ca * 0.65, topY + 0.16 + tierLift, topZ + sa * 0.65, 0.44, 0.05, 1.25, 0.02, -0.22, yaw, 0);
      fronds.addChamferBox(topX + ca * 1.68, topY + 0.06 + tierLift, topZ + sa * 1.68, 0.62, 0.045, 1.18, 0.02, 0.24, yaw, 0);
      fronds.addChamferBox(topX + ca * 2.58, topY - 0.38 + tierLift, topZ + sa * 2.58, 0.38, 0.035, 0.98, 0.015, 0.66, yaw, 0);
    }

    s.addNode('TropicalPalm', [
      { part: trunk, material: trunkMat },
      { part: nuts, material: nutMat },
      { part: fronds, material: frondMat },
    ]);
    s.writeGlb(path.join(MODELS_DIR, 'tropical_palm.glb'));
  }

  // 8. Traditional Rural Myanmar Teak-Stilt Village House (7.2m wide x 5.8m deep x 5.4m tall)
  {
    const s = new GlbSceneBuilder();
    const teak = s.addMaterial('VillageTeakTimber', [0.36, 0.23, 0.14, 1.0], 0.04, 0.84);
    const bambooMat = s.addMaterial('WovenBambooWall', [0.58, 0.47, 0.3, 1.0], 0.03, 0.88);
    const roofMat = s.addMaterial('ThatchZincRoof', [0.38, 0.34, 0.25, 1.0], 0.28, 0.68);

    const posts = new MeshPartBuilder();
    const walls = new MeshPartBuilder();
    const roof = new MeshPartBuilder();

    // 9 Sturdy Wooden Stilts raising living deck to y = 1.45m
    for (const sx of [-3.1, 0, 3.1]) {
      for (const sz of [-2.4, 0, 2.4]) {
        posts.addCylinder(sx, 0.75, sz, 0.14, 0.14, 1.5, 10, 'y');
      }
    }
    posts.addChamferBox(0, 1.48, 0, 6.8, 0.18, 5.4, 0.02);    // Elevated wooden plank floor
    posts.addChamferBox(0, 1.48, 3.2, 3.2, 0.14, 1.2, 0.02);  // Front veranda porch
    for (let st = 0; st < 5; st++) {
      posts.addChamferBox(0, 0.25 + st * 0.26, 4.3 - st * 0.24, 1.6, 0.1, 0.28, 0.01); // Porch stairs
    }

    // Woven Bamboo & Timber Cabin Walls (with open front doorway & side windows)
    walls.addChamferBox(0, 2.85, -2.55, 6.5, 2.55, 0.16, 0.02);   // Back wall
    walls.addChamferBox(-3.2, 2.85, 0, 0.16, 2.55, 5.1, 0.02);    // West wall
    walls.addChamferBox(3.2, 2.85, 0, 0.16, 2.55, 5.1, 0.02);     // East wall
    walls.addChamferBox(-2.05, 2.85, 2.55, 2.4, 2.55, 0.16, 0.02); // Front wall L
    walls.addChamferBox(2.05, 2.85, 2.55, 2.4, 2.55, 0.16, 0.02);  // Front wall R (leaves 1.7m doorway!)

    // Pitched Gable Roof
    roof.addChamferBox(-1.95, 4.55, 0, 4.3, 0.14, 6.2, 0.02, 0, 0, 0.42);
    roof.addChamferBox(1.95, 4.55, 0, 4.3, 0.14, 6.2, 0.02, 0, 0, -0.42);

    s.addNode('MyanmarStiltHouse', [
      { part: posts, material: teak },
      { part: walls, material: bambooMat },
      { part: roof, material: roofMat },
    ]);
    s.writeGlb(path.join(MODELS_DIR, 'stilt_house.glb'));
  }

  // 9. Jungle River Timber Crossing Bridge (4.4m wide x 18.0m long)
  {
    const s = new GlbSceneBuilder();
    const darkWood = s.addMaterial('BridgeHeavyTimber', [0.3, 0.2, 0.12, 1.0], 0.04, 0.86);
    const ropeMat = s.addMaterial('BridgeHempRope', [0.56, 0.46, 0.3, 1.0], 0.02, 0.92);
    const wood = new MeshPartBuilder();
    const rope = new MeshPartBuilder();

    wood.addChamferBox(-1.7, -0.18, 0, 0.32, 0.32, 18.0, 0.03);
    wood.addChamferBox(1.7, -0.18, 0, 0.32, 0.32, 18.0, 0.03);
    for (let z = -8.6; z <= 8.6; z += 0.58) {
      wood.addChamferBox(0, 0.04, z, 4.2, 0.12, 0.48, 0.015);
    }
    for (const z of [-8.2, -4.1, 0, 4.1, 8.2]) {
      for (const side of [-2.0, 2.0]) {
        wood.addCylinder(side, -1.2, z, 0.16, 0.16, 4.6, 10, 'y'); // Riverbed pilings + rail posts
      }
    }
    rope.addCylinder(-2.0, 0.95, 0, 0.04, 0.04, 17.6, 8, 'z');
    rope.addCylinder(2.0, 0.95, 0, 0.04, 0.04, 17.6, 8, 'z');

    s.addNode('WoodenBridge', [
      { part: wood, material: darkWood },
      { part: rope, material: ropeMat },
    ]);
    s.writeGlb(path.join(MODELS_DIR, 'wooden_bridge.glb'));
  }

  // 10. Military Camp Guard Watchtower (4.2m x 4.2m base, 8.2m tall) & Pitched Command Tent
  {
    const s = new GlbSceneBuilder();
    const timber = s.addMaterial('TowerTimber', [0.31, 0.22, 0.14, 1.0], 0.05, 0.85);
    const zinc = s.addMaterial('TowerZincRoof', [0.34, 0.37, 0.38, 1.0], 0.58, 0.45);
    const frame = new MeshPartBuilder();
    const roof = new MeshPartBuilder();

    for (const sx of [-1.8, 1.8]) {
      for (const sz of [-1.8, 1.8]) {
        frame.addCylinder(sx, 3.8, sz, 0.15, 0.13, 7.6, 10, 'y');
      }
    }
    frame.addChamferBox(0, 4.6, 0, 4.1, 0.22, 4.1, 0.02); // Sniper deck at y=4.6m
    frame.addChamferBox(0, 5.25, -1.95, 4.1, 1.1, 0.18, 0.02);
    frame.addChamferBox(-1.95, 5.25, 0, 0.18, 1.1, 4.1, 0.02);
    frame.addChamferBox(1.95, 5.25, 0, 0.18, 1.1, 4.1, 0.02);
    roof.addChamferBox(0, 7.75, 0, 4.6, 0.2, 4.6, 0.03);

    s.addNode('Watchtower', [
      { part: frame, material: timber },
      { part: roof, material: zinc },
    ]);
    s.writeGlb(path.join(MODELS_DIR, 'watchtower.glb'));
  }

  {
    const s = new GlbSceneBuilder();
    const canvas = s.addMaterial('MilitaryTentOlive', [0.22, 0.29, 0.19, 1.0], 0.04, 0.9);
    const poleMat = s.addMaterial('TentPoles', [0.25, 0.22, 0.18, 1.0], 0.25, 0.7);
    const tent = new MeshPartBuilder();
    const poles = new MeshPartBuilder();

    tent.addChamferBox(0, 1.05, 0, 4.8, 2.1, 7.4, 0.04);
    tent.addChamferBox(-1.3, 2.55, 0, 2.8, 0.16, 7.6, 0.02, 0, 0, 0.46);
    tent.addChamferBox(1.3, 2.55, 0, 2.8, 0.16, 7.6, 0.02, 0, 0, -0.46);
    poles.addCylinder(0, 1.55, -3.75, 0.06, 0.06, 3.1, 8, 'y');
    poles.addCylinder(0, 1.55, 3.75, 0.06, 0.06, 3.1, 8, 'y');

    s.addNode('MilitaryTent', [
      { part: tent, material: canvas },
      { part: poles, material: poleMat },
    ]);
    s.writeGlb(path.join(MODELS_DIR, 'military_tent.glb'));
  }

  // 11. Village Stone Water Well & Ancient Mossy Jungle Ruin Wall
  {
    const s = new GlbSceneBuilder();
    const stone = s.addMaterial('WellMasonry', [0.42, 0.41, 0.38, 1.0], 0.04, 0.92);
    const wood = s.addMaterial('WellTimber', [0.33, 0.22, 0.14, 1.0], 0.04, 0.86);
    const w = new MeshPartBuilder();
    const t = new MeshPartBuilder();
    w.addCylinder(0, 0.48, 0, 0.92, 0.92, 0.96, 18, 'y', 0.76);
    t.addCylinder(-0.82, 1.45, 0, 0.06, 0.06, 1.9, 8, 'y');
    t.addCylinder(0.82, 1.45, 0, 0.06, 0.06, 1.9, 8, 'y');
    t.addChamferBox(0, 2.45, 0, 2.1, 0.18, 1.4, 0.02);
    s.addNode('StoneWell', [
      { part: w, material: stone },
      { part: t, material: wood },
    ]);
    s.writeGlb(path.join(MODELS_DIR, 'stone_well.glb'));
  }

  // 12. War-Ground Concertina Barbed-Wire Entanglement on Crossed Timber/Steel Stakes (3.6m span)
  {
    const s = new GlbSceneBuilder();
    const stakeWood = s.addMaterial('TrenchStakeTimber', [0.27, 0.19, 0.12, 1.0], 0.05, 0.88);
    const razorSteel = s.addMaterial('ConcertinaRazorWire', [0.36, 0.37, 0.39, 1.0], 0.82, 0.38);
    const stakes = new MeshPartBuilder();
    const wire = new MeshPartBuilder();

    for (const sx of [-1.5, 0, 1.5]) {
      stakes.addChamferBox(sx, 0.52, 0, 0.09, 1.28, 0.09, 0.01, 0.52, 0, 0);
      stakes.addChamferBox(sx, 0.52, 0, 0.09, 1.28, 0.09, 0.01, -0.52, 0, 0);
    }
    stakes.addCylinder(0, 0.56, 0, 0.035, 0.035, 3.35, 8, 'x');

    // Coiled razor-wire rings + horizontal taut barbed strands
    for (let i = 0; i < 16; i++) {
      const wx = -1.65 + (i / 15) * 3.3;
      const tilt = (i % 2 === 0 ? 1 : -1) * 0.18;
      for (let seg = 0; seg < 10; seg++) {
        const a0 = (seg / 10) * Math.PI * 2;
        const cy = 0.54 + Math.sin(a0) * 0.42;
        const cz = Math.cos(a0) * 0.42;
        wire.addChamferBox(wx + Math.cos(a0) * 0.04, cy, cz, 0.022, 0.022, 0.28, 0.004, a0, tilt, 0);
      }
    }
    for (const [wy, wz] of [[0.88, 0], [0.54, 0.38], [0.54, -0.38], [0.25, 0.26], [0.25, -0.26]]) {
      wire.addCylinder(0, wy, wz, 0.012, 0.012, 3.5, 6, 'x');
    }

    s.addNode('BarbedWireObstacle', [
      { part: stakes, material: stakeWood },
      { part: wire, material: razorSteel },
    ]);
    s.writeGlb(path.join(MODELS_DIR, 'barbed_wire.glb'));
  }

  // 13. Military Command Flagpoles (6.8m Tall Steel Mast + Subdivided Wind-Waving Cloth Flag!)
  for (const [isMyanmarFlag, fileName, matName] of [
    [true, 'flagpole_myanmar.glb', 'MyanmarFlagBanner'],
    [false, 'flagpole_eao.glb', 'EaoFlagBanner'],
  ]) {
    const s = new GlbSceneBuilder();
    const baseConcrete = s.addMaterial('FlagPedestalConcrete', [0.38, 0.37, 0.35, 1.0], 0.06, 0.88);
    const mastSteel = s.addMaterial('FlagMastSteel', [0.72, 0.75, 0.78, 1.0], 0.88, 0.24);
    const finialGold = s.addMaterial(
      'FlagFinial',
      isMyanmarFlag ? [0.92, 0.74, 0.18, 1.0] : [0.78, 0.8, 0.82, 1.0],
      0.85,
      0.22
    );
    const bannerMat = s.addMaterial(matName, [1.0, 1.0, 1.0, 1.0], 0.04, 0.68);

    const ped = new MeshPartBuilder();
    const mast = new MeshPartBuilder();
    const finial = new MeshPartBuilder();
    const banner = new MeshPartBuilder();

    ped.addCylinder(0, 0.22, 0, 0.58, 0.48, 0.44, 12, 'y');
    ped.addCylinder(0, 0.52, 0, 0.34, 0.28, 0.22, 12, 'y');
    mast.addCylinder(0, 3.65, 0, 0.058, 0.036, 6.5, 12, 'y');
    mast.addCylinder(-0.065, 3.55, 0, 0.006, 0.006, 5.9, 6, 'y'); // Halyard rope
    finial.addEllipsoid(0, 6.96, 0, 0.085, 0.095, 0.085, 10, 14);

    // Subdivided 1.95m x 1.28m flag cloth extending +X from mast top (y = 5.48..6.76)
    banner.addSubdividedBanner(0.042, 5.48, 0, 1.95, 1.28, 16, 8);

    s.addNode(isMyanmarFlag ? 'MyanmarFlagpole' : 'EaoFlagpole', [
      { part: ped, material: baseConcrete },
      { part: mast, material: mastSteel },
      { part: finial, material: finialGold },
      { part: banner, material: bannerMat },
    ]);
    s.writeGlb(path.join(MODELS_DIR, fileName));
  }
}

// ============================================================================
// 6. Zero-Dependency PNG Encoder & Tileable PBR Map Generator (512x512)
// ============================================================================
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const t = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crcBuf]);
}

function writeRgbPng(filePath, width, height, rgbBytes) {
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter None
    rgbBytes.copy(raw, y * stride + 1, y * width * 3, (y + 1) * width * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const idat = zlib.deflateSync(raw, { level: 6 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  fs.writeFileSync(
    filePath,
    Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))])
  );
}

function writeRgbaPng(filePath, width, height, rgbaBytes) {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    rgbaBytes.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA (Truecolor with Alpha!)
  const idat = zlib.deflateSync(raw, { level: 6 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  fs.writeFileSync(
    filePath,
    Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))])
  );
}

function hash2d(ix, iy, seed) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function tileNoise(u, v, period, seed) {
  const x = u * period;
  const y = v * period;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const x0 = ((ix % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y0 = ((iy % period) + period) % period;
  const y1 = (y0 + 1) % period;
  const a = hash2d(x0, y0, seed);
  const b = hash2d(x1, y0, seed);
  const c = hash2d(x0, y1, seed);
  const d = hash2d(x1, y1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbmTile(u, v, basePeriod, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(u, v, p, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

function generatePbrTextureSet(name, size, sampler, normalStrength = 2.6) {
  const albedo = Buffer.alloc(size * size * 3);
  const rough = Buffer.alloc(size * size * 3);
  const heightMap = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const { r, g, b, roughness, height } = sampler(u, v);
      const idx = (y * size + x) * 3;
      albedo[idx] = Math.max(0, Math.min(255, Math.round(r * 255)));
      albedo[idx + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
      albedo[idx + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
      const rv = Math.max(0, Math.min(255, Math.round(roughness * 255)));
      rough[idx] = rv;
      rough[idx + 1] = rv;
      rough[idx + 2] = rv;
      heightMap[y * size + x] = height;
    }
  }

  // Compute Tangent-Space Normal Map via Sobel filter on tileable heightMap
  const normal = Buffer.alloc(size * size * 3);
  const hAt = (x, y) => heightMap[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx =
        (hAt(x + 1, y - 1) + 2 * hAt(x + 1, y) + hAt(x + 1, y + 1)) -
        (hAt(x - 1, y - 1) + 2 * hAt(x - 1, y) + hAt(x - 1, y + 1));
      const dy =
        (hAt(x - 1, y + 1) + 2 * hAt(x, y + 1) + hAt(x + 1, y + 1)) -
        (hAt(x - 1, y - 1) + 2 * hAt(x, y - 1) + hAt(x + 1, y - 1));
      let nx = -dx * normalStrength;
      let ny = -dy * normalStrength;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      nx /= len; ny /= len; nz /= len;
      const idx = (y * size + x) * 3;
      normal[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      normal[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normal[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
    }
  }

  writeRgbPng(path.join(TEXTURES_DIR, `${name}_albedo.png`), size, size, albedo);
  writeRgbPng(path.join(TEXTURES_DIR, `${name}_normal.png`), size, size, normal);
  writeRgbPng(path.join(TEXTURES_DIR, `${name}_roughness.png`), size, size, rough);
}

function buildAllPbrTextures() {
  const S = 256;
  // 1. Smooth Realistic Wet Urban Asphalt (fine aggregate, subtle normal bump, zero lava-rock look!)
  generatePbrTextureSet('asphalt', S, (u, v) => {
    const grain = fbmTile(u, v, 64, 3, 101);
    const macro = fbmTile(u, v, 6, 3, 202);
    const puddle = macro > 0.66 ? (macro - 0.66) * 2.2 : 0;
    const base = 0.16 + grain * 0.055 - puddle * 0.04;
    return {
      r: base,
      g: base * 1.01,
      b: base * 1.04,
      roughness: Math.max(0.16, 0.88 - puddle * 0.62 - grain * 0.05),
      height: grain * 0.35 * (1 - puddle * 0.85),
    };
  }, 1.05);

  // 2. Architectural Poured Concrete (formwork seams + surface pores)
  generatePbrTextureSet('concrete', S, (u, v) => {
    const pores = fbmTile(u, v, 16, 4, 303);
    const stain = fbmTile(u, v, 6, 3, 404);
    const seamU = Math.min((u * 2) % 1, 1 - ((u * 2) % 1)) < 0.012 ? 1 : 0;
    const seamV = Math.min((v * 4) % 1, 1 - ((v * 4) % 1)) < 0.012 ? 1 : 0;
    const seam = Math.max(seamU, seamV);
    const lum = 0.42 + pores * 0.14 - stain * 0.1 - seam * 0.12;
    return {
      r: lum * 1.01,
      g: lum,
      b: lum * 0.97,
      roughness: 0.78 + pores * 0.16,
      height: pores * 0.7 - seam * 0.45,
    };
  }, 2.8);

  // 3. Weathered Industrial Brick
  generatePbrTextureSet('brick', S, (u, v) => {
    const row = Math.floor(v * 12);
    const bu = ((u * 6 + (row % 2) * 0.5) % 1);
    const bv = (v * 12) % 1;
    const mortar = bu < 0.06 || bv < 0.1;
    const n = fbmTile(u, v, 18, 3, 505);
    const brickTint = hash2d(Math.floor(u * 6 + (row % 2) * 0.5), row, 606);
    if (mortar) {
      const m = 0.36 + n * 0.08;
      return { r: m, g: m * 0.98, b: m * 0.94, roughness: 0.92, height: 0.18 + n * 0.1 };
    }
    const r = 0.36 + brickTint * 0.14 + n * 0.08;
    return { r, g: r * 0.56, b: r * 0.44, roughness: 0.76 + n * 0.12, height: 0.75 + n * 0.2 };
  }, 3.6);

  // 4. Anisotropic Brushed Gunmetal
  generatePbrTextureSet('gunmetal', S, (u, v) => {
    const brush = tileNoise(u, v * 0.15, 64, 707) * 0.6 + fbmTile(u, v, 12, 3, 808) * 0.4;
    const c = 0.18 + brush * 0.1;
    return { r: c * 0.96, g: c, b: c * 1.06, roughness: 0.28 + brush * 0.22, height: brush * 0.45 };
  }, 1.8);

  // 5. Corrugated Warehouse / Container Steel
  generatePbrTextureSet('corrugated', S, (u, v) => {
    const wave = Math.sin(u * Math.PI * 2 * 14) * 0.5 + 0.5;
    const grime = fbmTile(u, v, 8, 3, 909);
    const c = 0.22 + wave * 0.08 - grime * 0.07;
    return { r: c * 0.92, g: c, b: c * 1.08, roughness: 0.42 + grime * 0.3, height: wave * 0.85 + grime * 0.1 };
  }, 4.0);

  // 6. Myanmar Tropical Laterite Red-Ochre Dirt & Jungle Soil
  generatePbrTextureSet('laterite', S, (u, v) => {
    const soil = fbmTile(u, v, 18, 4, 1101);
    const pebbles = fbmTile(u, v, 48, 2, 1202);
    const damp = fbmTile(u, v, 6, 3, 1303);
    const base = 0.34 + soil * 0.16 - damp * 0.09;
    return {
      r: base * 1.24,
      g: base * 0.78,
      b: base * 0.52,
      roughness: Math.max(0.32, 0.92 - damp * 0.35),
      height: soil * 0.65 + pebbles * 0.35,
    };
  }, 3.4);

  // 7. Tropical Teak Timber / Township Wood Planks
  generatePbrTextureSet('timber', S, (u, v) => {
    const plankSeam = Math.min((v * 8) % 1, 1 - ((v * 8) % 1)) < 0.025 ? 1 : 0;
    const grain = tileNoise(u * 0.25, v, 48, 1404) * 0.65 + fbmTile(u, v, 14, 3, 1505) * 0.35;
    const c = (0.31 + grain * 0.15) * (1 - plankSeam * 0.45);
    return {
      r: c * 1.18,
      g: c * 0.84,
      b: c * 0.56,
      roughness: 0.74 + grain * 0.18,
      height: grain * 0.6 - plankSeam * 0.5,
    };
  }, 3.0);

  // 8. Authentic Myanmar Soldier (Tatmadaw) Emerald-Olive Woodland Digital Camo Fabric
  generatePbrTextureSet('tatmadaw_camo', S, (u, v) => {
    const ripstop = ((Math.floor(u * 128) % 2 === 0) || (Math.floor(v * 128) % 2 === 0)) ? 0.025 : 0;
    const blotch1 = fbmTile(Math.floor(u * 48) / 48, Math.floor(v * 48) / 48, 8, 3, 1601);
    const blotch2 = fbmTile(Math.floor(u * 64) / 64, Math.floor(v * 64) / 64, 14, 2, 1702);
    // 4-tone Tatmadaw woodland/digital palette: olive drab, deep forest green, earth brown, dark moss
    let r = 0.23, g = 0.34, b = 0.17; // Base olive green
    if (blotch1 > 0.62) {
      r = 0.11; g = 0.21; b = 0.10;   // Deep forest green
    } else if (blotch2 > 0.65) {
      r = 0.27; g = 0.21; b = 0.13;   // Earth bark brown
    } else if (blotch1 < 0.32) {
      r = 0.30; g = 0.41; b = 0.21;   // Foliage highlight olive
    }
    return {
      r: r + ripstop,
      g: g + ripstop,
      b: b + ripstop,
      roughness: 0.86 - ripstop * 1.5,
      height: ripstop * 4.0 + blotch1 * 0.15,
    };
  }, 1.6);

  // 9. Authentic EAO Resistance Jungle Tiger-Stripe / Multi-Woodland Camo Fabric
  generatePbrTextureSet('eao_camo', S, (u, v) => {
    const ripstop = ((Math.floor(u * 128) % 2 === 0) || (Math.floor(v * 128) % 2 === 0)) ? 0.025 : 0;
    // Horizontal stretched tiger-stripe distortion
    const warp = fbmTile(u, v, 6, 3, 1803) * 0.18;
    const stripe = fbmTile(u * 0.45 + warp, v * 2.2, 10, 3, 1904);
    const sub = fbmTile(u, v, 12, 3, 2005);
    let r = 0.21, g = 0.27, b = 0.17; // Jungle sage
    if (stripe > 0.6) {
      r = 0.07; g = 0.08; b = 0.07;   // Charcoal black tiger-stripe
    } else if (stripe < 0.35) {
      r = 0.34; g = 0.28; b = 0.18;   // Khaki tan brush
    } else if (sub > 0.58) {
      r = 0.13; g = 0.22; b = 0.12;   // Deep jungle leaf
    }
    return {
      r: r + ripstop,
      g: g + ripstop,
      b: b + ripstop,
      roughness: 0.87 - ripstop * 1.4,
      height: ripstop * 4.0 + stripe * 0.18,
    };
  }, 1.6);

  // 10. Lush Mossy Rainforest Floor & Leaf-Litter PBR Texture
  generatePbrTextureSet('forest_floor', S, (u, v) => {
    const moss = fbmTile(u, v, 10, 4, 2101);
    const leaves = fbmTile(u, v, 36, 3, 2202);
    const twigs = tileNoise(u * 2.0, v, 48, 2303);
    const isMoss = moss > 0.46;
    const r = isMoss ? 0.14 + leaves * 0.1 : 0.24 + leaves * 0.12;
    const g = isMoss ? 0.28 + leaves * 0.14 : 0.2 + leaves * 0.09;
    const b = isMoss ? 0.1 + leaves * 0.06 : 0.13 + leaves * 0.06;
    return {
      r,
      g,
      b,
      roughness: 0.78 + twigs * 0.18,
      height: moss * 0.5 + leaves * 0.35 + twigs * 0.15,
    };
  }, 2.8);

  // 11. Gritty Combat Skin, Sweat Sheen & Camo War-Paint PBR Texture ('human_warface')
  generatePbrTextureSet('human_warface', S, (u, v) => {
    const pores = tileNoise(u, v, 64, 4101);
    const blotch = fbmTile(u, v, 10, 3, 4102);
    const soot = fbmTile(u * 1.4, v * 1.4, 8, 3, 4103);
    const stripeDiag = Math.sin((u * 3.0 + v * 2.0) * Math.PI * 2 + blotch * 2.2);
    const isWarPaint = stripeDiag > 0.72 && soot > 0.46;

    // Southeast Asian sun-weathered skin tone + battle soot + camo face paint streaks
    let r = 0.69 + (blotch - 0.5) * 0.08 - soot * 0.09;
    let g = 0.49 + (blotch - 0.5) * 0.06 - soot * 0.08;
    let b = 0.35 + (blotch - 0.5) * 0.05 - soot * 0.06;

    if (isWarPaint) {
      r = 0.15 + blotch * 0.06;
      g = 0.2 + blotch * 0.07;
      b = 0.12 + blotch * 0.04;
    }

    return {
      r,
      g,
      b,
      roughness: isWarPaint ? 0.86 : 0.42 + pores * 0.22, // Sweat specular sheen on bare skin!
      height: pores * 0.45 + (isWarPaint ? 0.25 : 0),
    };
  }, 1.8);
}

/**
 * Builds:
 *  1) combat_drone.glb — Tactical Quadcopter Bomber UAV with 4 spinning Rotor nodes & ventral HE Bomb
 *  2) drone_bomb.glb   — High-Explosive Finned 60mm Aerial Mortar Drop-Bomb
 *  3) drone_bomber.glb — Armory & FP Tactical FPV Drone Controller + Armed Bomber UAV Rig
 */
function buildTacticalBomberDroneAssets() {
  // 1. Finned 60mm Aerial Mortar Bomb (drone_bomb.glb)
  {
    const s = new GlbSceneBuilder();
    const olive = s.addMaterial('OrdnanceOlive', [0.24, 0.31, 0.18, 1.0], 0.38, 0.52);
    const brass = s.addMaterial('FuseBrass', [0.82, 0.66, 0.24, 1.0], 0.88, 0.28);
    const steel = s.addMaterial('TailFinSteel', [0.16, 0.18, 0.2, 1.0], 0.82, 0.38);

    const body = new MeshPartBuilder();
    const nose = new MeshPartBuilder();
    const fins = new MeshPartBuilder();

    // Vertical teardrop mortar shell (nose pointing -Y so falling straight down looks authentic!)
    body.addLoftedLimb([
      { x: 0, y: -0.18, z: 0, rx: 0.016, rz: 0.016 },
      { x: 0, y: -0.1, z: 0, rx: 0.052, rz: 0.052 },
      { x: 0, y: 0.02, z: 0, rx: 0.056, rz: 0.056 },
      { x: 0, y: 0.12, z: 0, rx: 0.024, rz: 0.024 },
      { x: 0, y: 0.22, z: 0, rx: 0.014, rz: 0.014 },
    ], 16, true);
    nose.addCylinder(0, -0.205, 0, 0.014, 0.008, 0.05, 12, 'y');
    for (let f = 0; f < 4; f++) {
      const ang = (f / 4) * Math.PI * 2;
      fins.addChamferBox(
        Math.cos(ang) * 0.036,
        0.18,
        Math.sin(ang) * 0.036,
        0.055,
        0.095,
        0.006,
        0.001,
        0,
        -ang,
        0
      );
    }
    s.addNode('DroneBomb', [
      { part: body, material: olive },
      { part: nose, material: brass },
      { part: fins, material: steel },
    ]);
    s.writeGlb(path.join(MODELS_DIR, 'drone_bomb.glb'));
  }

  // 2. Quadcopter Bomber UAV (combat_drone.glb)
  {
    const s = new GlbSceneBuilder();
    const carbon = s.addMaterial('CarbonFrame', [0.1, 0.11, 0.13, 1.0], 0.55, 0.36);
    const armor = s.addMaterial('UAVCanopySlate', [0.18, 0.25, 0.32, 1.0], 0.42, 0.48);
    const lens = s.addMaterial('OpticLens', [0.08, 0.45, 0.62, 1.0], 0.85, 0.12, [0.05, 0.35, 0.5]);
    const ledRed = s.addMaterial('NavLedRed', [1.0, 0.18, 0.12, 1.0], 0.1, 0.2, [2.2, 0.2, 0.1]);
    const bombOlive = s.addMaterial('UnderBombOlive', [0.25, 0.33, 0.19, 1.0], 0.35, 0.52);

    const frame = new MeshPartBuilder();
    const body = new MeshPartBuilder();
    const cam = new MeshPartBuilder();
    const leds = new MeshPartBuilder();

    // Central avionics pod + battery pack + landing skids
    body.addChamferBox(0, 0.04, 0, 0.24, 0.095, 0.38, 0.024);
    frame.addChamferBox(0, 0.1, 0.02, 0.16, 0.055, 0.22, 0.012);
    // Electro-optical gimbal turret under nose
    frame.addEllipsoid(0, -0.045, -0.14, 0.052, 0.052, 0.052, 10, 14);
    cam.addCylinder(0, -0.045, -0.185, 0.026, 0.026, 0.02, 12, 'z');
    // Landing skids
    frame.addCylinder(-0.14, -0.12, 0, 0.01, 0.01, 0.42, 8, 'z');
    frame.addCylinder(0.14, -0.12, 0, 0.01, 0.01, 0.42, 8, 'z');
    frame.addCylinder(-0.14, -0.05, -0.12, 0.009, 0.009, 0.15, 8, 'y');
    frame.addCylinder(0.14, -0.05, -0.12, 0.009, 0.009, 0.15, 8, 'y');
    frame.addCylinder(-0.14, -0.05, 0.12, 0.009, 0.009, 0.15, 8, 'y');
    frame.addCylinder(0.14, -0.05, 0.12, 0.009, 0.009, 0.15, 8, 'y');

    // 4 Diagonal X-Frame Arms + Brushless Motor Pods + Articulated Rotor Nodes
    const rotorSpecs = [
      ['RotorFL', -0.34, -0.34],
      ['RotorFR', 0.34, -0.34],
      ['RotorRL', -0.34, 0.34],
      ['RotorRR', 0.34, 0.34],
    ];
    const childIndices = [];
    for (const [rName, rx, rz] of rotorSpecs) {
      const ang = Math.atan2(rx, rz);
      frame.addChamferBox(rx * 0.5, 0.035, rz * 0.5, 0.028, 0.022, 0.48, 0.005, 0, ang, 0);
      frame.addCylinder(rx, 0.06, rz, 0.036, 0.036, 0.045, 14, 'y');
      leds.addEllipsoid(rx, 0.02, rz, 0.016, 0.012, 0.016, 6, 8);

      const blade = new MeshPartBuilder();
      blade.addChamferBox(0, 0, 0, 0.38, 0.005, 0.034, 0.001, 0.08, 0, 0);
      blade.addChamferBox(0, 0, 0, 0.034, 0.005, 0.38, 0.001, 0, 0, 0.08);
      blade.addCylinder(0, 0.008, 0, 0.016, 0.01, 0.02, 10, 'y');
      childIndices.push(
        s.addNode(rName, [{ part: blade, material: carbon }], {
          translation: [rx, 0.09, rz],
          isRoot: false,
        })
      );
    }

    // Underslung Finned Mortar Payload Node ('AttachedBomb')
    const bPart = new MeshPartBuilder();
    bPart.addCylinder(0, 0, 0, 0.044, 0.032, 0.28, 14, 'z');
    bPart.addChamferBox(0, 0, 0.13, 0.095, 0.008, 0.065, 0.001);
    bPart.addChamferBox(0, 0, 0.13, 0.008, 0.095, 0.065, 0.001);
    childIndices.push(
      s.addNode('AttachedBomb', [{ part: bPart, material: bombOlive }], {
        translation: [0, -0.075, 0.02],
        isRoot: false,
      })
    );

    s.addNode(
      'CombatDroneRoot',
      [
        { part: frame, material: carbon },
        { part: body, material: armor },
        { part: cam, material: lens },
        { part: leds, material: ledRed },
      ],
      { children: childIndices }
    );
    s.writeGlb(path.join(MODELS_DIR, 'combat_drone.glb'));
  }

  // 3. Armory & First-Person Tactical Bomber Drone + FPV Ground Controller Rig (drone_bomber.glb)
  {
    const s = new GlbSceneBuilder();
    const carbon = s.addMaterial('ControllerBody', [0.12, 0.14, 0.17, 1.0], 0.48, 0.42);
    const slate = s.addMaterial('DroneSlate', [0.19, 0.27, 0.35, 1.0], 0.4, 0.48);
    const screen = s.addMaterial('FPVScreenGlow', [0.1, 0.48, 0.58, 1.0], 0.2, 0.15, [0.08, 0.42, 0.52]);
    const olive = s.addMaterial('WarheadOlive', [0.26, 0.35, 0.19, 1.0], 0.35, 0.52);

    const ctrl = new MeshPartBuilder();
    const lcd = new MeshPartBuilder();
    const uav = new MeshPartBuilder();
    const bomb = new MeshPartBuilder();

    // Rugged Twin-Stick FPV Tactical Transmitter held in hands
    ctrl.addChamferBox(0, -0.02, 0.04, 0.22, 0.048, 0.14, 0.012, -0.28, 0, 0);
    lcd.addChamferBox(0, 0.012, 0.032, 0.14, 0.01, 0.085, 0.002, -0.28, 0, 0);
    ctrl.addCylinder(-0.072, 0.02, 0.045, 0.006, 0.004, 0.042, 8, 'y'); // Left Stick
    ctrl.addCylinder(0.072, 0.02, 0.045, 0.006, 0.004, 0.042, 8, 'y');  // Right Stick
    ctrl.addCylinder(-0.055, 0.05, -0.03, 0.005, 0.004, 0.12, 8, 'y');  // Telemetry Antenna L
    ctrl.addCylinder(0.055, 0.05, -0.03, 0.005, 0.004, 0.12, 8, 'y');   // Telemetry Antenna R

    // Armed Quadcopter + Finned Mortar Bomb perched forward for studio inspection & launch!
    uav.addChamferBox(0, 0.045, -0.28, 0.14, 0.058, 0.24, 0.014);
    for (const [rx, rz] of [[-0.19, -0.42], [0.19, -0.42], [-0.19, -0.14], [0.19, -0.14]]) {
      ctrl.addChamferBox(rx * 0.5, 0.045, (rz - 0.28) * 0.5 - 0.14, 0.018, 0.014, 0.26, 0.003, 0, rx * rz > 0 ? 0.78 : -0.78, 0);
      ctrl.addCylinder(rx, 0.068, rz, 0.11, 0.11, 0.006, 16, 'y');
    }
    bomb.addCylinder(0, -0.01, -0.28, 0.032, 0.02, 0.2, 14, 'z');
    bomb.addChamferBox(0, -0.01, -0.19, 0.075, 0.006, 0.048, 0.001);

    const magIdx = s.addNode('Magazine', [
      { part: uav, material: slate },
      { part: bomb, material: olive },
    ], { isRoot: false });
    const boltIdx = s.addNode('SlideOrBolt', [], { translation: [0, 0.02, 0.02], isRoot: false });
    const trigIdx = s.addNode('Trigger', [], { translation: [0, -0.03, 0.04], isRoot: false });
    const muzIdx = s.addNode('Muzzle', [], { translation: [0, 0.04, -0.42], isRoot: false });
    const adsIdx = s.addNode('ADS_Anchor', [], { translation: [0, 0.055, 0.02], isRoot: false });

    s.addNode(
      'DroneBomberWeapon',
      [
        { part: ctrl, material: carbon },
        { part: lcd, material: screen },
      ],
      { children: [magIdx, boltIdx, trigIdx, muzIdx, adsIdx] }
    );
    s.writeGlb(path.join(MODELS_DIR, 'drone_bomber.glb'));
  }
}

/**
 * Generates True 4-Channel RGBA Alpha-Masked Bullet Hole & RPG Scorch Crater Decals!
 * Eliminates square decal borders completely: alpha smoothly feathers to 0 outside the spall crater.
 */
function buildRgbaBulletAndBlastDecals() {
  const S = 128;

  // 1. Realistic Concrete Spall Bullet Hole + Radial Hairline Cracks (RGBA)
  {
    const rgba = Buffer.alloc(S * S * 4);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const dx = (x / (S - 1)) * 2 - 1;
        const dy = (y / (S - 1)) * 2 - 1;
        const r = Math.hypot(dx, dy);
        const ang = Math.atan2(dy, dx);
        const angU = (ang + Math.PI) / (Math.PI * 2);

        const jag = tileNoise(angU, 0.5, 16, 3101) * 0.16 + tileNoise(angU, 0.2, 32, 3102) * 0.08;
        const holeRadius = 0.22 + jag * 0.35;
        const spallRadius = 0.56 + jag * 0.85;
        const grain = fbmTile(x / S, y / S, 24, 3, 3103);

        // Radial fracture lines
        const crackWave = Math.pow(Math.abs(Math.sin(ang * 5.0 + jag * 7.0)), 26.0);
        const crackAlpha = r > holeRadius && r < 0.92 ? crackWave * (1 - r) * 0.85 : 0;

        let red = 0, green = 0, blue = 0, alpha = 0;
        if (r < holeRadius) {
          // Deep dark bullet entry cavity
          const depth = r / holeRadius;
          const v = Math.round((0.03 + depth * 0.07) * 255);
          red = v; green = v; blue = v;
          alpha = 252;
        } else if (r < spallRadius) {
          // Chipped & pulverized concrete spall crater bevel (bright chipped rim + shadowed inner lip)
          const t = (r - holeRadius) / (spallRadius - holeRadius);
          const rimLum = 0.22 + Math.sin(t * Math.PI) * 0.36 + grain * 0.14;
          const v = Math.max(0, Math.min(255, Math.round(rimLum * 255)));
          red = v; green = Math.round(v * 0.98); blue = Math.round(v * 0.94);
          alpha = Math.round((1 - Math.pow(t, 1.5)) * 235);
        }

        if (crackAlpha > 0.05) {
          red = Math.round(red * (1 - crackAlpha) + 22 * crackAlpha);
          green = Math.round(green * (1 - crackAlpha) + 22 * crackAlpha);
          blue = Math.round(blue * (1 - crackAlpha) + 24 * crackAlpha);
          alpha = Math.max(alpha, Math.round(crackAlpha * 210));
        }

        const idx = (y * S + x) * 4;
        rgba[idx] = red;
        rgba[idx + 1] = green;
        rgba[idx + 2] = blue;
        rgba[idx + 3] = alpha;
      }
    }
    writeRgbaPng(path.join(TEXTURES_DIR, 'bullet_hole_concrete.png'), S, S, rgba);
  }

  // 2. Realistic Pierced Steel / Metal Bullet Hole with Bright Peeled Rim (RGBA)
  {
    const rgba = Buffer.alloc(S * S * 4);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const dx = (x / (S - 1)) * 2 - 1;
        const dy = (y / (S - 1)) * 2 - 1;
        const r = Math.hypot(dx, dy);
        const ang = (Math.atan2(dy, dx) + Math.PI) / (Math.PI * 2);
        const petal = tileNoise(ang, 0.3, 12, 3201) * 0.08;
        const holeR = 0.24 + petal;
        const lipR = 0.44 + petal * 1.4;
        const scorchR = 0.72;

        let red = 0, green = 0, blue = 0, alpha = 0;
        if (r < holeR) {
          red = 10; green = 11; blue = 13; alpha = 255;
        } else if (r < lipR) {
          // Shiny peeled bare steel lip
          const t = 1 - Math.abs((r - holeR) / (lipR - holeR) - 0.4) * 1.6;
          const sVal = Math.max(70, Math.min(245, Math.round((0.45 + t * 0.5) * 255)));
          red = sVal; green = sVal; blue = Math.min(255, Math.round(sVal * 1.05));
          alpha = 240;
        } else if (r < scorchR) {
          const t = (r - lipR) / (scorchR - lipR);
          red = 26; green = 28; blue = 34;
          alpha = Math.round((1 - t) * (1 - t) * 145);
        }

        const idx = (y * S + x) * 4;
        rgba[idx] = red; rgba[idx + 1] = green; rgba[idx + 2] = blue; rgba[idx + 3] = alpha;
      }
    }
    writeRgbaPng(path.join(TEXTURES_DIR, 'bullet_hole_metal.png'), S, S, rgba);
  }

  // 3. High-Explosive RPG-7 Starburst Scorch Crater (RGBA)
  {
    const BS = 256;
    const rgba = Buffer.alloc(BS * BS * 4);
    for (let y = 0; y < BS; y++) {
      for (let x = 0; x < BS; x++) {
        const dx = (x / (BS - 1)) * 2 - 1;
        const dy = (y / (BS - 1)) * 2 - 1;
        const r = Math.hypot(dx, dy);
        const ang = Math.atan2(dy, dx);
        const rays = Math.pow(Math.abs(Math.sin(ang * 11.0 + fbmTile(x / BS, y / BS, 8, 2, 3301) * 3.0)), 3.0);
        const soot = fbmTile(x / BS, y / BS, 16, 4, 3302);
        const maxR = 0.55 + rays * 0.42;

        let red = 18, green = 16, blue = 14, alpha = 0;
        if (r < 0.24) {
          // Glowing/charred inner blast pit
          red = Math.round(28 + (1 - r / 0.24) * 35);
          green = 20;
          blue = 16;
          alpha = 245;
        } else if (r < maxR) {
          const t = (r - 0.24) / Math.max(0.01, maxR - 0.24);
          const v = Math.round((0.06 + soot * 0.12) * 255);
          red = v; green = Math.round(v * 0.95); blue = Math.round(v * 0.9);
          alpha = Math.round(Math.pow(1 - t, 1.4) * 225);
        }

        const idx = (y * BS + x) * 4;
        rgba[idx] = red; rgba[idx + 1] = green; rgba[idx + 2] = blue; rgba[idx + 3] = alpha;
      }
    }
    writeRgbaPng(path.join(TEXTURES_DIR, 'blast_crater.png'), BS, BS, rgba);
  }
}

console.log('[AssetCompiler] Compiling 13 GLB weapons, 8 multi-joint human soldier roles & Myanmar forest props...');
buildM4A1();
buildMA1Carbine();
buildAK47Kalashnikov();
buildM249SAW();
buildPKMMachineGun();
buildMP7();
buildAWMSniper();
buildSVDMarksman();
buildM1014Shotgun();
buildUSP45Pistol();
buildGlock19Pistol();
buildRPG7LauncherAndRocket();
buildM79GrenadeLauncher();
buildTacticalBomberDroneAssets();

// 4 Myanmar Army Role Variations (NO Air Force!) + 5 EAO Forces Role Variations (Includes EAO Air Force!)
buildHumanSoldierRole('TATMADAW', 'RIFLEMAN', 'myanmar_rifleman.glb');
buildHumanSoldierRole('TATMADAW', 'HEAVY', 'myanmar_heavy.glb');
buildHumanSoldierRole('TATMADAW', 'SQUAD_LEADER', 'myanmar_leader.glb');
buildHumanSoldierRole('TATMADAW', 'SUPPORT', 'myanmar_support.glb');
buildHumanSoldierRole('TATMADAW', 'RIFLEMAN', 'myanmar_soldier.glb');

buildHumanSoldierRole('EAO', 'RIFLEMAN', 'eao_rifleman.glb');
buildHumanSoldierRole('EAO', 'HEAVY', 'eao_heavy.glb');
buildHumanSoldierRole('EAO', 'SQUAD_LEADER', 'eao_leader.glb');
buildHumanSoldierRole('EAO', 'SUPPORT', 'eao_support.glb');
buildHumanSoldierRole('EAO', 'AIR_FORCE', 'eao_airforce.glb');
buildHumanSoldierRole('EAO', 'RIFLEMAN', 'eao_soldier.glb');

buildFirstPersonHumanArms();
buildAPCVehicle();
buildProps();
/**
 * Generates Crisp Woven-Ripstop Myanmar National Flag (Yellow-Green-Red + Centered 5-Pointed White Star)
 * and EAO Forces Resistance Emblem Flag PNGs (256x170).
 */
function pointInFivePointStar(px, py, cx, cy, outerR, innerR) {
  const verts = [];
  for (let i = 0; i < 10; i++) {
    const ang = -Math.PI * 0.5 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? outerR : innerR;
    verts.push([cx + Math.cos(ang) * r, cy + Math.sin(ang) * r]);
  }
  let inside = false;
  for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
    const [xi, yi] = verts[i];
    const [xj, yj] = verts[j];
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function buildFactionFlagTextures() {
  const W = 256;
  const H = 170;

  // 1. Official Myanmar Tricolor Flag (#FECB00 Yellow, #34B233 Green, #EA2839 Red + Centered White 5-Point Star)
  {
    const rgb = Buffer.alloc(W * H * 3);
    const outerR = H * 0.37;
    const innerR = outerR * 0.381966;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        // 4x supersampled anti-aliasing on star & stripe boundaries + subtle ripstop cloth weave
        let sr = 0, sg = 0, sb = 0;
        const weave = 0.94 + (((x % 3 === 0) || (y % 3 === 0)) ? 0.04 : 0) + (hash2d(x, y, 771) - 0.5) * 0.04;
        for (const ox of [0.25, 0.75]) {
          for (const oy of [0.25, 0.75]) {
            const sx = x + ox;
            const sy = y + oy;
            const vRatio = sy / H;
            let cr = 254, cg = 203, cb = 0; // Top Yellow (#FECB00)
            if (vRatio >= 2 / 3) {
              cr = 234; cg = 40; cb = 57;   // Bottom Red (#EA2839)
            } else if (vRatio >= 1 / 3) {
              cr = 52; cg = 178; cb = 51;   // Middle Green (#34B233)
            }
            if (pointInFivePointStar(sx, sy, W * 0.5, H * 0.52, outerR, innerR)) {
              cr = 252; cg = 253; cb = 255; // Crisp White 5-Pointed Star
            }
            sr += cr; sg += cg; sb += cb;
          }
        }
        // Subtle stitched olive tactical border on outer 3 pixels for arm patches
        const border = x < 3 || x >= W - 3 || y < 3 || y >= H - 3;
        const idx = (y * W + x) * 3;
        if (border) {
          rgb[idx] = 44;
          rgb[idx + 1] = 56;
          rgb[idx + 2] = 36;
        } else {
          rgb[idx] = Math.max(0, Math.min(255, Math.round((sr * 0.25) * weave)));
          rgb[idx + 1] = Math.max(0, Math.min(255, Math.round((sg * 0.25) * weave)));
          rgb[idx + 2] = Math.max(0, Math.min(255, Math.round((sb * 0.25) * weave)));
        }
      }
    }
    writeRgbPng(path.join(TEXTURES_DIR, 'myanmar_flag.png'), W, H, rgb);
  }

  // 2. Fictionalized EAO Jungle Resistance Banner (Crimson-Forest-Sky Bands + Canton Star)
  {
    const rgb = Buffer.alloc(W * H * 3);
    const outerR = H * 0.22;
    const innerR = outerR * 0.382;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const weave = 0.94 + (((x % 3 === 0) || (y % 3 === 0)) ? 0.04 : 0) + (hash2d(x, y, 772) - 0.5) * 0.04;
        const vRatio = y / H;
        let cr = 188, cg = 38, cb = 38;
        if (vRatio >= 0.5) {
          cr = 28; cg = 96; cb = 54;
        }
        if (x < W * 0.42 && y < H * 0.54) {
          cr = 28; cg = 74; cb = 132;
          if (pointInFivePointStar(x + 0.5, y + 0.5, W * 0.21, H * 0.27, outerR, innerR)) {
            cr = 248; cg = 250; cb = 252;
          }
        }
        const border = x < 3 || x >= W - 3 || y < 3 || y >= H - 3;
        const idx = (y * W + x) * 3;
        if (border) {
          rgb[idx] = 36; rgb[idx + 1] = 42; rgb[idx + 2] = 36;
        } else {
          rgb[idx] = Math.max(0, Math.min(255, Math.round(cr * weave)));
          rgb[idx + 1] = Math.max(0, Math.min(255, Math.round(cg * weave)));
          rgb[idx + 2] = Math.max(0, Math.min(255, Math.round(cb * weave)));
        }
      }
    }
    writeRgbPng(path.join(TEXTURES_DIR, 'eao_flag.png'), W, H, rgb);
  }
}

console.log('[AssetCompiler] Compiling tileable PBR Camo/Forest maps, Faction Flags & RGBA Bullet Hole Decals...');
buildAllPbrTextures();
buildFactionFlagTextures();
buildRgbaBulletAndBlastDecals();
console.log('[AssetCompiler] Completed successfully.');
