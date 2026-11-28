import * as THREE from 'three';
import type { AssetRegistry } from '../renderer/AssetRegistry';
import type { TacticalMapDefinition, PatrolRoute } from '../map/MapTypes';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { SpatialAudioEngine, SoundId } from '../audio/SpatialAudioEngine';
import type { MapRenderer } from '../renderer/MapRenderer';
import type {
  FactionId,
  HitboxRegion,
  MinimapEntity,
  SoldierRole,
  SquadRoleMemberStatus,
} from '../../contracts/game.contracts';
import { OperatorRigVisual } from '../combat/OperatorRigVisual';
import {
  LANDMARKS,
  sampleRiverCenterX,
  sampleWalkableSurfaceHeight,
} from '../map/TerrainHeightfield';

export type AIState = 'PATROL' | 'INVESTIGATE' | 'SEEK_COVER' | 'ATTACK' | 'RELOAD' | 'DEAD';

export interface EnemyBot {
  readonly id: string;
  readonly callsign: string;
  readonly faction: FactionId;
  readonly role: SoldierRole;
  readonly isAllyToPlayer: boolean;
  readonly rig: OperatorRigVisual;
  readonly pos: THREE.Vector3;
  yaw: number;
  hp: number;
  maxHp: number;
  state: AIState;
  crouched: boolean;
  ammoInMag: number;
  magCapacity: number;
  fireSound: SoundId;
  route: PatrolRoute;
  waypointIdx: number;
  investigateTarget: THREE.Vector3 | null;
  coverTarget: THREE.Vector3 | null;
  coverCrouch: boolean;
  fireCooldown: number;
  rocketCooldown: number;
  burstRemaining: number;
  reactionTimer: number;
  reloadTimer: number;
  respawnTimer: number;
  perceptionTimer: number;
  cachedTarget: PerceivedTarget | null;
  kills: number;
  deaths: number;
}

// Strictly NO AIR_FORCE in Myanmar Army (TATMADAW)
const TATMADAW_ROLE_ROSTER: readonly SoldierRole[] = [
  'SQUAD_LEADER',
  'RIFLEMAN',
  'HEAVY',
  'SUPPORT',
  'RIFLEMAN',
  'SUPPORT',
];

// EAO Forces exclusively deploy Tactical Air-Wing / UAV Bomber Operators ('AIR_FORCE')!
const EAO_ROLE_ROSTER: readonly SoldierRole[] = [
  'SQUAD_LEADER',
  'AIR_FORCE',
  'HEAVY',
  'SUPPORT',
  'RIFLEMAN',
  'AIR_FORCE',
];

const TATMADAW_CALLSIGNS = [
  'MM-LDR-01',
  'MM-RFL-02',
  'MM-HVY-03',
  'MM-SUP-04',
  'MM-RFL-05',
  'MM-SUP-06',
  'MM-LDR-07',
  'MM-RFL-08',
  'MM-HVY-09',
  'MM-SUP-10',
  'MM-RFL-11',
  'MM-SUP-12',
  'MM-LDR-13',
  'MM-RFL-14',
  'MM-HVY-15',
  'MM-SUP-16',
  'MM-RFL-17',
  'MM-SUP-18',
  'MM-LDR-19',
  'MM-RFL-20',
  'MM-HVY-21',
  'MM-SUP-22',
  'MM-RFL-23',
  'MM-SUP-24',
] as const;

const EAO_CALLSIGNS = [
  'EAO-CMD-01',
  'EAO-AIR-02',
  'EAO-HVY-03',
  'EAO-MG-04',
  'EAO-RGR-05',
  'EAO-UAV-06',
  'EAO-CMD-07',
  'EAO-AIR-08',
  'EAO-HVY-09',
  'EAO-MG-10',
  'EAO-RGR-11',
  'EAO-UAV-12',
  'EAO-CMD-13',
  'EAO-AIR-14',
  'EAO-HVY-15',
  'EAO-MG-16',
  'EAO-RGR-17',
  'EAO-UAV-18',
  'EAO-CMD-19',
  'EAO-AIR-20',
  'EAO-HVY-21',
  'EAO-MG-22',
  'EAO-RGR-23',
  'EAO-UAV-24',
] as const;

interface PerceivedTarget {
  readonly kind: 'PLAYER' | 'BOT';
  readonly bot: EnemyBot | null;
  readonly eyePos: THREE.Vector3;
  readonly distance: number;
}

export class EnemyAISystem {
  public readonly bots: EnemyBot[] = [];

  public constructor(
    private readonly assets: AssetRegistry,
    private readonly sceneRoot: THREE.Group
  ) {}

  public spawnBots(
    count: number,
    mapDef: TacticalMapDefinition,
    playerFaction: FactionId = 'EAO'
  ): void {
    this.spawnTeamSquads(playerFaction, 0, count, mapDef);
  }

  public spawnTeamSquads(
    playerFaction: FactionId,
    alliesCount: number,
    enemiesCount: number,
    mapDef: TacticalMapDefinition
  ): void {
    this.clearBots();
    const enemyFaction: FactionId = playerFaction === 'TATMADAW' ? 'EAO' : 'TATMADAW';

    this.spawnFactionGroup(playerFaction, true, alliesCount, mapDef);
    this.spawnFactionGroup(enemyFaction, false, enemiesCount, mapDef);
  }

  private spawnFactionGroup(
    faction: FactionId,
    isAllyToPlayer: boolean,
    count: number,
    mapDef: TacticalMapDefinition
  ): void {
    const spawns = mapDef.spawns.filter((s) => s.team === faction);
    const callsigns = faction === 'TATMADAW' ? TATMADAW_CALLSIGNS : EAO_CALLSIGNS;
    const roleRoster = faction === 'TATMADAW' ? TATMADAW_ROLE_ROSTER : EAO_ROLE_ROSTER;

    for (let i = 0; i < count; i++) {
      const role = roleRoster[i % roleRoster.length];
      const route =
        mapDef.patrolRoutes[(i + (faction === 'TATMADAW' ? 2 : 0)) % mapDef.patrolRoutes.length];
      const sp = spawns[i % spawns.length];
      const rig = new OperatorRigVisual(this.assets, faction, isAllyToPlayer, role);
      this.sceneRoot.add(rig.root);

      const col = (i % 5) - 2;
      const rank = Math.floor(i / 5);
      const jitterX = col * 4.2 + (rank % 2) * 1.4;
      const jitterZ = rank * (faction === 'TATMADAW' ? 3.8 : -3.8);
      const wpAnchor = route.waypoints[(i + rank) % route.waypoints.length];
      // Deploy first vanguard squad with player, and deploy remaining allied squads onto forward assault lanes!
      const useForwardLane = !isAllyToPlayer || i >= 5;
      const sideBiasX = isAllyToPlayer ? (faction === 'TATMADAW' ? 9.0 : -9.0) : 0;
      const rawX = useForwardLane
        ? wpAnchor[0] + sideBiasX + jitterX * 0.72
        : sp.pos[0] + col * 3.2;
      const rawZ = useForwardLane
        ? wpAnchor[2] + jitterZ * 0.65
        : sp.pos[2] + (faction === 'TATMADAW' ? -2.5 : 2.5) + rank * 2.4;
      const groundY = sampleWalkableSurfaceHeight(rawX, rawZ);
      const startPos = new THREE.Vector3(rawX, groundY, rawZ);

      rig.root.position.copy(startPos);

      const maxHp = role === 'HEAVY' ? 115 : role === 'SUPPORT' || role === 'AIR_FORCE' ? 105 : 100;
      const magCapacity = role === 'SUPPORT' ? 60 : 30;
      const fireSound: SoundId =
        role === 'SUPPORT'
          ? faction === 'TATMADAW'
            ? 'lmg_fire'
            : 'pkm_fire'
          : faction === 'TATMADAW'
            ? 'ma1_fire'
            : 'ak_fire';

      this.bots.push({
        id: `${faction.toLowerCase()}_${i + 1}`,
        callsign: callsigns[i % callsigns.length],
        faction,
        role,
        isAllyToPlayer,
        rig,
        pos: startPos,
        yaw: sp.yaw,
        hp: maxHp,
        maxHp,
        state: 'PATROL',
        crouched: false,
        ammoInMag: magCapacity,
        magCapacity,
        fireSound,
        route,
        waypointIdx: (i + 1) % route.waypoints.length,
        investigateTarget: null,
        coverTarget: null,
        coverCrouch: false,
        fireCooldown: 0.35 + Math.random() * 0.45,
        rocketCooldown: 3.5 + Math.random() * 4.5,
        burstRemaining: 0,
        reactionTimer: 0.28,
        reloadTimer: 0,
        respawnTimer: 0,
        perceptionTimer: (i % 5) * 0.03,
        cachedTarget: null,
        kills: 0,
        deaths: 0,
      });
    }
  }

  public clearBots(): void {
    for (const b of this.bots) {
      this.sceneRoot.remove(b.rig.root);
    }
    this.bots.length = 0;
  }

  public hasAliveEaoAirForce(): boolean {
    return this.bots.some((b) => b.faction === 'EAO' && b.role === 'AIR_FORCE' && b.state !== 'DEAD');
  }

  public notifySoundStimulus(
    soundOrigin: THREE.Vector3,
    radiusMeters: number,
    sourceFaction?: FactionId
  ): void {
    const rSq = radiusMeters * radiusMeters;
    for (const bot of this.bots) {
      if (sourceFaction && bot.faction === sourceFaction) continue;
      if (bot.state === 'DEAD' || bot.state === 'ATTACK' || bot.state === 'SEEK_COVER') continue;
      if (bot.pos.distanceToSquared(soundOrigin) <= rSq) {
        bot.investigateTarget = soundOrigin.clone();
        bot.state = 'INVESTIGATE';
      }
    }
  }

  /**
   * Tactical Squad Radio Callout: rallies allied AI soldiers toward active enemy contact!
   */
  public notifyAlliedCombatCallout(
    threatPos: THREE.Vector3,
    radiusMeters: number,
    alliedFaction: FactionId
  ): void {
    const rSq = radiusMeters * radiusMeters;
    for (const bot of this.bots) {
      if (bot.faction !== alliedFaction || bot.state === 'DEAD') continue;
      if (bot.state === 'ATTACK' || bot.state === 'SEEK_COVER') continue;
      if (bot.pos.distanceToSquared(threatPos) <= rSq) {
        bot.investigateTarget = threatPos.clone();
        bot.state = 'INVESTIGATE';
      }
    }
  }

  public applyDamageToBot(
    bot: EnemyBot,
    damage: number,
    _region: HitboxRegion,
    attackerPos: THREE.Vector3,
    mapDef: TacticalMapDefinition,
    physics: PhysicsWorld,
    explosiveBlastOrigin?: THREE.Vector3
  ): { fatal: boolean } {
    if (bot.state === 'DEAD') return { fatal: false };

    bot.hp = Math.max(0, bot.hp - damage);
    bot.rig.triggerFlinch();

    if (bot.hp <= 0) {
      bot.state = 'DEAD';
      bot.deaths += 1;
      bot.respawnTimer = 4.5;
      if (explosiveBlastOrigin) {
        bot.rig.triggerExplosiveBlast(explosiveBlastOrigin);
      }
      return { fatal: true };
    }

    if (bot.hp < 52 && bot.state !== 'SEEK_COVER') {
      const cover = this.findTacticalCover(bot.pos, attackerPos, mapDef, physics);
      if (cover) {
        bot.coverTarget = new THREE.Vector3(cover.pos[0], cover.pos[1], cover.pos[2]);
        bot.coverCrouch = cover.crouchCover;
        bot.state = 'SEEK_COVER';
      } else {
        bot.state = 'ATTACK';
      }
    } else if (bot.state === 'PATROL' || bot.state === 'INVESTIGATE') {
      bot.investigateTarget = attackerPos.clone();
      bot.state = 'ATTACK';
      bot.reactionTimer = 0.18;
    }

    return { fatal: false };
  }

  private findTacticalCover(
    botPos: THREE.Vector3,
    threatPos: THREE.Vector3,
    mapDef: TacticalMapDefinition,
    physics: PhysicsWorld
  ): { pos: readonly [number, number, number]; crouchCover: boolean } | null {
    let best: { pos: readonly [number, number, number]; crouchCover: boolean } | null = null;
    let bestScore = Infinity;

    for (const node of mapDef.coverNodes) {
      const nPos = new THREE.Vector3(node.pos[0], node.pos[1] + 0.9, node.pos[2]);
      const dist = botPos.distanceTo(nPos);
      if (dist > 38) continue;

      const toThreat = threatPos.clone().sub(nPos);
      const threatDist = toThreat.length();
      if (threatDist < 4) continue;
      toThreat.normalize();

      const hit = physics.castWorldRay(nPos, toThreat, threatDist - 0.8);
      if (hit !== null && dist < bestScore) {
        bestScore = dist;
        best = node;
      }
    }
    return best;
  }

  private acquireBestTarget(
    bot: EnemyBot,
    playerEyePos: THREE.Vector3,
    playerAlive: boolean,
    physics: PhysicsWorld
  ): PerceivedTarget | null {
    const botEye = new THREE.Vector3(
      bot.pos.x,
      bot.pos.y + (bot.crouched ? 1.15 : 1.62),
      bot.pos.z
    );
    const botFwd = new THREE.Vector3(-Math.sin(bot.yaw), 0, -Math.cos(bot.yaw));

    let best: PerceivedTarget | null = null;

    const maxSight = bot.isAllyToPlayer ? 112 : 95;

    const checkCandidate = (
      kind: 'PLAYER' | 'BOT',
      candBot: EnemyBot | null,
      targetEye: THREE.Vector3
    ): void => {
      const toT = targetEye.clone().sub(botEye);
      const dist = toT.length();
      if (dist > maxSight || (best && dist >= best.distance)) return;

      const dir = toT.divideScalar(Math.max(dist, 0.001));
      // Allied platoon maintains 360° radio-linked combat awareness; enemies in PATROL have forward vision cone
      if (!bot.isAllyToPlayer && dist > 8.5 && bot.state === 'PATROL') {
        const horiz = new THREE.Vector3(dir.x, 0, dir.z).normalize();
        if (botFwd.dot(horiz) < -0.2) return;
      }

      if (physics.castWorldRay(botEye, dir, dist - 0.5) === null) {
        best = { kind, bot: candBot, eyePos: targetEye, distance: dist };
      }
    };

    for (const other of this.bots) {
      if (other.state === 'DEAD' || other.faction === bot.faction) continue;
      const otherEye = new THREE.Vector3(
        other.pos.x,
        other.pos.y + (other.crouched ? 1.15 : 1.58),
        other.pos.z
      );
      checkCandidate('BOT', other, otherEye);
    }

    if (!bot.isAllyToPlayer && playerAlive) {
      checkCandidate('PLAYER', null, playerEyePos);
    }

    return best;
  }

  public update(
    dt: number,
    playerEyePos: THREE.Vector3,
    playerAlive: boolean,
    mapDef: TacticalMapDefinition,
    physics: PhysicsWorld,
    audio: SpatialAudioEngine,
    mapRenderer: MapRenderer,
    onPlayerHit: (
      damage: number,
      botOrigin: THREE.Vector3,
      botCallsign: string,
      botFaction: FactionId
    ) => void,
    onBotKilledBot?: (killer: EnemyBot, victim: EnemyBot, headshot: boolean) => void,
    onBotLaunchRocket?: (
      origin: THREE.Vector3,
      dir: THREE.Vector3,
      faction: FactionId,
      callsign: string
    ) => void
  ): void {
    for (const bot of this.bots) {
      if (bot.state === 'DEAD') {
        // Permanent KIA: once a soldier is dead, he NEVER revives!
        bot.rig.updateAnimation(dt, bot.pos, bot.yaw, 0, false, true, false, false);
        continue;
      }

      bot.fireCooldown = Math.max(0, bot.fireCooldown - dt);
      bot.rocketCooldown = Math.max(0, bot.rocketCooldown - dt);
      bot.perceptionTimer -= dt;
      if (
        bot.perceptionTimer <= 0 ||
        (bot.cachedTarget?.bot && bot.cachedTarget.bot.state === 'DEAD') ||
        (bot.cachedTarget?.kind === 'PLAYER' && !playerAlive)
      ) {
        bot.perceptionTimer = 0.12 + (Math.random() * 0.04);
        bot.cachedTarget = this.acquireBestTarget(bot, playerEyePos, playerAlive, physics);
      }
      const target = bot.cachedTarget;

      let moveSpeed = 0;

      switch (bot.state) {
        case 'PATROL': {
          bot.crouched = false;
          if (target) {
            bot.state = 'ATTACK';
            bot.reactionTimer = bot.isAllyToPlayer ? 0.14 : 0.28;
            break;
          }
          // Allied soldiers actively seek out nearest surviving enemy squad if none are in immediate sight!
          if (bot.isAllyToPlayer) {
            let nearestHostile: EnemyBot | null = null;
            let nearestDistSq = Infinity;
            for (const other of this.bots) {
              if (other.state === 'DEAD' || other.faction === bot.faction) continue;
              const dSq = bot.pos.distanceToSquared(other.pos);
              if (dSq < nearestDistSq) {
                nearestDistSq = dSq;
                nearestHostile = other;
              }
            }
            if (nearestHostile && nearestDistSq < 150 * 150) {
              moveSpeed = this.steerToward(bot, nearestHostile.pos, 3.85, dt, physics);
              break;
            }
          }
          const wp = bot.route.waypoints[bot.waypointIdx];
          const wpVec = new THREE.Vector3(wp[0], wp[1], wp[2]);
          moveSpeed = this.steerToward(bot, wpVec, 3.35, dt, physics);
          if (Math.hypot(bot.pos.x - wpVec.x, bot.pos.z - wpVec.z) < 1.8) {
            bot.waypointIdx = (bot.waypointIdx + 1) % bot.route.waypoints.length;
          }
          break;
        }

        case 'INVESTIGATE': {
          bot.crouched = false;
          if (target) {
            bot.state = 'ATTACK';
            bot.reactionTimer = 0.2;
            break;
          }
          if (!bot.investigateTarget) {
            bot.state = 'PATROL';
            break;
          }
          moveSpeed = this.steerToward(bot, bot.investigateTarget, 4.1, dt, physics);
          if (
            Math.hypot(bot.pos.x - bot.investigateTarget.x, bot.pos.z - bot.investigateTarget.z) <
            2.2
          ) {
            bot.investigateTarget = null;
            bot.state = 'PATROL';
          }
          break;
        }

        case 'SEEK_COVER': {
          if (!bot.coverTarget) {
            bot.state = 'ATTACK';
            break;
          }
          moveSpeed = this.steerToward(bot, bot.coverTarget, 4.95, dt, physics);
          if (Math.hypot(bot.pos.x - bot.coverTarget.x, bot.pos.z - bot.coverTarget.z) < 1.5) {
            bot.crouched = bot.coverCrouch;
            if (bot.ammoInMag < 10) {
              bot.state = 'RELOAD';
              bot.reloadTimer = 2.1;
            } else {
              bot.state = 'ATTACK';
              bot.reactionTimer = 0.22;
            }
          }
          break;
        }

        case 'RELOAD': {
          bot.crouched = true;
          bot.reloadTimer -= dt;
          if (bot.reloadTimer <= 0) {
            bot.ammoInMag = bot.magCapacity;
            bot.crouched = false;
            bot.state = target ? 'ATTACK' : 'PATROL';
          }
          break;
        }

        case 'ATTACK': {
          if (bot.ammoInMag <= 0) {
            bot.state = 'RELOAD';
            bot.reloadTimer = bot.role === 'SUPPORT' ? 2.65 : 2.15;
            break;
          }
          if (!target) {
            bot.state = bot.investigateTarget ? 'INVESTIGATE' : 'PATROL';
            break;
          }

          bot.investigateTarget = new THREE.Vector3(target.eyePos.x, bot.pos.y, target.eyePos.z);
          const dx = target.eyePos.x - bot.pos.x;
          const dz = target.eyePos.z - bot.pos.z;
          const desiredYaw = Math.atan2(-dx, -dz);
          bot.yaw = lerpAngle(bot.yaw, desiredYaw, Math.min(1, dt * 9.5));

          if (target.distance > 26) {
            moveSpeed = this.steerToward(bot, bot.investigateTarget, 2.75, dt, physics);
          } else {
            bot.crouched = target.distance > 9.0 && bot.hp < 78;
          }

          bot.reactionTimer = Math.max(0, bot.reactionTimer - dt);

          // HEAVY Role Soldiers Fire Physical 3D RPG-7 Rockets that Explode Vehicles & Soldiers!
          if (
            bot.role === 'HEAVY' &&
            bot.rocketCooldown <= 0 &&
            bot.reactionTimer <= 0 &&
            target.distance >= 12.0 &&
            onBotLaunchRocket
          ) {
            const muzzle = new THREE.Vector3(bot.pos.x, bot.pos.y + 1.44, bot.pos.z);
            const aimFeet = new THREE.Vector3(target.eyePos.x, target.eyePos.y - 0.65, target.eyePos.z);
            const dir = aimFeet.sub(muzzle).normalize();
            bot.rig.triggerMuzzleFlash();
            audio.play3D('rpg_launch', muzzle, 1.15, 8.0, 150.0, 0.03);
            onBotLaunchRocket(muzzle, dir, bot.faction, bot.callsign);
            bot.rocketCooldown = 8.5 + Math.random() * 4.5;
            bot.fireCooldown = 1.4;
            break;
          }

          if (bot.reactionTimer <= 0 && bot.fireCooldown <= 0) {
            if (bot.burstRemaining <= 0) {
              bot.burstRemaining =
                bot.role === 'SUPPORT'
                  ? 5 + Math.floor(Math.random() * 4)
                  : 3 + Math.floor(Math.random() * 3);
            }
            this.fireBotRound(
              bot,
              target,
              mapDef,
              physics,
              audio,
              mapRenderer,
              onPlayerHit,
              onBotKilledBot
            );
            bot.burstRemaining -= 1;
            const cadence = bot.role === 'SUPPORT' ? 0.095 : 0.12;
            bot.fireCooldown = bot.burstRemaining > 0 ? cadence : 0.62 + Math.random() * 0.45;
          }
          break;
        }
      }

      const targetGroundY = sampleWalkableSurfaceHeight(bot.pos.x, bot.pos.z);
      bot.pos.y = THREE.MathUtils.damp(bot.pos.y, targetGroundY, 18.0, dt);

      bot.rig.updateAnimation(
        dt,
        bot.pos,
        bot.yaw,
        moveSpeed,
        bot.crouched,
        false,
        bot.state === 'ATTACK',
        bot.state === 'RELOAD'
      );
    }
  }

  private steerToward(
    bot: EnemyBot,
    target: THREE.Vector3,
    speed: number,
    dt: number,
    physics: PhysicsWorld
  ): number {
    let goalX = target.x;
    let goalZ = target.z;

    const riverAtBot = sampleRiverCenterX(bot.pos.z);
    const riverAtTarget = sampleRiverCenterX(goalZ);
    const botSide = bot.pos.x - riverAtBot;
    const targetSide = goalX - riverAtTarget;
    if (botSide * targetSide < -12) {
      const northDist = Math.abs(bot.pos.z - LANDMARKS.NORTH_BRIDGE_Z);
      const southDist = Math.abs(bot.pos.z - LANDMARKS.SOUTH_BRIDGE_Z);
      const bridgeZ = northDist < southDist ? LANDMARKS.NORTH_BRIDGE_Z : LANDMARKS.SOUTH_BRIDGE_Z;
      if (
        Math.abs(bot.pos.z - bridgeZ) > 2.4 ||
        Math.abs(bot.pos.x - sampleRiverCenterX(bridgeZ)) > 8.5
      ) {
        goalX = sampleRiverCenterX(bridgeZ);
        goalZ = bridgeZ;
      }
    }

    const toTarget = new THREE.Vector3(goalX - bot.pos.x, 0, goalZ - bot.pos.z);
    const dist = toTarget.length();
    if (dist < 0.08) return 0;
    toTarget.divideScalar(dist);

    const desiredYaw = Math.atan2(-toTarget.x, -toTarget.z);
    bot.yaw = lerpAngle(bot.yaw, desiredYaw, Math.min(1, dt * 8.0));

    const probeOrigin = new THREE.Vector3(bot.pos.x, bot.pos.y + 1.05, bot.pos.z);
    let moveDir = toTarget;
    const hit = physics.castWorldRay(probeOrigin, moveDir, 1.05);
    if (hit !== null && hit.normal.y < 0.55) {
      moveDir = new THREE.Vector3(-toTarget.z, 0, toTarget.x);
      const sideHit = physics.castWorldRay(probeOrigin, moveDir, 1.05);
      if (sideHit !== null && sideHit.normal.y < 0.55) {
        moveDir.negate();
      }
    }

    bot.pos.addScaledVector(moveDir, speed * dt);
    return speed;
  }

  private fireBotRound(
    bot: EnemyBot,
    target: PerceivedTarget,
    mapDef: TacticalMapDefinition,
    physics: PhysicsWorld,
    audio: SpatialAudioEngine,
    mapRenderer: MapRenderer,
    onPlayerHit: (
      damage: number,
      botOrigin: THREE.Vector3,
      botCallsign: string,
      botFaction: FactionId
    ) => void,
    onBotKilledBot?: (killer: EnemyBot, victim: EnemyBot, headshot: boolean) => void
  ): void {
    bot.ammoInMag -= 1;
    bot.rig.triggerMuzzleFlash();

    const muzzlePos = new THREE.Vector3(bot.pos.x, bot.pos.y + 1.38, bot.pos.z);
    audio.play3D(bot.fireSound, muzzlePos, 0.78, 6.0, 125.0, 0.05);
    // Broadcast gunfire stimulus so opposing AI soldiers (especially friendly allies!) converge on the fight!
    this.notifySoundStimulus(muzzlePos, 92.0, bot.faction);

    const roleAccuracyBonus =
      bot.role === 'SQUAD_LEADER' ? 0.82 : bot.role === 'SUPPORT' ? 1.08 : 0.96;
    const allyTightening = bot.isAllyToPlayer ? 0.82 : 1.0;
    const spread =
      (0.028 + Math.min(0.052, target.distance * 0.00085)) * roleAccuracyBonus * allyTightening;
    const aimPoint = target.eyePos.clone().add(
      new THREE.Vector3(
        (Math.random() - 0.5) * spread * target.distance,
        (Math.random() - 0.5) * spread * target.distance - 0.22,
        (Math.random() - 0.5) * spread * target.distance
      )
    );
    mapRenderer.spawnTracer(muzzlePos, aimPoint);

    const hitError = aimPoint.distanceTo(
      new THREE.Vector3(target.eyePos.x, target.eyePos.y - 0.32, target.eyePos.z)
    );

    if (hitError < (bot.isAllyToPlayer ? 0.62 : 0.54)) {
      const dmg = bot.isAllyToPlayer
        ? Math.max(13, Math.round(21 - target.distance * 0.07))
        : Math.max(9, Math.round(16 - target.distance * 0.08));
      if (target.kind === 'PLAYER') {
        onPlayerHit(dmg, bot.pos.clone(), bot.callsign, bot.faction);
      } else if (target.bot) {
        const headshot = Math.random() < 0.18;
        const finalDmg = headshot ? dmg * 2 : dmg;
        const res = this.applyDamageToBot(
          target.bot,
          finalDmg,
          headshot ? 'HEAD' : 'TORSO',
          bot.pos,
          mapDef,
          physics
        );
        if (res.fatal) {
          bot.kills += 1;
          onBotKilledBot?.(bot, target.bot, headshot);
        }
      }
    }
  }

  public getSquadAliveCounts(): {
    alliesAlive: number;
    alliesTotal: number;
    enemiesAlive: number;
    enemiesTotal: number;
  } {
    let alliesAlive = 0;
    let alliesTotal = 0;
    let enemiesAlive = 0;
    let enemiesTotal = 0;
    for (const b of this.bots) {
      if (b.isAllyToPlayer) {
        alliesTotal++;
        if (b.state !== 'DEAD') alliesAlive++;
      } else {
        enemiesTotal++;
        if (b.state !== 'DEAD') enemiesAlive++;
      }
    }
    return { alliesAlive, alliesTotal, enemiesAlive, enemiesTotal };
  }

  public getFriendlySquadRoles(): SquadRoleMemberStatus[] {
    const out: SquadRoleMemberStatus[] = [];
    for (const b of this.bots) {
      if (!b.isAllyToPlayer) continue;
      out.push({
        id: b.id,
        callsign: b.callsign,
        role: b.role,
        alive: b.state !== 'DEAD',
        hpPct: Math.round((b.hp / b.maxHp) * 100),
      });
    }
    return out;
  }

  public getMinimapEntities(): MinimapEntity[] {
    const list: MinimapEntity[] = [];
    for (const b of this.bots) {
      if (b.state === 'DEAD') continue;
      list.push({
        id: b.id,
        x: b.pos.x,
        z: b.pos.z,
        yaw: b.yaw,
        type: b.isAllyToPlayer ? 'ALLY' : 'HOSTILE',
        label: b.callsign,
      });
    }
    return list;
  }
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}
