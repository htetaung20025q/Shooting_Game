import type { PlayerState } from '../state/PlayerState.js';
import type { MatchController } from '../rooms/MatchController.js';
import type { WeaponSystem } from './WeaponSystem.js';

export class RespawnSystem {
  public stepRespawns(
    players: Iterable<PlayerState>,
    dt: number,
    matchController: MatchController,
    weaponSystem: WeaponSystem,
    onPlayerRespawned: (player: PlayerState) => void,
    disableRespawns = false
  ): void {
    for (const player of players) {
      if (player.spawnProtectSec > 0) {
        player.spawnProtectSec = Math.max(0, player.spawnProtectSec - dt);
      }

      if (player.alive || disableRespawns) continue;

      player.respawnTimerSec = Math.max(0, player.respawnTimerSec - dt);
      if (player.respawnTimerSec <= 0) {
        matchController.spawnPlayerAtTeamPoint(player, true);
        weaponSystem.refillAllAmmo(player);
        onPlayerRespawned(player);
      }
    }
  }
}
