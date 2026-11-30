import type { WeaponConfig, WeaponId } from '../../contracts/game.contracts';
import { ALL_SHARED_WEAPON_IDS, SHARED_WEAPON_SPECS } from '../../../../shared/weaponSpecs';

export const WEAPON_REGISTRY: Readonly<Record<WeaponId, WeaponConfig>> = SHARED_WEAPON_SPECS;

export const ALL_WEAPON_IDS: readonly WeaponId[] = ALL_SHARED_WEAPON_IDS;
