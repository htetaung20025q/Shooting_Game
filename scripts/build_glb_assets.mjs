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
   * Single-Mesh Seamless Smooth-Sculpted Anatomical Human Head & Neck (facing -Z).
   * Uses continuous analytical facial sculpting (chin, tapered jawline, cheekbones, orbital eye hollows,
   * nose bridge & tip, subtle lips, forehead, cranium) with smooth finite-difference vertex normals —
   * zero intersecting sphere seams or bumpy artifacts!
   */
  addSmoothSculptedHead(radialSegs = 36, verticalSegs = 28) {
    // Key anatomical profile stations from base of neck (v=0) to top of crown (v=1)
    const profile = [
      { v: 0.00, y: -0.034, cz: 0.016, rx: 0.064, rz: 0.062 }, // Base of neck / collar blend
      { v: 0.12, y:  0.004, cz: 0.014, rx: 0.054, rz: 0.056 }, // Mid neck column
      { v: 0.23, y:  0.036, cz: 0.004, rx: 0.054, rz: 0.062 }, // Upper throat / sub-jaw hollow
      { v: 0.31, y:  0.058, cz: -0.010, rx: 0.062, rz: 0.076 }, // Chin & lower jaw transition
      { v: 0.42, y:  0.086, cz: -0.008, rx: 0.075, rz: 0.086 }, // Lower face / mandible & mouth
      { v: 0.55, y:  0.122, cz: -0.003, rx: 0.084, rz: 0.094 }, // Mid-face / cheekbones
      { v: 0.67, y:  0.156, cz:  0.002, rx: 0.085, rz: 0.098 }, // Brow & temples
      { v: 0.79, y:  0.192, cz:  0.008, rx: 0.081, rz: 0.096 }, // Upper forehead / parietal
      { v: 0.90, y:  0.222, cz:  0.012, rx: 0.062, rz: 0.074 }, // Upper cranium dome
      { v: 0.97, y:  0.239, cz:  0.013, rx: 0.028, rz: 0.034 }, // Crown near-apex
      { v: 1.00, y:  0.244, cz:  0.013, rx: 0.004, rz: 0.005 }, // Crown apex
    ];

    const sampleProfile = (v) => {
      if (v <= 0) return profile[0];
      if (v >= 1) return profile[profile.length - 1];
      let idx = 0;
      while (idx < profile.length - 2 && profile[idx + 1].v < v) idx++;
      const a = profile[idx];
      const b = profile[idx + 1];
      const tRaw = (v - a.v) / Math.max(1e-5, b.v - a.v);
      // Smooth Hermite interpolation eliminates sharp horizontal creases between rings
      const t = tRaw * tRaw * (3 - 2 * tRaw);
      return {
        y: a.y + (b.y - a.y) * t,
        cz: a.cz + (b.cz - a.cz) * t,
        rx: a.rx + (b.rx - a.rx) * t,
        rz: a.rz + (b.rz - a.rz) * t,
      };
    };

    const gauss = (val, center, sigma) => {
      const d = (val - center) / sigma;
      return Math.exp(-0.5 * d * d);
    };

    const evalPoint = (u, v) => {
      // theta = 0 is +X, theta = -PI/2 (or 3*PI/2) is -Z (front of face!)
      const theta = u * Math.PI * 2;
      const ct = Math.cos(theta);
      const st = Math.sin(theta);
      const p = sampleProfile(v);

      // Frontness mask (1 directly on face -Z, smoothly drops to 0 at sides/back)
      const front = Math.max(0, -st);
      const frontSoft = Math.pow(front, 1.35);

      // Taper lower jaw smoothly toward the front chin so face isn't cylindrical
      const jawZone = gauss(p.y, 0.078, 0.034);
      const jawTaper = 1.0 - 0.16 * jawZone * Math.pow(Math.abs(ct), 1.4) * (0.4 + 0.6 * front);

      let x = ct * p.rx * jawTaper;
      let y = p.y;
      let z = p.cz + st * p.rz;

      if (front > 0.01) {
        // 1. Subtle gentle chin projection + smooth under-jaw throat curve
        const chin = gauss(x, 0, 0.028) * gauss(y, 0.062, 0.015) * frontSoft;
        const underChin = gauss(x, 0, 0.036) * gauss(y, 0.044, 0.011) * frontSoft;
        z -= chin * 0.0085;
        z += underChin * 0.0075;

        // 2. Smooth subtle upper & lower lip contour with faint parting line
        const lipWidth = gauss(x, 0, 0.021);
        const upperLip = lipWidth * gauss(y, 0.088, 0.0065) * frontSoft;
        const mouthLine = gauss(x, 0, 0.020) * gauss(y, 0.0825, 0.0032) * frontSoft;
        const lowerLip = gauss(x, 0, 0.018) * gauss(y, 0.0775, 0.006) * frontSoft;
        z -= (upperLip * 0.0046 + lowerLip * 0.0042 - mouthLine * 0.0028);

        // 3. Sculpted natural nose bridge, ridge & gentle tip (no harsh boxy beak)
        const noseBridge =
          gauss(x, 0, 0.0105 + Math.max(0, 0.135 - y) * 0.12) *
          gauss(y, 0.124, 0.019) *
          frontSoft;
        const noseTip = gauss(x, 0, 0.0125) * gauss(y, 0.111, 0.009) * frontSoft;
        const nostrilAlar =
          (gauss(x, -0.012, 0.0065) + gauss(x, 0.012, 0.0065)) *
          gauss(y, 0.109, 0.0065) *
          frontSoft;
        z -= noseBridge * 0.0135 + noseTip * 0.0075 + nostrilAlar * 0.0035;

        // 4. Gentle recessed orbital eye sockets so eyes sit naturally inside the skull
        const eyeOrbit =
          (gauss(x, -0.031, 0.016) + gauss(x, 0.031, 0.016)) *
          gauss(y, 0.139, 0.011) *
          frontSoft;
        z += eyeOrbit * 0.0072;

        // 5. Soft brow arch & natural zygomatic cheekbones
        const browArch = gauss(x, 0, 0.056) * gauss(y, 0.156, 0.0095) * frontSoft;
        const cheekBone =
          (gauss(x, -0.044, 0.022) + gauss(x, 0.044, 0.022)) *
          gauss(y, 0.118, 0.018) *
          frontSoft;
        z -= browArch * 0.0048 + cheekBone * 0.0042;
      }

      // Subtle cranial occipital rounding at the back of the head (+Z)
      const back = Math.max(0, st);
      z += back * gauss(y, 0.155, 0.042) * 0.006;

      return [x, y, z];
    };

    const gridPts = [];
    for (let iv = 0; iv <= verticalSegs; iv++) {
      const v = iv / verticalSegs;
      const row = [];
      for (let iu = 0; iu <= radialSegs; iu++) {
        const u = iu / radialSegs;
        row.push(evalPoint(u, v));
      }
      gridPts.push(row);
    }

    const vertGrid = [];
    for (let iv = 0; iv <= verticalSegs; iv++) {
      const v = iv / verticalSegs;
      const row = [];
      const ivPrev = Math.max(0, iv - 1);
      const ivNext = Math.min(verticalSegs, iv + 1);
      for (let iu = 0; iu <= radialSegs; iu++) {
        const u = iu / radialSegs;
        const iuPrev = (iu - 1 + radialSegs) % radialSegs;
        const iuNext = (iu + 1) % radialSegs;

        const pt = gridPts[iv][iu];
        const pL = gridPts[iv][iuPrev];
        const pR = gridPts[iv][iuNext];
        const pD = gridPts[ivPrev][iu];
        const pU = gridPts[ivNext][iu];

        // Tangent vectors along increasing u (tu) and increasing v (tv)
        const tux = pR[0] - pL[0], tuy = pR[1] - pL[1], tuz = pR[2] - pL[2];
        const tvx = pU[0] - pD[0], tvy = pU[1] - pD[1], tvz = pU[2] - pD[2];

        // Outward smooth surface normal = tv x tu (oriented outward from head center)
        let nx = tvy * tuz - tvz * tuy;
        let ny = tvz * tux - tvx * tuz;
        let nz = tvx * tuy - tvy * tux;
        if (iv === verticalSegs) {
          nx = 0; ny = 1; nz = 0;
        } else {
          // Ensure normal points outward from head centerline (0, pt[1], 0.005)
          const ox = pt[0];
          const oy = iv > verticalSegs * 0.75 ? pt[1] - 0.14 : 0;
          const oz = pt[2] - 0.005;
          if (nx * ox + ny * oy + nz * oz < 0) {
            nx = -nx; ny = -ny; nz = -nz;
          }
        }
        row.push(this.pushVertex(pt[0], pt[1], pt[2], nx, ny, nz, u * 1.5, v * 1.5));
      }
      vertGrid.push(row);
    }

    for (let iv = 0; iv < verticalSegs; iv++) {
      for (let iu = 0; iu < radialSegs; iu++) {
        const a = vertGrid[iv][iu];
        const b = vertGrid[iv][iu + 1];
        const c = vertGrid[iv + 1][iu + 1];
        const d = vertGrid[iv + 1][iu];
        this.pushAlignedTriangle(a, d, c);
        this.pushAlignedTriangle(a, c, b);
      }
    }

    // Bottom neck cap
    const baseCenter = this.pushVertex(0, -0.034, 0.016, 0, -1, 0, 0.5, 0.5);
    for (let iu = 0; iu < radialSegs; iu++) {
      this.pushAlignedTriangle(baseCenter, vertGrid[0][iu], vertGrid[0][iu + 1]);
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

  /**
   * Smooth 3D Tube/Forearm/Finger Loft with perpendicular cross-sections along any 3D curve!
   */
  addLoftedPath(sections, radialSegs = 14, capEnds = true) {
    if (sections.length < 2) return;
    const rings = [];
    const tangents = [];
    for (let s = 0; s < sections.length; s++) {
      const prev = sections[Math.max(0, s - 1)];
      const next = sections[Math.min(sections.length - 1, s + 1)];
      let tx = next.x - prev.x;
      let ty = next.y - prev.y;
      let tz = next.z - prev.z;
      const tLen = Math.hypot(tx, ty, tz) || 1;
      tx /= tLen; ty /= tLen; tz /= tLen;
      tangents.push([tx, ty, tz]);

      // Build stable orthonormal basis (right, up) perpendicular to tangent
      const refY = Math.abs(ty) > 0.92 ? [1, 0, 0] : [0, 1, 0];
      // right = refY x tangent
      let rx = refY[1] * tz - refY[2] * ty;
      let ry = refY[2] * tx - refY[0] * tz;
      let rz = refY[0] * ty - refY[1] * tx;
      const rLen = Math.hypot(rx, ry, rz) || 1;
      rx /= rLen; ry /= rLen; rz /= rLen;
      // up = tangent x right
      let ux = ty * rz - tz * ry;
      let uy = tz * rx - tx * rz;
      let uz = tx * ry - ty * rx;

      const roll = sections[s].roll || 0;
      if (roll !== 0) {
        const cr = Math.cos(roll), sr = Math.sin(roll);
        const nrx = rx * cr + ux * sr, nry = ry * cr + uy * sr, nrz = rz * cr + uz * sr;
        const nux = -rx * sr + ux * cr, nuy = -ry * sr + uy * cr, nuz = -rz * sr + uz * cr;
        rx = nrx; ry = nry; rz = nrz;
        ux = nux; uy = nuy; uz = nuz;
      }

      const sec = sections[s];
      const v = s / (sections.length - 1);
      const row = [];
      for (let j = 0; j <= radialSegs; j++) {
        const u = j / radialSegs;
        const theta = u * Math.PI * 2;
        const ct = Math.cos(theta);
        const st = Math.sin(theta);
        const px = sec.x + rx * (ct * sec.rx) + ux * (st * sec.ry);
        const py = sec.y + ry * (ct * sec.rx) + uy * (st * sec.ry);
        const pz = sec.z + rz * (ct * sec.rx) + uz * (st * sec.ry);
        const nx = rx * (ct / Math.max(0.005, sec.rx)) + ux * (st / Math.max(0.005, sec.ry));
        const ny = ry * (ct / Math.max(0.005, sec.rx)) + uy * (st / Math.max(0.005, sec.ry));
        const nz = rz * (ct / Math.max(0.005, sec.rx)) + uz * (st / Math.max(0.005, sec.ry));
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
      const startT = tangents[0];
      const endT = tangents[tangents.length - 1];
      const s0 = sections[0];
      const s1 = sections[sections.length - 1];
      const c0 = this.pushVertex(s0.x, s0.y, s0.z, -startT[0], -startT[1], -startT[2], 0.5, 0.5);
      const c1 = this.pushVertex(s1.x, s1.y, s1.z, endT[0], endT[1], endT[2], 0.5, 0.5);
      for (let j = 0; j < radialSegs; j++) {
        this.pushAlignedTriangle(c0, rings[0][j], rings[0][j + 1]);
        this.pushAlignedTriangle(c1, rings[rings.length - 1][j], rings[rings.length - 1][j + 1]);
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

function buildType81Rifle() {
  // Type-81 / M22 7.62x39mm Folding-Stock Carbine (Dark Polymer/Steel Receiver + Side-Folding Tubular Stock + Hardwood Forend)
  const s = new GlbSceneBuilder();
  const m = createWeaponMaterials(s);
  const teak = s.addMaterial('Type81Teak', [0.38, 0.2, 0.1, 1.0], 0.08, 0.52);

  const metal = new MeshPartBuilder();
  const steel = new MeshPartBuilder();
  const wood = new MeshPartBuilder();
  const poly = new MeshPartBuilder();
  const trit = new MeshPartBuilder();

  // Milled/Stamped Steel Receiver + Ribbed Top Cover + Pistol Grip
  metal.addChamferBox(0, 0.013, 0.015, 0.038, 0.044, 0.25, 0.004);
  metal.addEllipsoid(0, 0.034, 0.015, 0.018, 0.013, 0.115, 8, 14, 0, 1);
  poly.addChamferBox(0, -0.072, 0.078, 0.032, 0.094, 0.041, 0.005, 0.25, 0, 0);
  // Side-Folding Tubular Steel Stock
  steel.addCylinder(0.014, 0.016, 0.24, 0.008, 0.008, 0.21, 12, 'z');
  steel.addCylinder(0.014, -0.028, 0.24, 0.008, 0.008, 0.21, 12, 'z');
  steel.addChamferBox(0.014, -0.006, 0.35, 0.022, 0.095, 0.022, 0.004);
  // Ventilated Handguard + Exposed Gas Regulator + Front Sight Hood & Rifle Grenade Spigot Barrel
  wood.addChamferBox(0, 0.008, -0.195, 0.041, 0.038, 0.165, 0.007);
  wood.addChamferBox(0, 0.032, -0.185, 0.032, 0.02, 0.135, 0.005);
  steel.addCylinder(0, 0.012, -0.385, 0.0105, 0.0105, 0.35, 18, 'z', 0.6);
  steel.addCylinder(0, 0.03, -0.285, 0.0095, 0.0095, 0.08, 12, 'z');
  metal.addChamferBox(0, 0.022, -0.32, 0.022, 0.034, 0.03, 0.003);
  steel.addCylinder(0, 0.012, -0.575, 0.0125, 0.0125, 0.042, 14, 'z', 0.65);

  // Rear Aperture + Hooded Front Post Sight (Y = 0.052)
  metal.addChamferBox(-0.006, 0.052, -0.06, 0.004, 0.008, 0.008, 0.0005);
  metal.addChamferBox(0.006, 0.052, -0.06, 0.004, 0.008, 0.008, 0.0005);
  metal.addChamferBox(0, 0.034, -0.535, 0.018, 0.042, 0.02, 0.002);
  trit.addChamferBox(0, 0.052, -0.535, 0.0024, 0.008, 0.004, 0.0003);

  const bolt = new MeshPartBuilder();
  bolt.addChamferBox(0.02, 0.022, -0.01, 0.009, 0.014, 0.072, 0.001);
  bolt.addCylinder(0.032, 0.022, -0.03, 0.0045, 0.0045, 0.02, 10, 'x');

  const mag = new MeshPartBuilder();
  mag.addCurvedMagazine(0, -0.028, -0.045, 0.026, 0.068, 0.185, 0.36);

  const trig = new MeshPartBuilder();
  trig.addChamferBox(0, -0.028, 0.04, 0.006, 0.02, 0.008, 0.001, 0.24, 0, 0);

  const boltIdx = s.addNode('SlideOrBolt', [{ part: bolt, material: m.chromeBolt }], { isRoot: false });
  const magIdx = s.addNode('Magazine', [{ part: mag, material: m.darkSteel }], { isRoot: false });
  const trigIdx = s.addNode('Trigger', [{ part: trig, material: m.darkSteel }], { isRoot: false });
  const muzzleIdx = s.addNode('Muzzle', [], { translation: [0, 0.012, -0.6], isRoot: false });
  const adsIdx = s.addNode('ADS_Anchor', [], { translation: [0, 0.052, 0.15], isRoot: false });

  s.addNode('Receiver', [
    { part: metal, material: m.gunmetal },
    { part: steel, material: m.darkSteel },
    { part: wood, material: teak },
    { part: poly, material: m.polymer },
    { part: trit, material: m.tritium },
  ], { children: [boltIdx, magIdx, trigIdx, muzzleIdx, adsIdx] });

  s.writeGlb(path.join(MODELS_DIR, 'type81_rifle.glb'));
}

function buildSCARHBattleRifle() {
  // FN SCAR-H 7.62x51mm NATO Battle Rifle in Flat Dark Earth (FDE) w/ Folding Boot Stock & Optic
  const s = new GlbSceneBuilder();
  const m = createWeaponMaterials(s);

  const fde = new MeshPartBuilder();
  const polymer = new MeshPartBuilder();
  const metal = new MeshPartBuilder();
  const steel = new MeshPartBuilder();
  const glass = new MeshPartBuilder();
  const reticle = new MeshPartBuilder();

  fde.addChamferBox(0, 0.028, -0.11, 0.044, 0.046, 0.36, 0.004);
  metal.addChamferBox(0, 0.055, -0.1, 0.022, 0.01, 0.34, 0.0015);
  polymer.addChamferBox(0, -0.008, 0.01, 0.04, 0.036, 0.16, 0.004);
  polymer.addChamferBox(0, -0.032, -0.048, 0.036, 0.038, 0.068, 0.003);
  metal.addChamferBox(-0.026, 0.02, -0.21, 0.01, 0.018, 0.14, 0.001);
  metal.addChamferBox(0.026, 0.02, -0.21, 0.01, 0.018, 0.14, 0.001);
  polymer.addChamferBox(0, -0.03, -0.21, 0.028, 0.052, 0.036, 0.004, 0.14, 0, 0);
  steel.addCylinder(0, 0.02, -0.37, 0.012, 0.012, 0.32, 20, 'z', 0.62);
  metal.addChamferBox(0, 0.026, -0.31, 0.026, 0.03, 0.042, 0.003);
  steel.addCylinder(0, 0.02, -0.545, 0.0145, 0.0145, 0.045, 16, 'z', 0.68);
  polymer.addChamferBox(0, -0.074, 0.068, 0.033, 0.094, 0.042, 0.005, 0.27, 0, 0);
  polymer.addChamferBox(0, -0.044, 0.022, 0.014, 0.006, 0.048, 0.0015);
  fde.addChamferBox(0, 0.022, 0.175, 0.042, 0.062, 0.19, 0.006);
  fde.addChamferBox(0, -0.002, 0.258, 0.044, 0.118, 0.075, 0.005);
  polymer.addChamferBox(0, -0.006, 0.302, 0.046, 0.122, 0.02, 0.004);
  metal.addChamferBox(0, 0.064, -0.02, 0.036, 0.016, 0.095, 0.003);
  metal.addCylinder(0, 0.082, -0.02, 0.02, 0.022, 0.088, 22, 'z', 0.72);
  glass.addCylinder(0, 0.082, -0.06, 0.016, 0.016, 0.003, 18, 'z');
  reticle.addCylinder(0, 0.082, -0.056, 0.0014, 0.0014, 0.002, 10, 'z');

  const bolt = new MeshPartBuilder();
  bolt.addChamferBox(0.024, 0.026, -0.01, 0.012, 0.016, 0.056, 0.001);
  bolt.addChamferBox(-0.032, 0.028, -0.09, 0.028, 0.011, 0.016, 0.002);

  const mag = new MeshPartBuilder();
  mag.addChamferBox(0, -0.066, -0.048, 0.029, 0.145, 0.066, 0.003, 0.06, 0, 0);
  const brass = new MeshPartBuilder();
  brass.addCylinder(0, -0.006, -0.048, 0.006, 0.006, 0.052, 10, 'z');

  const trig = new MeshPartBuilder();
  trig.addChamferBox(0, -0.03, 0.025, 0.006, 0.022, 0.008, 0.001, 0.25, 0, 0);

  const boltIdx = s.addNode('SlideOrBolt', [{ part: bolt, material: m.chromeBolt }], { isRoot: false });
  const magIdx = s.addNode('Magazine', [
    { part: mag, material: m.fdeTan },
    { part: brass, material: m.brass },
  ], { isRoot: false });
  const trigIdx = s.addNode('Trigger', [{ part: trig, material: m.darkSteel }], { isRoot: false });
  const muzzleIdx = s.addNode('Muzzle', [], { translation: [0, 0.02, -0.57], isRoot: false });
  const adsIdx = s.addNode('ADS_Anchor', [], { translation: [0, 0.082, 0.13], isRoot: false });

  s.addNode('Receiver', [
    { part: fde, material: m.fdeTan },
    { part: polymer, material: m.polymer },
    { part: metal, material: m.gunmetal },
    { part: steel, material: m.darkSteel },
    { part: glass, material: m.opticGlass },
    { part: reticle, material: m.reticleGlow },
  ], { children: [boltIdx, magIdx, trigIdx, muzzleIdx, adsIdx] });

  s.writeGlb(path.join(MODELS_DIR, 'scar_h_battle.glb'));
}

function buildVectorKrissSMG() {
  // KRISS Vector Super-V CQB .45 ACP SMG with Low-Bore Shroud & Extended Magazine
  const s = new GlbSceneBuilder();
  const m = createWeaponMaterials(s);

  const poly = new MeshPartBuilder();
  const fde = new MeshPartBuilder();
  const metal = new MeshPartBuilder();
  const steel = new MeshPartBuilder();
  const glass = new MeshPartBuilder();
  const reticle = new MeshPartBuilder();

  poly.addChamferBox(0, 0.02, -0.055, 0.038, 0.042, 0.245, 0.004);
  fde.addChamferBox(0, -0.026, -0.105, 0.036, 0.068, 0.135, 0.004, -0.14, 0, 0);
  steel.addCylinder(0, 0.004, -0.225, 0.014, 0.014, 0.115, 18, 'z', 0.65);
  metal.addCylinder(0, 0.004, -0.295, 0.018, 0.018, 0.068, 18, 'z', 0.72);
  poly.addChamferBox(0, -0.066, 0.048, 0.032, 0.088, 0.04, 0.004, 0.24, 0, 0);
  poly.addChamferBox(0, -0.036, 0.01, 0.014, 0.006, 0.044, 0.0015);
  metal.addChamferBox(0, 0.018, 0.148, 0.022, 0.024, 0.165, 0.003);
  poly.addChamferBox(0, -0.004, 0.232, 0.034, 0.108, 0.024, 0.004);
  metal.addChamferBox(0, 0.048, -0.04, 0.032, 0.016, 0.054, 0.002);
  metal.addChamferBox(0, 0.064, -0.04, 0.03, 0.024, 0.036, 0.002);
  glass.addChamferBox(0, 0.064, -0.04, 0.024, 0.018, 0.002, 0.0003);
  reticle.addCylinder(0, 0.064, -0.041, 0.0013, 0.0013, 0.001, 10, 'z');

  const bolt = new MeshPartBuilder();
  bolt.addChamferBox(-0.022, 0.022, -0.06, 0.014, 0.012, 0.036, 0.001);

  const mag = new MeshPartBuilder();
  mag.addChamferBox(0, -0.095, -0.098, 0.026, 0.165, 0.036, 0.003, -0.22, 0, 0);

  const trig = new MeshPartBuilder();
  trig.addChamferBox(0, -0.024, 0.012, 0.005, 0.018, 0.007, 0.001, 0.24, 0, 0);

  const boltIdx = s.addNode('SlideOrBolt', [{ part: bolt, material: m.darkSteel }], { isRoot: false });
  const magIdx = s.addNode('Magazine', [{ part: mag, material: m.polymer }], { isRoot: false });
  const trigIdx = s.addNode('Trigger', [{ part: trig, material: m.darkSteel }], { isRoot: false });
  const muzzleIdx = s.addNode('Muzzle', [], { translation: [0, 0.004, -0.335], isRoot: false });
  const adsIdx = s.addNode('ADS_Anchor', [], { translation: [0, 0.064, 0.11], isRoot: false });

  s.addNode('Receiver', [
    { part: poly, material: m.polymer },
    { part: fde, material: m.fdeTan },
    { part: metal, material: m.gunmetal },
    { part: steel, material: m.darkSteel },
    { part: glass, material: m.opticGlass },
    { part: reticle, material: m.reticleGlow },
  ], { children: [boltIdx, magIdx, trigIdx, muzzleIdx, adsIdx] });

  s.writeGlb(path.join(MODELS_DIR, 'vector_kriss_smg.glb'));
}

function buildSPAS12Shotgun() {
  // Franchi SPAS-12 Combat Shotgun w/ Perforated Heatshield & Top-Folding Cage Stock
  const s = new GlbSceneBuilder();
  const m = createWeaponMaterials(s);

  const receiver = new MeshPartBuilder();
  const steel = new MeshPartBuilder();
  const poly = new MeshPartBuilder();
  const trit = new MeshPartBuilder();

  receiver.addChamferBox(0, 0.015, -0.05, 0.042, 0.056, 0.22, 0.004);
  steel.addChamferBox(0, 0.03, -0.28, 0.036, 0.028, 0.26, 0.004);
  steel.addCylinder(0, 0.024, -0.34, 0.014, 0.014, 0.44, 20, 'z', 0.65);
  steel.addCylinder(0, -0.004, -0.32, 0.0125, 0.0125, 0.4, 18, 'z', 0.65);
  poly.addChamferBox(0, -0.01, -0.26, 0.044, 0.04, 0.16, 0.005);
  poly.addChamferBox(0, -0.066, 0.075, 0.034, 0.095, 0.042, 0.005, 0.3, 0, 0);
  steel.addChamferBox(0, 0.052, 0.03, 0.036, 0.01, 0.24, 0.002);
  steel.addChamferBox(0, 0.062, 0.155, 0.038, 0.042, 0.016, 0.002);
  receiver.addChamferBox(-0.007, 0.052, 0.02, 0.005, 0.012, 0.014, 0.001);
  receiver.addChamferBox(0.007, 0.052, 0.02, 0.005, 0.012, 0.014, 0.001);
  steel.addChamferBox(0, 0.052, -0.52, 0.006, 0.016, 0.014, 0.001);
  trit.addCylinder(0, 0.056, -0.515, 0.002, 0.002, 0.002, 8, 'z');

  const bolt = new MeshPartBuilder();
  bolt.addChamferBox(0.021, 0.02, -0.04, 0.008, 0.015, 0.058, 0.001);

  const shell = new MeshPartBuilder();
  shell.addCylinder(0, -0.022, -0.04, 0.009, 0.009, 0.055, 12, 'z');

  const trig = new MeshPartBuilder();
  trig.addChamferBox(0, -0.026, 0.032, 0.006, 0.02, 0.008, 0.001, 0.25, 0, 0);

  const boltIdx = s.addNode('SlideOrBolt', [{ part: bolt, material: m.chromeBolt }], { isRoot: false });
  const magIdx = s.addNode('Magazine', [{ part: shell, material: m.brass }], { isRoot: false });
  const trigIdx = s.addNode('Trigger', [{ part: trig, material: m.darkSteel }], { isRoot: false });
  const muzzleIdx = s.addNode('Muzzle', [], { translation: [0, 0.024, -0.565], isRoot: false });
  const adsIdx = s.addNode('ADS_Anchor', [], { translation: [0, 0.056, 0.14], isRoot: false });

  s.addNode('Receiver', [
    { part: receiver, material: m.gunmetal },
    { part: steel, material: m.darkSteel },
    { part: poly, material: m.polymer },
    { part: trit, material: m.tritium },
  ], { children: [boltIdx, magIdx, trigIdx, muzzleIdx, adsIdx] });

  s.writeGlb(path.join(MODELS_DIR, 'spas12_shotgun.glb'));
}

function buildDesertEaglePistol() {
  // Desert Eagle .50 AE Brushed Chrome & Black Grip Heavy Sidearm
  const s = new GlbSceneBuilder();
  const m = createWeaponMaterials(s);

  const frame = new MeshPartBuilder();
  const grip = new MeshPartBuilder();
  const slide = new MeshPartBuilder();
  const barrel = new MeshPartBuilder();
  const trit = new MeshPartBuilder();

  frame.addChamferBox(0, -0.002, -0.045, 0.032, 0.022, 0.205, 0.0025);
  grip.addChamferBox(0, -0.068, 0.028, 0.034, 0.112, 0.052, 0.005, 0.24, 0, 0);
  frame.addChamferBox(0, -0.028, -0.022, 0.015, 0.006, 0.052, 0.001);
  frame.addChamferBox(0, -0.017, -0.048, 0.015, 0.025, 0.006, 0.001);
  barrel.addChamferBox(0, 0.022, -0.095, 0.031, 0.03, 0.115, 0.003);
  barrel.addCylinder(0, 0.022, -0.148, 0.0095, 0.0095, 0.035, 16, 'z', 0.72);
  slide.addChamferBox(0, 0.022, -0.008, 0.032, 0.029, 0.135, 0.003);
  slide.addChamferBox(-0.006, 0.04, 0.045, 0.005, 0.009, 0.01, 0.0005);
  slide.addChamferBox(0.006, 0.04, 0.045, 0.005, 0.009, 0.01, 0.0005);
  barrel.addChamferBox(0, 0.04, -0.142, 0.004, 0.009, 0.011, 0.0005);
  trit.addCylinder(0, 0.042, -0.137, 0.0018, 0.0018, 0.001, 8, 'z');

  const mag = new MeshPartBuilder();
  mag.addChamferBox(0, -0.072, 0.028, 0.024, 0.112, 0.04, 0.002, 0.24, 0, 0);
  mag.addChamferBox(0, -0.128, 0.042, 0.033, 0.01, 0.054, 0.002, 0.24, 0, 0);

  const trig = new MeshPartBuilder();
  trig.addChamferBox(0, -0.016, -0.014, 0.005, 0.02, 0.007, 0.001, 0.22, 0, 0);

  const slideIdx = s.addNode('SlideOrBolt', [{ part: slide, material: m.chromeBolt }], { isRoot: false });
  const magIdx = s.addNode('Magazine', [{ part: mag, material: m.darkSteel }], { isRoot: false });
  const trigIdx = s.addNode('Trigger', [{ part: trig, material: m.darkSteel }], { isRoot: false });
  const muzzleIdx = s.addNode('Muzzle', [], { translation: [0, 0.022, -0.168], isRoot: false });
  const adsIdx = s.addNode('ADS_Anchor', [], { translation: [0, 0.042, 0.14], isRoot: false });

  s.addNode('Receiver', [
    { part: frame, material: m.chromeBolt },
    { part: barrel, material: m.chromeBolt },
    { part: grip, material: m.polymer },
    { part: trit, material: m.tritium },
  ], { children: [slideIdx, magIdx, trigIdx, muzzleIdx, adsIdx] });

  s.writeGlb(path.join(MODELS_DIR, 'deagle_50_pistol.glb'));
}

function buildCarlGustafAT() {
  // Carl Gustaf M4 84mm Recoilless Anti-Armor Rifle (Olive Carbon-Wrapped Tube + Venturi Cone + Side Rangefinder Optic)
  const s = new GlbSceneBuilder();
  const m = createWeaponMaterials(s);
  const oliveTube = s.addMaterial('CarlGustafOliveTube', [0.22, 0.28, 0.19, 1.0], 0.22, 0.56);
  const warheadMat = s.addMaterial('84mmHEATRound', [0.28, 0.34, 0.2, 1.0], 0.3, 0.48);

  const tube = new MeshPartBuilder();
  const steel = new MeshPartBuilder();
  const poly = new MeshPartBuilder();
  const glass = new MeshPartBuilder();
  const reticle = new MeshPartBuilder();

  // 84mm Main Launch Tube + Carbon Heat Jacket + Flared Rear Venturi Breech Cone
  tube.addCylinder(0, 0.022, -0.02, 0.044, 0.044, 0.76, 24, 'z', 0.76);
  steel.addCylinder(0, 0.022, -0.4, 0.049, 0.045, 0.04, 24, 'z', 0.76);
  steel.addCylinder(0, 0.022, 0.42, 0.045, 0.066, 0.15, 24, 'z', 0.8);
  // Carry Handle, Foregrip, Rear Shoulder Pad & Twin Vertical Grips
  poly.addChamferBox(0, -0.065, -0.14, 0.032, 0.095, 0.04, 0.005, 0.16, 0, 0);
  poly.addChamferBox(0, -0.06, -0.3, 0.03, 0.088, 0.036, 0.005, -0.06, 0, 0);
  poly.addChamferBox(0, -0.04, 0.04, 0.068, 0.042, 0.16, 0.006);
  steel.addChamferBox(0.036, 0.068, -0.08, 0.016, 0.028, 0.16, 0.003);
  // Telescopic Rangefinder Anti-Armor Optic (Centered at Y = 0.082 for ScopeOpticOverlay alignment)
  steel.addChamferBox(-0.022, 0.058, -0.05, 0.018, 0.042, 0.065, 0.003);
  steel.addCylinder(0, 0.082, -0.05, 0.018, 0.018, 0.135, 18, 'z', 0.82);
  glass.addCylinder(0, 0.082, -0.115, 0.015, 0.015, 0.002, 16, 'z');
  reticle.addCylinder(0, 0.082, -0.112, 0.0014, 0.0014, 0.001, 10, 'z');

  // Breech 84mm HEAT Rocket Round (hidden on fire, visible on load)
  const round = new MeshPartBuilder();
  const nose = new MeshPartBuilder();
  round.addCylinder(0, 0.022, -0.43, 0.038, 0.038, 0.08, 20, 'z');
  nose.addCylinder(0, 0.022, -0.495, 0.038, 0.012, 0.065, 20, 'z');

  const trig = new MeshPartBuilder();
  trig.addChamferBox(0, -0.028, -0.165, 0.006, 0.022, 0.008, 0.001, 0.2, 0, 0);

  const magIdx = s.addNode('Magazine', [
    { part: round, material: warheadMat },
    { part: nose, material: m.brass },
  ], { isRoot: false });
  const trigIdx = s.addNode('Trigger', [{ part: trig, material: m.darkSteel }], { isRoot: false });
  const muzzleIdx = s.addNode('Muzzle', [], { translation: [0, 0.022, -0.54], isRoot: false });
  const adsIdx = s.addNode('ADS_Anchor', [], { translation: [0, 0.082, 0.14], isRoot: false });

  s.addNode('Receiver', [
    { part: tube, material: oliveTube },
    { part: steel, material: m.darkSteel },
    { part: poly, material: m.polymer },
    { part: glass, material: m.opticGlass },
    { part: reticle, material: m.reticleGlow },
  ], { children: [magIdx, trigIdx, muzzleIdx, adsIdx] });

  s.writeGlb(path.join(MODELS_DIR, 'carl_gustaf_at.glb'));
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
// 4. Anatomically Proportioned Realistic 3D Infantry Soldiers (Myanmar Army & EAO)
//    + Articulated First-Person Human Arms & Hands Rig
// ============================================================================
function buildHumanHeadParts(headSkin, headHair, headEye, headSclera, _headWarPaint) {
  // Web-optimized single seamless smooth-sculpted anatomical human head & neck (22x16 continuous smooth normals — 65% fewer triangles!)
  headSkin.addSmoothSculptedHead(22, 16);

  // Subtle tucked human ears blended naturally at temple sides
  headSkin.addEllipsoid(-0.083, 0.128, 0.009, 0.0095, 0.023, 0.014, 7, 10);
  headSkin.addEllipsoid(0.083, 0.128, 0.009, 0.0095, 0.023, 0.014, 7, 10);

  // Clean natural eyes nestled flush inside the sculpted orbital hollows (zero bulging balls)
  headSclera.addEllipsoid(-0.031, 0.139, -0.0842, 0.0112, 0.0048, 0.0055, 6, 8);
  headSclera.addEllipsoid(0.031, 0.139, -0.0842, 0.0112, 0.0048, 0.0055, 6, 8);
  headEye.addEllipsoid(-0.031, 0.139, -0.0886, 0.005, 0.0048, 0.0024, 6, 8);
  headEye.addEllipsoid(0.031, 0.139, -0.0886, 0.005, 0.0048, 0.0024, 6, 8);

  // Slim natural contoured eyebrows hugging the sculpted brow arch
  headHair.addEllipsoid(-0.031, 0.1535, -0.0915, 0.0175, 0.003, 0.0042, 6, 8);
  headHair.addEllipsoid(0.031, 0.1535, -0.0915, 0.0175, 0.003, 0.0042, 6, 8);

  // Clean short military-cropped dark hair conforming seamlessly to upper/back cranium
  headHair.addEllipsoid(0, 0.166, 0.014, 0.0865, 0.082, 0.095, 10, 14, 0.1, 1.0);
  headHair.addEllipsoid(0, 0.132, 0.024, 0.083, 0.056, 0.082, 8, 12, -0.18, 0.62);
}

/**
 * Multi-Joint 11-Bone Rigged 3D Real-Proportion Human Infantry Builder with 5 Distinct Tactical Roles!
 * Roles: 'RIFLEMAN' | 'HEAVY' | 'SQUAD_LEADER' | 'SUPPORT' | 'AIR_FORCE'
 * Hierarchy:
 *   Pelvis (y=0.94)
 *     ├─ Torso (+ Contoured Plate Carrier, MOLLE Mag Pouches, Radio, Battle Belt, Assault Pack)
 *     │   ├─ Head (Realistic human anatomy + MICH/FAST/Boonie/Patrol Cap + Tactical Eye-Pro/Comms)
 *     │   ├─ LeftArm (Deltoid + Bloused Sleeve + Small Subdued Patch) -> LeftForeArm (Gloved Support Hand)
 *     │   └─ RightArm (Deltoid + Bloused Sleeve) -> RightForeArm (Gloved Grip Hand + Detailed Role Weapon)
 *     ├─ LeftLeg (Athletic Thigh + Cargo Pocket) -> LeftShin (Contoured Kneepad + Bloused Calf + Jungle Boot)
 *     └─ RightLeg (Athletic Thigh + Drop Holster) -> RightShin (Contoured Kneepad + Bloused Calf + Jungle Boot)
 */
function buildHumanSoldierRole(faction, role, outFile) {
  const isTatmadaw = faction === 'TATMADAW';
  const s = new GlbSceneBuilder();

  const skinShift = role === 'SQUAD_LEADER' ? -0.025 : role === 'SUPPORT' ? 0.02 : 0;
  const skinMat = s.addMaterial(
    'HumanSkin',
    [0.68 + skinShift, 0.49 + skinShift * 0.8, 0.36 + skinShift * 0.6, 1.0],
    0.02,
    0.66
  );
  const isAirForce = !isTatmadaw && role === 'AIR_FORCE';
  const darkHairMat = s.addMaterial('HairAndEyes', [0.06, 0.055, 0.055, 1.0], 0.04, 0.86);
  const eyeWhiteMat = s.addMaterial('EyeSclera', [0.84, 0.82, 0.79, 1.0], 0.02, 0.42);
  const warPaintMat = s.addMaterial(
    'CombatWarPaint',
    [0.24, 0.18, 0.14, 1.0],
    0.02,
    0.9
  );
  const goggleLensMat = s.addMaterial(
    isAirForce ? 'FPVDroneVisor' : 'BallisticLens',
    isAirForce ? [0.07, 0.22, 0.3, 1.0] : [0.05, 0.06, 0.07, 1.0],
    0.72,
    0.16,
    isAirForce ? [0.03, 0.2, 0.28] : undefined
  );
  const uniformMat = s.addMaterial(
    isAirForce
      ? 'EAOAirWingSuit'
      : isTatmadaw
        ? 'TatmadawCamoUniform'
        : 'EAOCamoUniform',
    isAirForce ? [0.18, 0.23, 0.28, 1.0] : [0.86, 0.88, 0.84, 1.0],
    0.02,
    0.88
  );
  const vestMat = s.addMaterial(
    isTatmadaw ? 'OliveWebbingRig' : 'EAOTacticalRig',
    isTatmadaw
      ? [0.18, 0.24, 0.14, 1.0]
      : isAirForce
        ? [0.15, 0.18, 0.21, 1.0]
        : role === 'RIFLEMAN' || role === 'SUPPORT'
          ? [0.36, 0.31, 0.22, 1.0]
          : [0.17, 0.19, 0.16, 1.0],
    0.04,
    0.84
  );
  const packMat = s.addMaterial(
    'TacticalBackpack',
    isTatmadaw ? [0.16, 0.21, 0.13, 1.0] : isAirForce ? [0.17, 0.21, 0.24, 1.0] : [0.3, 0.26, 0.19, 1.0],
    0.03,
    0.88
  );
  const gloveMat = s.addMaterial(
    'TacticalGloves',
    isTatmadaw ? [0.14, 0.17, 0.12, 1.0] : isAirForce ? [0.14, 0.16, 0.19, 1.0] : [0.38, 0.33, 0.25, 1.0],
    0.04,
    0.84
  );
  const headgearMat = s.addMaterial(
    isTatmadaw ? 'PASGTOliveHelmet' : isAirForce ? 'EAOAirFlightHelmet' : 'JungleBoonieHat',
    isTatmadaw
      ? [0.2, 0.26, 0.15, 1.0]
      : isAirForce
        ? [0.16, 0.21, 0.27, 1.0]
        : role === 'SUPPORT'
          ? [0.42, 0.38, 0.29, 1.0]
          : [0.82, 0.84, 0.8, 1.0],
    isTatmadaw || role === 'SUPPORT' || isAirForce ? 0.14 : 0.02,
    isTatmadaw || role === 'SUPPORT' || isAirForce ? 0.68 : 0.88
  );
  const badgeMat = s.addMaterial(
    isTatmadaw ? 'MyanmarFlagPatch' : 'EaoFlagPatch',
    [0.72, 0.72, 0.68, 1.0],
    0.02,
    0.9
  );
  const bootMat = s.addMaterial('JungleBoots', [0.1, 0.095, 0.09, 1.0], 0.14, 0.68);
  const gunSteelMat = s.addMaterial('RifleSteel', [0.12, 0.13, 0.145, 1.0], 0.86, 0.36);
  const rifleFurnitureMat = s.addMaterial(
    'RifleHandguard',
    isTatmadaw ? [0.22, 0.18, 0.13, 1.0] : [0.36, 0.18, 0.1, 1.0],
    0.08,
    0.68
  );

  // 1. Anatomically Sculpted Head + Realistic Military Headgear & Tactical Eyewear/Comms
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
      // Contoured Military Field Patrol Cap + ComTac Tactical Headset & Boom Mic
      hHat.addLoftedLimb([
        { x: 0, y: 0.165, z: 0.008, rx: 0.094, rz: 0.106 },
        { x: 0, y: 0.195, z: 0.008, rx: 0.095, rz: 0.105 },
        { x: 0, y: 0.232, z: 0.01, rx: 0.086, rz: 0.095 },
        { x: 0, y: 0.244, z: 0.01, rx: 0.056, rz: 0.062 },
      ], 18, true);
      // Naturally curved visor brim
      hHat.addChamferBox(0, 0.172, -0.116, 0.126, 0.009, 0.068, 0.003, 0.16, 0, 0);
      hGear.addCylinder(-0.096, 0.132, 0.008, 0.025, 0.025, 0.022, 12, 'x');
      hGear.addCylinder(0.096, 0.132, 0.008, 0.025, 0.025, 0.022, 12, 'x');
      hGear.addChamferBox(-0.058, 0.092, -0.072, 0.006, 0.006, 0.088, 0.002, 0.16, -0.46, 0);
      // Wraparound dark tactical eye-pro glasses
      hVisor.addChamferBox(0, 0.141, -0.099, 0.114, 0.021, 0.014, 0.004);
    } else {
      // Realistic Multi-Ring MICH / PASGT Ballistic Combat Helmet + Scrim Band + NVG Shroud + Y-Chinstrap
      hHat.addLoftedLimb([
        { x: 0, y: 0.132, z: 0.024, rx: 0.108, rz: 0.116 }, // Rear nape & ear flare
        { x: 0, y: 0.166, z: 0.008, rx: 0.11, rz: 0.122 },  // Main helmet rim
        { x: 0, y: 0.205, z: 0.01, rx: 0.102, rz: 0.112 },  // Dome curve
        { x: 0, y: 0.242, z: 0.012, rx: 0.076, rz: 0.084 },
        { x: 0, y: 0.26, z: 0.012, rx: 0.032, rz: 0.036 },
      ], 20, true);
      // Slight sculpted brow peak
      hHat.addChamferBox(0, 0.17, -0.108, 0.155, 0.014, 0.028, 0.005, -0.18, 0, 0);
      // Matte dark elastic helmet band + low-profile NVG shroud on brow (NO bright forehead flag!)
      hGear.addCylinder(0, 0.182, 0.01, 0.111, 0.109, 0.018, 20, 'y');
      hGear.addChamferBox(0, 0.194, -0.116, 0.034, 0.034, 0.014, 0.003);
      // Realistic Y-chinstrap hugging the jaw
      hGear.addChamferBox(-0.082, 0.104, -0.02, 0.008, 0.088, 0.011, 0.002, 0.24, 0, -0.16);
      hGear.addChamferBox(0.082, 0.104, -0.02, 0.008, 0.088, 0.011, 0.002, 0.24, 0, 0.16);
      // Ballistic goggles resting on helmet brow (HEAVY/SUPPORT) or tactical eye-pro on face
      if (role === 'HEAVY') {
        hGear.addChamferBox(0, 0.202, -0.114, 0.14, 0.036, 0.028, 0.008);
        hVisor.addChamferBox(0, 0.202, -0.128, 0.124, 0.024, 0.008, 0.003);
      } else {
        hVisor.addChamferBox(0, 0.141, -0.098, 0.112, 0.02, 0.012, 0.004);
      }
    }
  } else {
    if (isAirForce) {
      // EAO Tactical UAV Specialist Bump Helmet + Compact FPV Goggles + Dual Micro-Antennas
      hHat.addLoftedLimb([
        { x: 0, y: 0.152, z: 0.014, rx: 0.106, rz: 0.116 },
        { x: 0, y: 0.192, z: 0.01, rx: 0.102, rz: 0.112 },
        { x: 0, y: 0.236, z: 0.012, rx: 0.076, rz: 0.084 },
        { x: 0, y: 0.256, z: 0.012, rx: 0.03, rz: 0.034 },
      ], 20, true);
      hGear.addChamferBox(0, 0.142, -0.104, 0.136, 0.038, 0.036, 0.008);
      hVisor.addChamferBox(0, 0.142, -0.122, 0.12, 0.025, 0.008, 0.003);
      hGear.addCylinder(-0.048, 0.225, -0.098, 0.0035, 0.0025, 0.1, 8, 'y');
      hGear.addCylinder(0.048, 0.225, -0.098, 0.0035, 0.0025, 0.1, 8, 'y');
      hGear.addCylinder(-0.098, 0.132, 0.008, 0.026, 0.026, 0.024, 12, 'x');
      hGear.addCylinder(0.098, 0.132, 0.008, 0.026, 0.026, 0.024, 12, 'x');
      // Lower-face tactical half-mask / neck gaiter
      hGear.addLoftedLimb([
        { x: 0, y: 0.015, z: 0.006, rx: 0.068, rz: 0.068 },
        { x: 0, y: 0.065, z: -0.012, rx: 0.078, rz: 0.088 },
        { x: 0, y: 0.102, z: -0.016, rx: 0.078, rz: 0.09 },
      ], 16, true);
    } else if (role === 'SQUAD_LEADER') {
      // Tactical Low-Profile Field Cap + Over-Ear Comms Headset + Shemagh Neck Gaiter
      hHat.addLoftedLimb([
        { x: 0, y: 0.162, z: 0.008, rx: 0.093, rz: 0.104 },
        { x: 0, y: 0.198, z: 0.01, rx: 0.091, rz: 0.101 },
        { x: 0, y: 0.236, z: 0.012, rx: 0.064, rz: 0.072 },
      ], 18, true);
      hHat.addChamferBox(0, 0.168, -0.116, 0.124, 0.009, 0.068, 0.003, 0.18, 0, 0);
      hGear.addCylinder(-0.098, 0.132, 0.008, 0.026, 0.026, 0.024, 12, 'x');
      hGear.addCylinder(0.098, 0.132, 0.008, 0.026, 0.026, 0.024, 12, 'x');
      hGear.addChamferBox(-0.056, 0.09, -0.074, 0.006, 0.006, 0.088, 0.002, 0.15, -0.45, 0);
      hGear.addCylinder(0, 0.026, 0.006, 0.072, 0.064, 0.048, 16, 'y');
      hVisor.addChamferBox(0, 0.141, -0.098, 0.112, 0.02, 0.012, 0.004);
    } else if (role === 'SUPPORT') {
      // High-Cut FAST Ballistic Helmet + Side ARC Rails + NVG Shroud + Tactical Eye-Pro + Ear-Pro
      hHat.addLoftedLimb([
        { x: 0, y: 0.158, z: 0.012, rx: 0.104, rz: 0.115 },
        { x: 0, y: 0.196, z: 0.01, rx: 0.101, rz: 0.111 },
        { x: 0, y: 0.238, z: 0.012, rx: 0.074, rz: 0.082 },
        { x: 0, y: 0.256, z: 0.012, rx: 0.03, rz: 0.034 },
      ], 20, true);
      hGear.addChamferBox(0, 0.198, -0.112, 0.034, 0.03, 0.018, 0.003);
      hGear.addChamferBox(-0.103, 0.172, -0.005, 0.01, 0.024, 0.095, 0.002); // Side ARC rail L
      hGear.addChamferBox(0.103, 0.172, -0.005, 0.01, 0.024, 0.095, 0.002);  // Side ARC rail R
      hVisor.addChamferBox(0, 0.141, -0.098, 0.116, 0.022, 0.014, 0.004);
      hGear.addCylinder(-0.098, 0.132, 0.008, 0.026, 0.026, 0.024, 12, 'x');
      hGear.addCylinder(0.098, 0.132, 0.008, 0.026, 0.026, 0.024, 12, 'x');
    } else {
      // Sculpted Sloped-Brim Jungle Boonie Hat (organic conical sloped brim, NOT a flat pancake!) + Neck Scarf
      hHat.addLoftedLimb([
        { x: 0, y: 0.155, z: 0.008, rx: 0.152, rz: 0.162 }, // Drooping soft outer brim edge
        { x: 0, y: 0.176, z: 0.008, rx: 0.122, rz: 0.132 }, // Mid sloped brim
        { x: 0, y: 0.184, z: 0.008, rx: 0.096, rz: 0.106 }, // Crown base crease
        { x: 0, y: 0.236, z: 0.01, rx: 0.091, rz: 0.101 },  // Soft crown walls
        { x: 0, y: 0.246, z: 0.01, rx: 0.068, rz: 0.076 },  // Flat recessed boonie top
      ], 22, true);
      // Foliage webbing loop band around crown
      hGear.addCylinder(0, 0.2, 0.009, 0.098, 0.096, 0.018, 18, 'y');
      // Draped tactical scarf/shemagh around neck
      hGear.addLoftedLimb([
        { x: 0, y: 0.008, z: 0.008, rx: 0.078, rz: 0.076 },
        { x: 0, y: 0.036, z: 0.004, rx: 0.072, rz: 0.07 },
        { x: 0, y: 0.058, z: 0.0, rx: 0.064, rz: 0.064 },
      ], 16, true);
    }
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
  if (hVisor.positions.length > 0) headPrims.push({ part: hVisor, material: goggleLensMat });

  const headIdx = s.addNode('Head', headPrims, { translation: [0, 0.505, 0], isRoot: false });

  // 2. Two-Segment Anatomically Contoured Infantry Arms (Natural Deltoid -> Bicep -> Sleeve -> Gloved Hand)
  const makeArticulatedArm = (side, withWeapon) => {
    const upperSleeve = new MeshPartBuilder();
    const patch = new MeshPartBuilder();
    const velcroBacking = new MeshPartBuilder();
    // Rounded deltoid cap blending naturally into tailored combat shirt bicep sleeve
    upperSleeve.addEllipsoid(0, 0.012, 0, 0.068, 0.07, 0.07, 10, 14);
    upperSleeve.addLoftedLimb([
      { x: 0, y: 0.018, z: 0, rx: 0.066, rz: 0.068 },
      { x: side * 0.006, y: -0.075, z: 0.002, rx: 0.063, rz: 0.065 },
      { x: side * 0.004, y: -0.185, z: 0.004, rx: 0.056, rz: 0.058 },
      { x: 0, y: -0.235, z: 0.002, rx: 0.06, rz: 0.062 }, // Natural sleeve cuff crease above elbow
      { x: 0, y: -0.268, z: 0, rx: 0.05, rz: 0.052 },
    ], 16, true);

    // Single small, flush, low-vis stitched tactical patch on LEFT shoulder only (no oversized billboards!)
    if (side < 0) {
      velcroBacking.addChamferBox(-0.064, -0.088, 0, 0.004, 0.032, 0.048, 0.001);
      patch.addFlagPatchCard(-0.067, -0.088, 0, '-x', 0.044, 0.028);
    }

    // ForeArm node (Pivot at Elbow: y = -0.265, muscular forearm tapering naturally to gloved hand)
    const foreSkin = new MeshPartBuilder();
    const foreSleeve = new MeshPartBuilder();
    const foreGlove = new MeshPartBuilder();
    const foreGear = new MeshPartBuilder();

    // Rolled combat-shirt elbow fold transitioning into weathered forearm skin
    foreSleeve.addEllipsoid(0, 0, 0, 0.05, 0.05, 0.05, 8, 12);
    foreSkin.addLoftedZ([
      { x: 0, y: 0, z: 0.0, rx: 0.048, ry: 0.05 },
      { x: 0, y: -0.002, z: -0.065, rx: 0.051, ry: 0.052 },
      { x: 0, y: -0.004, z: -0.155, rx: 0.039, ry: 0.037 },
      { x: 0, y: -0.004, z: -0.205, rx: 0.034, ry: 0.031 },
    ], 14, true);

    if (side < 0) {
      foreGear.addCylinder(0, -0.004, -0.185, 0.038, 0.038, 0.02, 14, 'z'); // Matte tactical wrist watch
    }

    // Contoured tactical glove palm, hard carbon knuckle shell, articulated thumb + 4 curled fingers
    foreGlove.addLoftedZ([
      { x: 0, y: -0.002, z: -0.206, rx: 0.025, ry: 0.021 },
      { x: 0, y: -0.003, z: -0.232, rx: 0.027, ry: 0.022 },
      { x: 0, y: -0.004, z: -0.256, rx: 0.024, ry: 0.017 },
    ], 12, true);
    foreGear.addChamferBox(0, 0.015, -0.244, 0.046, 0.009, 0.018, 0.003); // Molded knuckle guard
    foreGear.addChamferBox(0, 0.014, -0.208, 0.042, 0.008, 0.016, 0.002); // Wrist cinch strap
    // Articulated thumb + 4 individually curled tactical fingers wrapping the rifle grip/forend
    foreGlove.addLoftedZ([
      { x: -side * 0.022, y: 0.006, z: -0.214, rx: 0.008, ry: 0.009 },
      { x: -side * 0.028, y: 0.010, z: -0.234, rx: 0.0072, ry: 0.008 },
      { x: -side * 0.026, y: 0.012, z: -0.252, rx: 0.0062, ry: 0.0065 },
    ], 8, true);
    for (let f = 0; f < 4; f++) {
      const fx = (-0.016 + f * 0.0108) * (side > 0 ? 1 : -1);
      const fScale = f === 1 ? 1.0 : f === 3 ? 0.8 : 0.92;
      foreGlove.addLoftedZ([
        { x: fx, y: -0.003, z: -0.254, rx: 0.0056, ry: 0.0058 },
        { x: fx, y: -0.015, z: -0.268 - 0.004 * fScale, rx: 0.005, ry: 0.0052 },
        { x: fx, y: -0.024, z: -0.258, rx: 0.0046, ry: 0.0048 },
      ], 7, true);
    }

    const forePrims = [
      { part: foreSleeve, material: uniformMat },
      { part: foreSkin, material: skinMat },
      { part: foreGlove, material: gloveMat },
      { part: foreGear, material: bootMat },
    ];

    if (withWeapon) {
      const wSteel = new MeshPartBuilder();
      const wFurn = new MeshPartBuilder();
      if (role === 'HEAVY') {
        // Authentic RPG-7 Launch Tube + Wood Heatshield + Rear Venturi Cone + Twin Grips + PGO-7 Optic + PG-7V Warhead
        wSteel.addCylinder(-0.045, 0.055, -0.22, 0.022, 0.022, 0.86, 14, 'z');
        wFurn.addCylinder(-0.045, 0.055, -0.16, 0.029, 0.029, 0.34, 14, 'z'); // Wood heatshield sleeve
        wSteel.addCylinder(-0.045, 0.055, 0.25, 0.022, 0.04, 0.14, 14, 'z');  // Flared rear exhaust cone
        wFurn.addChamferBox(-0.045, -0.01, -0.24, 0.026, 0.095, 0.034, 0.005, 0.22, 0, 0); // Front grip
        wFurn.addChamferBox(-0.045, -0.005, -0.04, 0.026, 0.088, 0.034, 0.005, 0.22, 0, 0); // Rear grip
        wSteel.addChamferBox(-0.075, 0.1, -0.24, 0.026, 0.036, 0.09, 0.005); // PGO-7 optical sight
        wFurn.addCylinder(-0.045, 0.055, -0.73, 0.052, 0.011, 0.24, 14, 'z'); // PG-7V nose cone
        wSteel.addCylinder(-0.045, 0.055, -0.62, 0.018, 0.052, 0.12, 14, 'z'); // Warhead shoulder
      } else if (role === 'SUPPORT') {
        // Authentic PKM / M249 Squad Automatic Weapon (Receiver, Feed Cover, Ammo Box, Heatshield Barrel, Stock, Bipod)
        wSteel.addChamferBox(-0.042, 0.024, -0.34, 0.052, 0.068, 0.54, 0.006);
        wSteel.addChamferBox(-0.042, 0.062, -0.36, 0.044, 0.018, 0.32, 0.004); // Feed tray top cover
        wSteel.addCylinder(-0.042, 0.034, -0.76, 0.013, 0.012, 0.34, 12, 'z'); // Fluted heavy barrel
        wSteel.addCylinder(-0.042, 0.034, -0.94, 0.017, 0.015, 0.055, 10, 'z'); // Flash hider
        wSteel.addCylinder(-0.042, 0.004, -0.68, 0.01, 0.01, 0.26, 8, 'z');     // Gas tube + folded bipod
        wFurn.addChamferBox(-0.042, -0.068, -0.38, 0.105, 0.115, 0.13, 0.008);  // 100-rd belt box
        wFurn.addChamferBox(-0.042, 0.002, -0.02, 0.038, 0.085, 0.2, 0.008);    // Skeletonized stock
        wFurn.addChamferBox(-0.042, -0.038, -0.18, 0.028, 0.088, 0.036, 0.005, 0.28, 0, 0); // Pistol grip
      } else {
        // Detailed Modern Infantry Assault Rifle (MA-1 / AKM / Tactical Carbine)
        // Buttstock tucked cleanly toward shoulder
        wFurn.addChamferBox(-0.042, 0.004, -0.04, 0.034, 0.088, 0.21, 0.007);
        // Upper & lower machined receiver + top Picatinny rail + compact red-dot/ACOG optic
        wSteel.addChamferBox(-0.042, 0.026, -0.29, 0.038, 0.062, 0.34, 0.005);
        wSteel.addChamferBox(-0.042, 0.064, -0.27, 0.028, 0.026, 0.088, 0.004); // Combat optic
        // Angled ergonomic pistol grip
        wFurn.addChamferBox(-0.042, -0.034, -0.18, 0.026, 0.085, 0.034, 0.005, 0.3, 0, 0);
        // Sculpted forend handguard + front sight post + gas block
        wFurn.addChamferBox(-0.042, 0.028, -0.52, 0.042, 0.048, 0.22, 0.006);
        wSteel.addChamferBox(-0.042, 0.064, -0.63, 0.012, 0.034, 0.026, 0.002); // Front sight triangle
        // Rifle barrel + muzzle brake / flash suppressor
        wSteel.addCylinder(-0.042, 0.032, -0.71, 0.01, 0.01, 0.28, 12, 'z');
        wSteel.addCylinder(-0.042, 0.032, -0.86, 0.014, 0.012, 0.048, 10, 'z');
        // Curved 30-round rifle magazine
        wFurn.addCurvedMagazine(-0.042, -0.012, -0.35, 0.024, 0.056, 0.16, 0.28);
      }
      forePrims.push(
        { part: wSteel, material: gunSteelMat },
        { part: wFurn, material: rifleFurnitureMat }
      );
    }

    const foreIdx = s.addNode(side > 0 ? 'RightForeArm' : 'LeftForeArm', forePrims, {
      translation: [0, -0.265, 0],
      isRoot: false,
    });

    const upperPrims = [{ part: upperSleeve, material: uniformMat }];
    if (side < 0) {
      upperPrims.push(
        { part: velcroBacking, material: bootMat },
        { part: patch, material: badgeMat }
      );
    }

    return s.addNode(side > 0 ? 'RightArm' : 'LeftArm', upperPrims, {
      translation: [side * 0.195, 0.43, 0],
      children: [foreIdx],
      isRoot: false,
    });
  };
  const leftArmIdx = makeArticulatedArm(-1, false);
  const rightArmIdx = makeArticulatedArm(1, true);

  // 3. Anatomically Proportioned Infantry Legs (Athletic Thigh -> Contoured Knee -> Bloused Calf -> Jungle Combat Boot)
  const makeArticulatedLeg = (side) => {
    const thigh = new MeshPartBuilder();
    const thighGear = new MeshPartBuilder();
    thigh.addEllipsoid(0, 0.01, 0, 0.092, 0.088, 0.094, 8, 12);
    thigh.addLoftedLimb([
      { x: 0, y: 0.02, z: 0, rx: 0.096, rz: 0.102 },
      { x: 0, y: -0.14, z: -0.005, rx: 0.092, rz: 0.098 },
      { x: 0, y: -0.29, z: -0.006, rx: 0.082, rz: 0.086 },
      { x: 0, y: -0.43, z: -0.006, rx: 0.072, rz: 0.076 },
    ], 16, true);
    // Low-profile bellows cargo pocket on outer thigh
    thigh.addChamferBox(side * 0.082, -0.22, 0.004, 0.026, 0.145, 0.115, 0.008);
    if (side > 0) {
      // Tactical drop-leg pistol holster + dual thigh retention straps
      thighGear.addChamferBox(0.094, -0.18, -0.008, 0.038, 0.145, 0.088, 0.008);
      thighGear.addCylinder(0, -0.15, 0, 0.096, 0.095, 0.02, 14, 'y');
      thighGear.addCylinder(0, -0.22, 0, 0.091, 0.09, 0.02, 14, 'y');
    }

    const shinPants = new MeshPartBuilder();
    const shinBoots = new MeshPartBuilder();
    const shinPad = new MeshPartBuilder();

    shinPants.addLoftedLimb([
      { x: 0, y: 0.02, z: 0, rx: 0.072, rz: 0.075 },
      { x: 0, y: -0.14, z: 0.01, rx: 0.078, rz: 0.082 },  // Natural calf gastrocnemius curve
      { x: 0, y: -0.28, z: 0.002, rx: 0.068, rz: 0.07 },  // Bloused trouser cuff over boot collar
      { x: 0, y: -0.33, z: 0, rx: 0.056, rz: 0.058 },
    ], 16, true);

    // Sleek contoured hard-shell tactical knee cap (flush profile, NOT a protruding ball)
    shinPad.addChamferBox(0, -0.012, -0.07, 0.078, 0.098, 0.026, 0.01);
    shinPad.addCylinder(0, -0.012, 0, 0.075, 0.074, 0.024, 14, 'y');

    // Realistic Sculpted Laced Jungle Combat Boot (Ankle shaft, lace gusset, heel counter, toe box & lugged sole)
    shinBoots.addLoftedLimb([
      { x: 0, y: -0.31, z: 0, rx: 0.059, rz: 0.063 },
      { x: 0, y: -0.37, z: -0.006, rx: 0.056, rz: 0.066 },
      { x: 0, y: -0.43, z: -0.014, rx: 0.054, rz: 0.071 },
      { x: 0, y: -0.492, z: -0.024, rx: 0.056, rz: 0.077 },
    ], 16, true);
    shinBoots.addChamferBox(0, -0.464, -0.058, 0.098, 0.066, 0.244, 0.025);
    shinBoots.addChamferBox(0, -0.456, 0.042, 0.088, 0.068, 0.044, 0.012); // Reinforced heel counter
    shinBoots.addChamferBox(0, -0.422, -0.072, 0.042, 0.042, 0.095, 0.008, 0.42, 0, 0); // Laced instep tongue
    shinBoots.addChamferBox(0, -0.496, -0.058, 0.104, 0.025, 0.254, 0.007); // Heavy lugged rubber sole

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
      { translation: [side * 0.104, 0, 0], children: [shinIdx], isRoot: false }
    );
  };
  const leftLegIdx = makeArticulatedLeg(-1);
  const rightLegIdx = makeArticulatedLeg(1);

  // 4. Athletic Torso + Sculpted JPC Plate Carrier + MOLLE Pouches + Battle Belt + Tactical Assault Pack
  const tunic = new MeshPartBuilder();
  const rig = new MeshPartBuilder();
  const pack = new MeshPartBuilder();
  const torsoSkin = new MeshPartBuilder();

  const shoulderWidth = role === 'HEAVY' ? 0.214 : 0.198;
  tunic.addLoftedLimb([
    { x: 0, y: -0.02, z: 0, rx: 0.146, rz: 0.098 },   // Athletic narrow waist
    { x: 0, y: 0.13, z: 0, rx: 0.156, rz: 0.108 },    // Lower ribcage
    { x: 0, y: 0.29, z: -0.005, rx: 0.18, rz: 0.122 }, // Chest lats
    { x: 0, y: 0.43, z: 0, rx: shoulderWidth, rz: 0.118 }, // Broad shoulders
    { x: 0, y: 0.505, z: 0.006, rx: 0.108, rz: 0.082 },    // Trapezius / collar
  ], 18, true);

  // Stand-up combat shirt collar
  tunic.addCylinder(0, 0.495, 0.004, 0.076, 0.072, 0.044, 16, 'y');
  torsoSkin.addCylinder(0, 0.5, -0.012, 0.056, 0.062, 0.048, 14, 'y');

  // Sculpted Modern Plate Carrier (Cut-Corner SAPI Plate Front & Back + Padded Shoulder Pads + MOLLE Cummerbund)
  rig.addChamferBox(0, 0.275, -0.106, 0.248, 0.305, 0.05, 0.016); // Front SAPI plate
  rig.addChamferBox(0, 0.285, 0.096, 0.242, 0.305, 0.048, 0.016); // Rear SAPI plate
  rig.addChamferBox(-0.108, 0.448, -0.008, 0.058, 0.032, 0.21, 0.009); // Shoulder pad L
  rig.addChamferBox(0.108, 0.448, -0.008, 0.058, 0.032, 0.21, 0.009);  // Shoulder pad R
  // Segmented side cummerbund plates (looks like real tactical rigging, not a smooth tube)
  rig.addChamferBox(-0.168, 0.165, -0.005, 0.034, 0.115, 0.21, 0.008);
  rig.addChamferBox(0.168, 0.165, -0.005, 0.034, 0.115, 0.21, 0.008);

  // 4 Triple/Quad Rifle Magazine Pouches with Exposed Mag Tops
  for (const xOff of [-0.092, -0.031, 0.031, 0.092]) {
    rig.addChamferBox(xOff, 0.185, -0.146, 0.052, 0.128, 0.046, 0.007);
    pack.addChamferBox(xOff, 0.264, -0.146, 0.042, 0.044, 0.024, 0.004);
  }
  // Chest tactical PTT radio, admin pouch & tourniquet (NO oversized chest flag billboard!)
  rig.addChamferBox(-0.084, 0.345, -0.138, 0.054, 0.088, 0.036, 0.006);
  rig.addChamferBox(0.046, 0.345, -0.135, 0.104, 0.068, 0.026, 0.006);
  pack.addCylinder(-0.094, 0.44, -0.132, 0.004, 0.0025, 0.15, 6, 'y'); // Short flexible radio whip

  // Heavy MOLLE Battle Belt + IFAK Medkit + Dump Pouch + Side Canteen
  rig.addCylinder(0, 0.024, 0, 0.164, 0.16, 0.062, 18, 'y');
  rig.addChamferBox(-0.162, 0.024, 0.02, 0.048, 0.105, 0.082, 0.009); // Dump pouch L
  pack.addChamferBox(0.0, 0.024, 0.125, 0.13, 0.092, 0.058, 0.01);    // Rear IFAK trauma kit

  // Role-Distinctive Realistic Combat Packs
  if (isAirForce) {
    pack.addChamferBox(0, 0.28, 0.178, 0.28, 0.36, 0.155, 0.024);
    rig.addCylinder(-0.11, 0.52, 0.175, 0.034, 0.014, 0.24, 12, 'y');
    rig.addCylinder(0.11, 0.52, 0.175, 0.034, 0.014, 0.24, 12, 'y');
    rig.addCylinder(0, 0.62, 0.16, 0.0045, 0.003, 0.42, 8, 'y');
    rig.addChamferBox(0, 0.31, -0.162, 0.145, 0.096, 0.022, 0.006, -0.35, 0, 0);
  } else if (role === 'HEAVY') {
    pack.addChamferBox(0, 0.27, 0.172, 0.27, 0.34, 0.145, 0.024);
    pack.addCylinder(-0.06, 0.52, 0.172, 0.03, 0.011, 0.22, 10, 'y');
    pack.addCylinder(0.06, 0.52, 0.172, 0.03, 0.011, 0.22, 10, 'y');
  } else if (role === 'SUPPORT') {
    pack.addChamferBox(0, 0.29, 0.18, 0.3, 0.4, 0.165, 0.028);
    pack.addCylinder(0, 0.06, 0.17, 0.06, 0.06, 0.3, 12, 'x');
  } else if (role === 'SQUAD_LEADER') {
    pack.addChamferBox(0, 0.27, 0.158, 0.23, 0.3, 0.115, 0.022);
    rig.addCylinder(0.092, 0.58, 0.158, 0.0038, 0.002, 0.36, 6, 'y');
  } else {
    pack.addChamferBox(0, 0.27, 0.162, 0.24, 0.31, 0.13, 0.024);
  }

  const torsoPrims = [
    { part: tunic, material: uniformMat },
    { part: torsoSkin, material: skinMat },
    { part: rig, material: vestMat },
    { part: pack, material: packMat },
  ];

  const torsoIdx = s.addNode(
    'Torso',
    torsoPrims,
    { children: [headIdx, leftArmIdx, rightArmIdx], isRoot: false }
  );

  const pelvisPart = new MeshPartBuilder();
  pelvisPart.addLoftedLimb([
    { x: 0, y: -0.105, z: 0, rx: 0.148, rz: 0.098 },
    { x: 0, y: -0.03, z: 0, rx: 0.154, rz: 0.104 },
    { x: 0, y: 0.03, z: 0, rx: 0.146, rz: 0.1 },
  ], 16, true);

  s.addNode('Pelvis', [{ part: pelvisPart, material: uniformMat }], {
    translation: [0, 0.94, 0],
    children: [torsoIdx, leftLegIdx, rightLegIdx],
  });

  s.writeGlb(path.join(MODELS_DIR, outFile));
}

function buildFirstPersonHumanArms() {
  const s = new GlbSceneBuilder();
  // Distinct AAA Two-Handed First-Person Tactical Combat Gloves:
  // - LeftArm: Support hand cradling rifle handguard/forend + rugged wrist watch + sleeve sweeping cleanly to bottom-left (-X)
  // - RightArm: Trigger/pistol-grip hand wrapping pistol grip + trigger finger + sleeve sweeping cleanly to bottom-right (+X)
  const skinMat = s.addMaterial('FPSkinMaterial', [0.7, 0.52, 0.38, 1.0], 0.02, 0.62);
  const sleeveMat = s.addMaterial('FPSleeveFabric', [0.88, 0.9, 0.86, 1.0], 0.03, 0.86);
  const gloveFabricMat = s.addMaterial('FPGloveMaterial', [0.2, 0.21, 0.22, 1.0], 0.08, 0.78);
  const gloveLeatherMat = s.addMaterial('FPGloveLeather', [0.1, 0.105, 0.115, 1.0], 0.14, 0.56);
  const knuckleShellMat = s.addMaterial('FPKnuckleShell', [0.28, 0.3, 0.33, 1.0], 0.44, 0.26);
  const watchMetalMat = s.addMaterial('TacticalWatch', [0.22, 0.23, 0.21, 1.0], 0.68, 0.32);
  const watchDialMat = s.addMaterial('TacticalWatchDial', [0.05, 0.065, 0.07, 1.0], 0.18, 0.12);

  // =========================================================================
  // 1. LEFT ARM — Compact Support Hand cradling handguard from underneath/left (-X)
  // =========================================================================
  {
    const skin = new MeshPartBuilder();
    const sleeve = new MeshPartBuilder();
    const gloveFabric = new MeshPartBuilder();
    const gloveLeather = new MeshPartBuilder();
    const knuckleShell = new MeshPartBuilder();
    const watchMetal = new MeshPartBuilder();
    const watchDial = new MeshPartBuilder();

    // Compact anatomical support palm (~7.8 cm knuckle-to-cuff, zero stretched gauntlet)
    gloveFabric.addLoftedPath([
      { x: -0.002, y: -0.005, z: -0.020, rx: 0.0145, ry: 0.030, roll: 0.55 }, // Finger-root knuckle ridge
      { x: -0.004, y: -0.005, z: 0.002, rx: 0.017, ry: 0.032, roll: 0.50 },   // Broad metacarpal hand body
      { x: -0.008, y: -0.008, z: 0.026, rx: 0.018, ry: 0.0285, roll: 0.42 },  // Mid-palm heel taper
      { x: -0.014, y: -0.011, z: 0.046, rx: 0.0205, ry: 0.0255, roll: 0.32 }, // Wrist cuff transition
      { x: -0.021, y: -0.015, z: 0.062, rx: 0.0225, ry: 0.027, roll: 0.25 },  // Neoprene glove cuff collar
    ], 18, true);

    // Reinforced dark suede palm grip pad facing the handguard (+X/+Y)
    gloveLeather.addEllipsoid(0.009, 0.003, -0.001, 0.011, 0.024, 0.026, 8, 12);

    // Velcro wrist cinch strap wrapping neatly around the compact glove cuff
    gloveLeather.addLoftedPath([
      { x: -0.016, y: -0.012, z: 0.049, rx: 0.0235, ry: 0.028, roll: 0.30 },
      { x: -0.021, y: -0.015, z: 0.061, rx: 0.0242, ry: 0.0288, roll: 0.26 },
    ], 16, true);

    // Sleek integrated molded Carbon/Polymer Hard-Knuckle Armor Shell on outer-left dorsal arch
    knuckleShell.addEllipsoid(-0.015, 0.001, -0.012, 0.008, 0.027, 0.014, 10, 14);
    const leftKnuckleContours = [
      [-0.016, 0.013, -0.016, 0.0066, 0.0076, 0.009],  // Index MCP
      [-0.018, 0.003, -0.018, 0.0070, 0.0080, 0.0095], // Middle MCP
      [-0.017, -0.008, -0.015, 0.0065, 0.0074, 0.0088], // Ring MCP
      [-0.014, -0.017, -0.010, 0.0060, 0.0068, 0.0080], // Pinky MCP
    ];
    for (const [kx, ky, kz, krx, kry, krz] of leftKnuckleContours) {
      knuckleShell.addEllipsoid(kx, ky, kz, krx, kry, krz, 8, 12);
    }

    // 4 Compact Articulated Fingers wrapping tightly UNDER (-Y) and UP around (+X) the rifle handguard
    const leftFingers = [
      // [yRoot, zRoot, lenScale]
      [0.013, -0.018, 0.94],  // Index
      [0.002, -0.020, 1.00],  // Middle
      [-0.009, -0.018, 0.92], // Ring
      [-0.018, -0.013, 0.78], // Pinky
    ];
    for (const [fy, fz, fLen] of leftFingers) {
      const r = 0.0062 * Math.sqrt(fLen);
      gloveFabric.addLoftedPath([
        { x: -0.005, y: fy, z: fz, rx: r, ry: r * 0.95 },
        { x: 0.007, y: fy - 0.006, z: fz - 0.013 * fLen, rx: r * 0.94, ry: r * 0.9 },
        { x: 0.025, y: fy - 0.005, z: fz - 0.017 * fLen, rx: r * 0.86, ry: r * 0.84 },
        { x: 0.037, y: fy + 0.008, z: fz - 0.015 * fLen, rx: r * 0.78, ry: r * 0.76 },
      ], 10, true);
      gloveLeather.addEllipsoid(0.039, fy + 0.011, fz - 0.014 * fLen, r * 0.8, r * 0.82, r * 0.8, 6, 8);
    }

    // Compact Opposable Left Thumb resting naturally along the upper-left side of the handguard
    gloveFabric.addEllipsoid(-0.001, 0.015, 0.005, 0.013, 0.014, 0.019, 8, 12);
    gloveFabric.addLoftedPath([
      { x: 0.001, y: 0.019, z: 0.0, rx: 0.0086, ry: 0.0082 },
      { x: 0.004, y: 0.025, z: -0.016, rx: 0.0078, ry: 0.0074 },
      { x: 0.008, y: 0.027, z: -0.033, rx: 0.0068, ry: 0.0065 },
    ], 10, true);
    gloveLeather.addEllipsoid(0.010, 0.027, -0.037, 0.0065, 0.0062, 0.007, 6, 8);

    // Short Compact Wrist Band + Rugged Tactical Field Watch tucked cleanly right before the sleeve cuff
    skin.addLoftedPath([
      { x: -0.020, y: -0.015, z: 0.058, rx: 0.0215, ry: 0.0245 },
      { x: -0.030, y: -0.020, z: 0.074, rx: 0.023, ry: 0.026 },
      { x: -0.039, y: -0.025, z: 0.088, rx: 0.0245, ry: 0.0275 },
    ], 14, true);
    gloveLeather.addLoftedPath([
      { x: -0.024, y: -0.017, z: 0.064, rx: 0.0245, ry: 0.0275 },
      { x: -0.033, y: -0.022, z: 0.077, rx: 0.0252, ry: 0.0282 },
    ], 16, true);
    watchMetal.addCylinder(-0.036, 0.0, 0.070, 0.0145, 0.0155, 0.0075, 14, 'y');
    watchDial.addCylinder(-0.036, 0.0038, 0.070, 0.0115, 0.0115, 0.0022, 14, 'y');
    watchMetal.addCylinder(-0.036, 0.0, 0.056, 0.0024, 0.0024, 0.004, 8, 'z');

    // Muscular Pleated BDU Camo Left Sleeve starting right at the wrist (z=0.079) and sweeping to bottom-left (-X)
    sleeve.addLoftedPath([
      { x: -0.035, y: -0.023, z: 0.079, rx: 0.035, ry: 0.034 }, // Crisp cuff opening right behind watch
      { x: -0.052, y: -0.032, z: 0.104, rx: 0.040, ry: 0.039 }, // Rolled cuff fold bulge
      { x: -0.074, y: -0.044, z: 0.136, rx: 0.038, ry: 0.037 }, // Natural fabric cinch
      { x: -0.128, y: -0.072, z: 0.208, rx: 0.043, ry: 0.042 }, // Mid-forearm draped fabric
      { x: -0.198, y: -0.110, z: 0.298, rx: 0.047, ry: 0.046 }, // Upper forearm
      { x: -0.268, y: -0.148, z: 0.388, rx: 0.050, ry: 0.049 }, // Left elbow offscreen bottom-left
    ], 16, true);

    s.addNode('LeftArm', [
      { part: skin, material: skinMat },
      { part: gloveFabric, material: gloveFabricMat },
      { part: gloveLeather, material: gloveLeatherMat },
      { part: knuckleShell, material: knuckleShellMat },
      { part: sleeve, material: sleeveMat },
      { part: watchMetal, material: watchMetalMat },
      { part: watchDial, material: watchDialMat },
    ]);
  }

  // =========================================================================
  // 2. RIGHT ARM — Compact Trigger & Pistol-Grip Hand gripping from the right (+X)
  // =========================================================================
  {
    const skin = new MeshPartBuilder();
    const sleeve = new MeshPartBuilder();
    const gloveFabric = new MeshPartBuilder();
    const gloveLeather = new MeshPartBuilder();
    const knuckleShell = new MeshPartBuilder();

    // Compact pistol-grip right hand (~7.4 cm knuckle-to-cuff) wrapping right side (+X) & backstrap (+Z)
    gloveFabric.addLoftedPath([
      { x: 0.007, y: -0.003, z: -0.016, rx: 0.015, ry: 0.0295, roll: -0.22 }, // Front knuckle edge
      { x: 0.008, y: -0.002, z: 0.005, rx: 0.017, ry: 0.0315, roll: -0.18 },  // Right metacarpal side
      { x: 0.009, y: -0.004, z: 0.026, rx: 0.0185, ry: 0.028, roll: -0.14 },  // Palm heel against backstrap
      { x: 0.016, y: -0.008, z: 0.045, rx: 0.021, ry: 0.0255, roll: -0.10 },  // Wrist transition
      { x: 0.024, y: -0.012, z: 0.060, rx: 0.023, ry: 0.027, roll: -0.06 },   // Neoprene glove cuff collar
    ], 18, true);

    // Reinforced leather palm & backstrap saddle hugging the pistol grip
    gloveLeather.addEllipsoid(-0.004, -0.003, 0.003, 0.011, 0.026, 0.020, 8, 12);

    // Velcro wrist cinch strap wrapping neatly around the compact right glove cuff
    gloveLeather.addLoftedPath([
      { x: 0.018, y: -0.009, z: 0.048, rx: 0.024, ry: 0.028, roll: -0.08 },
      { x: 0.024, y: -0.012, z: 0.060, rx: 0.0248, ry: 0.0288, roll: -0.06 },
    ], 16, true);

    // Sleek molded Carbon/Polymer Hard-Knuckle Armor Shell on outer-right dorsal knuckles
    knuckleShell.addEllipsoid(0.018, -0.002, -0.010, 0.008, 0.027, 0.0135, 10, 14);
    const rightKnuckleContours = [
      [0.020, 0.014, -0.014, 0.0066, 0.0076, 0.009],   // Index MCP
      [0.022, 0.002, -0.016, 0.0070, 0.0080, 0.0095],  // Middle MCP
      [0.021, -0.010, -0.013, 0.0065, 0.0074, 0.0088], // Ring MCP
      [0.018, -0.020, -0.009, 0.0060, 0.0068, 0.0080], // Pinky MCP
    ];
    for (const [kx, ky, kz, krx, kry, krz] of rightKnuckleContours) {
      knuckleShell.addEllipsoid(kx, ky, kz, krx, kry, krz, 8, 12);
    }

    // Compact Index (Trigger) Finger reaching forward onto the Trigger
    gloveFabric.addLoftedPath([
      { x: 0.013, y: 0.016, z: -0.013, rx: 0.0064, ry: 0.0062 },
      { x: 0.009, y: 0.020, z: -0.029, rx: 0.0058, ry: 0.0056 },
      { x: -0.005, y: 0.022, z: -0.038, rx: 0.0054, ry: 0.0052 },
      { x: -0.016, y: 0.022, z: -0.036, rx: 0.005, ry: 0.005 },
    ], 10, true);
    gloveLeather.addEllipsoid(-0.017, 0.022, -0.035, 0.0054, 0.0054, 0.0055, 6, 8);

    // Compact Middle, Ring & Pinky Fingers wrapping tightly around the front of the pistol grip
    const rightGripFingers = [
      [0.002, -0.015, 1.00],  // Middle
      [-0.010, -0.013, 0.92], // Ring
      [-0.021, -0.009, 0.78], // Pinky
    ];
    for (const [fy, fz, fLen] of rightGripFingers) {
      const r = 0.0062 * Math.sqrt(fLen);
      gloveFabric.addLoftedPath([
        { x: 0.013, y: fy, z: fz, rx: r, ry: r * 0.95 },
        { x: 0.005, y: fy - 0.001, z: fz - 0.014 * fLen, rx: r * 0.92, ry: r * 0.9 },
        { x: -0.016, y: fy - 0.001, z: fz - 0.015 * fLen, rx: r * 0.85, ry: r * 0.83 },
        { x: -0.029, y: fy + 0.001, z: fz - 0.005 * fLen, rx: r * 0.78, ry: r * 0.76 },
      ], 10, true);
      gloveLeather.addEllipsoid(-0.030, fy + 0.001, fz - 0.004 * fLen, r * 0.8, r * 0.8, r * 0.8, 6, 8);
    }

    // Compact Opposable Right Thumb locking firmly on the left side of the pistol grip web
    gloveFabric.addEllipsoid(0.001, 0.019, 0.012, 0.014, 0.013, 0.017, 8, 12);
    gloveFabric.addLoftedPath([
      { x: -0.004, y: 0.024, z: 0.009, rx: 0.0085, ry: 0.008 },
      { x: -0.021, y: 0.024, z: 0.001, rx: 0.0076, ry: 0.0074 },
      { x: -0.028, y: 0.020, z: -0.012, rx: 0.0068, ry: 0.0065 },
    ], 10, true);
    gloveLeather.addEllipsoid(-0.029, 0.019, -0.015, 0.0065, 0.0062, 0.007, 6, 8);

    // Short Compact Right Wrist Band transitioning directly into the BDU cuff
    skin.addLoftedPath([
      { x: 0.023, y: -0.012, z: 0.056, rx: 0.0215, ry: 0.0245 },
      { x: 0.033, y: -0.017, z: 0.072, rx: 0.023, ry: 0.026 },
      { x: 0.042, y: -0.022, z: 0.084, rx: 0.0245, ry: 0.0275 },
    ], 14, true);

    // Muscular Pleated BDU Camo Right Sleeve starting right at the wrist (z=0.074) and sweeping to bottom-right (+X)
    sleeve.addLoftedPath([
      { x: 0.036, y: -0.019, z: 0.074, rx: 0.035, ry: 0.034 }, // Crisp cuff opening
      { x: 0.054, y: -0.028, z: 0.098, rx: 0.040, ry: 0.039 }, // Rolled cuff crease bulge
      { x: 0.076, y: -0.039, z: 0.130, rx: 0.038, ry: 0.037 }, // Natural fabric cinch
      { x: 0.126, y: -0.065, z: 0.200, rx: 0.043, ry: 0.042 }, // Mid-forearm draped fabric
      { x: 0.192, y: -0.100, z: 0.290, rx: 0.047, ry: 0.046 }, // Upper forearm
      { x: 0.258, y: -0.136, z: 0.380, rx: 0.050, ry: 0.049 }, // Right elbow offscreen bottom-right
    ], 16, true);

    s.addNode('RightArm', [
      { part: skin, material: skinMat },
      { part: gloveFabric, material: gloveFabricMat },
      { part: gloveLeather, material: gloveLeatherMat },
      { part: knuckleShell, material: knuckleShellMat },
      { part: sleeve, material: sleeveMat },
    ]);
  }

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

function createRaptorWheelNode(s, nodeName, sideSign, matTire, matRim, matSteel, matFox) {
  const tire = new MeshPartBuilder();
  const rim = new MeshPartBuilder();
  const steel = new MeshPartBuilder();
  const caliper = new MeshPartBuilder();

  // Outer knobby off-road 35" tire (radius = 0.44m, width = 0.34m centered at local origin)
  tire.addCylinder(0, 0, 0, 0.44, 0.44, 0.34, 24, 'x');
  tire.addCylinder(0, 0, 0, 0.452, 0.452, 0.28, 20, 'x'); // Shoulder tread belt
  // Perimeter off-road lug blocks around tire circumference
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const ly = Math.sin(a) * 0.435;
    const lz = Math.cos(a) * 0.435;
    tire.addChamferBox(sideSign * 0.11, ly, lz, 0.08, 0.045, 0.045, 0.006, -a, 0, 0);
    tire.addChamferBox(-sideSign * 0.11, ly, lz, 0.08, 0.045, 0.045, 0.006, -a, 0, 0);
  }
  // Forged beadlock alloy barrel + 6 spokes + center hub cap
  rim.addCylinder(sideSign * 0.04, 0, 0, 0.255, 0.255, 0.28, 18, 'x');
  rim.addCylinder(sideSign * 0.15, 0, 0, 0.085, 0.085, 0.06, 12, 'x');
  for (let sp = 0; sp < 6; sp++) {
    const ang = (sp / 6) * Math.PI * 2;
    rim.addChamferBox(
      sideSign * 0.13,
      Math.sin(ang) * 0.145,
      Math.cos(ang) * 0.145,
      0.036,
      0.046,
      0.19,
      0.004,
      -ang,
      0,
      0
    );
  }
  // Brake disc rotor + Fox orange caliper inside hub
  steel.addCylinder(-sideSign * 0.03, 0, 0, 0.195, 0.195, 0.045, 16, 'x');
  caliper.addChamferBox(-sideSign * 0.03, 0.08, -0.14, 0.075, 0.11, 0.09, 0.01);

  return s.addNode(
    nodeName,
    [
      { part: tire, material: matTire },
      { part: rim, material: matRim },
      { part: steel, material: matSteel },
      { part: caliper, material: matFox },
    ],
    { isRoot: false }
  );
}

function createRaptorDoorNode(s, nodeName, hingeX, hingeY, hingeZ, sideSign, lengthZ, matPaint, matBlack, matGlass) {
  const paint = new MeshPartBuilder();
  const trim = new MeshPartBuilder();
  const glass = new MeshPartBuilder();

  // Door geometry runs from hinge (0, 0, 0) backward along +Z by `lengthZ`
  const cz = lengthZ * 0.5;
  const panelX = sideSign * -0.025;
  paint.addChamferBox(panelX, -0.16, cz, 0.09, 0.64, lengthZ - 0.04, 0.018);
  trim.addChamferBox(panelX + sideSign * 0.042, -0.34, cz, 0.03, 0.12, lengthZ - 0.06, 0.008); // Armor cladding
  trim.addChamferBox(panelX + sideSign * 0.045, 0.05, lengthZ - 0.16, 0.035, 0.045, 0.14, 0.006); // Handle
  // Window frame pillars + tinted window pane
  trim.addChamferBox(panelX, 0.34, 0.03, 0.065, 0.44, 0.055, 0.008);
  trim.addChamferBox(panelX, 0.34, lengthZ - 0.05, 0.065, 0.44, 0.06, 0.008);
  trim.addChamferBox(panelX, 0.56, cz, 0.065, 0.05, lengthZ - 0.04, 0.008);
  glass.addChamferBox(panelX, 0.34, cz, 0.028, 0.40, lengthZ - 0.13, 0.004);

  return s.addNode(
    nodeName,
    [
      { part: paint, material: matPaint },
      { part: trim, material: matBlack },
      { part: glass, material: matGlass },
    ],
    { isRoot: false, translation: [hingeX, hingeY, hingeZ] }
  );
}

/**
 * Generates an articulated Ford F-150 Raptor 4x4 Tactical Pickup Truck (.glb)
 * Canonical orientation: -Z forward bumper, +X right side, +Y up.
 * Wheelbase = 3.68m (front axle z=-1.84, rear axle z=+1.84), track width = 2.02m (x=±1.01), wheel radius = 0.44m.
 */
function buildFordRaptorVehicle() {
  const s = new GlbSceneBuilder();
  const paintMat = s.addMaterial('RaptorAvalanchePaint', [0.46, 0.48, 0.44, 1.0], 0.38, 0.34);
  const trimMat = s.addMaterial('RaptorTrimBlack', [0.08, 0.085, 0.09, 1.0], 0.25, 0.74);
  const steelMat = s.addMaterial('RaptorChassisSteel', [0.16, 0.17, 0.18, 1.0], 0.85, 0.42);
  const foxMat = s.addMaterial('RaptorFoxOrange', [0.92, 0.36, 0.08, 1.0], 0.62, 0.35);
  const rimMat = s.addMaterial('RaptorBronzeRim', [0.42, 0.33, 0.21, 1.0], 0.78, 0.32);
  const tireMat = s.addMaterial('RaptorTireRubber', [0.07, 0.072, 0.075, 1.0], 0.04, 0.90);
  const glassMat = s.addMaterial('RaptorGlassTint', [0.12, 0.22, 0.28, 0.58], 0.15, 0.06, [0, 0, 0], true);
  const headlightMat = s.addMaterial('RaptorHeadlightLED', [1.0, 0.94, 0.80, 1.0], 0.1, 0.1, [1.8, 1.6, 1.2]);
  const amberMat = s.addMaterial('RaptorAmberMarkerLED', [1.0, 0.52, 0.06, 1.0], 0.1, 0.12, [1.6, 0.72, 0.08]);
  const tailMat = s.addMaterial('RaptorTaillightRed', [0.92, 0.08, 0.06, 1.0], 0.1, 0.15, [1.4, 0.08, 0.06]);

  const paint = new MeshPartBuilder();
  const trim = new MeshPartBuilder();
  const steel = new MeshPartBuilder();
  const fox = new MeshPartBuilder();
  const glass = new MeshPartBuilder();
  const head = new MeshPartBuilder();
  const amber = new MeshPartBuilder();
  const tail = new MeshPartBuilder();

  // 1. High-Clearance Steel Ladder Chassis, Skidplate & Twin Axles
  steel.addChamferBox(0, 0.52, 0.04, 1.24, 0.22, 5.18, 0.03);
  steel.addChamferBox(0, 0.42, -1.84, 1.68, 0.14, 0.16, 0.02); // Front IFS subframe
  steel.addChamferBox(0, 0.44, 1.84, 1.72, 0.18, 0.18, 0.03); // Rear axle tube + diff
  steel.addChamferBox(0, 0.54, -2.52, 1.18, 0.08, 0.72, 0.02, 0.42, 0, 0); // Aluminum bash skidplate
  // Tow hooks & dual exhaust tips
  fox.addChamferBox(-0.42, 0.54, -2.86, 0.08, 0.07, 0.16, 0.01);
  fox.addChamferBox(0.42, 0.54, -2.86, 0.08, 0.07, 0.16, 0.01);
  steel.addCylinder(-0.56, 0.46, 2.78, 0.055, 0.06, 0.34, 12, 'z');
  steel.addCylinder(0.56, 0.46, 2.78, 0.055, 0.06, 0.34, 12, 'z');

  // 2. Visible Fox Off-Road Coilover Shocks inside all 4 wheel wells
  for (const zAx of [-1.84, 1.84]) {
    for (const side of [-1, 1]) {
      fox.addCylinder(side * 0.76, 0.76, zAx, 0.052, 0.052, 0.46, 10, 'y');
      steel.addCylinder(side * 0.76, 0.54, zAx, 0.032, 0.032, 0.24, 8, 'y');
    }
  }

  // 3. Sculpted Hood, Flared Widebody Fenders, Signature Grille & Front Bumper (-Z nose)
  paint.addChamferBox(0, 1.14, -2.02, 2.12, 0.44, 1.48, 0.09); // Main hood & upper fender mass
  paint.addChamferBox(0, 1.38, -1.96, 1.16, 0.09, 1.12, 0.04); // Muscular hood bulge dome
  trim.addChamferBox(0, 1.41, -1.86, 0.66, 0.06, 0.32, 0.015); // Hood extractor vent
  // Wide flared wheel arches (front & rear fenders)
  for (const side of [-1, 1]) {
    // Front flare around z=-1.84
    trim.addChamferBox(side * 1.10, 1.10, -1.84, 0.16, 0.14, 0.88, 0.03);
    trim.addChamferBox(side * 1.10, 0.90, -2.30, 0.14, 0.36, 0.16, 0.02, -0.35, 0, 0);
    trim.addChamferBox(side * 1.10, 0.90, -1.38, 0.14, 0.36, 0.16, 0.02, 0.35, 0, 0);
    // Rear flare around z=+1.84
    trim.addChamferBox(side * 1.10, 1.12, 1.84, 0.16, 0.14, 0.92, 0.03);
    trim.addChamferBox(side * 1.10, 0.92, 1.36, 0.14, 0.36, 0.16, 0.02, -0.35, 0, 0);
    trim.addChamferBox(side * 1.10, 0.92, 2.32, 0.14, 0.36, 0.16, 0.02, 0.35, 0, 0);
    // Lower side rocker steps / rock sliders
    trim.addChamferBox(side * 1.07, 0.56, -0.32, 0.22, 0.08, 1.86, 0.02);
  }
  // Aggressive front honeycomb grille, bullbar, & heavy off-road steel front bumper
  trim.addChamferBox(0, 1.06, -2.76, 1.48, 0.42, 0.12, 0.02);
  trim.addChamferBox(0, 0.72, -2.81, 2.22, 0.24, 0.28, 0.04);
  steel.addChamferBox(0, 0.94, -2.91, 1.32, 0.07, 0.08, 0.015); // Front Baja brush bar
  // Signature Raptor C-clamp LED headlights + 3 amber grille marker LEDs
  head.addChamferBox(-0.88, 1.08, -2.79, 0.24, 0.18, 0.06, 0.01);
  head.addChamferBox(0.88, 1.08, -2.79, 0.24, 0.18, 0.06, 0.01);
  amber.addChamferBox(-0.96, 1.08, -2.80, 0.05, 0.24, 0.05, 0.008);
  amber.addChamferBox(0.96, 1.08, -2.80, 0.05, 0.24, 0.05, 0.008);
  for (const ax of [-0.22, 0, 0.22]) {
    amber.addChamferBox(ax, 1.24, -2.82, 0.11, 0.045, 0.04, 0.006);
  }

  // 4. Crew-Cab Frame (Floor, Roof, Pillars, Windshield, Rear Window & Interior Seats)
  paint.addChamferBox(0, 0.70, -0.34, 1.98, 0.16, 1.92, 0.03); // Cab floor tub
  paint.addChamferBox(0, 1.84, -0.26, 1.94, 0.11, 1.72, 0.05); // Cab roof
  // A-pillars & raked front windshield
  paint.addChamferBox(-0.94, 1.50, -1.16, 0.11, 0.56, 0.14, 0.015, 0.44, 0, 0);
  paint.addChamferBox(0.94, 1.50, -1.16, 0.11, 0.56, 0.14, 0.015, 0.44, 0, 0);
  glass.addChamferBox(0, 1.52, -1.16, 1.76, 0.54, 0.04, 0.008, 0.44, 0, 0);
  // C-pillars & tinted rear cab glass
  paint.addChamferBox(-0.96, 1.50, 0.56, 0.14, 0.56, 0.18, 0.02);
  paint.addChamferBox(0.96, 1.50, 0.56, 0.14, 0.56, 0.18, 0.02);
  glass.addChamferBox(0, 1.50, 0.58, 1.66, 0.48, 0.04, 0.008);
  // Dashboard + 4 tactical interior seats (so glass cab looks richly furnished!)
  trim.addChamferBox(0, 1.12, -1.12, 1.78, 0.34, 0.42, 0.04);
  for (const sx of [-0.48, 0.48]) {
    for (const sz of [-0.58, 0.22]) {
      trim.addChamferBox(sx, 0.86, sz, 0.48, 0.14, 0.48, 0.03);
      trim.addChamferBox(sx, 1.18, sz + 0.18, 0.46, 0.56, 0.14, 0.03, -0.14, 0, 0);
    }
  }
  // Wing mirrors + Roof tactical rack & LED light bar
  trim.addChamferBox(-1.14, 1.28, -1.12, 0.18, 0.14, 0.12, 0.02);
  trim.addChamferBox(1.14, 1.28, -1.12, 0.18, 0.14, 0.12, 0.02);
  trim.addChamferBox(0, 1.94, -0.78, 1.48, 0.08, 0.12, 0.02);
  head.addChamferBox(0, 1.94, -0.84, 1.38, 0.06, 0.04, 0.01);

  // 5. Rear Pickup Cargo Bed, Bedliner, Tactical Rollbar & Tailgate (+Z rear)
  paint.addChamferBox(-0.98, 1.08, 1.72, 0.22, 0.64, 2.16, 0.04); // Left bed wall
  paint.addChamferBox(0.98, 1.08, 1.72, 0.22, 0.64, 2.16, 0.04);  // Right bed wall
  trim.addChamferBox(0, 0.78, 1.72, 1.76, 0.14, 2.12, 0.02);      // Bed floor mat
  paint.addChamferBox(0, 1.08, 2.74, 2.08, 0.64, 0.14, 0.03);     // Tailgate
  trim.addChamferBox(0, 1.12, 2.82, 0.92, 0.18, 0.04, 0.01);      // Rear Raptor applique badge plate
  trim.addChamferBox(0, 0.68, 2.80, 2.20, 0.22, 0.24, 0.03);      // Rear steel bumper
  // Sport chase rollbar over cargo bed
  trim.addChamferBox(-0.84, 1.62, 0.88, 0.09, 0.56, 0.09, 0.02);
  trim.addChamferBox(0.84, 1.62, 0.88, 0.09, 0.56, 0.09, 0.02);
  trim.addChamferBox(0, 1.88, 0.88, 1.76, 0.09, 0.12, 0.02);
  trim.addChamferBox(-0.84, 1.48, 1.32, 0.08, 0.10, 0.98, 0.02, -0.45, 0, 0);
  trim.addChamferBox(0.84, 1.48, 1.32, 0.08, 0.10, 0.98, 0.02, -0.45, 0, 0);
  // Red LED Tail Lights
  tail.addChamferBox(-0.98, 1.10, 2.80, 0.16, 0.34, 0.08, 0.01);
  tail.addChamferBox(0.98, 1.10, 2.80, 0.16, 0.34, 0.08, 0.01);

  // Assemble doors cleanly on hinge pivots
  const doorFL = createRaptorDoorNode(s, 'Door_FL', -1.03, 1.06, -1.24, -1, 0.90, paintMat, trimMat, glassMat);
  const doorFR = createRaptorDoorNode(s, 'Door_FR', 1.03, 1.06, -1.24, 1, 0.90, paintMat, trimMat, glassMat);
  const doorRL = createRaptorDoorNode(s, 'Door_RL', -1.03, 1.06, -0.32, -1, 0.82, paintMat, trimMat, glassMat);
  const doorRR = createRaptorDoorNode(s, 'Door_RR', 1.03, 1.06, -0.32, 1, 0.82, paintMat, trimMat, glassMat);

  const chassisNode = s.addNode(
    'Raptor_Chassis',
    [
      { part: paint, material: paintMat },
      { part: trim, material: trimMat },
      { part: steel, material: steelMat },
      { part: fox, material: foxMat },
      { part: glass, material: glassMat },
      { part: head, material: headlightMat },
      { part: amber, material: amberMat },
      { part: tail, material: tailMat },
    ],
    { isRoot: false, children: [doorFL, doorFR, doorRL, doorRR] }
  );

  // Assemble articulated steering knuckles & 4 rotating 35" wheels matching FORD_RAPTOR_PHYSICS_CONFIG
  const wheelFL = createRaptorWheelNode(s, 'Wheel_FL', -1, tireMat, rimMat, steelMat, foxMat);
  const wheelFR = createRaptorWheelNode(s, 'Wheel_FR', 1, tireMat, rimMat, steelMat, foxMat);
  const wheelRL = createRaptorWheelNode(s, 'Wheel_RL', -1, tireMat, rimMat, steelMat, foxMat);
  const wheelRR = createRaptorWheelNode(s, 'Wheel_RR', 1, tireMat, rimMat, steelMat, foxMat);

  // Override Wheel_RL/RR local translations (on rear axle) and wrap Front Wheels inside Steer knuckles
  s.nodes[wheelRL].translation = [-1.01, 0.44, 1.84];
  s.nodes[wheelRR].translation = [1.01, 0.44, 1.84];

  const steerFL = s.addNode('Steer_FL', [], {
    isRoot: false,
    translation: [-1.01, 0.44, -1.84],
    children: [wheelFL],
  });
  const steerFR = s.addNode('Steer_FR', [], {
    isRoot: false,
    translation: [1.01, 0.44, -1.84],
    children: [wheelFR],
  });

  s.addNode('Raptor_Root', [], {
    children: [chassisNode, steerFL, steerFR, wheelRL, wheelRR],
  });
  s.writeGlb(path.join(MODELS_DIR, 'ford_raptor.glb'));
}

function createMilitaryTruckWheelNode(s, nodeName, sideSign, matTire, matOlive, matSteel) {
  const tire = new MeshPartBuilder();
  const rim = new MeshPartBuilder();
  const steel = new MeshPartBuilder();

  // Heavy-duty 6x6 Mud-Terrain Military Tire (radius = 0.54m, width = 0.36m)
  tire.addCylinder(0, 0, 0, 0.535, 0.535, 0.36, 24, 'x');
  tire.addCylinder(0, 0, 0, 0.546, 0.546, 0.28, 22, 'x');
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const ly = Math.sin(a) * 0.532;
    const lz = Math.cos(a) * 0.532;
    tire.addChamferBox(sideSign * 0.11, ly, lz, 0.09, 0.055, 0.055, 0.008, -a, 0, 0);
    tire.addChamferBox(-sideSign * 0.11, ly, lz, 0.09, 0.055, 0.055, 0.008, -a, 0, 0);
  }
  // Olive-drab heavy stamped 8-lug wheel dish & central planetary reduction hub
  rim.addCylinder(sideSign * 0.04, 0, 0, 0.305, 0.305, 0.32, 18, 'x');
  steel.addCylinder(sideSign * 0.16, 0, 0, 0.115, 0.115, 0.10, 12, 'x');
  for (let sp = 0; sp < 8; sp++) {
    const ang = (sp / 8) * Math.PI * 2;
    steel.addCylinder(
      sideSign * 0.175,
      Math.sin(ang) * 0.19,
      Math.cos(ang) * 0.19,
      0.018,
      0.018,
      0.04,
      8,
      'x'
    );
  }
  // Inner heavy drum brake housing
  steel.addCylinder(-sideSign * 0.05, 0, 0, 0.24, 0.24, 0.09, 16, 'x');

  return s.addNode(
    nodeName,
    [
      { part: tire, material: matTire },
      { part: rim, material: matOlive },
      { part: steel, material: matSteel },
    ],
    { isRoot: false }
  );
}

function createMilitaryTruckDoorNode(
  s,
  nodeName,
  glassName,
  hingeX,
  hingeY,
  hingeZ,
  sideSign,
  lengthZ,
  matOlive,
  matDarkSteel,
  matInsignia,
  matGlass
) {
  const paint = new MeshPartBuilder();
  const trim = new MeshPartBuilder();
  const badge = new MeshPartBuilder();
  const glass = new MeshPartBuilder();

  const cz = lengthZ * 0.5;
  const px = sideSign * -0.025;
  paint.addChamferBox(px, -0.08, cz, 0.095, 0.78, lengthZ - 0.04, 0.018);
  trim.addChamferBox(px + sideSign * 0.045, 0.08, lengthZ - 0.14, 0.04, 0.05, 0.15, 0.008); // Handle
  trim.addChamferBox(px + sideSign * 0.04, -0.34, cz, 0.04, 0.12, lengthZ - 0.08, 0.01); // Rib guard
  // Myanmar Army stencil star emblem plate on armored cab door
  badge.addChamferBox(px + sideSign * 0.052, 0.02, cz - 0.04, 0.014, 0.18, 0.18, 0.005);

  // Upper armored window frame + side mirror arm attached cleanly to door A-frame
  paint.addChamferBox(px, 0.48, 0.04, 0.075, 0.54, 0.065, 0.01);
  paint.addChamferBox(px, 0.48, lengthZ - 0.04, 0.075, 0.54, 0.07, 0.01);
  paint.addChamferBox(px, 0.74, cz, 0.075, 0.065, lengthZ - 0.04, 0.01);
  trim.addChamferBox(px + sideSign * 0.16, 0.44, 0.06, 0.24, 0.032, 0.032, 0.005); // Mirror arm
  trim.addChamferBox(px + sideSign * 0.27, 0.42, 0.05, 0.05, 0.28, 0.14, 0.012);  // Side mirror housing

  glass.addChamferBox(px, 0.48, cz, 0.026, 0.48, lengthZ - 0.14, 0.004);

  const glassNode = s.addNode(glassName, [{ part: glass, material: matGlass }], { isRoot: false });

  return s.addNode(
    nodeName,
    [
      { part: paint, material: matOlive },
      { part: trim, material: matDarkSteel },
      { part: badge, material: matInsignia },
    ],
    { isRoot: false, translation: [hingeX, hingeY, hingeZ], children: [glassNode] }
  );
}

/**
 * Generates an articulated Myanmar Army 6x6 Military Cargo & Troop Transport Truck (.glb).
 * Canonical orientation: -Z forward bumper, +X right side, +Y up.
 * 3 Axles: Front Steer (-2.18m), Mid Tandem (+0.96m), Rear Tandem (+2.18m); track 2.28m (x=±1.14m); radius 0.54m.
 */
function buildMilitaryTruckVehicle() {
  const s = new GlbSceneBuilder();
  const oliveMat = s.addMaterial('TruckOliveMilitary', [0.21, 0.27, 0.16, 1.0], 0.26, 0.66);
  const oliveDarkMat = s.addMaterial('TruckOliveDarkTrim', [0.14, 0.18, 0.11, 1.0], 0.34, 0.68);
  const canvasMat = s.addMaterial('TruckCanvasKhaki', [0.35, 0.33, 0.22, 1.0], 0.04, 0.90);
  const woodBenchMat = s.addMaterial('TruckBenchTimber', [0.32, 0.23, 0.14, 1.0], 0.08, 0.84);
  const steelMat = s.addMaterial('TruckChassisSteel', [0.10, 0.11, 0.12, 1.0], 0.82, 0.46);
  const tireMat = s.addMaterial('TruckMudTireRubber', [0.07, 0.072, 0.075, 1.0], 0.04, 0.92);
  const glassMat = s.addMaterial('TruckArmoredGlass', [0.14, 0.24, 0.29, 0.56], 0.16, 0.08, [0, 0, 0], true);
  const seatMat = s.addMaterial('TruckSeatVinyl', [0.18, 0.17, 0.15, 1.0], 0.08, 0.80);
  const insigniaMat = s.addMaterial('TruckArmyInsigniaGold', [0.76, 0.64, 0.24, 1.0], 0.35, 0.45);
  const headlightMat = s.addMaterial('TruckHeadlightLED', [1.0, 0.93, 0.78, 1.0], 0.1, 0.1, [1.5, 1.38, 1.0]);
  const taillightMat = s.addMaterial('TruckTaillightRed', [0.92, 0.08, 0.06, 1.0], 0.1, 0.14, [1.1, 0.06, 0.04]);

  const paint = new MeshPartBuilder();
  const darkPaint = new MeshPartBuilder();
  const steel = new MeshPartBuilder();
  const seat = new MeshPartBuilder();
  const wood = new MeshPartBuilder();
  const insignia = new MeshPartBuilder();
  const windshieldGlass = new MeshPartBuilder();
  const rearGlass = new MeshPartBuilder();
  const headlights = new MeshPartBuilder();
  const taillights = new MeshPartBuilder();

  // 1. Heavy 6x6 Steel Ladder Frame, Axles, Leaf Springs, Fuel Tanks & Mudflaps
  steel.addChamferBox(-0.46, 0.82, -0.02, 0.16, 0.22, 6.24, 0.02); // Left rail
  steel.addChamferBox(0.46, 0.82, -0.02, 0.16, 0.22, 6.24, 0.02);  // Right rail
  for (const cz of [-2.8, -1.6, -0.4, 0.9, 2.2, 3.05]) {
    steel.addChamferBox(0, 0.82, cz, 0.96, 0.16, 0.14, 0.015);     // Crossmembers
  }
  for (const axZ of [-2.18, 0.96, 2.18]) {
    steel.addCylinder(0, 0.54, axZ, 0.085, 0.085, 2.12, 12, 'x');  // Solid axle housing
    steel.addEllipsoid(0, 0.54, axZ, 0.20, 0.20, 0.20, 10, 10);    // Differential pumpkin
  }
  // Dual side diesel fuel tanks & battery box beneath bed rails
  steel.addChamferBox(-0.88, 0.74, -0.62, 0.36, 0.38, 0.96, 0.04);
  steel.addChamferBox(0.88, 0.74, -0.62, 0.36, 0.38, 0.96, 0.04);
  // Vertical diesel exhaust stack behind cab right side
  steel.addCylinder(1.08, 1.85, -1.04, 0.058, 0.058, 1.92, 12, 'y');
  steel.addCylinder(1.08, 2.82, -1.02, 0.058, 0.048, 0.18, 10, 'x');
  // Heavy front steel winch bumper, brush guard bullbar & tow hooks
  steel.addChamferBox(0, 0.74, -3.26, 2.38, 0.30, 0.26, 0.03);
  steel.addChamferBox(0, 1.18, -3.28, 1.56, 0.42, 0.08, 0.015);
  steel.addChamferBox(-0.56, 0.74, -3.40, 0.08, 0.08, 0.14, 0.01);
  steel.addChamferBox(0.56, 0.74, -3.40, 0.08, 0.08, 0.14, 0.01);
  // Rear mudflaps behind tandem rear wheels + rear bumper underride bar
  steel.addChamferBox(-1.14, 0.62, 2.86, 0.42, 0.46, 0.04, 0.008);
  steel.addChamferBox(1.14, 0.62, 2.86, 0.42, 0.46, 0.04, 0.008);
  steel.addChamferBox(0, 0.68, 3.16, 2.34, 0.22, 0.18, 0.02);

  // 2. Sculpted Forward Engine Hood, Louvered Grille, Flared Fenders & Dual Headlights
  paint.addChamferBox(0, 1.38, -2.68, 1.76, 0.56, 1.04, 0.09);     // Armored engine hood
  darkPaint.addChamferBox(0, 1.32, -3.20, 1.48, 0.44, 0.08, 0.02); // Radiator grille slats
  for (const side of [-1, 1]) {
    paint.addChamferBox(side * 1.10, 1.24, -2.38, 0.34, 0.18, 1.42, 0.04); // Front fenders
    paint.addChamferBox(side * 1.12, 1.02, -3.02, 0.32, 0.24, 0.22, 0.03); // Headlight pods
    steel.addChamferBox(side * 1.04, 0.68, -1.68, 0.22, 0.06, 0.64, 0.01); // Cab boarding stirrup step
  }
  // Dual Headlights & Roof Blackout Marker Lights
  headlights.addCylinder(-0.98, 1.02, -3.14, 0.11, 0.11, 0.06, 14, 'z');
  headlights.addCylinder(0.98, 1.02, -3.14, 0.11, 0.11, 0.06, 14, 'z');
  // Red Taillights / Brake Lights mounted in rear bumper frame
  taillights.addChamferBox(-0.98, 0.72, 3.22, 0.22, 0.12, 0.05, 0.01);
  taillights.addChamferBox(0.98, 0.72, 3.22, 0.22, 0.12, 0.05, 0.01);

  // 3. Detailed Military Crew Cab (Floor, Pillars, Roof, Interior Seats & Dashboard)
  paint.addChamferBox(0, 1.02, -1.78, 2.26, 0.16, 1.32, 0.03);     // Cab floor pan
  paint.addChamferBox(0, 2.46, -1.72, 2.24, 0.12, 1.34, 0.05);     // Cab armored roof + overhang
  paint.addChamferBox(0, 2.48, -2.42, 2.18, 0.06, 0.22, 0.02, 0.24, 0, 0); // Sun visor brow
  darkPaint.addChamferBox(0.28, 2.54, -1.64, 0.56, 0.08, 0.56, 0.02);      // Roof observation hatch
  // Back wall + A/B pillars framing windshield & rear cab window
  paint.addChamferBox(0, 1.56, -1.16, 2.24, 0.96, 0.12, 0.02);
  paint.addChamferBox(-1.02, 2.08, -1.16, 0.22, 0.68, 0.12, 0.02);
  paint.addChamferBox(1.02, 2.08, -1.16, 0.22, 0.68, 0.12, 0.02);
  paint.addChamferBox(-1.08, 2.06, -2.14, 0.12, 0.74, 0.14, 0.02, 0.22, 0, 0); // Left A-pillar
  paint.addChamferBox(1.08, 2.06, -2.14, 0.12, 0.74, 0.14, 0.02, 0.22, 0, 0);  // Right A-pillar
  paint.addChamferBox(0, 2.06, -2.16, 0.08, 0.72, 0.12, 0.01, 0.22, 0, 0);     // Split-windshield center mullion

  // Interior Cab Furniture: Dashboard, Steering Column & 2 Olive Vinyl Cab Seats
  seat.addChamferBox(0, 1.52, -2.14, 1.98, 0.36, 0.34, 0.03);
  steel.addCylinder(-0.56, 1.66, -2.12, 0.20, 0.20, 0.04, 14, 'z'); // Steering wheel
  for (const sx of [-0.56, 0.56]) {
    seat.addChamferBox(sx, 1.24, -1.78, 0.54, 0.16, 0.52, 0.03);
    seat.addChamferBox(sx, 1.64, -1.52, 0.52, 0.64, 0.14, 0.03, -0.1, 0, 0);
  }
  // Separately targetable Glass meshes for Glass Damage & Shattering
  windshieldGlass.addChamferBox(0, 2.08, -2.14, 1.98, 0.64, 0.04, 0.008, 0.22, 0, 0);
  rearGlass.addChamferBox(0, 2.12, -1.16, 1.58, 0.44, 0.04, 0.008);

  // 4. Rear Troop Transport Cargo Bed (Steel Walls, Ribbed Floor, Headboard & Wooden Troop Benches)
  paint.addChamferBox(0, 0.98, 1.06, 2.46, 0.14, 4.18, 0.03);       // Heavy steel cargo floor
  paint.addChamferBox(0, 1.56, -0.98, 2.44, 1.04, 0.12, 0.03);      // Forward cargo bulkhead
  paint.addChamferBox(-1.18, 1.46, 1.06, 0.12, 0.92, 4.16, 0.03);   // Left cargo bed wall
  paint.addChamferBox(1.18, 1.46, 1.06, 0.12, 0.92, 4.16, 0.03);    // Right cargo bed wall
  // Vertical exterior stiffener ribs + side tie-down cleats
  for (let rz = -0.7; rz <= 2.85; rz += 0.7) {
    darkPaint.addChamferBox(-1.26, 1.46, rz, 0.06, 0.88, 0.12, 0.01);
    darkPaint.addChamferBox(1.26, 1.46, rz, 0.06, 0.88, 0.12, 0.01);
  }
  // Dual longitudinal wooden/olive troop benches inside rear bed (seat capacity = 6 troops)
  for (const bx of [-0.88, 0.88]) {
    wood.addChamferBox(bx, 1.32, 1.04, 0.42, 0.08, 3.68, 0.02);
    wood.addChamferBox(bx + (bx < 0 ? -0.18 : 0.18), 1.66, 1.04, 0.06, 0.24, 3.68, 0.015);
    steel.addChamferBox(bx, 1.14, -0.32, 0.34, 0.28, 0.06, 0.01);
    steel.addChamferBox(bx, 1.14, 1.04, 0.34, 0.28, 0.06, 0.01);
    steel.addChamferBox(bx, 1.14, 2.42, 0.34, 0.28, 0.06, 0.01);
  }
  insignia.addChamferBox(0, 1.88, -1.04, 0.42, 0.16, 0.03, 0.008);  // Front bed tactical marking

  // 5. Optional Canvas Canopy + Steel Support Bows (separately named `Truck_Canopy` node)
  const canopyCanvas = new MeshPartBuilder();
  const canopyHoops = new MeshPartBuilder();
  for (const bz of [-0.90, 0.10, 1.10, 2.10, 3.06]) {
    canopyHoops.addChamferBox(-1.17, 2.38, bz, 0.06, 0.96, 0.06, 0.01);
    canopyHoops.addChamferBox(1.17, 2.38, bz, 0.06, 0.96, 0.06, 0.01);
    canopyHoops.addChamferBox(0, 2.86, bz, 2.34, 0.06, 0.06, 0.01);
  }
  canopyCanvas.addChamferBox(0, 2.86, 1.08, 2.40, 0.12, 4.10, 0.06);    // Canvas roof crown
  canopyCanvas.addChamferBox(-1.19, 2.34, 1.08, 0.07, 0.94, 4.08, 0.04); // Canvas left curtain
  canopyCanvas.addChamferBox(1.19, 2.34, 1.08, 0.07, 0.94, 4.08, 0.04);  // Canvas right curtain
  canopyCanvas.addChamferBox(0, 2.36, -0.94, 2.34, 0.92, 0.07, 0.04);    // Canvas front bulkhead flap
  canopyCanvas.addChamferBox(0, 2.74, 3.12, 2.32, 0.22, 0.08, 0.02);     // Rolled-up rear entrance flap

  const canopyNode = s.addNode(
    'Truck_Canopy',
    [
      { part: canopyCanvas, material: canvasMat },
      { part: canopyHoops, material: oliveDarkMat },
    ],
    { isRoot: false }
  );

  // 6. Hinged Rear Tailgate (pivots at y=0.98, z=+3.16 downward when opening)
  const tailgatePaint = new MeshPartBuilder();
  const tailgateTrim = new MeshPartBuilder();
  const tailgateBadge = new MeshPartBuilder();
  tailgatePaint.addChamferBox(0, 0.44, 0, 2.36, 0.88, 0.10, 0.025);
  tailgateTrim.addChamferBox(-0.68, 0.44, 0.06, 0.08, 0.78, 0.04, 0.008);
  tailgateTrim.addChamferBox(0.68, 0.44, 0.06, 0.08, 0.78, 0.04, 0.008);
  tailgateBadge.addChamferBox(0, 0.50, 0.06, 0.48, 0.20, 0.02, 0.006);
  const tailgateNode = s.addNode(
    'Tailgate',
    [
      { part: tailgatePaint, material: oliveMat },
      { part: tailgateTrim, material: steelMat },
      { part: tailgateBadge, material: insigniaMat },
    ],
    { isRoot: false, translation: [0, 0.98, 3.16] }
  );

  // 7. Articulated Cab Doors (with Mirrors & Door Glass)
  const doorFL = createMilitaryTruckDoorNode(
    s,
    'Door_FL',
    'Glass_Door_FL',
    -1.13,
    1.56,
    -2.20,
    -1,
    1.00,
    oliveMat,
    steelMat,
    insigniaMat,
    glassMat
  );
  const doorFR = createMilitaryTruckDoorNode(
    s,
    'Door_FR',
    'Glass_Door_FR',
    1.13,
    1.56,
    -2.20,
    1,
    1.00,
    oliveMat,
    steelMat,
    insigniaMat,
    glassMat
  );

  const windshieldNode = s.addNode('Glass_Windshield', [{ part: windshieldGlass, material: glassMat }], {
    isRoot: false,
  });
  const rearGlassNode = s.addNode('Glass_RearCab', [{ part: rearGlass, material: glassMat }], {
    isRoot: false,
  });
  const headlightNode = s.addNode('Truck_Headlights', [{ part: headlights, material: headlightMat }], {
    isRoot: false,
  });
  const taillightNode = s.addNode('Truck_Taillights', [{ part: taillights, material: taillightMat }], {
    isRoot: false,
  });

  const chassisNode = s.addNode(
    'Truck_Chassis',
    [
      { part: paint, material: oliveMat },
      { part: darkPaint, material: oliveDarkMat },
      { part: steel, material: steelMat },
      { part: seat, material: seatMat },
      { part: wood, material: woodBenchMat },
      { part: insignia, material: insigniaMat },
    ],
    {
      isRoot: false,
      children: [
        doorFL,
        doorFR,
        tailgateNode,
        canopyNode,
        windshieldNode,
        rearGlassNode,
        headlightNode,
        taillightNode,
      ],
    }
  );

  // 8. Articulated 6x6 Wheels & Front Steering Knuckles
  const wheelFL = createMilitaryTruckWheelNode(s, 'Wheel_FL', -1, tireMat, oliveMat, steelMat);
  const wheelFR = createMilitaryTruckWheelNode(s, 'Wheel_FR', 1, tireMat, oliveMat, steelMat);
  const wheelML = createMilitaryTruckWheelNode(s, 'Wheel_ML', -1, tireMat, oliveMat, steelMat);
  const wheelMR = createMilitaryTruckWheelNode(s, 'Wheel_MR', 1, tireMat, oliveMat, steelMat);
  const wheelRL = createMilitaryTruckWheelNode(s, 'Wheel_RL', -1, tireMat, oliveMat, steelMat);
  const wheelRR = createMilitaryTruckWheelNode(s, 'Wheel_RR', 1, tireMat, oliveMat, steelMat);

  s.nodes[wheelML].translation = [-1.14, 0.54, 0.96];
  s.nodes[wheelMR].translation = [1.14, 0.54, 0.96];
  s.nodes[wheelRL].translation = [-1.14, 0.54, 2.18];
  s.nodes[wheelRR].translation = [1.14, 0.54, 2.18];

  const steerFL = s.addNode('Steer_FL', [], {
    isRoot: false,
    translation: [-1.14, 0.54, -2.18],
    children: [wheelFL],
  });
  const steerFR = s.addNode('Steer_FR', [], {
    isRoot: false,
    translation: [1.14, 0.54, -2.18],
    children: [wheelFR],
  });

  s.addNode('Truck_Root', [], {
    children: [chassisNode, steerFL, steerFR, wheelML, wheelMR, wheelRL, wheelRR],
  });
  s.writeGlb(path.join(MODELS_DIR, 'military_truck.glb'));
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

  // 6. 6x6 Olive Military Troop Transport Truck is built by buildMilitaryTruckVehicle() above.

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

    // Irregular layered foliage bough ellipsoids + angled crossed leaf sprays breaking up round crown contours
    cDeep.addEllipsoid(0, 5.35, 0, 2.95, 1.18, 2.85, 9, 12);
    cDeep.addEllipsoid(-1.85, 4.92, 1.0, 1.95, 1.02, 1.85, 8, 11);
    cDeep.addEllipsoid(1.88, 5.08, -0.92, 1.98, 1.04, 1.88, 8, 11);
    cDeep.addEllipsoid(0.35, 5.05, 1.82, 1.72, 0.92, 1.65, 8, 10);

    cMid.addEllipsoid(-1.02, 5.95, -1.42, 2.15, 1.15, 2.02, 9, 12);
    cMid.addEllipsoid(1.12, 5.88, 1.38, 2.08, 1.14, 1.96, 9, 12);
    cMid.addEllipsoid(-1.68, 5.72, -0.18, 1.78, 1.04, 1.74, 8, 11);
    cMid.addEllipsoid(1.62, 5.82, 0.25, 1.74, 1.02, 1.7, 8, 11);

    cSun.addEllipsoid(0.15, 6.95, 0.1, 2.32, 1.22, 2.22, 9, 12);
    cSun.addEllipsoid(-1.0, 6.58, 0.78, 1.68, 0.96, 1.6, 8, 11);
    cSun.addEllipsoid(1.15, 6.64, -0.68, 1.72, 0.98, 1.64, 8, 11);
    cSun.addEllipsoid(-0.22, 6.62, -1.15, 1.55, 0.9, 1.48, 8, 10);

    for (let lf = 0; lf < 14; lf++) {
      const a = (lf / 14) * Math.PI * 2;
      const r = 2.4 + (lf % 3) * 0.45;
      const ly = 5.4 + (lf % 4) * 0.45;
      const target = lf % 3 === 0 ? cSun : cMid;
      target.addChamferBox(Math.cos(a) * r, ly, Math.sin(a) * r, 1.35, 0.14, 0.95, 0.04, -0.25, a, 0.18);
    }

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

  // 8. Architectural Traditional Rural Myanmar Teak-Stilt Village House (7.4m wide x 6.4m deep x 5.6m tall)
  {
    const s = new GlbSceneBuilder();
    const darkTeak = s.addMaterial('VillageTeakTimber', [0.28, 0.18, 0.11, 1.0], 0.04, 0.82);
    const warmWood = s.addMaterial('VillageDeckWood', [0.42, 0.3, 0.18, 1.0], 0.03, 0.86);
    const bambooMat = s.addMaterial('WovenBambooWall', [0.62, 0.51, 0.34, 1.0], 0.02, 0.88);
    const roofMat = s.addMaterial('ThatchZincRoof', [0.34, 0.32, 0.28, 1.0], 0.36, 0.62);
    const stoneBase = s.addMaterial('StiltStoneBase', [0.38, 0.37, 0.34, 1.0], 0.04, 0.92);
    const darkInterior = s.addMaterial('StiltWindowGlass', [0.07, 0.08, 0.09, 1.0], 0.18, 0.24);
    const lanternMat = s.addMaterial('StiltLanternGlow', [1.0, 0.78, 0.38, 1.0], 0.05, 0.25);

    const frame = new MeshPartBuilder();
    const deck = new MeshPartBuilder();
    const walls = new MeshPartBuilder();
    const roof = new MeshPartBuilder();
    const stone = new MeshPartBuilder();
    const interior = new MeshPartBuilder();
    const lantern = new MeshPartBuilder();

    const addBeam = (builder, p0, p1, thickness) => {
      const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
      const len = Math.hypot(dx, dy, dz);
      if (len < 0.01) return;
      const rotZ = Math.atan2(dy, Math.hypot(dx, dz));
      const rotY = -Math.atan2(dz, dx);
      builder.addChamferBox(
        (p0[0] + p1[0]) * 0.5,
        (p0[1] + p1[1]) * 0.5,
        (p0[2] + p1[2]) * 0.5,
        len,
        thickness,
        thickness,
        0,
        0,
        rotY,
        rotZ
      );
    };

    // 1. 9 Sturdy Teak Stilts on River-Stone Footing Piers + Veranda Support Stilts
    for (const sx of [-3.1, 0, 3.1]) {
      for (const sz of [-2.4, 0, 2.4]) {
        stone.addChamferBox(sx, 0.12, sz, 0.44, 0.26, 0.44, 0.03);
        frame.addCylinder(sx, 0.82, sz, 0.14, 0.125, 1.42, 10, 'y');
      }
    }
    for (const vx of [-2.85, -1.05, 1.05, 2.85]) {
      stone.addChamferBox(vx, 0.12, 3.65, 0.36, 0.24, 0.36, 0.025);
      frame.addCylinder(vx, 0.8, 3.65, 0.11, 0.1, 1.38, 8, 'y');
    }

    // Horizontal Floor Girder Beams + Structural Diagonal Timber Cross-Bracing under House
    for (const sz of [-2.4, 0, 2.4]) {
      frame.addChamferBox(0, 1.36, sz, 6.7, 0.18, 0.2, 0.02);
    }
    for (const sx of [-3.1, 0, 3.1]) {
      frame.addChamferBox(sx, 1.36, 0.55, 0.2, 0.18, 6.6, 0.02);
    }
    // Diagonal X-bracing between outer stilts (authentic Myanmar monsoon wind bracing)
    for (const sx of [-3.1, 3.1]) {
      addBeam(frame, [sx, 0.28, -2.4], [sx, 1.32, 0.0], 0.1);
      addBeam(frame, [sx, 1.32, -2.4], [sx, 0.28, 0.0], 0.1);
      addBeam(frame, [sx, 0.28, 0.0], [sx, 1.32, 2.4], 0.1);
      addBeam(frame, [sx, 1.32, 0.0], [sx, 0.28, 2.4], 0.1);
    }
    addBeam(frame, [-3.1, 0.28, -2.4], [0.0, 1.32, -2.4], 0.1);
    addBeam(frame, [3.1, 0.28, -2.4], [0.0, 1.32, -2.4], 0.1);

    // 2. Elevated Plank Living Deck + Full-Width Front Veranda Porch + Handrailed Stairs
    deck.addChamferBox(0, 1.52, 0.0, 6.9, 0.14, 5.4, 0.02);
    deck.addChamferBox(0, 1.52, 3.22, 6.3, 0.12, 1.35, 0.02);
    // Veranda wooden corner posts supporting porch roof eaves + open balustrade railings
    for (const px of [-2.85, -1.05, 1.05, 2.85]) {
      frame.addChamferBox(px, 2.78, 3.72, 0.14, 2.46, 0.14, 0.015);
    }
    frame.addChamferBox(0, 3.92, 3.72, 6.1, 0.16, 0.16, 0.015); // Front porch header beam
    // Left & Right front veranda railings (leaving center 2.0m stair entry open)
    for (const sideSign of [-1, 1]) {
      const rx = sideSign * 1.95;
      frame.addChamferBox(rx, 2.38, 3.72, 1.85, 0.08, 0.11, 0.01);
      frame.addChamferBox(rx, 1.94, 3.72, 1.85, 0.06, 0.07, 0.008);
      for (let b = 0; b < 4; b++) {
        frame.addChamferBox(sideSign * (1.28 + b * 0.44), 1.96, 3.72, 0.06, 0.78, 0.06, 0.006);
      }
      // Side porch railings
      frame.addChamferBox(sideSign * 2.85, 2.38, 3.12, 0.11, 0.08, 1.2, 0.01);
      frame.addChamferBox(sideSign * 2.85, 1.94, 3.12, 0.07, 0.06, 1.2, 0.008);
    }
    // Front wooden stairs with twin angled stringers & handrails
    for (let st = 0; st < 5; st++) {
      deck.addChamferBox(0, 0.24 + st * 0.26, 4.78 - st * 0.26, 1.72, 0.08, 0.28, 0.01);
    }
    for (const sx of [-0.92, 0.92]) {
      addBeam(frame, [sx, 0.16, 4.92], [sx, 1.48, 3.72], 0.12);
      addBeam(frame, [sx, 0.95, 4.92], [sx, 2.36, 3.72], 0.075);
      frame.addChamferBox(sx, 0.56, 4.92, 0.1, 0.88, 0.1, 0.01);
    }

    // 3. Framed Woven-Bamboo Cabin Walls with Timber Corner Studs, Trim Rails, Doorway & Louvered Windows
    walls.addChamferBox(0, 2.86, -2.52, 6.42, 2.52, 0.16, 0.02);   // Back wall
    walls.addChamferBox(-3.2, 2.86, 0, 0.16, 2.52, 5.06, 0.02);    // West wall
    walls.addChamferBox(3.2, 2.86, 0, 0.16, 2.52, 5.06, 0.02);     // East wall
    walls.addChamferBox(-2.06, 2.86, 2.52, 2.32, 2.52, 0.16, 0.02); // Front wall L
    walls.addChamferBox(2.06, 2.86, 2.52, 2.32, 2.52, 0.16, 0.02);  // Front wall R
    walls.addChamferBox(0, 3.84, 2.52, 1.85, 0.56, 0.16, 0.02);     // Front transom panel above doorway

    // Architectural Dark Teak Corner Columns, Wall Sill/Belt/Eaves Trim & Gable End Infill
    for (const cx of [-3.22, 3.22]) {
      for (const cz of [-2.54, 0, 2.54]) {
        frame.addChamferBox(cx, 2.88, cz, 0.22, 2.66, 0.22, 0.02);
      }
      // Horizontal chair-rail & eaves plate along East/West walls
      frame.addChamferBox(cx, 2.24, 0, 0.21, 0.1, 5.2, 0.01);
      frame.addChamferBox(cx, 4.12, 0, 0.22, 0.14, 5.26, 0.015);
    }
    for (const cz of [-2.54, 2.54]) {
      frame.addChamferBox(0, 2.24, cz, 6.56, 0.1, 0.21, 0.01);
      frame.addChamferBox(0, 4.12, cz, 6.62, 0.14, 0.22, 0.015);
      // Peaked gable end triangular timber infill under roof ridge
      walls.addChamferBox(0, 4.48, cz, 4.7, 0.62, 0.14, 0.015);
      walls.addChamferBox(0, 4.92, cz, 2.6, 0.44, 0.14, 0.015);
      walls.addChamferBox(0, 5.22, cz, 1.0, 0.26, 0.14, 0.01);
      frame.addChamferBox(0, 4.74, cz, 0.14, 1.2, 0.18, 0.01); // Gable king post
    }

    // Framed Front Doorway + Recessed Dark Interior Backing + Door Header Lintel
    frame.addChamferBox(-0.88, 2.62, 2.55, 0.14, 2.1, 0.22, 0.015);
    frame.addChamferBox(0.88, 2.62, 2.55, 0.14, 2.1, 0.22, 0.015);
    frame.addChamferBox(0, 3.62, 2.56, 2.02, 0.16, 0.24, 0.015);
    interior.addChamferBox(0, 2.6, 2.46, 1.62, 1.98, 0.06, 0.005); // Deep shaded doorway interior

    // Framed Louvered Windows with Dark Glass, Mullions & Open Teak Shutters (Front L/R + West + East)
    const addFrontWindow = (wx) => {
      interior.addChamferBox(wx, 2.94, 2.55, 1.02, 0.92, 0.18, 0.005);
      frame.addChamferBox(wx, 2.44, 2.58, 1.2, 0.1, 0.22, 0.01); // Sill
      frame.addChamferBox(wx, 3.44, 2.58, 1.2, 0.1, 0.22, 0.01); // Header
      frame.addChamferBox(wx - 0.54, 2.94, 2.58, 0.09, 1.04, 0.2, 0.01);
      frame.addChamferBox(wx + 0.54, 2.94, 2.58, 0.09, 1.04, 0.2, 0.01);
      frame.addChamferBox(wx, 2.94, 2.62, 0.05, 0.92, 0.05, 0.005); // Center mullion
      // Open hinged teak shutters flanking window
      deck.addChamferBox(wx - 0.72, 2.94, 2.66, 0.36, 0.92, 0.05, 0.006, 0, 0.32, 0);
      deck.addChamferBox(wx + 0.72, 2.94, 2.66, 0.36, 0.92, 0.05, 0.006, 0, -0.32, 0);
    };
    addFrontWindow(-2.06);
    addFrontWindow(2.06);

    const addSideWindow = (sideSign, wz) => {
      const sx = sideSign * 3.22;
      interior.addChamferBox(sx, 2.94, wz, 0.18, 0.92, 1.12, 0.005);
      frame.addChamferBox(sx + sideSign * 0.04, 2.44, wz, 0.22, 0.1, 1.28, 0.01);
      frame.addChamferBox(sx + sideSign * 0.04, 3.44, wz, 0.22, 0.1, 1.28, 0.01);
      frame.addChamferBox(sx + sideSign * 0.04, 2.94, wz - 0.58, 0.2, 1.04, 0.09, 0.01);
      frame.addChamferBox(sx + sideSign * 0.04, 2.94, wz + 0.58, 0.2, 1.04, 0.09, 0.01);
      frame.addChamferBox(sx + sideSign * 0.07, 2.94, wz, 0.05, 0.92, 0.05, 0.005);
      // Rain hood overhang above side window
      roof.addChamferBox(sx + sideSign * 0.26, 3.55, wz, 0.52, 0.06, 1.38, 0.01, 0, 0, -sideSign * 0.34);
    };
    addSideWindow(-1, -1.15);
    addSideWindow(-1, 1.15);
    addSideWindow(1, -1.15);
    addSideWindow(1, 1.15);

    // 4. Overhanging Pitched Corrugated/Thatch Gable Roof + Veranda Lean-To Eaves + Ridge Cap + Exposed Rafters
    roof.addChamferBox(-2.08, 4.68, 0.38, 4.55, 0.12, 7.65, 0.02, 0, 0, 0.4);
    roof.addChamferBox(2.08, 4.68, 0.38, 4.55, 0.12, 7.65, 0.02, 0, 0, -0.4);
    // Heavy roof ridge cap beam + decorative Myanmar gable finials
    frame.addChamferBox(0, 5.56, 0.38, 0.28, 0.18, 7.78, 0.025);
    // Corrugated roof standing-seam ribs along both slopes for rich light catch
    for (let z = -3.1; z <= 3.9; z += 0.78) {
      roof.addChamferBox(-2.08, 4.74, z, 4.46, 0.05, 0.07, 0.008, 0, 0, 0.4);
      roof.addChamferBox(2.08, 4.74, z, 4.46, 0.05, 0.07, 0.008, 0, 0, -0.4);
      // Underside exposed timber rafters
      frame.addChamferBox(-2.0, 4.55, z, 4.3, 0.11, 0.09, 0.01, 0, 0, 0.4);
      frame.addChamferBox(2.0, 4.55, z, 4.3, 0.11, 0.09, 0.01, 0, 0, -0.4);
    }

    // Warm Hanging Village Veranda Oil Lantern beside Front Door
    frame.addChamferBox(0.95, 3.68, 3.32, 0.04, 0.36, 0.04, 0.005);
    frame.addChamferBox(0.95, 3.48, 3.32, 0.18, 0.04, 0.18, 0.006);
    lantern.addCylinder(0.95, 3.34, 3.32, 0.07, 0.07, 0.22, 8, 'y');

    s.addNode('MyanmarStiltHouse', [
      { part: frame, material: darkTeak },
      { part: deck, material: warmWood },
      { part: walls, material: bambooMat },
      { part: roof, material: roofMat },
      { part: stone, material: stoneBase },
      { part: interior, material: darkInterior },
      { part: lantern, material: lanternMat },
    ]);
    s.writeGlb(path.join(MODELS_DIR, 'stilt_house.glb'));
  }

  // 9. Jungle River Teak Truss & Suspension Crossing Bridge (18.8m long along X x 4.6m wide along Z)
  {
    const s = new GlbSceneBuilder();
    const darkWood = s.addMaterial('BridgeHeavyTimber', [0.27, 0.18, 0.11, 1.0], 0.04, 0.84);
    const plankWood = s.addMaterial('BridgeDeckPlank', [0.39, 0.28, 0.17, 1.0], 0.03, 0.88);
    const stoneMat = s.addMaterial('BridgeStoneAbutment', [0.36, 0.35, 0.31, 1.0], 0.04, 0.92);
    const ironMat = s.addMaterial('BridgeIronHardware', [0.16, 0.18, 0.2, 1.0], 0.82, 0.36);
    const ropeMat = s.addMaterial('BridgeHempRope', [0.58, 0.48, 0.32, 1.0], 0.02, 0.92);
    const lanternMat = s.addMaterial('BridgeLanternGlow', [1.0, 0.78, 0.38, 1.0], 0.05, 0.25);

    const frame = new MeshPartBuilder();
    const planks = new MeshPartBuilder();
    const stone = new MeshPartBuilder();
    const iron = new MeshPartBuilder();
    const rope = new MeshPartBuilder();
    const lantern = new MeshPartBuilder();

    // Helper: arbitrary-endpoint beam/cable box between two 3D points (zero-bevel for crisp low-poly web perf)
    const addStrut = (builder, p0, p1, thickness) => {
      const dx = p1[0] - p0[0];
      const dy = p1[1] - p0[1];
      const dz = p1[2] - p0[2];
      const len = Math.hypot(dx, dy, dz);
      if (len < 0.01) return;
      const mx = (p0[0] + p1[0]) * 0.5;
      const my = (p0[1] + p1[1]) * 0.5;
      const mz = (p0[2] + p1[2]) * 0.5;
      const rotZ = Math.atan2(dy, Math.hypot(dx, dz));
      const rotY = -Math.atan2(dz, dx);
      builder.addChamferBox(mx, my, mz, len, thickness, thickness, 0, 0, rotY, rotZ);
    };

    // 1. Weathered Masonry Riverbank Abutments & Wing Walls (West x=-9.3 & East x=+9.3)
    for (const endSign of [-1, 1]) {
      const ax = endSign * 9.35;
      stone.addChamferBox(ax, -0.95, 0, 2.2, 2.25, 5.1, 0.06);
      // Sloped approach ramp lip transitioning smoothly onto dirt trail
      stone.addChamferBox(ax + endSign * 1.15, -0.22, 0, 1.45, 0.58, 4.45, 0.04, 0, 0, -endSign * 0.16);
      // Flared riverbank masonry wing-wall bollards
      for (const side of [-1, 1]) {
        stone.addChamferBox(ax + endSign * 0.65, 0.38, side * 2.38, 0.72, 1.35, 0.68, 0.05);
        stone.addChamferBox(ax + endSign * 0.65, 1.09, side * 2.38, 0.82, 0.12, 0.78, 0.03);
      }
    }

    // 2. Three Heavy Longitudinal Teak Stringer Beams (spanning East-West along X)
    for (const sz of [-1.68, 0.0, 1.68]) {
      frame.addChamferBox(0, -0.08, sz, 18.4, 0.34, 0.3, 0.03);
    }

    // 3. Five Pairs of Riverbed Timber Pilings, Cross-Caps & Diagonal Under-Deck Bracing
    const pierXs = [-8.4, -4.2, 0.0, 4.2, 8.4];
    for (const px of pierXs) {
      for (const side of [-2.06, 2.06]) {
        // Deep riverbed piling reaching firmly into recessed -2.25m channel floor
        frame.addCylinder(px, -0.92, side, 0.17, 0.145, 4.25, 10, 'y');
        // Carved beveled timber post cap
        frame.addChamferBox(px, 1.24, side, 0.34, 0.1, 0.34, 0.02);
        // Steel strap collar around deck & rail joint
        iron.addChamferBox(px, 0.16, side, 0.33, 0.14, 0.33, 0.01);
        iron.addChamferBox(px, 1.04, side, 0.31, 0.1, 0.31, 0.01);
      }
      // Heavy transverse pier cap beam beneath stringers
      frame.addChamferBox(px, -0.36, 0, 0.34, 0.3, 4.65, 0.025);
      // Underwater X-cross bracing on the 3 central river piers
      if (Math.abs(px) < 5.0) {
        addStrut(frame, [px, -0.45, -1.98], [px, -1.75, 1.98], 0.16);
        addStrut(frame, [px, -0.45, 1.98], [px, -1.75, -1.98], 0.16);
      }
    }

    // 4. Individually Laid Weathered Teak Deck Planks + Twin Convoy Wheel-Track Runners
    let plankIdx = 0;
    for (let x = -8.7; x <= 8.75; x += 0.51) {
      plankIdx++;
      const jitterY = ((plankIdx * 17) % 5 - 2) * 0.004;
      const widthVar = 4.28 + ((plankIdx * 13) % 3 - 1) * 0.06;
      planks.addChamferBox(x, 0.14 + jitterY, 0, 0.44, 0.11, widthVar, 0);
    }
    // Sloped teak approach planks on West & East banks for seamless sprinting onto bridge
    for (const endSign of [-1, 1]) {
      for (let r = 0; r < 4; r++) {
        const rx = endSign * (9.1 + r * 0.48);
        const ry = 0.09 - r * 0.065;
        planks.addChamferBox(rx, ry, 0, 0.42, 0.1, 4.18, 0, 0, 0, -endSign * 0.14);
      }
    }
    // Twin hardwood longitudinal vehicle wheel-track runners + side timber curbs
    for (const rz of [-0.88, 0.88]) {
      frame.addChamferBox(0, 0.21, rz, 17.4, 0.036, 0.52, 0.008);
    }
    for (const cz of [-1.92, 1.92]) {
      frame.addChamferBox(0, 0.27, cz, 17.6, 0.16, 0.2, 0.02);
    }

    // 5. Side King-Post Timber Truss Framing, Open Handrails & Steel Gusset Plates
    for (const side of [-2.06, 2.06]) {
      // Top handrail + mid guard timber
      frame.addChamferBox(0, 1.07, side, 17.5, 0.12, 0.16, 0.02);
      frame.addChamferBox(0, 0.58, side, 17.3, 0.09, 0.12, 0.015);
      // Intermediate vertical balusters & diagonal truss braces across every bay
      for (let b = 0; b < pierXs.length - 1; b++) {
        const x0 = pierXs[b];
        const x1 = pierXs[b + 1];
        const xMid = (x0 + x1) * 0.5;
        frame.addChamferBox(xMid, 0.62, side, 0.13, 0.92, 0.13, 0.015);
        addStrut(frame, [x0 + 0.12, 0.26, side], [xMid, 1.02, side], 0.11);
        addStrut(frame, [x1 - 0.12, 0.26, side], [xMid, 1.02, side], 0.11);
        iron.addChamferBox(xMid, 1.04, side, 0.22, 0.12, 0.19, 0.008);
      }
      // Twin woven hemp side cables threaded along bridge
      rope.addCylinder(0, 0.82, side, 0.032, 0.032, 17.2, 8, 'x');
      rope.addCylinder(0, 0.39, side, 0.028, 0.028, 17.2, 8, 'x');
    }

    // 6. Iconic Central Overhead Timber Portal Arch & Suspension Cables (Middle Span x = -2.1..+2.1)
    const portalXs = [-2.1, 2.1];
    for (const px of portalXs) {
      for (const side of [-2.06, 2.06]) {
        // Tall overhead portal tower columns (clear height 3.55m above deck)
        frame.addChamferBox(px, 1.92, side, 0.24, 3.65, 0.24, 0.025);
        iron.addChamferBox(px, 3.58, side, 0.3, 0.18, 0.3, 0.01);
        iron.addChamferBox(px, 0.22, side, 0.3, 0.22, 0.3, 0.01);
      }
      // Overhead transverse timber tie beam + twin angled knee braces
      frame.addChamferBox(px, 3.62, 0, 0.24, 0.26, 4.75, 0.025);
      addStrut(frame, [px, 2.65, -2.02], [px, 3.56, -1.12], 0.14);
      addStrut(frame, [px, 2.65, 2.02], [px, 3.56, 1.12], 0.14);
      // Subtle peaked Myanmar timber gable crest beam
      addStrut(frame, [px, 3.66, -2.25], [px, 4.22, 0], 0.14);
      addStrut(frame, [px, 3.66, 2.25], [px, 4.22, 0], 0.14);
      frame.addChamferBox(px, 3.92, 0, 0.16, 0.52, 0.16, 0.015);
    }
    // Longitudinal overhead crown beams & X-bracing linking the two central portal arches
    for (const side of [-2.06, 2.06]) {
      frame.addChamferBox(0, 3.62, side, 4.55, 0.2, 0.2, 0.02);
      // Suspension tension cables sweeping from central portal towers down to outer bridgehead posts!
      addStrut(rope, [-2.1, 3.52, side], [-8.4, 1.12, side], 0.055);
      addStrut(rope, [-2.1, 3.45, side], [-4.2, 1.12, side], 0.045);
      addStrut(rope, [2.1, 3.52, side], [8.4, 1.12, side], 0.055);
      addStrut(rope, [2.1, 3.45, side], [4.2, 1.12, side], 0.045);
    }
    frame.addChamferBox(0, 4.22, 0, 4.55, 0.16, 0.16, 0.02);
    addStrut(frame, [-2.05, 3.62, -1.95], [2.05, 3.62, 1.95], 0.11);
    addStrut(frame, [-2.05, 3.62, 1.95], [2.05, 3.62, -1.95], 0.11);

    // 7. Caged Tactical Bridgehead & Central Portal Lanterns (warm landmark beacon accents)
    const lanternSpots = [
      [-8.4, 1.44, -2.06],
      [-8.4, 1.44, 2.06],
      [8.4, 1.44, -2.06],
      [8.4, 1.44, 2.06],
      [0.0, 3.36, -1.85],
      [0.0, 3.36, 1.85],
    ];
    for (const [lx, ly, lz] of lanternSpots) {
      iron.addChamferBox(lx, ly + 0.15, lz, 0.22, 0.05, 0.22, 0.008);
      iron.addChamferBox(lx, ly - 0.15, lz, 0.2, 0.05, 0.2, 0.008);
      lantern.addCylinder(lx, ly, lz, 0.075, 0.075, 0.24, 8, 'y');
    }

    s.addNode('WoodenBridge', [
      { part: frame, material: darkWood },
      { part: planks, material: plankWood },
      { part: stone, material: stoneMat },
      { part: iron, material: ironMat },
      { part: rope, material: ropeMat },
      { part: lantern, material: lanternMat },
    ]);
    s.writeGlb(path.join(MODELS_DIR, 'wooden_bridge.glb'));
  }

  // 10. Detailed Military Camp Guard Watchtower (diagonal X-bracing, climbing ladder, sandbag parapet & pitched corrugated roof)
  {
    const s = new GlbSceneBuilder();
    const timber = s.addMaterial('TowerTimber', [0.31, 0.22, 0.14, 1.0], 0.05, 0.86);
    const zinc = s.addMaterial('TowerZincRoof', [0.34, 0.37, 0.38, 1.0], 0.56, 0.46);
    const bags = s.addMaterial('TowerSandbags', [0.52, 0.45, 0.31, 1.0], 0.03, 0.92);
    const frame = new MeshPartBuilder();
    const roof = new MeshPartBuilder();
    const sandbags = new MeshPartBuilder();

    const addTowerStrut = (p0, p1, thick) => {
      const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
      const len = Math.hypot(dx, dy, dz);
      const rotZ = Math.atan2(dy, Math.hypot(dx, dz));
      const rotY = -Math.atan2(dz, dx);
      frame.addChamferBox((p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5, (p0[2] + p1[2]) * 0.5, len, thick, thick, 0.008, 0, rotY, rotZ);
    };

    for (const sx of [-1.82, 1.82]) {
      for (const sz of [-1.82, 1.82]) {
        frame.addCylinder(sx, 3.85, sz, 0.16, 0.13, 7.7, 10, 'y');
      }
    }
    // Two tiers of structural horizontal girts & diagonal X-bracing
    for (const tierY of [1.45, 3.05]) {
      frame.addChamferBox(0, tierY, -1.82, 3.68, 0.12, 0.12, 0.01);
      frame.addChamferBox(0, tierY, 1.82, 3.68, 0.12, 0.12, 0.01);
      frame.addChamferBox(-1.82, tierY, 0, 0.12, 0.12, 3.68, 0.01);
      frame.addChamferBox(1.82, tierY, 0, 0.12, 0.12, 3.68, 0.01);
    }
    addTowerStrut([-1.82, 0.25, -1.82], [1.82, 2.95, -1.82], 0.1);
    addTowerStrut([1.82, 0.25, -1.82], [-1.82, 2.95, -1.82], 0.1);
    addTowerStrut([-1.82, 0.25, 1.82], [1.82, 2.95, 1.82], 0.1);
    addTowerStrut([1.82, 0.25, 1.82], [-1.82, 2.95, 1.82], 0.1);
    // Rear climbing ladder up to platform hatch
    frame.addCylinder(-0.34, 2.35, 1.94, 0.045, 0.045, 4.7, 8, 'y');
    frame.addCylinder(0.34, 2.35, 1.94, 0.045, 0.045, 4.7, 8, 'y');
    for (let r = 0.45; r <= 4.35; r += 0.44) {
      frame.addCylinder(0, r, 1.94, 0.025, 0.025, 0.68, 6, 'x');
    }

    frame.addChamferBox(0, 4.6, 0, 4.2, 0.22, 4.2, 0.02); // Sniper deck at y=4.6m
    frame.addChamferBox(0, 5.25, -1.96, 4.15, 1.12, 0.16, 0.02);
    frame.addChamferBox(-1.96, 5.25, 0, 0.16, 1.12, 4.15, 0.02);
    frame.addChamferBox(1.96, 5.25, 0, 0.16, 1.12, 4.15, 0.02);
    frame.addChamferBox(0, 5.25, 1.96, 2.8, 1.05, 0.16, 0.02);
    // Perimeter sandbag gun-rest parapet along forward 3 faces
    for (let i = -3; i <= 3; i++) {
      sandbags.addEllipsoid(i * 0.54, 5.88, -1.92, 0.28, 0.12, 0.19, 6, 9);
      sandbags.addEllipsoid(-1.92, 5.88, i * 0.54, 0.19, 0.12, 0.28, 6, 9);
      sandbags.addEllipsoid(1.92, 5.88, i * 0.54, 0.19, 0.12, 0.28, 6, 9);
    }

    // Overhanging pitched corrugated gable roof + standing seam ribs + ridge cap
    roof.addChamferBox(-1.28, 7.62, 0, 2.85, 0.12, 4.85, 0.02, 0, 0, 0.34);
    roof.addChamferBox(1.28, 7.62, 0, 2.85, 0.12, 4.85, 0.02, 0, 0, -0.34);
    frame.addChamferBox(0, 8.12, 0, 0.24, 0.16, 4.95, 0.02);

    s.addNode('Watchtower', [
      { part: frame, material: timber },
      { part: roof, material: zinc },
      { part: sandbags, material: bags },
    ]);
    s.writeGlb(path.join(MODELS_DIR, 'watchtower.glb'));
  }

  {
    const s = new GlbSceneBuilder();
    const canvas = s.addMaterial('MilitaryTentOlive', [0.22, 0.29, 0.19, 1.0], 0.04, 0.9);
    const canvasTrim = s.addMaterial('MilitaryTentTrim', [0.16, 0.21, 0.14, 1.0], 0.04, 0.92);
    const poleMat = s.addMaterial('TentPoles', [0.28, 0.24, 0.18, 1.0], 0.22, 0.72);
    const tent = new MeshPartBuilder();
    const trim = new MeshPartBuilder();
    const poles = new MeshPartBuilder();

    // Main canvas walls + peaked gable ends + sloped pitched roof + seam tension ribs
    tent.addChamferBox(0, 1.05, 0, 4.8, 2.1, 7.4, 0.05);
    tent.addChamferBox(-1.32, 2.58, 0, 2.86, 0.15, 7.65, 0.03, 0, 0, 0.44);
    tent.addChamferBox(1.32, 2.58, 0, 2.86, 0.15, 7.65, 0.03, 0, 0, -0.44);
    tent.addChamferBox(0, 2.38, -3.65, 3.2, 0.62, 0.12, 0.02);
    tent.addChamferBox(0, 2.75, -3.65, 1.6, 0.42, 0.12, 0.02);
    tent.addChamferBox(0, 2.38, 3.65, 3.2, 0.62, 0.12, 0.02);
    tent.addChamferBox(0, 2.75, 3.65, 1.6, 0.42, 0.12, 0.02);
    // Exterior canvas roof seam ribs + rolled-up entrance flap accents
    for (let z = -3.0; z <= 3.0; z += 1.5) {
      trim.addChamferBox(-1.32, 2.66, z, 2.8, 0.06, 0.09, 0.01, 0, 0, 0.44);
      trim.addChamferBox(1.32, 2.66, z, 2.8, 0.06, 0.09, 0.01, 0, 0, -0.44);
    }
    trim.addCylinder(-0.88, 1.85, 3.74, 0.11, 0.11, 1.9, 10, 'y'); // Rolled entryway flap L
    trim.addCylinder(0.88, 1.85, 3.74, 0.11, 0.11, 1.9, 10, 'y');  // Rolled entryway flap R
    poles.addCylinder(0, 1.62, -3.76, 0.055, 0.055, 3.24, 8, 'y');
    poles.addCylinder(0, 1.62, 3.76, 0.055, 0.055, 3.24, 8, 'y');
    poles.addCylinder(-2.42, 1.04, 3.68, 0.04, 0.04, 2.08, 8, 'y');
    poles.addCylinder(2.42, 1.04, 3.68, 0.04, 0.04, 2.08, 8, 'y');

    s.addNode('MilitaryTent', [
      { part: tent, material: canvas },
      { part: trim, material: canvasTrim },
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

function generatePbrTextureSet(name, size, sampler, normalStrength = 2.6, aoStrength = 0.72) {
  const albedo = Buffer.alloc(size * size * 3);
  const rough = Buffer.alloc(size * size * 3);
  const aoBuf = Buffer.alloc(size * size * 3);
  const heightMap = new Float32Array(size * size);
  const explicitAo = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const { r, g, b, roughness, height, ao } = sampler(u, v);
      const idx = (y * size + x) * 3;
      albedo[idx] = Math.max(0, Math.min(255, Math.round(r * 255)));
      albedo[idx + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
      albedo[idx + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
      const rv = Math.max(0, Math.min(255, Math.round(roughness * 255)));
      rough[idx] = rv;
      rough[idx + 1] = rv;
      rough[idx + 2] = rv;
      heightMap[y * size + x] = height;
      explicitAo[y * size + x] = ao !== undefined ? ao : 1.0;
    }
  }

  // Compute Tangent-Space Normal Map & Horizon Cavity AO Map on tileable heightMap
  const normal = Buffer.alloc(size * size * 3);
  const hAt = (x, y) => heightMap[((y + size) % size) * size + ((x + size) % size)];
  const sampleOffsets = [
    [-1, 0], [1, 0], [0, -1], [0, 1],
    [-3, -3], [3, -3], [-3, 3], [3, 3],
  ];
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

      const hCenter = hAt(x, y);
      let occ = 0;
      for (let i = 0; i < sampleOffsets.length; i++) {
        const diff = hAt(x + sampleOffsets[i][0], y + sampleOffsets[i][1]) - hCenter;
        if (diff > 0) occ += Math.min(0.32, diff * 1.45);
      }
      const aoVal = Math.max(
        0.28,
        Math.min(1.0, (1.0 - (occ / sampleOffsets.length) * aoStrength * 2.4) * explicitAo[y * size + x])
      );
      const aoByte = Math.round(aoVal * 255);
      aoBuf[idx] = aoByte;
      aoBuf[idx + 1] = aoByte;
      aoBuf[idx + 2] = aoByte;
    }
  }

  writeRgbPng(path.join(TEXTURES_DIR, `${name}_albedo.png`), size, size, albedo);
  writeRgbPng(path.join(TEXTURES_DIR, `${name}_normal.png`), size, size, normal);
  writeRgbPng(path.join(TEXTURES_DIR, `${name}_roughness.png`), size, size, rough);
  writeRgbPng(path.join(TEXTURES_DIR, `${name}_ao.png`), size, size, aoBuf);
}

function buildAllPbrTextures() {
  const S = 1024;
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

  // 10. Rich Natural Rainforest Earth, Leaf-Litter, Pebbles & Soil Micro-Detail PBR Texture
  // Brighter balanced value (0.48..0.82) so it multiplies cleanly with biome vertex colors & world-space shader!
  generatePbrTextureSet('forest_floor', S, (u, v) => {
    const soil = fbmTile(u, v, 10, 4, 2101);
    const leaves = fbmTile(u, v, 34, 3, 2202);
    const pebbles = tileNoise(u * 2.0, v * 2.0, 56, 2303);
    const twigs = tileNoise(u * 3.0, v, 64, 2404);
    const isLeafCluster = leaves > 0.58;
    const isPebble = pebbles > 0.78;

    let r = 0.56 + soil * 0.22;
    let g = 0.58 + soil * 0.22;
    let b = 0.48 + soil * 0.18;
    if (isLeafCluster) {
      r += 0.08;
      g += 0.05;
      b -= 0.05;
    }
    if (isPebble) {
      r = 0.72;
      g = 0.71;
      b = 0.67;
    }
    return {
      r,
      g,
      b,
      roughness: isPebble ? 0.68 : 0.76 + twigs * 0.2,
      height: soil * 0.42 + leaves * 0.34 + (isPebble ? 0.35 : pebbles * 0.18) + twigs * 0.08,
    };
  }, 3.4);

  // 11. Smooth Realistic Natural Human Skin with Ultra-Fine Micro-Pores ('human_warface')
  generatePbrTextureSet('human_warface', S, (u, v) => {
    const pores = tileNoise(u, v, 96, 4101);
    const toneVar = fbmTile(u, v, 6, 3, 4102);

    // Clean, smooth, natural Southeast Asian skin tone with subtle warmth (zero gritty blotches!)
    const r = 0.72 + (toneVar - 0.5) * 0.042;
    const g = 0.53 + (toneVar - 0.5) * 0.034;
    const b = 0.39 + (toneVar - 0.5) * 0.028;

    return {
      r,
      g,
      b,
      roughness: 0.58 + pores * 0.08,
      height: pores * 0.12 + toneVar * 0.05,
    };
  }, 0.55);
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
  const S = 256;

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
    const BS = 512;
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

console.log('[AssetCompiler] Compiling 20 GLB weapons, 11 multi-joint human soldier roles & Myanmar forest props...');
buildM4A1();
buildMA1Carbine();
buildAK47Kalashnikov();
buildType81Rifle();
buildSCARHBattleRifle();
buildM249SAW();
buildPKMMachineGun();
buildMP7();
buildVectorKrissSMG();
buildAWMSniper();
buildSVDMarksman();
buildM1014Shotgun();
buildSPAS12Shotgun();
buildUSP45Pistol();
buildGlock19Pistol();
buildDesertEaglePistol();
buildRPG7LauncherAndRocket();
buildCarlGustafAT();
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
buildFordRaptorVehicle();
buildMilitaryTruckVehicle();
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
