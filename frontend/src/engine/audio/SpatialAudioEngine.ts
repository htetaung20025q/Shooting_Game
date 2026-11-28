import { AudioManager, CORE_SOUND_IDS, type SoundId } from './AudioManager';

export { CORE_SOUND_IDS, type SoundId };

/**
 * SpatialAudioEngine extends the unified 6-bus AudioManager so all existing
 * 3D spatial audio callers and unit tests inherit full Music, Myanmar Voice,
 * VHF Radio DSP, and Subtitle capabilities seamlessly.
 */
export class SpatialAudioEngine extends AudioManager {}
