import * as THREE from 'three';
import type { FactionId, SquadCommand } from '../../contracts/game.contracts';
import type { MissionEventSystem } from '../mission/MissionEventSystem';
import type { VoiceEventKey } from './FactionVoiceRegistry';
import type { VoiceManager } from './VoiceManager';

export interface VoiceBusContextProvider {
  readonly getAudioContext: () => AudioContext | null;
  readonly getVoiceBus: () => GainNode | null;
  readonly getRadioBus: () => GainNode | null;
  readonly getPlayerFaction: () => FactionId;
  readonly isInCombatContext: () => boolean;
}

/**
 * Event-Driven Voice Controller:
 * Listens to actual gameplay events (Mission briefing, Enemy detected, Squad alerted,
 * Tactical squad orders, Contextual combat reload, Squad casualty, Objective secured)
 * and dispatches faction-accurate Myanmar dialogue through VoiceManager.
 * Never plays unprompted random chatter in quiet scenes!
 */
export class VoiceEventController {
  private readonly unsubs: Array<() => void> = [];

  public constructor(
    private readonly voiceManager: VoiceManager,
    private readonly provider: VoiceBusContextProvider
  ) {}

  public bindMissionEvents(events: MissionEventSystem): void {
    this.dispose();

    this.unsubs.push(
      events.on('AI_STATE_CHANGED', ({ prevState, nextState, position }) => {
        if (prevState === 'NEUTRAL' && nextState === 'ALERT') {
          void this.dispatch('ENEMY_DETECTED', new THREE.Vector3(position[0], position[1], position[2]));
        } else if (prevState !== 'COMBAT' && nextState === 'COMBAT') {
          void this.dispatch('SQUAD_ALERTED', new THREE.Vector3(position[0], position[1], position[2]));
        }
      })
    );

    this.unsubs.push(
      events.on('SQUAD_ORDER_CHANGED', ({ command }) => {
        this.onSquadOrder(command);
      })
    );

    this.unsubs.push(
      events.on('SQUAD_MEMBER_DOWN', () => {
        void this.dispatch('SQUAD_MEMBER_DOWN');
      })
    );

    this.unsubs.push(
      events.on('CAPTURE_ZONE_COMPLETED', () => {
        void this.dispatch('OBJECTIVE_COMPLETED');
      })
    );

    this.unsubs.push(
      events.on('NPC_RESCUED', () => {
        void this.dispatch('OBJECTIVE_COMPLETED');
      })
    );

    this.unsubs.push(
      events.on('WAVE_CLEARED', () => {
        void this.dispatch('OBJECTIVE_COMPLETED');
      })
    );
  }

  public onMissionStarted(faction: FactionId): void {
    this.voiceManager.resetCooldowns();
    void this.voiceManager.triggerVoiceEvent({
      faction,
      event: 'MISSION_STARTED',
      ctx: this.provider.getAudioContext(),
      voiceBus: this.provider.getVoiceBus(),
      radioBus: this.provider.getRadioBus(),
      forceBypassCooldown: true,
    });
  }

  public onPlayerReloadStarted(): void {
    // Only call out "Reloading! Cover me!" when actually in/near active combat!
    if (!this.provider.isInCombatContext()) return;
    void this.dispatch('PLAYER_RELOADING');
  }

  public onSkirmishEnemySpotted(pos?: THREE.Vector3): void {
    void this.dispatch('ENEMY_DETECTED', pos);
  }

  public onSquadOrder(command: SquadCommand): void {
    const key: VoiceEventKey =
      command === 'FOLLOW'
        ? 'SQUAD_ORDER_FOLLOW'
        : command === 'HOLD'
          ? 'SQUAD_ORDER_HOLD'
          : 'SQUAD_ORDER_REGROUP';
    void this.dispatch(key);
  }

  public onMultiplayerCasualty(): void {
    void this.dispatch('SQUAD_MEMBER_DOWN');
  }

  public onReturnToMissionSelection(): void {
    void this.dispatch('RETURN_TO_SELECTION', undefined, true);
  }

  public dispose(): void {
    for (const fn of this.unsubs) fn();
    this.unsubs.length = 0;
  }

  private async dispatch(
    event: VoiceEventKey,
    worldPos?: THREE.Vector3,
    forceBypassCooldown = false
  ): Promise<void> {
    await this.voiceManager.triggerVoiceEvent({
      faction: this.provider.getPlayerFaction(),
      event,
      ctx: this.provider.getAudioContext(),
      voiceBus: this.provider.getVoiceBus(),
      radioBus: this.provider.getRadioBus(),
      worldPos,
      forceBypassCooldown,
    });
  }
}
