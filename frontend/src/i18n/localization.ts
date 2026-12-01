import type {
  AIAlertState,
  FactionId,
  LanguageMode,
  MissionDifficulty,
  MissionType,
  SquadCommand,
} from '../contracts/game.contracts';

export const LANGUAGE_MODE_OPTIONS: ReadonlyArray<{
  readonly id: LanguageMode;
  readonly label: string;
}> = [
  { id: 'EN_MM', label: 'EN / မြန်မာ' },
  { id: 'MM', label: 'မြန်မာ' },
  { id: 'EN', label: 'ENGLISH' },
];

/**
 * Formats English and Myanmar strings according to the active LanguageMode.
 * - 'EN_MM': Displays Myanmar + English together (`mm // en`).
 * - 'MM': Displays Myanmar (`mm`).
 * - 'EN': Displays English (`en`).
 */
export function tText(
  en: string,
  mm: string,
  lang: LanguageMode,
  separator = ' // '
): string {
  if (lang === 'EN') return en;
  if (lang === 'MM') return mm || en;
  if (!mm || mm === en) return en;
  return `${mm}${separator}${en}`;
}

export function tCompact(en: string, mm: string, lang: LanguageMode): string {
  return tText(en, mm, lang, ' • ');
}

export function formatMissionTypeLabel(type: MissionType, lang: LanguageMode): string {
  switch (type) {
    case 'OUTPOST_CAPTURE':
      return tText('OUTPOST CAPTURE', 'စခန်းသိမ်းပိုက်ရေး', lang);
    case 'BASE_DEFENSE':
      return tText('BASE DEFENSE', 'အခြေစိုက်စခန်း ခံစစ်', lang);
    case 'AREA_SECURITY':
      return tText('AREA CLEARANCE', 'နယ်မြေရှင်းလင်းရေး', lang);
    case 'RESCUE':
      return tText('HOSTAGE RESCUE', 'ဓားစာခံ ကယ်ဆယ်ရေး', lang);
    case 'ESCORT':
      return tText('CONVOY ESCORT', 'လုံခြုံရေး လိုက်ပါပို့ဆောင်မှု', lang);
    case 'SURVIVAL':
      return tText('LAST STAND SURVIVAL', 'နောက်ဆုံးခံစစ်', lang);
    case 'CONVOY_AMBUSH':
      return tText('VALLEY CONVOY AMBUSH', 'တောင်ကြား ချုံခိုတိုက်ပွဲ', lang);
    case 'TOWN_CAPTURE':
      return tText('TOWN LIBERATION SIEGE', 'မြို့သိမ်းတိုက်ပွဲ', lang);
    case 'VIP_ASSASSINATION':
      return tText('VIP MOTORCADE AMBUSH', 'VIP ယာဉ်တန်း ချုံခိုလုပ်ကြံမှု', lang);
    case 'SNIPER_OVERWATCH':
      return tText('SNIPER OVERWATCH', 'စနိုက်ပါ တာဝေးစစ်ဆင်ရေး', lang);
  }
}

export function formatDifficultyLabel(
  diff: MissionDifficulty,
  lang: LanguageMode
): string {
  switch (diff) {
    case 'RECRUIT':
      return tText('RECRUIT', 'တပ်သားသစ်', lang);
    case 'VETERAN':
      return tText('VETERAN', 'စစ်ပြန်', lang);
    case 'ELITE':
      return tText('ELITE', 'အထူးတပ်ဖွဲ့', lang);
  }
}

export function formatFactionLabel(faction: FactionId, lang: LanguageMode): string {
  return faction === 'TATMADAW'
    ? tText('MYANMAR ARMY', 'မြန်မာ့တပ်မတော်', lang)
    : tText('EAO FORCES', 'EAO တပ်ဖွဲ့', lang);
}

export function formatSquadCommandLabel(cmd: SquadCommand, lang: LanguageMode): string {
  switch (cmd) {
    case 'FOLLOW':
      return tText('FOLLOW', 'လိုက်ပါ', lang);
    case 'HOLD':
      return tText('HOLD', 'နေရာယူ', lang);
    case 'REGROUP':
      return tText('REGROUP', 'ပြန်စုဖွဲ့', lang);
  }
}

export function formatAlertStateLabel(
  state: AIAlertState,
  lang: LanguageMode
): string {
  switch (state) {
    case 'COMBAT':
      return `◆ ${tText('AI STATUS: COMBAT — ENGAGING', 'တိုက်ပွဲဖြစ်ပွားနေသည်', lang)}`;
    case 'ALERT':
      return `▲ ${tText('AI STATUS: ALERT — SUSPICIOUS', 'ရန်သူ သတိပြုမိသည်', lang)}`;
    case 'SEARCHING':
      return `◉ ${tText('AI STATUS: SEARCHING LAST POSITION', 'ရန်သူ လိုက်လံရှာဖွေနေသည်', lang)}`;
    case 'DEFEATED':
      return `✓ ${tText('SECTOR CLEARED', 'နယ်မြေရှင်းလင်းပြီး', lang)}`;
    default:
      return `● ${tText('AI STATUS: NEUTRAL — PATROLLING', 'ပုံမှန် ကင်းလှည့်နေသည်', lang)}`;
  }
}
