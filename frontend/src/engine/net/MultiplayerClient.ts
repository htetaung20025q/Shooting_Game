import * as THREE from 'three';
import {
  WsServerPacketSchema,
  type GameModeId,
  type HitboxRegion,
  type MinimapEntity,
  type ObjectiveMarker,
  type ScoreboardRow,
  type TeamId,
  type WeaponId,
  type WsRemotePlayer,
} from '../../contracts/game.contracts';
import type { AssetRegistry } from '../renderer/AssetRegistry';
import { OperatorRigVisual } from '../combat/OperatorRigVisual';

interface PredictedInputFrame {
  seq: number;
  predictedPos: THREE.Vector3;
}

interface RemoteEntityBuffer {
  id: string;
  callsign: string;
  team: TeamId;
  rig: OperatorRigVisual;
  snapshots: Array<{ ts: number; pos: THREE.Vector3; yaw: number; stance: 'STAND' | 'CROUCH' | 'PRONE' | 'SPRINT'; hp: number }>;
  latestRaw: WsRemotePlayer;
  interpPos: THREE.Vector3;
  interpYaw: number;
}

export interface MultiplayerCallbacks {
  onServerReconcile: (authoritativeFeetPos: THREE.Vector3) => void;
  onLocalDamageTaken: (hpRemaining: number, origin: THREE.Vector3) => void;
  onHitConfirmed: (hitbox: HitboxRegion, fatal: boolean) => void;
  onKillFeed: (
    killer: string,
    killerTeam: TeamId,
    victim: string,
    victimTeam: TeamId,
    weaponId: WeaponId,
    headshot: boolean
  ) => void;
  onMatchEnded: (winnerText: string, xp: number, credits: number, mmrDelta: number) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  public connected = false;
  public selfId = '';
  public selfTeam: TeamId = 'EAO';
  public pingMs = 0;
  public tatmadawScore = 0;
  public eaoScore = 0;
  public timerSec = 480;
  public scoreLimit = 50;
  public objectives: ObjectiveMarker[] = [];

  private seq = 0;
  private readonly predictionBuffer: PredictedInputFrame[] = [];
  private readonly remoteEntities = new Map<string, RemoteEntityBuffer>();
  private pingIntervalId: number | null = null;

  public constructor(
    private readonly assets: AssetRegistry,
    private readonly sceneRoot: THREE.Group,
    private readonly callbacks: MultiplayerCallbacks
  ) {}

  public connect(matchId: string, ticket: string): void {
    this.disconnect();
    const wsBase = (import.meta.env.VITE_WS_BASE_URL ?? '').replace(/\/+$/, '');
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const origin = wsBase || `${proto}//${window.location.host}`;
    const url = `${origin}/ws/match/${encodeURIComponent(matchId)}?ticket=${encodeURIComponent(ticket)}`;
    const socket = new WebSocket(url);
    this.ws = socket;

    socket.onopen = () => {
      this.connected = true;
      this.pingIntervalId = window.setInterval(() => {
        if (this.ws?.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ t: 'ping', client_ts: Math.round(performance.now()) }));
        }
      }, 2000);
    };

    socket.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return;
      let raw: unknown;
      try {
        raw = JSON.parse(ev.data);
      } catch {
        return;
      }
      const parsed = WsServerPacketSchema.safeParse(raw);
      if (!parsed.success) return;
      this.handlePacket(parsed.data);
    };

    socket.onclose = () => {
      this.connected = false;
      if (this.pingIntervalId !== null) {
        clearInterval(this.pingIntervalId);
        this.pingIntervalId = null;
      }
    };
  }

  private handlePacket(pkt: ReturnType<typeof WsServerPacketSchema.parse>): void {
    switch (pkt.t) {
      case 'welcome': {
        this.selfId = pkt.self_id;
        this.selfTeam = pkt.team;
        this.scoreLimit = pkt.score_limit;
        break;
      }
      case 'pong': {
        this.pingMs = Math.max(1, Math.round(performance.now() - pkt.client_ts));
        break;
      }
      case 'snap': {
        this.tatmadawScore = pkt.scores.tatmadaw;
        this.eaoScore = pkt.scores.eao;
        this.timerSec = pkt.timer_s;
        this.objectives = pkt.objectives.map((o) => ({
          id: o.id,
          label: o.label,
          x: o.x,
          y: o.y,
          z: o.z,
          owner: o.owner === 'FFA' ? 'NEUTRAL' : o.owner,
          captureProgress: o.capture_progress,
        }));

        const now = performance.now();
        const activeRemoteIds = new Set<string>();

        for (const p of pkt.players) {
          if (p.id === this.selfId) {
            // Client-Side Prediction Reconciliation against authoritative server state
            const ackIdx = this.predictionBuffer.findIndex((f) => f.seq === pkt.ack_seq);
            if (ackIdx >= 0) {
              const pred = this.predictionBuffer[ackIdx].predictedPos;
              this.predictionBuffer.splice(0, ackIdx + 1);
              const authPos = new THREE.Vector3(p.pos[0], p.pos[1], p.pos[2]);
              if (pred.distanceTo(authPos) > 0.65 && p.hp > 0) {
                this.callbacks.onServerReconcile(authPos);
              }
            }
            continue;
          }

          activeRemoteIds.add(p.id);
          let remote = this.remoteEntities.get(p.id);
          if (!remote) {
            const isFriendly = p.team !== 'FFA' && p.team === this.selfTeam;
            const rig = new OperatorRigVisual(this.assets, p.team, isFriendly);
            this.sceneRoot.add(rig.root);
            remote = {
              id: p.id,
              callsign: p.callsign,
              team: p.team,
              rig,
              snapshots: [],
              latestRaw: p,
              interpPos: new THREE.Vector3(p.pos[0], p.pos[1], p.pos[2]),
              interpYaw: p.yaw,
            };
            this.remoteEntities.set(p.id, remote);
          }
          remote.latestRaw = p;
          remote.snapshots.push({
            ts: now,
            pos: new THREE.Vector3(p.pos[0], p.pos[1], p.pos[2]),
            yaw: p.yaw,
            stance: p.stance,
            hp: p.hp,
          });
          if (remote.snapshots.length > 16) remote.snapshots.shift();
        }

        // Prune disconnected players
        for (const [id, rem] of this.remoteEntities) {
          if (!activeRemoteIds.has(id)) {
            this.sceneRoot.remove(rem.rig.root);
            this.remoteEntities.delete(id);
          }
        }
        break;
      }
      case 'hit': {
        if (pkt.attacker_id === this.selfId) {
          this.callbacks.onHitConfirmed(pkt.hitbox, pkt.fatal);
        }
        if (pkt.victim_id === this.selfId) {
          this.callbacks.onLocalDamageTaken(
            pkt.hp_remaining,
            new THREE.Vector3(pkt.origin[0], pkt.origin[1], pkt.origin[2])
          );
        } else {
          const victim = this.remoteEntities.get(pkt.victim_id);
          victim?.rig.triggerFlinch();
        }
        break;
      }
      case 'kill': {
        this.callbacks.onKillFeed(
          pkt.killer_callsign,
          pkt.killer_team,
          pkt.victim_callsign,
          pkt.victim_team,
          pkt.weapon_id,
          pkt.headshot
        );
        break;
      }
      case 'end': {
        this.callbacks.onMatchEnded(
          pkt.winner_text,
          pkt.xp_gained,
          pkt.credits_gained,
          pkt.mmr_delta
        );
        break;
      }
    }
  }

  public sendInputFrame(
    dt: number,
    feetPos: THREE.Vector3,
    vel: THREE.Vector3,
    yaw: number,
    pitch: number,
    stance: 'STAND' | 'CROUCH' | 'PRONE' | 'SPRINT',
    weaponId: WeaponId
  ): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const seq = ++this.seq;
    this.predictionBuffer.push({ seq, predictedPos: feetPos.clone() });
    if (this.predictionBuffer.length > 120) this.predictionBuffer.shift();

    this.ws.send(
      JSON.stringify({
        t: 'input',
        seq,
        client_ts: Math.round(performance.now()),
        dt,
        pos: [Number(feetPos.x.toFixed(3)), Number(feetPos.y.toFixed(3)), Number(feetPos.z.toFixed(3))],
        vel: [Number(vel.x.toFixed(2)), Number(vel.y.toFixed(2)), Number(vel.z.toFixed(2))],
        yaw: Number(yaw.toFixed(4)),
        pitch: Number(pitch.toFixed(4)),
        stance,
        weapon_id: weaponId,
      })
    );
  }

  public sendFireEvent(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    weaponId: WeaponId,
    ads: boolean
  ): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(
      JSON.stringify({
        t: 'fire',
        seq: this.seq,
        shot_id: `${this.selfId}_${this.seq}_${Math.random().toString(36).slice(2, 7)}`,
        client_ts: Math.round(performance.now()),
        origin: [origin.x, origin.y, origin.z],
        dir: [direction.x, direction.y, direction.z],
        weapon_id: weaponId,
        ads,
      })
    );
  }

  public sendReloadEvent(weaponId: WeaponId): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ t: 'reload', weapon_id: weaponId }));
  }

  public sendRespawnRequest(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ t: 'respawn' }));
  }

  /**
   * 100ms Buffered Entity Interpolation for Smooth Remote Operator Rendering
   */
  public updateRemoteInterpolation(dt: number): void {
    const renderTs = performance.now() - 90;
    for (const rem of this.remoteEntities.values()) {
      const snaps = rem.snapshots;
      if (snaps.length === 0) continue;

      let targetPos = snaps[snaps.length - 1].pos;
      let targetYaw = snaps[snaps.length - 1].yaw;
      let stance = snaps[snaps.length - 1].stance;
      const isDead = snaps[snaps.length - 1].hp <= 0;

      for (let i = 0; i < snaps.length - 1; i++) {
        const a = snaps[i];
        const b = snaps[i + 1];
        if (renderTs >= a.ts && renderTs <= b.ts) {
          const alpha = (renderTs - a.ts) / Math.max(1, b.ts - a.ts);
          targetPos = a.pos.clone().lerp(b.pos, alpha);
          targetYaw = a.yaw + (b.yaw - a.yaw) * alpha;
          stance = b.stance;
          break;
        }
      }

      const prevX = rem.interpPos.x;
      const prevZ = rem.interpPos.z;
      rem.interpPos.lerp(targetPos, Math.min(1, dt * 18));
      rem.interpYaw = targetYaw;
      const speed = Math.hypot(rem.interpPos.x - prevX, rem.interpPos.z - prevZ) / Math.max(dt, 0.001);

      rem.rig.updateAnimation(
        dt,
        rem.interpPos,
        rem.interpYaw,
        speed,
        stance === 'CROUCH' || stance === 'PRONE',
        isDead
      );
    }
  }

  public raycastRemotePlayers(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    mode: GameModeId
  ): { distance: number; point: THREE.Vector3; region: HitboxRegion; playerId: string } | null {
    let closest: { distance: number; point: THREE.Vector3; region: HitboxRegion; playerId: string } | null = null;
    for (const rem of this.remoteEntities.values()) {
      if (rem.latestRaw.hp <= 0) continue;
      if (mode !== 'FFA' && rem.team === this.selfTeam) continue;
      const hit = rem.rig.intersectRay(
        origin,
        dir,
        closest ? closest.distance : maxDist,
        rem.latestRaw.stance === 'CROUCH' || rem.latestRaw.stance === 'PRONE'
      );
      if (hit && (!closest || hit.distance < closest.distance)) {
        closest = { ...hit, playerId: rem.id };
      }
    }
    return closest;
  }

  public getRemoteMinimapEntities(mode: GameModeId): MinimapEntity[] {
    const out: MinimapEntity[] = [];
    for (const rem of this.remoteEntities.values()) {
      if (rem.latestRaw.hp <= 0) continue;
      const isAlly = mode !== 'FFA' && rem.team === this.selfTeam;
      out.push({
        id: rem.id,
        x: rem.interpPos.x,
        z: rem.interpPos.z,
        yaw: rem.interpYaw,
        type: isAlly ? 'ALLY' : 'HOSTILE',
        label: rem.callsign,
      });
    }
    return out;
  }

  public getScoreboard(localCallsign: string, localStats: { kills: number; deaths: number; headshots: number; objectives: number; score: number }): ScoreboardRow[] {
    const rows: ScoreboardRow[] = [
      {
        id: this.selfId || 'local',
        callsign: localCallsign,
        team: this.selfTeam,
        kills: localStats.kills,
        deaths: localStats.deaths,
        headshots: localStats.headshots,
        objectives: localStats.objectives,
        score: localStats.score,
        pingMs: this.pingMs,
        isLocal: true,
      },
    ];
    for (const rem of this.remoteEntities.values()) {
      const r = rem.latestRaw;
      rows.push({
        id: r.id,
        callsign: r.callsign,
        team: r.team,
        kills: r.kills,
        deaths: r.deaths,
        headshots: r.headshots,
        objectives: r.objectives,
        score: r.score,
        pingMs: 24,
        isLocal: false,
      });
    }
    rows.sort((a, b) => b.score - a.score || b.kills - a.kills);
    return rows;
  }

  public disconnect(): void {
    if (this.pingIntervalId !== null) {
      clearInterval(this.pingIntervalId);
      this.pingIntervalId = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.connected = false;
    for (const rem of this.remoteEntities.values()) {
      this.sceneRoot.remove(rem.rig.root);
    }
    this.remoteEntities.clear();
    this.predictionBuffer.length = 0;
  }
}
