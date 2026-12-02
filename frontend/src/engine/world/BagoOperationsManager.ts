import {
  BagoActivityModeSchema,
  BagoCustomWaypointSchema,
  type BagoActivityMode,
  type BagoCheckpointHud,
  type BagoCustomWaypoint,
  type BagoOpsHudState,
  type FactionId,
  type MinimapEntity,
  type TacticalMapWaypoint,
  type TacticalNavigationState,
} from '../../contracts/game.contracts';
import { BAGO_EAST_BASES, getBagoEastServerBundle } from '../../../../shared/mapLayout';
import { computeBearingDeg } from '../mission/MissionNavigationGuide';

export interface BagoLandmarkQuickPin {
  readonly id: string;
  readonly labelEn: string;
  readonly labelMm: string;
  readonly x: number;
  readonly z: number;
  readonly category: 'LANDMARK' | 'BASE' | 'BRIDGE';
}

interface InternalCheckpoint {
  readonly id: string;
  readonly labelEn: string;
  readonly labelMm: string;
  readonly x: number;
  readonly z: number;
  readonly radiusMeters: number;
  readonly kind: 'PATROL' | 'RECON';
  readonly scanDurationSec: number;
  progressSec: number;
  completed: boolean;
}

const BAGO_CLAMP_X = 1060;
const BAGO_CLAMP_Z = 800;

function clampCoord(val: number, maxAbs: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(-maxAbs, Math.min(maxAbs, Math.round(val)));
}

/**
 * Curated quick-navigation pins covering all real Eastern Bago GIS landmarks + tactical compounds.
 */
export function getBagoEastLandmarkQuickPins(): readonly BagoLandmarkQuickPin[] {
  const bundle = getBagoEastServerBundle();
  const tc = BAGO_EAST_BASES.TATMADAW_COMPOUND;
  const eo = BAGO_EAST_BASES.EAO_OUTPOST;

  const pins: BagoLandmarkQuickPin[] = [
    {
      id: 'base_tatmadaw',
      labelEn: 'Myanmar Army Compound',
      labelMm: 'မြန်မာ့တပ်မတော် ခြံဝန်း',
      x: tc.centerX,
      z: tc.centerZ + 12,
      category: 'BASE',
    },
    {
      id: 'base_eao',
      labelEn: 'EAO Forward Outpost',
      labelMm: 'EAO ရှေ့တန်းစခန်း',
      x: eo.centerX,
      z: eo.centerZ,
      category: 'BASE',
    },
  ];

  for (const lm of bundle.landmarks) {
    pins.push({
      id: lm.id,
      labelEn: lm.name,
      labelMm: lm.nameMy,
      x: Math.round(lm.pos[0]),
      z: Math.round(lm.pos[2]),
      category: lm.category === 'bridge_landmark' ? 'BRIDGE' : 'LANDMARK',
    });
  }

  return pins;
}

/**
 * Eastern Bago Open-World Operations Manager:
 * Supports three live-switchable urban operations on the real 2160m x 1640m Bago GIS city:
 * - FREE_ROAM ("စိတ်ကြိုက်သွားလာ"): Open city exploration, custom GPS map pins, landmark discovery
 * - CITY_PATROL ("မြို့ပတ်"): 7-checkpoint motorized/foot patrol loop across Eastern Bago landmarks
 * - RECON ("ကင်းထောက်"): 5-sector intelligence observation & stealth optical/UAV scanning
 */
export class BagoOperationsManager {
  private active = false;
  private activityMode: BagoActivityMode = 'FREE_ROAM';
  private playerFaction: FactionId = 'TATMADAW';
  private patrolCheckpoints: InternalCheckpoint[] = [];
  private reconCheckpoints: InternalCheckpoint[] = [];
  private customWaypoint: BagoCustomWaypoint | null = null;
  private readonly visitedLandmarkIds = new Set<string>();
  private activeScanPct = 0;
  private activeScanLabelEn: string | null = null;
  private activeScanLabelMm: string | null = null;
  private completionBanner: {
    readonly titleEn: string;
    readonly titleMm: string;
    readonly timestamp: number;
  } | null = null;
  private lastPlayerX = 0;
  private lastPlayerZ = 0;
  private hostilesAlerted = false;
  private squadCommand: 'FOLLOW' | 'HOLD' | 'REGROUP' = 'FOLLOW';
  private squadSeatedCount = 0;
  private squadTotalCount = 0;

  public start(
    activity: BagoActivityMode,
    faction: FactionId,
    startX: number,
    startZ: number
  ): void {
    const parsed = BagoActivityModeSchema.safeParse(activity);
    this.activityMode = parsed.success ? parsed.data : 'FREE_ROAM';
    this.playerFaction = faction;
    this.active = true;
    this.lastPlayerX = startX;
    this.lastPlayerZ = startZ;
    this.customWaypoint = null;
    this.visitedLandmarkIds.clear();
    this.activeScanPct = 0;
    this.activeScanLabelEn = null;
    this.activeScanLabelMm = null;
    this.completionBanner = null;
    this.hostilesAlerted = false;
    this.rebuildCheckpoints();
  }

  public reset(): void {
    this.active = false;
    this.patrolCheckpoints = [];
    this.reconCheckpoints = [];
    this.customWaypoint = null;
    this.visitedLandmarkIds.clear();
    this.activeScanPct = 0;
    this.activeScanLabelEn = null;
    this.activeScanLabelMm = null;
    this.completionBanner = null;
    this.hostilesAlerted = false;
  }

  public isActive(): boolean {
    return this.active;
  }

  public getActivityMode(): BagoActivityMode {
    return this.activityMode;
  }

  public setActivityMode(mode: BagoActivityMode, nowMs = performance.now()): void {
    const parsed = BagoActivityModeSchema.safeParse(mode);
    if (!parsed.success) return;
    this.activityMode = parsed.data;
    this.activeScanPct = 0;
    this.activeScanLabelEn = null;
    this.activeScanLabelMm = null;

    if (this.activityMode === 'CITY_PATROL' && this.patrolCheckpoints.every((c) => c.completed)) {
      for (const c of this.patrolCheckpoints) {
        c.completed = false;
        c.progressSec = 0;
      }
    } else if (this.activityMode === 'RECON' && this.reconCheckpoints.every((c) => c.completed)) {
      for (const c of this.reconCheckpoints) {
        c.completed = false;
        c.progressSec = 0;
      }
    }

    const modeBanner =
      this.activityMode === 'CITY_PATROL'
        ? {
            titleEn: 'CITY PATROL ACTIVE — DRIVE OR WALK CHECKPOINTS',
            titleMm: 'မြို့ပတ်ကင်းလှည့် စစ်ဆင်ရေး စတင်ပြီ',
          }
        : this.activityMode === 'RECON'
          ? {
              titleEn: 'TACTICAL RECON ACTIVE — SCAN 5 BAGO INTEL SECTORS',
              titleMm: 'ကင်းထောက်စစ်ဆင်ရေး စတင်ပြီ — အချက်အလက် (၅) နေရာ စုဆောင်းပါ',
            }
          : {
              titleEn: 'OPEN-WORLD FREE ROAM — CLICK [M] MAP FOR CUSTOM GPS',
              titleMm: 'ပဲခူးမြို့ စိတ်ကြိုက်သွားလာမှု — [M] မြေပုံတွင် နေရာရွေးနိုင်သည်',
            };
    this.completionBanner = {
      ...modeBanner,
      timestamp: nowMs,
    };
  }

  public setCustomWaypoint(
    x: number,
    z: number,
    labelEn = 'CUSTOM GPS WAYPOINT',
    labelMm = 'စိတ်ကြိုက်ရွေးချယ်ထားသောနေရာ'
  ): BagoCustomWaypoint | null {
    const clampedX = clampCoord(x, BAGO_CLAMP_X);
    const clampedZ = clampCoord(z, BAGO_CLAMP_Z);
    const parsed = BagoCustomWaypointSchema.safeParse({
      x: clampedX,
      z: clampedZ,
      labelEn: labelEn.trim().slice(0, 64) || 'CUSTOM GPS WAYPOINT',
      labelMm: labelMm.trim().slice(0, 96) || 'စိတ်ကြိုက်ရွေးချယ်ထားသောနေရာ',
    });
    if (!parsed.success) return null;
    this.customWaypoint = parsed.data;
    return this.customWaypoint;
  }

  public clearCustomWaypoint(): void {
    this.customWaypoint = null;
  }

  public getCustomWaypoint(): BagoCustomWaypoint | null {
    return this.customWaypoint;
  }

  private rebuildCheckpoints(): void {
    const bundle = getBagoEastServerBundle();
    const lmById = new Map(bundle.landmarks.map((l) => [l.id, l]));
    const tc = BAGO_EAST_BASES.TATMADAW_COMPOUND;
    const eo = BAGO_EAST_BASES.EAO_OUTPOST;

    const getLmPos = (id: string, fallbackX: number, fallbackZ: number): readonly [number, number] => {
      const lm = lmById.get(id);
      return lm ? [Math.round(lm.pos[0]), Math.round(lm.pos[2])] : [fallbackX, fallbackZ];
    };

    const [govtX, govtZ] = getLmPos('bago_region_govt_office', -247, -328);
    const [clockX, clockZ] = getLmPos('bago_clock_tower', -476, 10);
    const [bridgeX, bridgeZ] = getLmPos('bago_river_trunk_bridge', -943, 184);
    const [marketX, marketZ] = getLmPos('myoma_market', -829, 36);
    const [palaceX, palaceZ] = getLmPos('kanbawzathadi_palace', 486, 544);
    const [pagodaX, pagodaZ] = getLmPos('shwemawdaw_pagoda', 855, -148);
    const homeX = this.playerFaction === 'TATMADAW' ? tc.centerX : eo.centerX;
    const homeZ = this.playerFaction === 'TATMADAW' ? tc.centerZ + 48 : eo.centerZ - 14;

    // 7-Checkpoint City Patrol ("မြို့ပတ်") Circuit along Eastern Bago avenues & historic landmarks
    this.patrolCheckpoints = [
      {
        id: 'patrol_govt_office',
        labelEn: 'CP-1 • Bago Region Govt Office',
        labelMm: 'ကင်းစခန်း ၁ • ပဲခူးတိုင်းအစိုးရရုံး',
        x: govtX,
        z: govtZ + 22,
        radiusMeters: 30,
        kind: 'PATROL',
        scanDurationSec: 0,
        progressSec: 0,
        completed: false,
      },
      {
        id: 'patrol_clock_tower',
        labelEn: 'CP-2 • Bago Clock Tower Square',
        labelMm: 'ကင်းစခန်း ၂ • ပဲခူးနာရီစင်လမ်းဆုံ',
        x: clockX + 20,
        z: clockZ + 8,
        radiusMeters: 30,
        kind: 'PATROL',
        scanDurationSec: 0,
        progressSec: 0,
        completed: false,
      },
      {
        id: 'patrol_myoma_market',
        labelEn: 'CP-3 • Myoma Central Market',
        labelMm: 'ကင်းစခန်း ၃ • မြို့မဈေးကြီး',
        x: marketX + 26,
        z: marketZ + 12,
        radiusMeters: 32,
        kind: 'PATROL',
        scanDurationSec: 0,
        progressSec: 0,
        completed: false,
      },
      {
        id: 'patrol_river_bridge',
        labelEn: 'CP-4 • Bago River Highway Bridge',
        labelMm: 'ကင်းစခန်း ၄ • ပဲခူးမြစ်ကူးတံတား',
        x: bridgeX + 28,
        z: bridgeZ - 16,
        radiusMeters: 34,
        kind: 'PATROL',
        scanDurationSec: 0,
        progressSec: 0,
        completed: false,
      },
      {
        id: 'patrol_kanbawzathadi',
        labelEn: 'CP-5 • Kanbawzathadi Golden Palace',
        labelMm: 'ကင်းစခန်း ၅ • ကမ္ဘောဇသာဒီရွှေနန်းတော်',
        x: palaceX - 24,
        z: palaceZ - 26,
        radiusMeters: 34,
        kind: 'PATROL',
        scanDurationSec: 0,
        progressSec: 0,
        completed: false,
      },
      {
        id: 'patrol_shwemawdaw',
        labelEn: 'CP-6 • Shwemawdaw Pagoda Avenue',
        labelMm: 'ကင်းစခန်း ၆ • ရွှေမော်ဓောဘုရားလမ်း',
        x: pagodaX - 42,
        z: pagodaZ + 22,
        radiusMeters: 36,
        kind: 'PATROL',
        scanDurationSec: 0,
        progressSec: 0,
        completed: false,
      },
      {
        id: 'patrol_return_base',
        labelEn: 'CP-7 • Return to Home Base Gate',
        labelMm: 'ကင်းစခန်း ၇ • မိမိတပ်စခန်းသို့ ပြန်လည်ရောက်ရှိရန်',
        x: homeX,
        z: homeZ,
        radiusMeters: 30,
        kind: 'PATROL',
        scanDurationSec: 0,
        progressSec: 0,
        completed: false,
      },
    ];

    // 5-Sector Tactical Recon ("ကင်းထောက်") Intelligence Sites
    const rivalX = this.playerFaction === 'TATMADAW' ? eo.centerX : tc.centerX;
    const rivalZ = this.playerFaction === 'TATMADAW' ? eo.centerZ : tc.centerZ;
    this.reconCheckpoints = [
      {
        id: 'recon_clock_square',
        labelEn: 'RECON-1 • Clock Tower Traffic Overwatch',
        labelMm: 'ကင်းထောက် ၁ • နာရီစင် လမ်းဆုံစောင့်ကြည့်ရေး',
        x: clockX + 24,
        z: clockZ + 12,
        radiusMeters: 42,
        kind: 'RECON',
        scanDurationSec: 4.0,
        progressSec: 0,
        completed: false,
      },
      {
        id: 'recon_rival_perimeter',
        labelEn:
          this.playerFaction === 'TATMADAW'
            ? 'RECON-2 • EAO Outpost Perimeter Intel'
            : 'RECON-2 • Tatmadaw Compound Gate Intel',
        labelMm:
          this.playerFaction === 'TATMADAW'
            ? 'ကင်းထောက် ၂ • EAO တပ်စခန်း အနီးတစ်ဝိုက် ထောက်လှမ်းရေး'
            : 'ကင်းထောက် ၂ • မြန်မာ့တပ်မတော် ခြံဝန်း ထောက်လှမ်းရေး',
        x: rivalX + (this.playerFaction === 'TATMADAW' ? -36 : 54),
        z: rivalZ + (this.playerFaction === 'TATMADAW' ? -28 : 54),
        radiusMeters: 52,
        kind: 'RECON',
        scanDurationSec: 4.5,
        progressSec: 0,
        completed: false,
      },
      {
        id: 'recon_river_crossing',
        labelEn: 'RECON-3 • Bago River Bridge Crossing',
        labelMm: 'ကင်းထောက် ၃ • ပဲခူးမြစ်ကူးတံတား ဖြတ်သန်းမှုစစ်ဆေးရေး',
        x: bridgeX + 34,
        z: bridgeZ - 14,
        radiusMeters: 48,
        kind: 'RECON',
        scanDurationSec: 4.0,
        progressSec: 0,
        completed: false,
      },
      {
        id: 'recon_palace_sector',
        labelEn: 'RECON-4 • Kanbawzathadi Palace South Sector',
        labelMm: 'ကင်းထောက် ၄ • ကမ္ဘောဇသာဒီနန်းတော် တောင်ဘက်ဇုန်',
        x: palaceX - 18,
        z: palaceZ - 24,
        radiusMeters: 48,
        kind: 'RECON',
        scanDurationSec: 4.0,
        progressSec: 0,
        completed: false,
      },
      {
        id: 'recon_shwemawdaw_ridge',
        labelEn: 'RECON-5 • Shwemawdaw East Skyline Overwatch',
        labelMm: 'ကင်းထောက် ၅ • ရွှေမော်ဓော အရှေ့ဘက် ကင်းထောက်မှတ်',
        x: pagodaX - 46,
        z: pagodaZ + 20,
        radiusMeters: 54,
        kind: 'RECON',
        scanDurationSec: 4.5,
        progressSec: 0,
        completed: false,
      },
    ];
  }

  public update(params: {
    readonly dt: number;
    readonly playerX: number;
    readonly playerZ: number;
    readonly observerX: number;
    readonly observerZ: number;
    readonly isAdsOrOptic: boolean;
    readonly isDroneActive: boolean;
    readonly hostilesAlerted: boolean;
    readonly squadCommand: 'FOLLOW' | 'HOLD' | 'REGROUP';
    readonly squadSeatedCount: number;
    readonly squadTotalCount: number;
    readonly nowMs?: number;
  }): {
    readonly newlyCompletedLabel: { readonly en: string; readonly mm: string } | null;
    readonly allCompletedNow: boolean;
  } {
    if (!this.active) {
      return { newlyCompletedLabel: null, allCompletedNow: false };
    }

    const nowMs = params.nowMs ?? performance.now();
    this.lastPlayerX = params.playerX;
    this.lastPlayerZ = params.playerZ;
    this.hostilesAlerted = params.hostilesAlerted;
    this.squadCommand = params.squadCommand;
    this.squadSeatedCount = params.squadSeatedCount;
    this.squadTotalCount = params.squadTotalCount;

    if (this.completionBanner && nowMs - this.completionBanner.timestamp > 5200) {
      this.completionBanner = null;
    }

    // Track passive landmark discovery across all Bago open-world modes
    const bundle = getBagoEastServerBundle();
    for (const lm of bundle.landmarks) {
      if (this.visitedLandmarkIds.has(lm.id)) continue;
      if (Math.hypot(params.playerX - lm.pos[0], params.playerZ - lm.pos[2]) <= 68) {
        this.visitedLandmarkIds.add(lm.id);
        if (this.activityMode === 'FREE_ROAM') {
          this.completionBanner = {
            titleEn: `LANDMARK DISCOVERED // ${lm.name.toUpperCase()}`,
            titleMm: `နေရာတွေ့ရှိပြီး // ${lm.nameMy}`,
            timestamp: nowMs,
          };
        }
      }
    }

    // Auto-clear custom GPS waypoint when player arrives within 18m
    if (
      this.customWaypoint &&
      Math.hypot(params.playerX - this.customWaypoint.x, params.playerZ - this.customWaypoint.z) <=
        18
    ) {
      const arrived = this.customWaypoint;
      this.customWaypoint = null;
      this.completionBanner = {
        titleEn: `ARRIVED AT ${arrived.labelEn.toUpperCase()}`,
        titleMm: `${arrived.labelMm} သို့ ရောက်ရှိပြီ`,
        timestamp: nowMs,
      };
    }

    let newlyCompletedLabel: { readonly en: string; readonly mm: string } | null = null;
    let allCompletedNow = false;
    this.activeScanPct = 0;
    this.activeScanLabelEn = null;
    this.activeScanLabelMm = null;

    if (this.activityMode === 'CITY_PATROL') {
      const nextCp = this.patrolCheckpoints.find((c) => !c.completed);
      if (nextCp) {
        const dist = Math.hypot(params.playerX - nextCp.x, params.playerZ - nextCp.z);
        if (dist <= nextCp.radiusMeters) {
          nextCp.completed = true;
          nextCp.progressSec = 1;
          newlyCompletedLabel = { en: nextCp.labelEn, mm: nextCp.labelMm };
          const allDone = this.patrolCheckpoints.every((c) => c.completed);
          allCompletedNow = allDone;
          this.completionBanner = allDone
            ? {
                titleEn: 'EASTERN BAGO CITY PATROL COMPLETE — FREE ROAM UNLOCKED',
                titleMm: 'ပဲခူးမြို့ပတ် ကင်းလှည့်မှု ပြီးမြောက်ပြီ — စိတ်ကြိုက်ဆက်လက်သွားလာနိုင်သည်',
                timestamp: nowMs,
              }
            : {
                titleEn: `CHECKPOINT CLEARED // ${nextCp.labelEn}`,
                titleMm: `ကင်းစခန်းပြီးမြောက် // ${nextCp.labelMm}`,
                timestamp: nowMs,
              };
        }
      }
    } else if (this.activityMode === 'RECON') {
      // Allow completing recon zones in any order (open-world freedom!)
      // Observer position can be the player OR active UAV drone; ADS/optics or UAV speeds up intel scan!
      const scanMult = params.isDroneActive ? 1.85 : params.isAdsOrOptic ? 1.55 : 1.0;
      const bonusRange = params.isDroneActive ? 35 : params.isAdsOrOptic ? 24 : 0;

      let bestScanning: InternalCheckpoint | null = null;
      for (const cp of this.reconCheckpoints) {
        if (cp.completed) continue;
        const distObs = Math.hypot(params.observerX - cp.x, params.observerZ - cp.z);
        const distPlayer = Math.hypot(params.playerX - cp.x, params.playerZ - cp.z);
        const effDist = Math.min(distObs, distPlayer);
        if (effDist <= cp.radiusMeters + bonusRange) {
          cp.progressSec = Math.min(cp.scanDurationSec, cp.progressSec + params.dt * scanMult);
          bestScanning = cp;
          if (cp.progressSec >= cp.scanDurationSec) {
            cp.completed = true;
            newlyCompletedLabel = { en: cp.labelEn, mm: cp.labelMm };
            const allDone = this.reconCheckpoints.every((c) => c.completed);
            allCompletedNow = allDone;
            this.completionBanner = allDone
              ? {
                  titleEn: 'ALL 5 BAGO RECON SECTORS VERIFIED — INTEL COMPLETE',
                  titleMm: 'ပဲခူးမြို့ ကင်းထောက်အချက်အလက် (၅) နေရာလုံး စုဆောင်းပြီးပြီ',
                  timestamp: nowMs,
                }
              : {
                  titleEn: `INTEL LOGGED // ${cp.labelEn}`,
                  titleMm: `ကင်းထောက်မှတ်တမ်းပြီး // ${cp.labelMm}`,
                  timestamp: nowMs,
                };
          }
          break;
        }
      }

      if (bestScanning && !bestScanning.completed) {
        this.activeScanPct = Math.min(
          99,
          Math.round((bestScanning.progressSec / Math.max(0.1, bestScanning.scanDurationSec)) * 100)
        );
        this.activeScanLabelEn = bestScanning.labelEn;
        this.activeScanLabelMm = bestScanning.labelMm;
      }
    }

    return { newlyCompletedLabel, allCompletedNow };
  }

  public getHudState(): BagoOpsHudState | null {
    if (!this.active) return null;
    const bundle = getBagoEastServerBundle();
    const list =
      this.activityMode === 'CITY_PATROL'
        ? this.patrolCheckpoints
        : this.activityMode === 'RECON'
          ? this.reconCheckpoints
          : [];

    const firstPendingIdx = list.findIndex((c) => !c.completed);
    const checkpoints: BagoCheckpointHud[] = list.map((c, idx) => ({
      id: c.id,
      index: idx + 1,
      labelEn: c.labelEn,
      labelMm: c.labelMm,
      x: c.x,
      z: c.z,
      radiusMeters: c.radiusMeters,
      kind: c.kind,
      completed: c.completed,
      active:
        this.activityMode === 'RECON'
          ? !c.completed && (c.progressSec > 0 || idx === firstPendingIdx)
          : idx === firstPendingIdx,
      progressPct: c.completed
        ? 100
        : c.scanDurationSec > 0
          ? Math.round((c.progressSec / c.scanDurationSec) * 100)
          : 0,
      distanceMeters: Math.round(Math.hypot(this.lastPlayerX - c.x, this.lastPlayerZ - c.z)),
    }));

    return {
      active: true,
      activityMode: this.activityMode,
      completedCount: list.filter((c) => c.completed).length,
      totalCount: list.length,
      activeScanPct: this.activeScanPct,
      activeScanLabelEn: this.activeScanLabelEn,
      activeScanLabelMm: this.activeScanLabelMm,
      checkpoints,
      customWaypoint: this.customWaypoint,
      visitedLandmarksCount: this.visitedLandmarkIds.size,
      totalLandmarksCount: bundle.landmarks.length,
      hostilesAlerted: this.hostilesAlerted,
      squadCommand: this.squadCommand,
      squadSeatedCount: this.squadSeatedCount,
      squadTotalCount: this.squadTotalCount,
      completionBanner: this.completionBanner,
    };
  }

  public getMinimapEntities(): readonly MinimapEntity[] {
    if (!this.active) return [];
    const out: MinimapEntity[] = [];

    if (this.customWaypoint) {
      out.push({
        id: 'bago_custom_gps',
        x: this.customWaypoint.x,
        z: this.customWaypoint.z,
        yaw: 0,
        type: 'OBJECTIVE',
        label: this.customWaypoint.labelEn,
      });
    }

    if (this.activityMode === 'CITY_PATROL') {
      const next = this.patrolCheckpoints.find((c) => !c.completed);
      if (next) {
        out.push({
          id: next.id,
          x: next.x,
          z: next.z,
          yaw: 0,
          type: 'OBJECTIVE',
          label: next.labelEn,
        });
      }
    } else if (this.activityMode === 'RECON') {
      for (const cp of this.reconCheckpoints) {
        if (cp.completed) continue;
        out.push({
          id: cp.id,
          x: cp.x,
          z: cp.z,
          yaw: 0,
          type: 'RECON_ZONE',
          label: cp.labelEn,
        });
      }
    }

    return out;
  }

  public buildNavigationState(playerX: number, playerZ: number): TacticalNavigationState | null {
    if (!this.active) return null;

    // 1. Custom GPS Pin always takes navigation priority if player pinned a destination on [M] map
    if (this.customWaypoint) {
      const wp = this.customWaypoint;
      const dist = Math.round(Math.hypot(wp.x - playerX, wp.z - playerZ));
      return {
        activeStepNumber: 1,
        totalSteps: 1,
        headlineEn: `GPS ROUTE // ${wp.labelEn}`,
        headlineMm: `GPS လမ်းညွှန် // ${wp.labelMm}`,
        subtextEn: `Drive Truck/Car with Squad [E]/[T] or explore freely (${dist}m)`,
        subtextMm: `ကား/ထရပ်ဖြင့် တပ်ဖွဲ့ဝင်များတင်၍ [E]/[T] စိတ်ကြိုက်သွားလာနိုင်သည် (${dist}m)`,
        targetX: wp.x,
        targetZ: wp.z,
        distanceMeters: dist,
        bearingDeg: computeBearingDeg(playerX, playerZ, wp.x, wp.z),
        activePathPoints: [
          [playerX, playerZ],
          [wp.x, wp.z],
        ],
        stepWaypoints: [
          {
            id: 'bago_custom_pin',
            stepNumber: 1,
            x: wp.x,
            z: wp.z,
            radiusMeters: 22,
            labelEn: wp.labelEn,
            labelMm: wp.labelMm,
            status: 'ACTIVE',
            kind: 'OBJECTIVE',
          },
        ],
      };
    }

    // 2. Active City Patrol or Recon Checkpoints
    const list =
      this.activityMode === 'CITY_PATROL'
        ? this.patrolCheckpoints
        : this.activityMode === 'RECON'
          ? this.reconCheckpoints
          : [];

    if (list.length > 0) {
      let targetIdx = list.findIndex((c) => !c.completed);
      if (this.activityMode === 'RECON' && targetIdx >= 0) {
        // Guide to nearest remaining recon site for open-world freedom
        let bestDist = Infinity;
        for (let i = 0; i < list.length; i++) {
          if (list[i].completed) continue;
          const d = Math.hypot(list[i].x - playerX, list[i].z - playerZ);
          if (d < bestDist) {
            bestDist = d;
            targetIdx = i;
          }
        }
      }

      const activeCp = targetIdx >= 0 ? list[targetIdx] : list[list.length - 1];
      const dist = Math.round(Math.hypot(activeCp.x - playerX, activeCp.z - playerZ));
      const completedCount = list.filter((c) => c.completed).length;

      const stepWaypoints: TacticalMapWaypoint[] = list.map((c, idx) => ({
        id: c.id,
        stepNumber: idx + 1,
        x: c.x,
        z: c.z,
        radiusMeters: c.radiusMeters,
        labelEn: c.labelEn,
        labelMm: c.labelMm,
        status: c.completed ? 'COMPLETED' : idx === targetIdx ? 'ACTIVE' : 'UPCOMING',
        kind: c.kind === 'RECON' ? 'VIP' : 'OBJECTIVE',
      }));

      return {
        activeStepNumber: Math.min(list.length, completedCount + 1),
        totalSteps: list.length,
        headlineEn:
          targetIdx < 0
            ? this.activityMode === 'RECON'
              ? 'ALL RECON SECTORS COMPLETE — FREE ROAM'
              : 'CITY PATROL COMPLETE — FREE ROAM'
            : activeCp.labelEn,
        headlineMm:
          targetIdx < 0
            ? this.activityMode === 'RECON'
              ? 'ကင်းထောက်စစ်ဆင်ရေး ပြီးမြောက်ပြီ — စိတ်ကြိုက်သွားလာနိုင်သည်'
              : 'မြို့ပတ်ကင်းလှည့်မှု ပြီးမြောက်ပြီ — စိတ်ကြိုက်သွားလာနိုင်သည်'
            : activeCp.labelMm,
        subtextEn:
          this.activityMode === 'RECON'
            ? 'Observe sector on foot, in vehicle, via ADS optic or UAV [X] to log intel.'
            : 'Patrol Eastern Bago avenues by Truck/Car with your squad ([E] Drive • [T] Board).',
        subtextMm:
          this.activityMode === 'RECON'
            ? 'ကင်းထောက်ဇုန်အတွင်း ဝင်ရောက်စောင့်ကြည့်၍ ထောက်လှမ်းရေးအချက်အလက် စုဆောင်းပါ။'
            : 'ထရပ်ကား/ကားဖြင့် မဟာမိတ်တပ်ဖွဲ့ဝင်များတင်၍ ([E] မောင်း • [T] တက်/ဆင်း) မြို့ပတ်ကင်းလှည့်ပါ။',
        targetX: activeCp.x,
        targetZ: activeCp.z,
        distanceMeters: dist,
        bearingDeg: computeBearingDeg(playerX, playerZ, activeCp.x, activeCp.z),
        activePathPoints: [
          [playerX, playerZ],
          [activeCp.x, activeCp.z],
        ],
        stepWaypoints,
      };
    }

    // 3. Free Roam default guidance towards Shwemawdaw Pagoda landmark
    const bundle = getBagoEastServerBundle();
    const shwemawdaw = bundle.landmarks.find((l) => l.id === 'shwemawdaw_pagoda');
    const tx = shwemawdaw ? Math.round(shwemawdaw.pos[0]) : 855;
    const tz = shwemawdaw ? Math.round(shwemawdaw.pos[2]) : -148;
    const dist = Math.round(Math.hypot(tx - playerX, tz - playerZ));
    return {
      activeStepNumber: 1,
      totalSteps: 1,
      headlineEn: 'EASTERN BAGO FREE ROAM • CLICK [M] MAP TO PIN GPS',
      headlineMm: 'ပဲခူးမြို့ စိတ်ကြိုက်သွားလာမှု • [M] မြေပုံတွင် GPS နေရာရွေးပါ',
      subtextEn: '[E] Drive Truck/Car • [T] Load/Unload Teammates • [G/H/J] Squad Orders',
      subtextMm: '[E] ကား/ထရပ်မောင်း • [T] တပ်ဖွဲ့ဝင်များ တင်/ချ • [G/H/J] တပ်စိတ်အမိန့်ပေး',
      targetX: tx,
      targetZ: tz,
      distanceMeters: dist,
      bearingDeg: computeBearingDeg(playerX, playerZ, tx, tz),
      activePathPoints: [
        [playerX, playerZ],
        [tx, tz],
      ],
      stepWaypoints: getBagoEastLandmarkQuickPins().map((p, idx) => ({
        id: p.id,
        stepNumber: idx + 1,
        x: p.x,
        z: p.z,
        radiusMeters: 30,
        labelEn: p.labelEn,
        labelMm: p.labelMm,
        status: this.visitedLandmarkIds.has(p.id) ? 'COMPLETED' : 'UPCOMING',
        kind: p.category === 'BRIDGE' ? 'BRIDGE' : 'OBJECTIVE',
      })),
    };
  }
}
