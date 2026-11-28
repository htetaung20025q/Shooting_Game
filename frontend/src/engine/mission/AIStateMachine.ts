import type { AIAlertState } from '../../contracts/game.contracts';

export interface AIStateMachineConfig {
  readonly sightRangeMeters: number;
  readonly closeDetectionMeters: number;
  readonly fovCosHalfAngle: number;
  readonly alertHoldDurationSec: number;
  readonly combatLostSightSec: number;
  readonly searchDurationSec: number;
}

export const DEFAULT_AI_FSM_CONFIG: AIStateMachineConfig = {
  sightRangeMeters: 28.0,
  closeDetectionMeters: 9.0,
  fovCosHalfAngle: 0.38, // ~135 deg total peripheral vision cone
  alertHoldDurationSec: 4.5,
  combatLostSightSec: 8.0,
  searchDurationSec: 9.5,
};

export interface SensoryObservation {
  readonly dt: number;
  readonly hasLineOfSight: boolean;
  readonly targetDistance: number;
  readonly forwardDotTarget: number;
  readonly targetPos: readonly [number, number, number] | null;
}

/**
 * Clean 5-State Enemy AI Behavior State Machine:
 *   1. NEUTRAL   -> Calm patrol / idle; NEVER automatically attacks the player at mission start!
 *   2. ALERT     -> Triggered by hostile events, sound, radio comms, or close visual intrusion.
 *   3. COMBAT    -> Active combat engagement, return fire, cover usage, squad coordination.
 *   4. SEARCHING -> Investigates last known player position; returns to NEUTRAL if awareness expires.
 *   5. DEFEATED  -> Terminal KIA state.
 */
export class AIStateMachine {
  private currentState: AIAlertState = 'NEUTRAL';
  public awareness = 0; // 0.0 (unaware) .. 1.0 (confirmed combat lock)
  public stateElapsedSec = 0;
  public timeSinceLastSightSec = 999;
  public lastKnownTargetPos: [number, number, number] | null = null;
  public radioBroadcastSent = false;

  public constructor(
    private readonly config: AIStateMachineConfig = DEFAULT_AI_FSM_CONFIG
  ) {}

  public get state(): AIAlertState {
    return this.currentState;
  }

  public resetToNeutral(): void {
    this.currentState = 'NEUTRAL';
    this.awareness = 0;
    this.stateElapsedSec = 0;
    this.timeSinceLastSightSec = 999;
    this.lastKnownTargetPos = null;
    this.radioBroadcastSent = false;
  }

  private transitionTo(next: AIAlertState): boolean {
    if (this.currentState === 'DEFEATED' || this.currentState === next) {
      return false;
    }
    this.currentState = next;
    this.stateElapsedSec = 0;
    if (next === 'NEUTRAL') {
      this.awareness = 0;
      this.lastKnownTargetPos = null;
      this.radioBroadcastSent = false;
    }
    return true;
  }

  public step(obs: SensoryObservation): { changed: boolean; prev: AIAlertState } {
    const prev = this.currentState;
    if (prev === 'DEFEATED') {
      return { changed: false, prev };
    }

    this.stateElapsedSec += obs.dt;
    this.timeSinceLastSightSec += obs.dt;

    const inVisionCone =
      obs.hasLineOfSight &&
      obs.targetPos !== null &&
      obs.targetDistance <= this.config.sightRangeMeters &&
      (obs.forwardDotTarget >= this.config.fovCosHalfAngle ||
        obs.targetDistance <= this.config.closeDetectionMeters * 0.65);

    switch (this.currentState) {
      case 'NEUTRAL': {
        if (inVisionCone && obs.targetPos) {
          const proximityFactor =
            obs.targetDistance <= this.config.closeDetectionMeters
              ? 2.8
              : Math.max(0.42, 1.35 * (1 - obs.targetDistance / this.config.sightRangeMeters));
          this.awareness = Math.min(1, this.awareness + proximityFactor * obs.dt);
          if (this.awareness >= 0.48) {
            this.lastKnownTargetPos = [obs.targetPos[0], obs.targetPos[1], obs.targetPos[2]];
            return { changed: this.transitionTo('ALERT'), prev };
          }
        } else {
          this.awareness = Math.max(0, this.awareness - 0.28 * obs.dt);
        }
        return { changed: false, prev };
      }

      case 'ALERT': {
        if (obs.hasLineOfSight && obs.targetPos && obs.targetDistance <= this.config.sightRangeMeters * 1.45) {
          this.timeSinceLastSightSec = 0;
          this.lastKnownTargetPos = [obs.targetPos[0], obs.targetPos[1], obs.targetPos[2]];
          const gainRate = obs.targetDistance <= 16.0 ? 2.6 : 1.45;
          this.awareness = Math.min(1, this.awareness + gainRate * obs.dt);
          if (this.awareness >= 1.0) {
            return { changed: this.transitionTo('COMBAT'), prev };
          }
        } else if (this.stateElapsedSec >= this.config.alertHoldDurationSec) {
          return { changed: this.transitionTo('SEARCHING'), prev };
        }
        return { changed: false, prev };
      }

      case 'COMBAT': {
        if (obs.hasLineOfSight && obs.targetPos && obs.targetDistance <= 92.0) {
          this.timeSinceLastSightSec = 0;
          this.awareness = 1.0;
          this.lastKnownTargetPos = [obs.targetPos[0], obs.targetPos[1], obs.targetPos[2]];
        } else if (this.timeSinceLastSightSec >= this.config.combatLostSightSec) {
          this.awareness = 0.75;
          return { changed: this.transitionTo('SEARCHING'), prev };
        }
        return { changed: false, prev };
      }

      case 'SEARCHING': {
        if (obs.hasLineOfSight && obs.targetPos && obs.targetDistance <= this.config.sightRangeMeters * 1.35) {
          this.timeSinceLastSightSec = 0;
          this.awareness = 1.0;
          this.lastKnownTargetPos = [obs.targetPos[0], obs.targetPos[1], obs.targetPos[2]];
          return { changed: this.transitionTo('COMBAT'), prev };
        }
        this.awareness = Math.max(
          0,
          this.awareness - (0.85 / this.config.searchDurationSec) * obs.dt
        );
        if (this.stateElapsedSec >= this.config.searchDurationSec) {
          return { changed: this.transitionTo('NEUTRAL'), prev };
        }
        return { changed: false, prev };
      }
    }
    return { changed: false, prev };
  }

  /**
   * Triggered when the player fires a weapon or detonates ordnance near this unit.
   */
  public onHostileSound(
    origin: readonly [number, number, number],
    distance: number,
    soundRadius: number
  ): { changed: boolean; prev: AIAlertState } {
    const prev = this.currentState;
    if (prev === 'DEFEATED' || distance > soundRadius) {
      return { changed: false, prev };
    }
    this.lastKnownTargetPos = [origin[0], origin[1], origin[2]];

    if (prev === 'NEUTRAL' || prev === 'SEARCHING') {
      if (distance <= soundRadius * 0.42) {
        this.awareness = 1.0;
        return { changed: this.transitionTo('COMBAT'), prev };
      }
      this.awareness = Math.max(this.awareness, 0.72);
      return { changed: this.transitionTo('ALERT'), prev };
    }

    if (prev === 'ALERT' && distance <= soundRadius * 0.65) {
      this.awareness = 1.0;
      return { changed: this.transitionTo('COMBAT'), prev };
    }
    return { changed: false, prev };
  }

  /**
   * Triggered when an allied AI soldier broadcasts an alert over tactical squad radio.
   */
  public onSquadRadioAlert(
    targetPos: readonly [number, number, number],
    escalateToCombat = false
  ): { changed: boolean; prev: AIAlertState } {
    const prev = this.currentState;
    if (prev === 'DEFEATED' || prev === 'COMBAT') {
      return { changed: false, prev };
    }
    this.lastKnownTargetPos = [targetPos[0], targetPos[1], targetPos[2]];
    if (escalateToCombat) {
      this.awareness = 1.0;
      return { changed: this.transitionTo('COMBAT'), prev };
    }
    this.awareness = Math.max(this.awareness, 0.68);
    return { changed: this.transitionTo('ALERT'), prev };
  }

  /**
   * Triggered immediately when this unit takes weapon or explosive damage.
   */
  public onDamaged(attackerPos: readonly [number, number, number]): {
    changed: boolean;
    prev: AIAlertState;
  } {
    const prev = this.currentState;
    if (prev === 'DEFEATED') return { changed: false, prev };
    this.awareness = 1.0;
    this.timeSinceLastSightSec = 0;
    this.lastKnownTargetPos = [attackerPos[0], attackerPos[1], attackerPos[2]];
    return { changed: this.transitionTo('COMBAT'), prev };
  }

  /**
   * Used for scripted Base Defense / Survival wave attackers once an assault wave actively begins.
   */
  public engageObjectiveAdvance(objectivePos: readonly [number, number, number]): {
    changed: boolean;
    prev: AIAlertState;
  } {
    const prev = this.currentState;
    if (prev === 'DEFEATED') return { changed: false, prev };
    this.awareness = 1.0;
    this.lastKnownTargetPos = [objectivePos[0], objectivePos[1], objectivePos[2]];
    return { changed: this.transitionTo('COMBAT'), prev };
  }

  public markDefeated(): { changed: boolean; prev: AIAlertState } {
    const prev = this.currentState;
    if (prev === 'DEFEATED') return { changed: false, prev };
    this.awareness = 0;
    this.currentState = 'DEFEATED';
    this.stateElapsedSec = 0;
    return { changed: true, prev };
  }
}
