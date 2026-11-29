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
  marchInTimer: number;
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

export interface WaveDeploymentOptions {
  readonly initialAllies: number;
  readonly initialEnemies: number;
  readonly waveSize: number;
  readonly waveIntervalSec: number;
}

export class EnemyAISystem {
  public readonly bots: EnemyBot[] = [];
  private allowBotRespawn = false;
  private botRespawnDelaySec = 5.0;

  // Staggered reinforcement wave deployment state (prevents spawning all 50v50 at once!)
  private wavePlayerFaction: FactionId = 'EAO';
  private waveEnemyFaction: FactionId = 'TATMADAW';
  private pendingAlliesRemaining = 0;
  private pendingEnemiesRemaining = 0;
  private spawnedAlliesCount = 0;
  private spawnedEnemiesCount = 0;
  private waveSize = 10;
  private waveIntervalSec = 10.0;
  private waveTimer = 0;
  private isLargeScaleBattle = false;

  public constructor(
    private readonly assets: AssetRegistry,
    private readonly sceneRoot: THREE.Group
  ) {}

  public configureRespawn(enabled: boolean, delaySec = 5.0): void {
    this.allowBotRespawn = enabled;
    this.botRespawnDelaySec = delaySec;
  }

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
    mapDef: TacticalMapDefinition,
    waveOptions?: WaveDeploymentOptions
  ): void {
    this.clearBots();
    const enemyFaction: FactionId = playerFaction === 'TATMADAW' ? 'EAO' : 'TATMADAW';
    this.wavePlayerFaction = playerFaction;
    this.waveEnemyFaction = enemyFaction;
    this.isLargeScaleBattle = alliesCount + enemiesCount > 50;

    const initialAllies = waveOptions
      ? Math.min(alliesCount, waveOptions.initialAllies)
      : alliesCount;
    const initialEnemies = waveOptions
      ? Math.min(enemiesCount, waveOptions.initialEnemies)
      : enemiesCount;

    this.spawnFactionGroup(playerFaction, true, initialAllies, mapDef, this.isLargeScaleBattle, 0);
    this.spawnFactionGroup(enemyFaction, false, initialEnemies, mapDef, this.isLargeScaleBattle, 0);

    this.spawnedAlliesCount = initialAllies;
    this.spawnedEnemiesCount = initialEnemies;
    this.pendingAlliesRemaining = Math.max(0, alliesCount - initialAllies);
    this.pendingEnemiesRemaining = Math.max(0, enemiesCount - initialEnemies);
    this.waveSize = waveOptions?.waveSize ?? 10;
    this.waveIntervalSec = waveOptions?.waveIntervalSec ?? 10.0;
    this.waveTimer = this.waveIntervalSec;
  }

  private spawnFactionGroup(
    faction: FactionId,
    isAllyToPlayer: boolean,
    count: number,
    mapDef: TacticalMapDefinition,
    isLargeScaleBattle = false,
    startIndex = 0
  ): void {
    const spawns = mapDef.spawns.filter((s) => s.team === faction);
    const callsigns = faction === 'TATMADAW' ? TATMADAW_CALLSIGNS : EAO_CALLSIGNS;
    const roleRoster = faction === 'TATMADAW' ? TATMADAW_ROLE_ROSTER : EAO_ROLE_ROSTER;

    for (let localIdx = 0; localIdx < count; localIdx++) {
      const i = startIndex + localIdx;
      const role = roleRoster[i % roleRoster.length];
      const route =
        mapDef.patrolRoutes[(i + (faction === 'TATMADAW' ? 2 : 0)) % mapDef.patrolRoutes.length];
      const sp = spawns[i % spawns.length];
      const rig = new OperatorRigVisual(this.assets, faction, isAllyToPlayer, role);
      // In 50v50 mass battles, keep shadow-casting on vanguard soldiers only so WebGL shadow pass stays smooth at 60 FPS
      if (isLargeScaleBattle && i >= 12) {
        rig.root.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = false;
          }
        });
      }
      this.sceneRoot.add(rig.root);

      const colsPerRow = 5;
      const col = (localIdx % colsPerRow) - 2;
      const rank = Math.floor(localIdx / colsPerRow);
      // Spawn EVERY soldier cleanly at their own Faction Respawn Base in compact wave formation
      const offsetBack = faction === 'TATMADAW' ? rank * 2.4 : -rank * 2.4;
      const rawX = THREE.MathUtils.clamp(sp.pos[0] + offsetBack + ((localIdx % 3) - 1) * 1.2, -135, 135);
      const rawZ = THREE.MathUtils.clamp(sp.pos[2] + col * 2.4 + (rank % 2) * 0.8, -118, 135);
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

      const basePrefix = faction === 'TATMADAW' ? 'MM' : 'EAO';
      const callsign =
        i < callsigns.length
          ? callsigns[i]
          : `${basePrefix}-${role.slice(0, 3)}-${String(i + 1).padStart(2, '0')}`;

      this.bots.push({
        id: `${faction.toLowerCase()}_${i + 1}`,
        callsign,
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
        fireCooldown: 0.9 + Math.random() * 1.1,
        rocketCooldown: 14.0 + Math.random() * 10.0,
        burstRemaining: 0,
        reactionTimer: 0.65,
        reloadTimer: 0,
        respawnTimer: 0,
        marchInTimer: isLargeScaleBattle ? 2.5 + (rank % 2) * 0.6 : 0,
        perceptionTimer: (i % 12) * 0.03,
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
    this.pendingAlliesRemaining = 0;
    this.pendingEnemiesRemaining = 0;
    this.spawnedAlliesCount = 0;
    this.spawnedEnemiesCount = 0;
    this.waveTimer = 0;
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
      bot.respawnTimer = this.botRespawnDelaySec;
      bot.cachedTarget = null;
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

    // Balanced rainforest sight range (~82m) so armies engage decisively as they close across the valley
    const maxSight = 82;
    const maxSightSq = maxSight * maxSight;

    // Gather closest candidates first and raycast only top-4 nearest (10x faster in 50v50 battles!)
    const candidates: Array<{
      kind: 'PLAYER' | 'BOT';
      bot: EnemyBot | null;
      eyePos: THREE.Vector3;
      distSq: number;
    }> = [];

    for (const other of this.bots) {
      if (other.state === 'DEAD' || other.faction === bot.faction) continue;
      const dx = other.pos.x - botEye.x;
      const dz = other.pos.z - botEye.z;
      const dSq = dx * dx + dz * dz;
      if (dSq > maxSightSq) continue;
      candidates.push({
        kind: 'BOT',
        bot: other,
        eyePos: new THREE.Vector3(
          other.pos.x,
          other.pos.y + (other.crouched ? 1.15 : 1.58),
          other.pos.z
        ),
        distSq: dSq,
      });
    }

    if (!bot.isAllyToPlayer && playerAlive) {
      const dx = playerEyePos.x - botEye.x;
      const dz = playerEyePos.z - botEye.z;
      const dSq = dx * dx + dz * dz;
      if (dSq <= maxSightSq) {
        candidates.push({
          kind: 'PLAYER',
          bot: null,
          eyePos: playerEyePos,
          distSq: dSq,
        });
      }
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => a.distSq - b.distSq);

    const maxChecks = this.bots.length > 45 ? 4 : 8;
    const checkCount = Math.min(candidates.length, maxChecks);
    for (let i = 0; i < checkCount; i++) {
      const c = candidates[i];
      const toT = c.eyePos.clone().sub(botEye);
      const dist = toT.length();
      const dir = toT.divideScalar(Math.max(dist, 0.001));
      if (physics.castWorldRay(botEye, dir, dist - 0.5) === null) {
        return { kind: c.kind, bot: c.bot, eyePos: c.eyePos, distance: dist };
      }
    }

    return null;
  }

  private respawnBot(bot: EnemyBot, mapDef: TacticalMapDefinition): void {
    const spawns = mapDef.spawns.filter((s) => s.team === bot.faction);
    const sp = spawns[Math.floor(Math.random() * spawns.length)] ?? mapDef.spawns[0];
    const jitterX = (Math.random() - 0.5) * 6.0;
    const jitterZ = (Math.random() - 0.5) * 6.0;
    const rx = THREE.MathUtils.clamp(sp.pos[0] + jitterX, -135, 135);
    const rz = THREE.MathUtils.clamp(sp.pos[2] + jitterZ, -118, 135);
    const ry = sampleWalkableSurfaceHeight(rx, rz);

    bot.pos.set(rx, ry, rz);
    bot.yaw = sp.yaw;
    bot.hp = bot.maxHp;
    bot.ammoInMag = bot.magCapacity;
    bot.state = 'PATROL';
    bot.crouched = false;
    bot.investigateTarget = null;
    bot.coverTarget = null;
    bot.cachedTarget = null;
    bot.burstRemaining = 0;
    bot.reloadTimer = 0;
    bot.fireCooldown = 1.0 + Math.random() * 0.9;
    bot.rocketCooldown = 16.0 + Math.random() * 8.0;
    bot.reactionTimer = 0.65;
    bot.respawnTimer = 0;
    bot.marchInTimer = 2.2;
    bot.perceptionTimer = 0.12 + Math.random() * 0.16;
    bot.rig.resetAfterRespawn();
    bot.rig.root.position.copy(bot.pos);
    bot.rig.root.rotation.y = bot.yaw;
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
      callsign: string,
      weaponId?: 'rpg7_launcher' | 'm79_launcher'
    ) => void
  ): void {
    // Deploy staggered reinforcement waves cleanly over time (never dumping 50 soldiers at once!)
    if (this.pendingAlliesRemaining > 0 || this.pendingEnemiesRemaining > 0) {
      this.waveTimer -= dt;
      if (this.waveTimer <= 0) {
        this.waveTimer = this.waveIntervalSec;
        const deployAllies = Math.min(this.waveSize, this.pendingAlliesRemaining);
        const deployEnemies = Math.min(this.waveSize, this.pendingEnemiesRemaining);
        if (deployAllies > 0) {
          this.spawnFactionGroup(
            this.wavePlayerFaction,
            true,
            deployAllies,
            mapDef,
            this.isLargeScaleBattle,
            this.spawnedAlliesCount
          );
          this.spawnedAlliesCount += deployAllies;
          this.pendingAlliesRemaining -= deployAllies;
        }
        if (deployEnemies > 0) {
          this.spawnFactionGroup(
            this.waveEnemyFaction,
            false,
            deployEnemies,
            mapDef,
            this.isLargeScaleBattle,
            this.spawnedEnemiesCount
          );
          this.spawnedEnemiesCount += deployEnemies;
          this.pendingEnemiesRemaining -= deployEnemies;
        }
      }
    }

    const isLargeScale = this.bots.length > 45;

    for (const bot of this.bots) {
      if (bot.state === 'DEAD') {
        if (this.allowBotRespawn) {
          bot.respawnTimer -= dt;
          if (bot.respawnTimer <= 0) {
            this.respawnBot(bot, mapDef);
            continue;
          }
        }
        bot.rig.updateAnimation(dt, bot.pos, bot.yaw, 0, false, true, false, false);
        continue;
      }

      bot.fireCooldown = Math.max(0, bot.fireCooldown - dt);
      bot.rocketCooldown = Math.max(0, bot.rocketCooldown - dt);
      bot.marchInTimer = Math.max(0, bot.marchInTimer - dt);
      bot.perceptionTimer -= dt;
      if (
        bot.perceptionTimer <= 0 ||
        (bot.cachedTarget?.bot && bot.cachedTarget.bot.state === 'DEAD') ||
        (bot.cachedTarget?.kind === 'PLAYER' && !playerAlive)
      ) {
        bot.perceptionTimer = isLargeScale
          ? 0.3 + Math.random() * 0.16
          : 0.14 + Math.random() * 0.05;
        bot.cachedTarget =
          bot.marchInTimer > 0
            ? null
            : this.acquireBestTarget(bot, playerEyePos, playerAlive, physics);
      }
      const target = bot.marchInTimer > 0 ? null : bot.cachedTarget;

      let moveSpeed = 0;

      switch (bot.state) {
        case 'PATROL': {
          bot.crouched = false;
          if (target) {
            bot.state = 'ATTACK';
            // Sharp, disciplined aim-acquisition timing (equalized for allies & enemies)
            bot.reactionTimer = 0.48;
            break;
          }
          // Both armies march out from their Respawn Points toward the valley & river bridges to meet!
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
          if (nearestHostile && nearestDistSq < 185 * 185) {
            moveSpeed = this.steerToward(bot, nearestHostile.pos, 3.25, dt, physics);
            break;
          }
          const wp = bot.route.waypoints[bot.waypointIdx];
          const wpVec = new THREE.Vector3(wp[0], wp[1], wp[2]);
          moveSpeed = this.steerToward(bot, wpVec, 3.1, dt, physics);
          if (Math.hypot(bot.pos.x - wpVec.x, bot.pos.z - wpVec.z) < 1.8) {
            bot.waypointIdx = (bot.waypointIdx + 1) % bot.route.waypoints.length;
          }
          break;
        }

        case 'INVESTIGATE': {
          bot.crouched = false;
          if (target) {
            bot.state = 'ATTACK';
            bot.reactionTimer = 0.52;
            break;
          }
          if (!bot.investigateTarget) {
            bot.state = 'PATROL';
            break;
          }
          moveSpeed = this.steerToward(bot, bot.investigateTarget, 3.45, dt, physics);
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
          moveSpeed = this.steerToward(bot, bot.coverTarget, 4.2, dt, physics);
          if (Math.hypot(bot.pos.x - bot.coverTarget.x, bot.pos.z - bot.coverTarget.z) < 1.5) {
            bot.crouched = bot.coverCrouch;
            if (bot.ammoInMag < 10) {
              bot.state = 'RELOAD';
              bot.reloadTimer = 2.4;
            } else {
              bot.state = 'ATTACK';
              bot.reactionTimer = 0.55;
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
            bot.reloadTimer = bot.role === 'SUPPORT' ? 2.9 : 2.35;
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
          bot.yaw = lerpAngle(bot.yaw, desiredYaw, Math.min(1, dt * 8.5));

          if (target.distance > 28) {
            moveSpeed = this.steerToward(bot, bot.investigateTarget, 2.75, dt, physics);
          } else if (target.distance > 9.0 && bot.hp < 75) {
            bot.crouched = true;
          } else if (target.distance >= 8.0 && target.distance <= 36.0) {
            // Active tactical combat strafing so enemy & allied soldiers aren't static targets!
            bot.crouched = false;
            const strafeSign = (Math.floor(bot.rocketCooldown * 0.5) + bot.ammoInMag) % 2 === 0 ? 1 : -1;
            const len = Math.max(0.1, Math.hypot(dx, dz));
            const strafeGoal = new THREE.Vector3(
              bot.pos.x + (-dz / len) * strafeSign * 3.0,
              bot.pos.y,
              bot.pos.z + (dx / len) * strafeSign * 3.0
            );
            moveSpeed = this.steerToward(bot, strafeGoal, 2.15, dt, physics);
          } else {
            bot.crouched = false;
          }

          bot.reactionTimer = Math.max(0, bot.reactionTimer - dt);

          // Combined-Arms Explosive Ordnance on BOTH Factions:
          //  - HEAVY fires RPG-7 HEAT rockets at 13–78m
          //  - SQUAD_LEADER & AIR_FORCE lob arcing M79 40mm HE grenades over cover at 12–52m
          if (
            bot.role === 'HEAVY' &&
            bot.rocketCooldown <= 0 &&
            bot.reactionTimer <= 0 &&
            target.distance >= 13.0 &&
            target.distance <= 78.0 &&
            onBotLaunchRocket
          ) {
            const muzzle = new THREE.Vector3(bot.pos.x, bot.pos.y + 1.48, bot.pos.z);
            const aimFeet = new THREE.Vector3(target.eyePos.x, target.eyePos.y - 0.65, target.eyePos.z);
            const dir = aimFeet.sub(muzzle).normalize();
            bot.rig.triggerMuzzleFlash();
            audio.play3D('rpg_launch', muzzle, 1.05, 8.0, 145.0, 0.03);
            onBotLaunchRocket(muzzle, dir, bot.faction, bot.callsign, 'rpg7_launcher');
            bot.rocketCooldown = 12.5 + Math.random() * 6.0;
            bot.fireCooldown = 1.6;
            break;
          } else if (
            (bot.role === 'SQUAD_LEADER' || bot.role === 'AIR_FORCE') &&
            bot.rocketCooldown <= 0 &&
            bot.reactionTimer <= 0 &&
            target.distance >= 12.0 &&
            target.distance <= 52.0 &&
            onBotLaunchRocket
          ) {
            const muzzle = new THREE.Vector3(bot.pos.x, bot.pos.y + 1.45, bot.pos.z);
            const aimPt = new THREE.Vector3(target.eyePos.x, target.eyePos.y - 0.4, target.eyePos.z);
            const dir = aimPt.sub(muzzle).normalize();
            // Ballistic 40mm loft arc so M79 grenades drop behind cover & trenches
            dir.y += 0.22 + target.distance * 0.0044;
            dir.normalize();
            bot.rig.triggerMuzzleFlash();
            audio.play3D('m79_thump', muzzle, 0.95, 7.0, 120.0, 0.04);
            onBotLaunchRocket(muzzle, dir, bot.faction, bot.callsign, 'm79_launcher');
            bot.rocketCooldown = 14.5 + Math.random() * 6.5;
            bot.fireCooldown = 1.5;
            break;
          }

          if (bot.reactionTimer <= 0 && bot.fireCooldown <= 0) {
            if (bot.burstRemaining <= 0) {
              bot.burstRemaining =
                bot.role === 'SUPPORT'
                  ? 4 + Math.floor(Math.random() * 2)
                  : 3 + Math.floor(Math.random() * 2);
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
            const cadence = bot.role === 'SUPPORT' ? 0.135 : 0.185;
            bot.fireCooldown = bot.burstRemaining > 0 ? cadence : 1.25 + Math.random() * 0.7;
          }
          break;
        }
      }

      const targetGroundY = sampleWalkableSurfaceHeight(bot.pos.x, bot.pos.z);
      bot.pos.y = THREE.MathUtils.damp(bot.pos.y, targetGroundY, 18.0, dt);

      const distToPlayerSq = bot.pos.distanceToSquared(playerEyePos);
      bot.rig.updateAnimation(
        dt,
        bot.pos,
        bot.yaw,
        moveSpeed,
        bot.crouched,
        false,
        bot.state === 'ATTACK',
        bot.state === 'RELOAD',
        distToPlayerSq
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
      bot.role === 'SQUAD_LEADER' ? 0.85 : bot.role === 'SUPPORT' ? 1.02 : 0.94;
    // Tough, sharp, 100% symmetric combat accuracy & damage across both Allied and Enemy soldiers
    const spread =
      (0.032 + Math.min(0.056, target.distance * 0.00085)) * roleAccuracyBonus;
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

    if (hitError < 0.48) {
      const dmg = Math.max(8, Math.round(13 - target.distance * 0.06));
      if (target.kind === 'PLAYER') {
        onPlayerHit(dmg, bot.pos.clone(), bot.callsign, bot.faction);
      } else if (target.bot) {
        const headshot = Math.random() < 0.16;
        const finalDmg = headshot ? Math.round(dmg * 1.6) : dmg;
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
