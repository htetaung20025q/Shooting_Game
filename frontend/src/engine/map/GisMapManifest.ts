import { z } from 'zod';

/**
 * Strict relative asset path regex forbidding path traversal (".."), absolute roots, or URL schemes.
 * Reusable across all future GIS city sections (bago_east, bago_west, etc.).
 */
const SAFE_REL_ASSET_PATH_RE = /^(?!.*\.\.)[a-zA-Z0-9][a-zA-Z0-9/._-]*\.(glb|json|f32)$/;

export const SafeRelAssetPathSchema = z
  .string()
  .min(3)
  .max(180)
  .regex(SAFE_REL_ASSET_PATH_RE, 'Asset path must be a safe relative .glb, .json, or .f32 path');

export const GisLandmarkSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(160),
  nameMy: z.string().max(160),
  category: z.string().min(1).max(60),
  position: z.tuple([z.number(), z.number(), z.number()]),
  wgs84: z.tuple([z.number(), z.number()]),
  verifiedHeightM: z.number().positive(),
  heightReference: z.string(),
  coordSource: z.string(),
  glb: SafeRelAssetPathSchema.nullable(),
  radiusM: z.number().positive(),
});

export const GisChunkManifestEntrySchema = z.object({
  key: z.string().regex(/^-?\d+_-?\d+$/),
  cx: z.number().int(),
  cz: z.number().int(),
  bounds: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  center: z.tuple([z.number(), z.number()]),
  terrainGlb: SafeRelAssetPathSchema,
  roadsGlb: SafeRelAssetPathSchema.nullable(),
  buildingsLod0Glb: SafeRelAssetPathSchema.nullable(),
  buildingsLod1Glb: SafeRelAssetPathSchema.nullable(),
  buildingsLod2Glb: SafeRelAssetPathSchema.nullable(),
  collisionJson: SafeRelAssetPathSchema.nullable(),
  buildingCount: z.number().int().min(0),
  colliderCount: z.number().int().min(0),
  hasWater: z.boolean(),
  triangles: z.object({
    terrain: z.number().int().min(0),
    roads: z.number().int().min(0),
    lod0: z.number().int().min(0),
    lod1: z.number().int().min(0),
    lod2: z.number().int().min(0),
  }),
});

export const GisMapManifestSchema = z.object({
  schemaVersion: z.literal('1.0.0'),
  mapId: z.string().regex(/^[a-z0-9_]+$/),
  mapVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  displayName: z.string().min(1),
  displayNameMy: z.string().min(1),
  generatedAtUtc: z.string(),
  crs: z.object({
    source_osm: z.string(),
    source_dem: z.string(),
    projected: z.string(),
    local_convention: z.string(),
  }),
  originUtm46n: z.object({
    easting: z.number(),
    northing: z.number(),
  }),
  originWgs84: z.object({
    lon: z.number(),
    lat: z.number(),
  }),
  playableBounds: z.object({
    minX: z.number(),
    maxX: z.number(),
    minZ: z.number(),
    maxZ: z.number(),
    halfX: z.number().positive(),
    halfZ: z.number().positive(),
  }),
  heightfield: z.object({
    binaryPath: SafeRelAssetPathSchema,
    cols: z.number().int().min(2),
    rows: z.number().int().min(2),
    cellSizeM: z.number().positive(),
    chunkSizeM: z.number().positive(),
    chunkRangeX: z.tuple([z.number().int(), z.number().int()]),
    chunkRangeZ: z.tuple([z.number().int(), z.number().int()]),
    minX: z.number(),
    maxX: z.number(),
    minZ: z.number(),
    maxZ: z.number(),
    minY: z.number(),
    maxY: z.number(),
    waterSurfaceY: z.number(),
    minRoadTerrainClearanceM: z.number(),
  }),
  streaming: z.object({
    chunkSizeM: z.number().positive(),
    loadRadiusChunks: z.number().int().min(1).max(8),
    unloadRadiusChunks: z.number().int().min(2).max(10),
    lod0MaxDistM: z.number().positive(),
    lod1MaxDistM: z.number().positive(),
    maxConcurrentLoads: z.number().int().min(1).max(16),
  }),
  landmarks: z.array(GisLandmarkSchema),
  tacticalPoints: z.object({
    tatmadawBase: z.tuple([z.number(), z.number(), z.number()]),
    eaoBase: z.tuple([z.number(), z.number(), z.number()]),
    zones: z.array(
      z.object({
        id: z.string(),
        label: z.string(),
        pos: z.tuple([z.number(), z.number(), z.number()]),
        radius: z.number().positive(),
      })
    ),
  }),
  attributions: z.array(z.string()),
  chunks: z.array(GisChunkManifestEntrySchema),
});

export type GisMapManifest = z.infer<typeof GisMapManifestSchema>;
export type GisChunkManifestEntry = z.infer<typeof GisChunkManifestEntrySchema>;
export type GisLandmarkEntry = z.infer<typeof GisLandmarkSchema>;

export const GisCollisionBoxSchema = z.object({
  id: z.string().min(1),
  pos: z.tuple([z.number(), z.number(), z.number()]),
  halfExtents: z.tuple([z.number().positive(), z.number().positive(), z.number().positive()]),
  rotY: z.number(),
  surfaceType: z.enum(['concrete', 'metal', 'dirt', 'wood']),
});

export const GisChunkCollisionBundleSchema = z.object({
  chunkKey: z.string().regex(/^-?\d+_-?\d+$/),
  boxes: z.array(GisCollisionBoxSchema),
});

export type GisCollisionBox = z.infer<typeof GisCollisionBoxSchema>;
export type GisChunkCollisionBundle = z.infer<typeof GisChunkCollisionBundleSchema>;

export class GisHeightfieldSampler {
  public constructor(
    public readonly cols: number,
    public readonly rows: number,
    public readonly minX: number,
    public readonly minZ: number,
    public readonly cellSizeM: number,
    public readonly waterSurfaceY: number,
    public readonly heights: Float32Array
  ) {}

  public sampleHeight(x: number, z: number): number {
    const fx = Math.max(0, Math.min(this.cols - 1.0001, (x - this.minX) / this.cellSizeM));
    const fz = Math.max(0, Math.min(this.rows - 1.0001, (z - this.minZ) / this.cellSizeM));
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const row0 = iz * this.cols + ix;
    const row1 = (iz + 1) * this.cols + ix;
    const h00 = this.heights[row0] ?? 0;
    const h10 = this.heights[row0 + 1] ?? h00;
    const h01 = this.heights[row1] ?? h00;
    const h11 = this.heights[row1 + 1] ?? h00;
    return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
  }
}

export function resolveSafeManifestAssetUrl(baseUrl: string, relPath: string): string {
  SafeRelAssetPathSchema.parse(relPath);
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return `${cleanBase}/${relPath}`;
}

export async function loadGisMapManifest(baseUrl: string): Promise<GisMapManifest> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const resp = await fetch(`${cleanBase}/manifest.json`, { cache: 'default' });
  if (!resp.ok) {
    throw new Error(`Failed to fetch GIS map manifest (${resp.status}) at ${cleanBase}/manifest.json`);
  }
  const raw: unknown = await resp.json();
  return GisMapManifestSchema.parse(raw);
}

export async function loadGisHeightfield(
  baseUrl: string,
  manifest: GisMapManifest
): Promise<GisHeightfieldSampler> {
  const url = resolveSafeManifestAssetUrl(baseUrl, manifest.heightfield.binaryPath);
  const resp = await fetch(url, { cache: 'default' });
  if (!resp.ok) {
    throw new Error(`Failed to fetch GIS heightfield (${resp.status}) at ${url}`);
  }
  const buf = await resp.arrayBuffer();
  const expectedCount = manifest.heightfield.cols * manifest.heightfield.rows;
  if (buf.byteLength !== expectedCount * 4) {
    throw new Error(
      `GIS heightfield byte length mismatch: expected ${expectedCount * 4}, got ${buf.byteLength}`
    );
  }
  const heights = new Float32Array(buf);
  return new GisHeightfieldSampler(
    manifest.heightfield.cols,
    manifest.heightfield.rows,
    manifest.heightfield.minX,
    manifest.heightfield.minZ,
    manifest.heightfield.cellSizeM,
    manifest.heightfield.waterSurfaceY,
    heights
  );
}
