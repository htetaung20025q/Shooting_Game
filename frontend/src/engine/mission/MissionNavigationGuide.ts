import type {
  TacticalMapWaypoint,
  TacticalNavigationState,
} from '../../contracts/game.contracts';
import { LANDMARKS, sampleRiverCenterX } from '../map/TerrainHeightfield';
import type { CaptureZoneState } from './CaptureZoneManager';
import type { ActiveConvoyVehicle } from './ConvoyController';
import type { MissionEnemyUnit } from './EnemyAIController';
import type { MissionDefinition } from './MissionDefinition';
import type { ActiveDefenseTarget, ActiveVipNpc } from './NPCController';
import type { ObjectiveRuntimeState } from './ObjectiveManager';

export function computeBearingDeg(fromX: number, fromZ: number, toX: number, toZ: number): number {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const deg = (Math.atan2(dx, -dz) * 180) / Math.PI;
  return Math.round(((deg % 360) + 360) % 360);
}

export function buildRiverAwarePath(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number
): ReadonlyArray<readonly [number, number]> {
  const fromSide = fromX - sampleRiverCenterX(fromZ);
  const toSide = toX - sampleRiverCenterX(toZ);

  // If start and destination lie on opposite river banks (>8.5m from centerline),
  // route across the optimal walkable wooden bridge (North Bridge or South Bridge).
  if (fromSide * toSide < 0 && Math.abs(fromSide) > 8.5 && Math.abs(toSide) > 8.5) {
    const nbZ = LANDMARKS.NORTH_BRIDGE_Z;
    const nbX = sampleRiverCenterX(nbZ);
    const sbZ = LANDMARKS.SOUTH_BRIDGE_Z;
    const sbX = sampleRiverCenterX(sbZ);

    const northCost =
      Math.hypot(fromX - nbX, fromZ - nbZ) + Math.hypot(toX - nbX, toZ - nbZ);
    const southCost =
      Math.hypot(fromX - sbX, fromZ - sbZ) + Math.hypot(toX - sbX, toZ - sbZ);

    const bridgePt: readonly [number, number] =
      southCost <= northCost ? [sbX, sbZ] : [nbX, nbZ];

    return [
      [fromX, fromZ],
      bridgePt,
      [toX, toZ],
    ];
  }

  return [
    [fromX, fromZ],
    [toX, toZ],
  ];
}

function findNearestAliveEnemy(
  refX: number,
  refZ: number,
  enemies: readonly MissionEnemyUnit[]
): MissionEnemyUnit | null {
  let best: MissionEnemyUnit | null = null;
  let bestDist = Infinity;
  for (const e of enemies) {
    if (e.fsm.state === 'DEFEATED') continue;
    const d = Math.hypot(e.pos.x - refX, e.pos.z - refZ);
    if (d < bestDist) {
      bestDist = d;
      best = e;
    }
  }
  return best;
}

/**
 * Pure Step-by-Step Mission Navigation Resolver:
 * Computes ordered mission step pins, multi-segment directional arrow polylines
 * (including river bridge crossings & VIP escort waypoints), meter distances, and compass bearings.
 */
export function buildMissionNavigationState(params: {
  readonly mission: MissionDefinition;
  readonly playerX: number;
  readonly playerZ: number;
  readonly objectives: readonly ObjectiveRuntimeState[];
  readonly captureZones: readonly CaptureZoneState[];
  readonly enemies: readonly MissionEnemyUnit[];
  readonly vip: ActiveVipNpc | null;
  readonly defenseTarget: ActiveDefenseTarget | null;
  readonly convoyVehicles?: readonly ActiveConvoyVehicle[];
}): TacticalNavigationState {
  const {
    mission,
    playerX,
    playerZ,
    objectives,
    captureZones,
    enemies,
    vip,
    defenseTarget,
    convoyVehicles = [],
  } = params;

  const requiredObjs = objectives.filter((o) => !o.spec.optional);
  const totalSteps = Math.max(1, requiredObjs.length);

  // Special Case: Multi-Sector Area Clearance (e.g. OP-03 နယ်မြေရှင်းလင်းရေး)
  // where multiple CAPTURE_ZONE objectives run in parallel without sequentialStep
  const isParallelMultiZone =
    requiredObjs.length > 1 &&
    requiredObjs.every((o) => o.spec.kind === 'CAPTURE_ZONE' && !o.spec.sequentialStep);

  if (isParallelMultiZone) {
    const uncompleted = requiredObjs
      .map((obj, idx) => {
        const z = captureZones.find((c) => c.id === obj.spec.zoneId);
        return { obj, idx, zone: z };
      })
      .filter((item) => item.zone !== undefined);

    // Prioritize zone actively capturing, else nearest uncompleted zone to player
    const remaining = uncompleted.filter((u) => u.obj.status !== 'COMPLETED');
    remaining.sort((a, b) => {
      const aProg = a.zone!.progress > 0.02 ? -1000 : 0;
      const bProg = b.zone!.progress > 0.02 ? -1000 : 0;
      const da = Math.hypot(a.zone!.x - playerX, a.zone!.z - playerZ) + aProg;
      const db = Math.hypot(b.zone!.x - playerX, b.zone!.z - playerZ) + bProg;
      return da - db;
    });

    const activeEntry = remaining[0] ?? uncompleted[uncompleted.length - 1];
    const completedCount = uncompleted.filter((u) => u.obj.status === 'COMPLETED').length;
    const activeStepNum = Math.min(totalSteps, completedCount + 1);

    const stepWaypoints: TacticalMapWaypoint[] = uncompleted.map((u, i) => ({
      id: u.obj.spec.id,
      stepNumber: i + 1,
      x: u.zone!.x,
      z: u.zone!.z,
      radiusMeters: u.zone!.radius,
      labelEn: u.zone!.name,
      labelMm: u.zone!.nameMm,
      status:
        u.obj.status === 'COMPLETED'
          ? 'COMPLETED'
          : u.obj.spec.id === activeEntry.obj.spec.id
            ? 'ACTIVE'
            : 'UPCOMING',
      kind: 'OBJECTIVE',
    }));

    const tz = activeEntry.zone!;
    const activePathPoints: Array<readonly [number, number]> = [
      ...buildRiverAwarePath(playerX, playerZ, tz.x, tz.z),
    ];
    for (let k = 1; k < remaining.length; k++) {
      activePathPoints.push([remaining[k].zone!.x, remaining[k].zone!.z]);
    }

    const dist = Math.round(Math.hypot(tz.x - playerX, tz.z - playerZ));
    const bearing = computeBearingDeg(playerX, playerZ, tz.x, tz.z);

    return {
      activeStepNumber: activeStepNum,
      totalSteps,
      headlineEn: `STEP ${activeStepNum}/${totalSteps}: ${activeEntry.obj.spec.title}`,
      headlineMm: `အဆင့် ${activeStepNum}/${totalSteps} - ${activeEntry.obj.spec.titleMm}`,
      subtextEn: tz.isContested
        ? 'SECTOR CONTESTED — CLEAR ENEMIES INSIDE RING'
        : `ADVANCE TO ${tz.name}`,
      subtextMm: tz.isContested
        ? 'စစ်နယ်မြေအတွင်း ရန်သူရှိနေသည် — အရင်ရှင်းလင်းပါ'
        : `${tz.nameMm} သို့ မြားလမ်းကြောင်းအတိုင်း ချီတက်ပါ`,
      targetX: tz.x,
      targetZ: tz.z,
      distanceMeters: dist,
      bearingDeg: bearing,
      activePathPoints,
      stepWaypoints,
    };
  }

  // Sequential or Single-Stage Objectives (OP-01, OP-02, OP-04, OP-05, OP-06)
  let activeIdx = requiredObjs.findIndex((o) => o.status === 'IN_PROGRESS');
  if (activeIdx < 0) {
    activeIdx = requiredObjs.findIndex((o) => o.status !== 'COMPLETED');
  }
  if (activeIdx < 0) activeIdx = requiredObjs.length - 1;

  const stepWaypoints: TacticalMapWaypoint[] = [];
  let targetX = playerX;
  let targetZ = playerZ;
  let subtextEn = 'FOLLOW TACTICAL ROUTE ARROW';
  let subtextMm = 'မြေပုံပေါ်ရှိ မြားလမ်းညွှန်အတိုင်း ဆောင်ရွက်ပါ';
  let activePathPoints: ReadonlyArray<readonly [number, number]> = [[playerX, playerZ]];

  requiredObjs.forEach((st, idx) => {
    const stepNo = idx + 1;
    const wpStatus: TacticalMapWaypoint['status'] =
      st.status === 'COMPLETED'
        ? 'COMPLETED'
        : idx === activeIdx
          ? 'ACTIVE'
          : 'UPCOMING';

    const spec = st.spec;
    let wx: number = LANDMARKS.MILITARY_CAMP_CENTER[0];
    let wz: number = LANDMARKS.MILITARY_CAMP_CENTER[1];
    let wrad = 10;
    let wKind: TacticalMapWaypoint['kind'] = 'OBJECTIVE';

    if (spec.kind === 'REACH_AREA' && spec.areaPos) {
      wx = spec.areaPos[0];
      wz = spec.areaPos[1];
      wrad = spec.areaRadius ?? 14;
    } else if (spec.kind === 'CAPTURE_ZONE') {
      const cz = captureZones.find((c) => c.id === spec.zoneId);
      if (cz) {
        wx = cz.x;
        wz = cz.z;
        wrad = cz.radius;
      }
    } else if (spec.kind === 'DESTROY_VEHICLE') {
      const aliveVehicle = convoyVehicles.find((v) => !v.destroyed);
      if (aliveVehicle) {
        wx = aliveVehicle.pos.x;
        wz = aliveVehicle.pos.z;
      } else {
        wx = LANDMARKS.MILITARY_CAMP_CENTER[0];
        wz = LANDMARKS.MILITARY_CAMP_CENTER[1];
      }
      wrad = 14;
      wKind = 'COMBAT';
    } else if (spec.kind === 'DEFEAT_ENEMIES') {
      const nearest = findNearestAliveEnemy(playerX, playerZ, enemies);
      if (nearest) {
        wx = nearest.pos.x;
        wz = nearest.pos.z;
      } else if (captureZones[0]) {
        wx = captureZones[0].x;
        wz = captureZones[0].z;
      }
      wrad = 12;
      wKind = 'COMBAT';
    } else if (spec.kind === 'RESCUE_INTERACT') {
      wx = vip ? vip.pos.x : (mission.npc?.startX ?? LANDMARKS.VILLAGE_CENTER[0]);
      wz = vip ? vip.pos.z : (mission.npc?.startZ ?? LANDMARKS.VILLAGE_CENTER[1]);
      wrad = 4;
      wKind = 'VIP';
    } else if (spec.kind === 'EXTRACT_NPC') {
      const lastWp = mission.npc?.waypoints[mission.npc.waypoints.length - 1];
      wx = vip ? vip.extractionPos.x : (lastWp?.[0] ?? 18);
      wz = vip ? vip.extractionPos.z : (lastWp?.[1] ?? 28);
      wrad = mission.npc?.extractionRadius ?? 9;
      wKind = 'EXTRACTION';
    } else if (spec.kind === 'DEFEND_WAVES') {
      wx = defenseTarget ? defenseTarget.pos.x : (mission.defenseTarget?.x ?? 0);
      wz = defenseTarget ? defenseTarget.pos.z : (mission.defenseTarget?.z ?? 28);
      wrad = 12;
      wKind = 'DEFENSE';
    } else if (spec.kind === 'SURVIVE_TIMER') {
      wx = LANDMARKS.RUINS_CENTER[0];
      wz = LANDMARKS.RUINS_CENTER[1];
      wrad = 16;
      wKind = 'DEFENSE';
    }

    stepWaypoints.push({
      id: spec.id,
      stepNumber: stepNo,
      x: wx,
      z: wz,
      radiusMeters: wrad,
      labelEn: spec.title,
      labelMm: spec.titleMm,
      status: wpStatus,
      kind: wKind,
    });

    if (idx === activeIdx) {
      if (spec.kind === 'EXTRACT_NPC' && vip && !vip.isExtracted) {
        const distToVip = Math.hypot(playerX - vip.pos.x, playerZ - vip.pos.z);
        const vipDistToExt = Math.hypot(
          vip.pos.x - vip.extractionPos.x,
          vip.pos.z - vip.extractionPos.z
        );
        const playerDistToExt = Math.hypot(
          playerX - vip.extractionPos.x,
          playerZ - vip.extractionPos.z
        );
        const remainingWps = vip.spec.waypoints.slice(vip.waypointIdx);
        if (distToVip > 34.0 && playerDistToExt > vipDistToExt + 6.0) {
          // Player moved far behind the VIP — point arrow back to VIP first, then show bridge->extraction trail!
          targetX = vip.pos.x;
          targetZ = vip.pos.z;
          subtextEn = `MOVE WITHIN 35M OF ${vip.spec.callsign} TO ESCORT ACROSS SOUTH BRIDGE`;
          subtextMm = `${vip.spec.callsign} အနီး ၃၅ မီတာအတွင်း လိုက်ပါ၍ တောင်တံတားကို ဖြတ်ကူးပါ`;
          activePathPoints = [
            [playerX, playerZ],
            [vip.pos.x, vip.pos.z],
            ...remainingWps,
          ];
        } else {
          const nextLeg = remainingWps[0] ?? [vip.extractionPos.x, vip.extractionPos.z];
          targetX = nextLeg[0];
          targetZ = nextLeg[1];
          subtextEn = `ESCORTING ${vip.spec.callsign} — FOLLOW GOLDEN ARROW ACROSS SOUTH BRIDGE TO GREEN LZ`;
          subtextMm = `${vip.spec.callsign} အား ရွှေရောင်မြားအတိုင်း တောင်တံတားမှ ကယ်ဆယ်ရေးဇုန်သို့ ပို့ဆောင်ပါ`;
          activePathPoints = [
            [playerX, playerZ],
            [vip.pos.x, vip.pos.z],
            ...remainingWps,
          ];
        }
      } else if (spec.kind === 'RESCUE_INTERACT' && vip) {
        targetX = vip.pos.x;
        targetZ = vip.pos.z;
        subtextEn = `MOVE BESIDE ${vip.spec.callsign} AND HOLD [E] TO FREE`;
        subtextMm = `${vip.spec.callsign} အနီးသို့သွားပြီး [E] ကိုဖိထား၍ ကယ်တင်ပါ`;
        activePathPoints = buildRiverAwarePath(playerX, playerZ, targetX, targetZ);
      } else if (spec.kind === 'DEFEND_WAVES') {
        const distToCache = Math.hypot(playerX - wx, playerZ - wz);
        const nearestHostile = findNearestAliveEnemy(wx, wz, enemies);
        if (distToCache > 24 || !nearestHostile) {
          targetX = wx;
          targetZ = wz;
          subtextEn = 'RETURN TO MUNITIONS CACHE DEFENSIVE PERIMETER';
          subtextMm = 'မဟာမိတ် ခဲယမ်းသိုလှောင်ရုံ ခံစစ်စည်းသို့ ပြန်လည်နေရာယူပါ';
          activePathPoints = buildRiverAwarePath(playerX, playerZ, targetX, targetZ);
        } else {
          targetX = nearestHostile.pos.x;
          targetZ = nearestHostile.pos.z;
          subtextEn = 'INTERCEPT INCOMING HOSTILE ASSAULT WAVE';
          subtextMm = 'ချဉ်းကပ်လာသော ရန်သူ့ထိုးစစ်လှိုင်းကို ဆီးကြိုချေမှုန်းပါ';
          activePathPoints = [
            [playerX, playerZ],
            [targetX, targetZ],
          ];
        }
      } else if (spec.kind === 'SURVIVE_TIMER') {
        const distToRuins = Math.hypot(playerX - wx, playerZ - wz);
        const nearestHostile = findNearestAliveEnemy(playerX, playerZ, enemies);
        if (distToRuins > 22 || !nearestHostile) {
          targetX = wx;
          targetZ = wz;
          subtextEn = 'HOLD POSITION INSIDE ANCIENT BRICK RUINS';
          subtextMm = 'ရှေးဟောင်းအုတ်ဘုရားပျက် ခံစစ်စည်းအတွင်း ကြံ့ကြံ့ခံပါ';
          activePathPoints = buildRiverAwarePath(playerX, playerZ, targetX, targetZ);
        } else {
          targetX = nearestHostile.pos.x;
          targetZ = nearestHostile.pos.z;
          subtextEn = 'REPEL CONVERGING SIEGE ATTACKERS';
          subtextMm = 'ဝိုင်းပတ်တိုက်ခိုက်လာသော ရန်သူများကို ချေမှုန်းပါ';
          activePathPoints = [
            [playerX, playerZ],
            [targetX, targetZ],
          ];
        }
      } else {
        targetX = wx;
        targetZ = wz;
        activePathPoints = buildRiverAwarePath(playerX, playerZ, targetX, targetZ);
      }
    }
  });

  const activeObj = requiredObjs[activeIdx];
  const dist = Math.round(Math.hypot(targetX - playerX, targetZ - playerZ));
  const bearing = computeBearingDeg(playerX, playerZ, targetX, targetZ);

  return {
    activeStepNumber: activeIdx + 1,
    totalSteps,
    headlineEn: activeObj
      ? `STEP ${activeIdx + 1}/${totalSteps}: ${activeObj.spec.title}`
      : mission.title,
    headlineMm: activeObj
      ? `အဆင့် ${activeIdx + 1}/${totalSteps} - ${activeObj.spec.titleMm}`
      : mission.titleMm,
    subtextEn,
    subtextMm,
    targetX,
    targetZ,
    distanceMeters: dist,
    bearingDeg: bearing,
    activePathPoints,
    stepWaypoints,
  };
}
