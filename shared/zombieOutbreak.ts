import { BAGO_EAST_V1_SERVER_BUNDLE } from './generated/bagoEastServerData.js';
import type {
  AllySoldierRole,
  MultiplayerMapId,
  ZombieArchetypeId,
  ZombieMissionStyle,
} from './multiplayerTypes.js';

export interface ZombieReconDistrictSpec {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly nameMm: string;
  readonly x: number;
  readonly z: number;
  readonly radiusMeters: number;
}

export interface ZombieCivilianSpawnSpec {
  readonly id: string;
  readonly name: string;
  readonly nameMm: string;
  readonly x: number;
  readonly z: number;
  readonly districtId: string;
  readonly atSanctuary?: boolean;
}

export interface ZombieEnemySpawnSpec {
  readonly archetype: ZombieArchetypeId;
  readonly x: number;
  readonly z: number;
  readonly wave: 1 | 2 | 3;
  readonly districtId: string;
}

export interface ZombieCityStageSpec {
  readonly stageOrder: 1 | 2 | 3 | 4 | 5;
  readonly mapId: MultiplayerMapId;
  readonly missionStyle: ZombieMissionStyle;
  readonly name: string;
  readonly nameMm: string;
  readonly subtitle: string;
  readonly subtitleMm: string;
  readonly holdoutLabel: string;
  readonly holdoutLabelMm: string;
  readonly safeZonePos: readonly [number, number];
  readonly reconZones: readonly ZombieReconDistrictSpec[];
  readonly civilians: readonly ZombieCivilianSpawnSpec[];
  readonly zombies: readonly ZombieEnemySpawnSpec[];
}

export interface AllySoldierTemplateSpec {
  readonly callsign: string;
  readonly role: AllySoldierRole;
  readonly maxHp: number;
  readonly fireDamage: number;
  readonly fireRangeM: number;
  readonly fireCooldownSec: number;
}

export const ALLY_SOLDIER_TEMPLATES: readonly AllySoldierTemplateSpec[] = [
  { callsign: 'CPT-AUNG', role: 'SQUAD_LEADER', maxHp: 180, fireDamage: 28, fireRangeM: 48, fireCooldownSec: 0.42 },
  { callsign: 'SGT-KYAW', role: 'SUPPORT', maxHp: 165, fireDamage: 22, fireRangeM: 46, fireCooldownSec: 0.28 },
  { callsign: 'CPL-MIN', role: 'HEAVY', maxHp: 200, fireDamage: 46, fireRangeM: 44, fireCooldownSec: 0.85 },
  { callsign: 'PVT-HTET', role: 'RIFLEMAN', maxHp: 150, fireDamage: 24, fireRangeM: 44, fireCooldownSec: 0.45 },
  { callsign: 'PVT-ZAW', role: 'RIFLEMAN', maxHp: 150, fireDamage: 24, fireRangeM: 44, fireCooldownSec: 0.45 },
  { callsign: 'SGT-THURA', role: 'SUPPORT', maxHp: 165, fireDamage: 22, fireRangeM: 46, fireCooldownSec: 0.28 },
];

export interface ZombieArchetypeStats {
  readonly id: ZombieArchetypeId;
  readonly label: string;
  readonly labelMm: string;
  readonly maxHp: number;
  readonly speedMps: number;
  readonly attackDamage: number;
  readonly attackRangeM: number;
  readonly attackCooldownSec: number;
  readonly detectRadiusM: number;
  readonly hearingRadiusM: number;
  readonly scoreReward: number;
  readonly bodyRadiusM: number;
  readonly heightM: number;
  readonly scale: number;
}

export const ZOMBIE_ARCHETYPES: Readonly<Record<ZombieArchetypeId, ZombieArchetypeStats>> = {
  WALKER: {
    id: 'WALKER',
    label: 'INFECTED WALKER',
    labelMm: 'ကူးစက်ခံ ဇွန်ဘီ',
    maxHp: 110,
    speedMps: 2.85,
    attackDamage: 14,
    attackRangeM: 1.85,
    attackCooldownSec: 1.25,
    detectRadiusM: 34,
    hearingRadiusM: 68,
    scoreReward: 25,
    bodyRadiusM: 0.44,
    heightM: 1.8,
    scale: 1.0,
  },
  RUNNER: {
    id: 'RUNNER',
    label: 'FERAL SPRINTER',
    labelMm: 'အပြေးမြန် ဇွန်ဘီ',
    maxHp: 85,
    speedMps: 5.75,
    attackDamage: 18,
    attackRangeM: 1.9,
    attackCooldownSec: 0.9,
    detectRadiusM: 42,
    hearingRadiusM: 84,
    scoreReward: 40,
    bodyRadiusM: 0.42,
    heightM: 1.78,
    scale: 0.98,
  },
  BRUTE: {
    id: 'BRUTE',
    label: 'ARMORED BRUTE',
    labelMm: 'ချပ်ဝတ် ဇွန်ဘီကြီး',
    maxHp: 320,
    speedMps: 2.35,
    attackDamage: 30,
    attackRangeM: 2.35,
    attackCooldownSec: 1.55,
    detectRadiusM: 38,
    hearingRadiusM: 92,
    scoreReward: 85,
    bodyRadiusM: 0.62,
    heightM: 2.15,
    scale: 1.22,
  },
  ALPHA_BOSS: {
    id: 'ALPHA_BOSS',
    label: 'APEX OUTBREAK TITAN',
    labelMm: 'ဇွန်ဘီခေါင်းဆောင် ဘီလူးကြီး',
    maxHp: 780,
    speedMps: 3.35,
    attackDamage: 42,
    attackRangeM: 2.8,
    attackCooldownSec: 1.3,
    detectRadiusM: 58,
    hearingRadiusM: 120,
    scoreReward: 250,
    bodyRadiusM: 0.78,
    heightM: 2.45,
    scale: 1.42,
  },
};

export const ZOMBIE_CITY_ORDER: readonly MultiplayerMapId[] = [
  'city_district',
  'highland_village',
  'border_battlefield',
  'sector_zero',
];

function ringSpawns(
  cx: number,
  cz: number,
  districtId: string,
  specs: ReadonlyArray<{ archetype: ZombieArchetypeId; wave: 1 | 2 | 3; dx: number; dz: number }>
): ZombieEnemySpawnSpec[] {
  return specs.map((s) => ({
    archetype: s.archetype,
    wave: s.wave,
    districtId,
    x: cx + s.dx,
    z: cz + s.dz,
  }));
}

const bagoZones = BAGO_EAST_V1_SERVER_BUNDLE.tacticalPoints.zones;
const bagoBase = BAGO_EAST_V1_SERVER_BUNDLE.tacticalPoints.tatmadawBase;

export const ZOMBIE_CITY_STAGES: Readonly<Record<MultiplayerMapId, ZombieCityStageSpec>> = {
  bago_east: {
    stageOrder: 5,
    mapId: 'bago_east',
    missionStyle: 'CONVOY_LIBERATION',
    name: 'EASTERN BAGO // REAL CITY LIBERATION',
    nameMm: 'ပဲခူးမြို့အရှေ့ပိုင်း // မြို့ပြပြန်လည်သိမ်းပိုက်ရေး',
    subtitle: 'Advance from Bago Clock Tower along Pagoda Avenue to liberate Shwemawdaw Precinct and rescue trapped citizens.',
    subtitleMm: 'ပဲခူးနာရီစင်မှ ရွှေမော်ဓောလမ်းမကြီးတစ်လျှောက် ချီတက်ပြီး ပြည်သူများကို ကယ်တင်ရှင်းလင်းပါ။',
    holdoutLabel: 'BAGO CLOCK TOWER STAGING BASE',
    holdoutLabelMm: 'ပဲခူးနာရီစင် စစ်ဆင်ရေးစခန်း',
    safeZonePos: [bagoBase[0], bagoBase[2]],
    reconZones: bagoZones.map((z, idx) => ({
      id: `recon_bago_${idx + 1}`,
      code: `RECON-${String.fromCharCode(65 + idx)}`,
      name: z.label,
      nameMm: z.label,
      x: z.pos[0],
      z: z.pos[2],
      radiusMeters: z.radius,
    })),
    civilians: [
      { id: 'civ_bago_1', name: 'Daw Khin (Myoma Vendor)', nameMm: 'ဒေါ်ခင် (မြို့မဈေးသည်)', x: bagoZones[0].pos[0] + 6, z: bagoZones[0].pos[2] - 4, districtId: 'recon_bago_1' },
      { id: 'civ_bago_2', name: 'U Sein (Clock Tower Watch)', nameMm: 'ဦးစိန် (နာရီစင်ဝန်ထမ်း)', x: bagoZones[1].pos[0] - 8, z: bagoZones[1].pos[2] + 5, districtId: 'recon_bago_2' },
      { id: 'civ_bago_3', name: 'Ma Aye (Pagoda Caretaker)', nameMm: 'မအေး (ဘုရားဝန်ထမ်း)', x: bagoZones[2].pos[0] - 6, z: bagoZones[2].pos[2] - 6, districtId: 'recon_bago_3' },
    ],
    zombies: [
      ...ringSpawns(bagoZones[0].pos[0], bagoZones[0].pos[2], 'recon_bago_1', [
        { archetype: 'WALKER', wave: 1, dx: 12, dz: 8 },
        { archetype: 'RUNNER', wave: 1, dx: -10, dz: 14 },
        { archetype: 'WALKER', wave: 2, dx: 18, dz: -12 },
      ]),
      ...ringSpawns(bagoZones[1].pos[0], bagoZones[1].pos[2], 'recon_bago_2', [
        { archetype: 'WALKER', wave: 1, dx: -14, dz: 10 },
        { archetype: 'BRUTE', wave: 2, dx: 10, dz: 16 },
        { archetype: 'RUNNER', wave: 2, dx: 16, dz: -8 },
      ]),
      ...ringSpawns(bagoZones[2].pos[0], bagoZones[2].pos[2], 'recon_bago_3', [
        { archetype: 'WALKER', wave: 2, dx: -16, dz: 12 },
        { archetype: 'BRUTE', wave: 3, dx: 14, dz: -10 },
        { archetype: 'ALPHA_BOSS', wave: 3, dx: 0, dz: 18 },
      ]),
    ],
  },
  city_district: {
    stageOrder: 1,
    mapId: 'city_district',
    missionStyle: 'HOLDOUT_DEFENSE',
    name: 'CITY 1 // LAST HOLDOUT CITY DEFENSE',
    nameMm: 'မြို့ (၁) // နောက်ဆုံးကျန်ရှိမြို့ ကာကွယ်ရေး',
    subtitle: 'Defend the fortified civilian sanctuary against zombie siege waves, rescue stranded citizens & secure downtown before rolling out.',
    subtitleMm: 'ဇွန်ဘီများလက်ထဲတွင် ကျန်ရှိနေသော မြို့တွင်းပြည်သူ့ကာကွယ်ရေးစခန်းကို စစ်သားများနှင့်အတူ ခုခံကာကွယ်ပြီး ပိတ်မိနေသော ပြည်သူများကို ကယ်တင်ရှင်းလင်းပါ။',
    holdoutLabel: 'NORTH CITY SANCTUARY PERIMETER',
    holdoutLabelMm: 'မြို့မြောက်ပိုင်း ပြည်သူ့ကာကွယ်ရေးစခန်း',
    safeZonePos: [-52, -206],
    reconZones: [
      { id: 'recon_c1_north', code: 'RECON-A', name: 'Municipal Tower Plaza', nameMm: 'မြို့တော်ခန်းမ ရင်ပြင်', x: 0, z: -96, radiusMeters: 20 },
      { id: 'recon_c1_bridge', code: 'RECON-B', name: 'Central Canal Bridge', nameMm: 'မြို့လယ်တူးမြောင်း တံတား', x: -24, z: 4, radiusMeters: 18 },
      { id: 'recon_c1_south', code: 'RECON-C', name: 'Union Bazaar Pavilion', nameMm: 'ပြည်ထောင်စု ဈေးရုံကြီး', x: 14, z: 98, radiusMeters: 22 },
    ],
    civilians: [
      { id: 'civ_c1_s1', name: 'Daw Nwe (Sanctuary)', nameMm: 'ဒေါ်နွယ် (စခန်းတွင်းပြည်သူ)', x: -56, z: -210, districtId: 'sanctuary', atSanctuary: true },
      { id: 'civ_c1_s2', name: 'U Myint (Sanctuary)', nameMm: 'ဦးမြင့် (စခန်းတွင်းပြည်သူ)', x: -48, z: -212, districtId: 'sanctuary', atSanctuary: true },
      { id: 'civ_c1_s3', name: 'Ma Ei (Sanctuary Medic)', nameMm: 'မအိ (စခန်းသူနာပြု)', x: -58, z: -202, districtId: 'sanctuary', atSanctuary: true },
      { id: 'civ_c1_s4', name: 'Ko Phyo (Sanctuary)', nameMm: 'ကိုဖြိုး (စခန်းတွင်းပြည်သူ)', x: -45, z: -203, districtId: 'sanctuary', atSanctuary: true },
      { id: 'civ_c1_1', name: 'Ma Thida (Citizen)', nameMm: 'မသီတာ (မြို့ခံ)', x: -22, z: -102, districtId: 'recon_c1_north' },
      { id: 'civ_c1_2', name: 'Ko Kyaw (Medic)', nameMm: 'ကိုကျော် (သူနာပြု)', x: 24, z: -92, districtId: 'recon_c1_north' },
      { id: 'civ_c1_3', name: 'U Tin Maung (Elder)', nameMm: 'ဦးတင်မောင် (ရပ်မိရပ်ဖ)', x: -42, z: 16, districtId: 'recon_c1_bridge' },
      { id: 'civ_c1_4', name: 'Daw Hla (Shopkeeper)', nameMm: 'ဒေါ်လှ (ဈေးသည်)', x: 28, z: 88, districtId: 'recon_c1_south' },
      { id: 'civ_c1_5', name: 'Ko Zaw (Volunteer)', nameMm: 'ကိုဇော် (စေတနာ့ဝန်ထမ်း)', x: -18, z: 112, districtId: 'recon_c1_south' },
      { id: 'civ_c1_6', name: 'Su Myat (Student)', nameMm: 'စုမြတ် (ကျောင်းသူ)', x: 46, z: 108, districtId: 'recon_c1_south' },
    ],
    zombies: [
      ...ringSpawns(0, -96, 'recon_c1_north', [
        { archetype: 'WALKER', wave: 1, dx: -10, dz: 14 },
        { archetype: 'WALKER', wave: 1, dx: 12, dz: 16 },
        { archetype: 'RUNNER', wave: 1, dx: 0, dz: 24 },
        { archetype: 'WALKER', wave: 2, dx: -26, dz: 6 },
        { archetype: 'RUNNER', wave: 2, dx: 24, dz: 12 },
      ]),
      ...ringSpawns(-24, 4, 'recon_c1_bridge', [
        { archetype: 'WALKER', wave: 1, dx: 16, dz: -12 },
        { archetype: 'WALKER', wave: 1, dx: -14, dz: 14 },
        { archetype: 'RUNNER', wave: 2, dx: 26, dz: 8 },
        { archetype: 'BRUTE', wave: 2, dx: 4, dz: 22 },
      ]),
      ...ringSpawns(14, 98, 'recon_c1_south', [
        { archetype: 'WALKER', wave: 1, dx: -16, dz: -10 },
        { archetype: 'WALKER', wave: 1, dx: 18, dz: -14 },
        { archetype: 'RUNNER', wave: 2, dx: -28, dz: 10 },
        { archetype: 'BRUTE', wave: 2, dx: 22, dz: 16 },
        { archetype: 'RUNNER', wave: 3, dx: -18, dz: 28 },
        { archetype: 'WALKER', wave: 3, dx: 12, dz: 32 },
        { archetype: 'ALPHA_BOSS', wave: 3, dx: 0, dz: 20 },
      ]),
    ],
  },

  highland_village: {
    stageOrder: 2,
    mapId: 'highland_village',
    missionStyle: 'CONVOY_LIBERATION',
    name: 'CITY 2 // HIGHLAND CONVOY ASSAULT',
    nameMm: 'မြို့ (၂) // တောင်ပေါ်ဈေးမြို့ စစ်ယာဉ်တန်း သိမ်းပိုက်ရေး',
    subtitle: 'Load soldiers onto Military Trucks [G], roll into the mountain bazaar, rescue villagers & reclaim the town.',
    subtitleMm: 'Military Truck များပေါ် စစ်သားများတင်ဆောင်ပြီး [G] တောင်ပေါ်ဈေးမြို့ရှိ ဇွန်ဘီများကို ရှင်းလင်း၍ ပြန်လည်သိမ်းပိုက်ပါ။',
    holdoutLabel: 'HIGHLAND CONVOY STAGING CAMP',
    holdoutLabelMm: 'တောင်ပေါ် စစ်ယာဉ်တန်း အခြေစိုက်စခန်း',
    safeZonePos: [-56, -198],
    reconZones: [
      { id: 'recon_h1_west', code: 'RECON-A', name: 'North Tea Hamlet', nameMm: 'မြောက်ဘက် လက်ဖက်ရွာ', x: -72, z: -72, radiusMeters: 20 },
      { id: 'recon_h1_bazaar', code: 'RECON-B', name: 'Brick Bazaar Square', nameMm: 'အုတ်ဈေးတန်း ရင်ပြင်', x: 0, z: 12, radiusMeters: 22 },
      { id: 'recon_h1_monastery', code: 'RECON-C', name: 'East Hilltop Pagoda', nameMm: 'အရှေ့တောင်ကုန်း ဘုရားဝင်း', x: 88, z: 76, radiusMeters: 20 },
    ],
    civilians: [
      { id: 'civ_h1_1', name: 'Saya Htun (Teacher)', nameMm: 'ဆရာထွန်း (ကျောင်းဆရာ)', x: -84, z: -64, districtId: 'recon_h1_west' },
      { id: 'civ_h1_2', name: 'Ma Aye (Farmer)', nameMm: 'မအေး (တောင်သူ)', x: -58, z: -84, districtId: 'recon_h1_west' },
      { id: 'civ_h1_3', name: 'Ko Sai (Merchant)', nameMm: 'ကိုစိုင်း (ကုန်သည်)', x: -16, z: 24, districtId: 'recon_h1_bazaar' },
      { id: 'civ_h1_4', name: 'Daw Mya (Weaver)', nameMm: 'ဒေါ်မြ (ယက်ကန်းသည်)', x: 22, z: 4, districtId: 'recon_h1_bazaar' },
      { id: 'civ_h1_5', name: 'U Ba (Elder)', nameMm: 'ဦးဘ (ဘုရားဂေါပက)', x: 96, z: 86, districtId: 'recon_h1_monastery' },
      { id: 'civ_h1_6', name: 'Nang Kham (Nurse)', nameMm: 'နန်းခမ်း (ဆေးမှူး)', x: 74, z: 66, districtId: 'recon_h1_monastery' },
    ],
    zombies: [
      ...ringSpawns(-72, -72, 'recon_h1_west', [
        { archetype: 'WALKER', wave: 1, dx: 14, dz: 14 },
        { archetype: 'WALKER', wave: 1, dx: -16, dz: 18 },
        { archetype: 'RUNNER', wave: 1, dx: 18, dz: -12 },
        { archetype: 'WALKER', wave: 2, dx: 6, dz: 24 },
      ]),
      ...ringSpawns(0, 12, 'recon_h1_bazaar', [
        { archetype: 'WALKER', wave: 1, dx: -18, dz: -14 },
        { archetype: 'RUNNER', wave: 1, dx: 20, dz: 12 },
        { archetype: 'BRUTE', wave: 2, dx: -12, dz: 22 },
        { archetype: 'RUNNER', wave: 2, dx: 18, dz: -18 },
        { archetype: 'WALKER', wave: 2, dx: 0, dz: 26 },
      ]),
      ...ringSpawns(88, 76, 'recon_h1_monastery', [
        { archetype: 'WALKER', wave: 1, dx: -20, dz: -12 },
        { archetype: 'RUNNER', wave: 2, dx: -12, dz: 24 },
        { archetype: 'BRUTE', wave: 3, dx: 18, dz: -14 },
        { archetype: 'RUNNER', wave: 3, dx: -24, dz: 10 },
        { archetype: 'WALKER', wave: 3, dx: 14, dz: 22 },
        { archetype: 'ALPHA_BOSS', wave: 3, dx: 0, dz: 24 },
      ]),
    ],
  },

  border_battlefield: {
    stageOrder: 3,
    mapId: 'border_battlefield',
    missionStyle: 'CONVOY_LIBERATION',
    name: 'CITY 3 // BORDER HIGHWAY CONVOY',
    nameMm: 'မြို့ (၃) // နယ်စပ်အဝေးပြေးလမ်း စစ်ယာဉ်တန်း ရှင်းလင်းရေး',
    subtitle: 'Deploy your battalion via Military Trucks along the border highway, clear trenches & rescue stranded civilians.',
    subtitleMm: 'နယ်စပ်အဝေးပြေးလမ်းမကြီးတစ်လျှောက် Military Truck များဖြင့် စစ်သားများပို့ဆောင်၍ ဂိတ်နှင့်ကတုတ်ကျင်းများကို ပြန်သိမ်းပါ။',
    holdoutLabel: 'WEST BORDER CONVOY FOB',
    holdoutLabelMm: 'အနောက်နယ်စပ် ယာဉ်တန်းစခန်း',
    safeZonePos: [-238, 18],
    reconZones: [
      { id: 'recon_b1_ckpt', code: 'RECON-A', name: 'Customs Border Gate', nameMm: 'နယ်စပ်အကောက်ခွန်ဂိတ်', x: -34, z: -82, radiusMeters: 22 },
      { id: 'recon_b1_trench', code: 'RECON-B', name: 'Contested Trench Line', nameMm: 'ဗဟိုကတုတ်ကျင်းဇုန်', x: 0, z: 8, radiusMeters: 22 },
      { id: 'recon_b1_weigh', code: 'RECON-C', name: 'East Highway Weigh Station', nameMm: 'အဝေးပြေး ကုန်တင်စခန်း', x: 145, z: -52, radiusMeters: 22 },
    ],
    civilians: [
      { id: 'civ_b1_1', name: 'Ko Min (Truck Driver)', nameMm: 'ကိုမင်း (ကားသမား)', x: -46, z: -88, districtId: 'recon_b1_ckpt' },
      { id: 'civ_b1_2', name: 'Ma Phyu (Customs Clerk)', nameMm: 'မဖြူ (ဂိတ်ဝန်ထမ်း)', x: -18, z: -74, districtId: 'recon_b1_ckpt' },
      { id: 'civ_b1_3', name: 'U Nyunt (Dispatcher)', nameMm: 'ဦးညွန့် (ကြီးကြပ်ရေး)', x: 14, z: 22, districtId: 'recon_b1_trench' },
      { id: 'civ_b1_4', name: 'Daw Khin (Merchant)', nameMm: 'ဒေါ်ခင် (နယ်စပ်ကုန်သည်)', x: 136, z: -42, districtId: 'recon_b1_weigh' },
      { id: 'civ_b1_5', name: 'Aung Thu (Mechanic)', nameMm: 'အောင်သူ (စက်ပြင်)', x: 158, z: -60, districtId: 'recon_b1_weigh' },
    ],
    zombies: [
      ...ringSpawns(-34, -82, 'recon_b1_ckpt', [
        { archetype: 'WALKER', wave: 1, dx: -16, dz: 14 },
        { archetype: 'RUNNER', wave: 1, dx: 18, dz: 16 },
        { archetype: 'WALKER', wave: 2, dx: 22, dz: -14 },
        { archetype: 'BRUTE', wave: 2, dx: -20, dz: -14 },
      ]),
      ...ringSpawns(0, 8, 'recon_b1_trench', [
        { archetype: 'WALKER', wave: 1, dx: -18, dz: -10 },
        { archetype: 'RUNNER', wave: 1, dx: 22, dz: 8 },
        { archetype: 'BRUTE', wave: 2, dx: -14, dz: 24 },
        { archetype: 'RUNNER', wave: 2, dx: 16, dz: -22 },
        { archetype: 'WALKER', wave: 3, dx: 26, dz: 14 },
      ]),
      ...ringSpawns(145, -52, 'recon_b1_weigh', [
        { archetype: 'WALKER', wave: 1, dx: -20, dz: 14 },
        { archetype: 'RUNNER', wave: 2, dx: -26, dz: -10 },
        { archetype: 'BRUTE', wave: 3, dx: 18, dz: 16 },
        { archetype: 'RUNNER', wave: 3, dx: 14, dz: -20 },
        { archetype: 'ALPHA_BOSS', wave: 3, dx: 4, dz: 22 },
      ]),
    ],
  },

  sector_zero: {
    stageOrder: 4,
    mapId: 'sector_zero',
    missionStyle: 'CONVOY_LIBERATION',
    name: 'CITY 4 // BAGO VALLEY FINAL ASSAULT',
    nameMm: 'မြို့ (၄) // ပဲခူးရိုးမ နောက်ဆုံးမြို့ ပြန်လည်သိမ်းပိုက်ရေး',
    subtitle: 'Lead your full Military Truck convoy into the outbreak epicenter & liberate the final stronghold.',
    subtitleMm: 'စစ်ယာဉ်တန်းနှင့် စစ်သားအင်အားအပြည့်ဖြင့် နောက်ဆုံးဇွန်ဘီဗဟိုချက်မြို့ကို အပြီးတိုင် သိမ်းပိုက်ပါ။',
    holdoutLabel: 'NORTHEAST CONVOY BASE',
    holdoutLabelMm: 'အရှေ့မြောက် ယာဉ်တန်းအခြေစိုက်စခန်း',
    safeZonePos: [82, -52],
    reconZones: [
      { id: 'recon_s1_village', code: 'RECON-A', name: 'Teak Stilt Village', nameMm: 'ကျွန်းသစ်ရွာ', x: -72, z: -54, radiusMeters: 18 },
      { id: 'recon_s1_bridge', code: 'RECON-B', name: 'South River Bridge', nameMm: 'တောင်ဘက် မြစ်ကူးတံတား', x: -12, z: 46, radiusMeters: 18 },
      { id: 'recon_s1_hive', code: 'RECON-C', name: 'Southwest Outpost Ruins', nameMm: 'အနောက်တောင် စခန်းပျက်', x: -64, z: 54, radiusMeters: 20 },
    ],
    civilians: [
      { id: 'civ_s1_1', name: 'Ko Maung (Villager)', nameMm: 'ကိုမောင် (ရွာသား)', x: -82, z: -48, districtId: 'recon_s1_village' },
      { id: 'civ_s1_2', name: 'Daw Sein (Villager)', nameMm: 'ဒေါ်စိန် (ရွာသူ)', x: -60, z: -64, districtId: 'recon_s1_village' },
      { id: 'civ_s1_3', name: 'Min Khant (Scout)', nameMm: 'မင်းခန့် (ကင်းထောက်)', x: -22, z: 56, districtId: 'recon_s1_bridge' },
      { id: 'civ_s1_4', name: 'Ma Hnin (Medic)', nameMm: 'မနှင်း (ဆေးဆရာမ)', x: -72, z: 44, districtId: 'recon_s1_hive' },
    ],
    zombies: [
      ...ringSpawns(-72, -54, 'recon_s1_village', [
        { archetype: 'WALKER', wave: 1, dx: 14, dz: 14 },
        { archetype: 'RUNNER', wave: 1, dx: -14, dz: 18 },
        { archetype: 'WALKER', wave: 2, dx: 18, dz: -10 },
      ]),
      ...ringSpawns(-12, 46, 'recon_s1_bridge', [
        { archetype: 'WALKER', wave: 1, dx: -14, dz: -14 },
        { archetype: 'RUNNER', wave: 2, dx: 16, dz: -12 },
        { archetype: 'BRUTE', wave: 2, dx: 12, dz: 16 },
      ]),
      ...ringSpawns(-64, 54, 'recon_s1_hive', [
        { archetype: 'RUNNER', wave: 1, dx: 16, dz: -12 },
        { archetype: 'BRUTE', wave: 2, dx: -14, dz: 18 },
        { archetype: 'RUNNER', wave: 3, dx: 18, dz: 16 },
        { archetype: 'BRUTE', wave: 3, dx: -16, dz: -14 },
        { archetype: 'ALPHA_BOSS', wave: 3, dx: 4, dz: 18 },
      ]),
    ],
  },
};

export function getNextZombieCityMapId(currentMapId: MultiplayerMapId): MultiplayerMapId | null {
  const idx = ZOMBIE_CITY_ORDER.indexOf(currentMapId);
  if (idx < 0 || idx + 1 >= ZOMBIE_CITY_ORDER.length) return null;
  return ZOMBIE_CITY_ORDER[idx + 1];
}
