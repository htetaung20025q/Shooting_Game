import type {
  CustomBattleStyle,
  FactionId,
  MissionDifficulty,
  OpenWorldMissionCategory,
  OpenWorldMissionId,
  RegionId,
  VehicleTypeId,
  WeaponId,
  WorldTimeOfDay,
} from '../../contracts/game.contracts';
import { getVehicleDescriptor } from '../vehicle/VehicleConfig';
import { RegionManager, type WorldRegionDefinition } from './RegionManager';

export const OPEN_WORLD_SIZE = 1080;
export const OPEN_WORLD_HALF = OPEN_WORLD_SIZE * 0.5;

export interface OpenWorldRoadSegment {
  readonly id: string;
  readonly name: string;
  readonly surface: 'ASPHALT' | 'DIRT';
  readonly widthMeters: number;
  readonly points: ReadonlyArray<readonly [number, number]>;
}

export interface OpenWorldMissionSpec {
  readonly id: OpenWorldMissionId;
  readonly orderIndex: number;
  readonly regionId: RegionId;
  readonly category: OpenWorldMissionCategory;
  readonly codeName: string;
  readonly title: string;
  readonly titleMm: string;
  readonly description: string;
  readonly descriptionMm: string;
  readonly missionLocation: readonly [number, number];
  readonly arrivalRadiusMeters: number;
  readonly startBaseRegion: RegionId;
  readonly routeWaypoints: ReadonlyArray<readonly [number, number]>;
  readonly convoyApproachOrigin?: readonly [number, number];
  readonly recommendedVehicle: VehicleTypeId;
  readonly recommendedWeapon?: WeaponId;
  readonly defaultFaction: FactionId;
  readonly recommendedDifficulty: MissionDifficulty;
  readonly enemyCount: number;
  readonly convoyVehicleCount: number;
  readonly rewards: {
    readonly baseXp: number;
    readonly baseCredits: number;
  };
  readonly prerequisiteMissionId: OpenWorldMissionId | null;
  readonly unlocksRegionId?: RegionId;
  readonly objectivesSummary: ReadonlyArray<{ readonly en: string; readonly mm: string }>;
}

export const OPEN_WORLD_ROADS: readonly OpenWorldRoadSegment[] = [
  {
    id: 'road_highway_main',
    name: 'ASIAN HIGHWAY 8 (MILITARY CAMP - HIGHWAY - RIVER - VILLAGE)',
    surface: 'ASPHALT',
    widthMeters: 11.0,
    points: [
      [310, -180],
      [250, -70],
      [145, 55],
      [60, 50],
      [-2, 36],
      [-30, 40],
      [-58, 44],
      [-140, 120],
      [-265, 215],
      [-310, 240],
    ],
  },
  {
    id: 'road_forest_branch',
    name: 'HIGHWAY JUNCTION TO DEEP FOREST RESERVE',
    surface: 'DIRT',
    widthMeters: 8.5,
    points: [
      [-64, 46],
      [-120, -45],
      [-210, -120],
      [-280, -180],
    ],
  },
  {
    id: 'road_border_pass',
    name: 'FOREST CANOPY TO DAWNA BORDER CANYON',
    surface: 'DIRT',
    widthMeters: 8.0,
    points: [
      [-280, -180],
      [-295, -260],
      [-270, -320],
      [-290, -370],
    ],
  },
  {
    id: 'road_mountain_ridge',
    name: 'CAMP PYIDAUNG TO HIGHLAND CREST SWITCHBACKS',
    surface: 'ASPHALT',
    widthMeters: 9.0,
    points: [
      [310, -180],
      [325, -255],
      [285, -315],
      [280, -380],
    ],
  },
  {
    id: 'road_northern_frontier',
    name: 'NORTHERN BORDER TO HIGHLAND RIDGE PASS',
    surface: 'DIRT',
    widthMeters: 7.5,
    points: [
      [-290, -370],
      [-266, -353],
      [-243, -348],
      [-220, -343],
      [-130, -395],
      [65, -385],
      [280, -380],
    ],
  },
];

export const OPEN_WORLD_RIVER_POLYLINE: ReadonlyArray<readonly [number, number]> = [
  [-295, -490],
  [-240, -340],
  [-175, -180],
  [-95, -40],
  [-30, 40],
  [35, 165],
  [90, 340],
  [120, 510],
];

export const OPEN_WORLD_MISSIONS: readonly OpenWorldMissionSpec[] = [
  {
    id: 'ow_camp_capture',
    orderIndex: 1,
    regionId: 'MILITARY_CAMP',
    category: 'CAMP_CAPTURE',
    codeName: 'OW-01 // CAMP PYIDAUNG RAID',
    title: 'FORWARD CAMP ASSAULT & SEIZURE',
    titleMm: 'ရှေ့တန်းတပ်စခန်း စီးနင်းသိမ်းပိုက်ရေး',
    description:
      'Drive from Staging Point into the Eastern Barracks perimeter, disembark your squad, neutralize heavy bunker sentries, and seize Command Central.',
    descriptionMm:
      'အခြေစိုက်စခန်းအပြင်ဘက်မှ Ford Raptor ဖြင့် ချဉ်းကပ်ပြီး တပ်စိတ်နှင့်အတူ ဆင်းသက်ကာ စစ်စခန်းအတွင်းရှိ ရန်သူများကို ချေမှုန်း၍ ဌာနချုပ်ကို သိမ်းပိုက်ပါ။',
    missionLocation: [340, -210],
    arrivalRadiusMeters: 34,
    startBaseRegion: 'HIGHWAY',
    routeWaypoints: [
      [148, 86],
      [250, -70],
      [340, -152],
      [340, -210],
    ],
    recommendedVehicle: 'ford_raptor',
    defaultFaction: 'EAO',
    recommendedDifficulty: 'VETERAN',
    enemyCount: 12,
    convoyVehicleCount: 2,
    rewards: { baseXp: 680, baseCredits: 520 },
    prerequisiteMissionId: null,
    objectivesSummary: [
      { en: 'Drive Ford Raptor to Camp Pyidaung Perimeter', mm: 'တပ်စခန်းစည်းသို့ မော်တော်ယာဉ်ဖြင့် ချီတက်ပါ' },
      { en: 'Neutralize 12 Camp Garrison Defenders', mm: 'စခန်းစောင့် ရန်သူ (၁၂) ဦးကို ချေမှုန်းပါ' },
      { en: 'Capture Forward Command Bunker', mm: 'ကွပ်ကဲရေး ဘန်ကာကို သိမ်းပိုက်ပါ' },
    ],
  },
  {
    id: 'ow_highway_interdict',
    orderIndex: 2,
    regionId: 'HIGHWAY',
    category: 'HIGHWAY_OPERATIONS',
    codeName: 'OW-02 // ROUTE 8 INTERDICT',
    title: 'HIGHWAY CHECKPOINT & CONVOY INTERDICTION',
    titleMm: 'အမြန်လမ်း စစ်ဆေးရေးဂိတ်နှင့် ယာဉ်တန်းဖြတ်တောက်ရေး',
    description:
      'Board your squad at Camp Pyidaung, drive down Asian Highway 8 to the fortified road intersection, ambush the approaching armored supply column, and clear the checkpoint.',
    descriptionMm:
      'တပ်စိတ်ကို ကားပေါ်တင်၍ အမြန်လမ်းမကြီးအတိုင်း မောင်းနှင်ပြီး လမ်းဆုံစစ်ဆေးရေးဂိတ်သို့ ချီတက်ကာ ချဉ်းကပ်လာသော ရန်သူ့ယာဉ်တန်းကို ဖြတ်တောက်တိုက်ခိုက်ပါ။',
    missionLocation: [145, 55],
    arrivalRadiusMeters: 32,
    startBaseRegion: 'MILITARY_CAMP',
    routeWaypoints: [
      [275, -155],
      [250, -70],
      [145, 55],
    ],
    recommendedVehicle: 'ford_raptor',
    defaultFaction: 'EAO',
    recommendedDifficulty: 'VETERAN',
    enemyCount: 10,
    convoyVehicleCount: 3,
    rewards: { baseXp: 760, baseCredits: 640 },
    prerequisiteMissionId: null,
    unlocksRegionId: 'BORDER',
    objectivesSummary: [
      { en: 'Drive Down Highway 8 to Checkpoint Alpha', mm: 'အမြန်လမ်း ၈ အတိုင်း စစ်ဆေးရေးဂိတ်သို့ သွားပါ' },
      { en: 'Destroy 3 Incoming Enemy Convoy Vehicles', mm: 'ရန်သူ့စစ်ကားနှင့် သံချပ်ကာယာဉ်တန်း (၃) စီး ဖျက်ဆီးပါ' },
      { en: 'Secure Highway Intersection', mm: 'အမြန်လမ်းဆုံ ဂိတ်ကို ထိန်းချုပ်ပါ' },
    ],
  },
  {
    id: 'ow_forest_ambush',
    orderIndex: 3,
    regionId: 'FOREST',
    category: 'FOREST_OPERATIONS',
    codeName: 'OW-03 // CANOPY STRIKE',
    title: 'FOREST TRAIL AMBUSH & COMMS SABOTAGE',
    titleMm: 'သစ်တောလမ်း ချုံခိုတိုက်ပွဲနှင့် စခန်းရှင်းလင်းရေး',
    description:
      'Navigate your squad off-road through the Dipterocarp Timber Reserve along logging dirt trails, eliminate hostile patrols, and seize the jungle forward outpost.',
    descriptionMm:
      'တောတွင်းမြေသားလမ်းအတိုင်း ကြမ်းတမ်းသော တောအုပ်ထဲသို့ မောင်းနှင်ဝင်ရောက်ပြီး ရန်သူ့ကင်းတပ်များကို ချုံခိုတိုက်ခိုက်၍ တောတွင်းစခန်းကို သိမ်းပိုက်ပါ။',
    missionLocation: [-275, -170],
    arrivalRadiusMeters: 34,
    startBaseRegion: 'RIVER',
    routeWaypoints: [
      [-68, 52],
      [-120, -45],
      [-210, -120],
      [-275, -170],
    ],
    recommendedVehicle: 'ford_raptor',
    defaultFaction: 'EAO',
    recommendedDifficulty: 'VETERAN',
    enemyCount: 12,
    convoyVehicleCount: 2,
    rewards: { baseXp: 790, baseCredits: 660 },
    prerequisiteMissionId: null,
    unlocksRegionId: 'BORDER',
    objectivesSummary: [
      { en: 'Drive Off-Road Trail into Forest Reserve', mm: 'တောတွင်းလမ်းအတိုင်း သစ်တောနယ်မြေသို့ မောင်းနှင်ပါ' },
      { en: 'Ambush Jungle Patrols & Destroy Supply Vehicles', mm: 'တောတွင်းကင်းတပ်နှင့် ရိက္ခာကားများ ချေမှုန်းပါ' },
      { en: 'Capture Timber Outpost', mm: 'သစ်တောရှေ့တန်းစခန်းကို သိမ်းပိုက်ပါ' },
    ],
  },
  {
    id: 'ow_river_crossing',
    orderIndex: 4,
    regionId: 'RIVER',
    category: 'RIVER_CROSSING',
    codeName: 'OW-04 // CHINDWIN BRIDGEHEAD',
    title: 'STRATEGIC RIVER BRIDGE CROSSING',
    titleMm: 'မဟာဗျူဟာမြောက် မြစ်ကူးတံတား သိမ်းပိုက်ရေး',
    description:
      'Race across Highway 8 to the Emerald River Gorge, breach enemy bridgehead defenses on both riverbanks, and hold the crossing against armored reinforcement.',
    descriptionMm:
      'မြစ်ဝှမ်းတံတားကြီးသို့ ချီတက်ပြီး မြစ်ကမ်းနှစ်ဖက်ရှိ ရန်သူ့ခံစစ်စည်းများကို ချေမှုန်းကာ တံတားထိပ်ကို သိမ်းပိုက်ထိန်းချုပ်ပါ။',
    missionLocation: [-20, 35],
    arrivalRadiusMeters: 32,
    startBaseRegion: 'HIGHWAY',
    routeWaypoints: [
      [148, 86],
      [60, 50],
      [-20, 35],
    ],
    recommendedVehicle: 'ford_raptor',
    defaultFaction: 'TATMADAW',
    recommendedDifficulty: 'VETERAN',
    enemyCount: 12,
    convoyVehicleCount: 0,
    rewards: { baseXp: 820, baseCredits: 680 },
    prerequisiteMissionId: null,
    unlocksRegionId: 'MOUNTAIN',
    objectivesSummary: [
      { en: 'Drive Ford Raptor to River Bridgehead', mm: 'မြစ်ကူးတံတားထိပ်သို့ မောင်းနှင်ချီတက်ပါ' },
      { en: 'Clear East & West Riverbank Bunkers', mm: 'မြစ်ကမ်းနှစ်ဖက်ရှိ ရန်သူ့ဘန်ကာများ ရှင်းလင်းပါ' },
      { en: 'Hold Strategic Bridge Crossing', mm: 'မြစ်ကူးတံတားကို သိမ်းပိုက်ထိန်းချုပ်ပါ' },
    ],
  },
  {
    id: 'ow_village_security',
    orderIndex: 5,
    regionId: 'VILLAGE',
    category: 'VILLAGE_SECURITY',
    codeName: 'OW-05 // THAZIN LIBERATION',
    title: 'VILLAGE SECURITY & CIVILIAN EXTRACTION',
    titleMm: 'သဇင်ကျေးရွာ လုံခြုံရေးနှင့် ပြည်သူကယ်ထုတ်ရေး',
    description:
      'Transport your squad across the River Bridge into Thazin Village, defeat occupying insurgents among the stilt homes, rescue trapped villagers, and guard extraction.',
    descriptionMm:
      'မြစ်ကူးတံတားကို ဖြတ်ကျော်၍ သဇင်ကျေးရွာသို့ သွားရောက်ပြီး ရွာတွင်းရှိ ရန်သူများကို တိုက်ထုတ်ကာ ပြည်သူများကို ဘေးကင်းရာသို့ ကယ်ထုတ်ပါ။',
    missionLocation: [-315, 245],
    arrivalRadiusMeters: 34,
    startBaseRegion: 'RIVER',
    routeWaypoints: [
      [-30, 40],
      [-140, 120],
      [-265, 215],
      [-315, 245],
    ],
    recommendedVehicle: 'ford_raptor',
    defaultFaction: 'EAO',
    recommendedDifficulty: 'VETERAN',
    enemyCount: 12,
    convoyVehicleCount: 0,
    rewards: { baseXp: 840, baseCredits: 710 },
    prerequisiteMissionId: null,
    objectivesSummary: [
      { en: 'Drive Through Valley Road to Thazin Village', mm: 'တောင်ကြားလမ်းအတိုင်း သဇင်ရွာသို့ မောင်းနှင်ပါ' },
      { en: 'Clear Occupying Garrison Around Stilt Houses', mm: 'ကျေးရွာအတွင်းရှိ ရန်သူများကို တိုက်ခိုက်ရှင်းလင်းပါ' },
      { en: 'Rescue & Evacuate Trapped Villagers', mm: 'ပိတ်မိနေသော ပြည်သူများကို ကယ်ထုတ်ပါ' },
    ],
  },
  {
    id: 'ow_convoy_escort',
    orderIndex: 6,
    regionId: 'HIGHWAY',
    category: 'CONVOY_ESCORT',
    codeName: 'OW-06 // LIFELINE ESCORT',
    title: 'INTER-REGION SUPPLY CONVOY ESCORT',
    titleMm: 'နယ်မြေဖြတ်ကျော် ရိက္ခာယာဉ်တန်း လုံခြုံရေး',
    description:
      'Drive forward along Highway 8 clearing ambushers ahead of an allied humanitarian relief convoy en route from Military Camp to Thazin Village.',
    descriptionMm:
      'စစ်စခန်းမှ သဇင်ကျေးရွာသို့ ဦးတည်မည့် မဟာမိတ် ထောက်ပံ့ရေးယာဉ်တန်း ရှေ့မှနေ၍ အမြန်လမ်း ခြုံခိုတိုက်ခိုက်မှုများကို ရှင်းလင်းစောင့်ရှောက်ပါ။',
    missionLocation: [10, 62],
    arrivalRadiusMeters: 34,
    startBaseRegion: 'MILITARY_CAMP',
    routeWaypoints: [
      [275, -155],
      [145, 55],
      [10, 62],
      [-140, 120],
      [-265, 215],
    ],
    recommendedVehicle: 'ford_raptor',
    defaultFaction: 'TATMADAW',
    recommendedDifficulty: 'ELITE',
    enemyCount: 14,
    convoyVehicleCount: 0,
    rewards: { baseXp: 900, baseCredits: 760 },
    prerequisiteMissionId: null,
    objectivesSummary: [
      { en: 'Rendezvous Along Highway 8 Corridor', mm: 'အမြန်လမ်း ၈ စစ်ကြောင်းလမ်းတွင် ချိတ်ဆက်ပါ' },
      { en: 'Eliminate Highway & Bridge Ambushers', mm: 'လမ်းကြောင်းတစ်လျှောက် ခြုံခိုရန်သူများ ရှင်းလင်းပါ' },
      { en: 'Ensure Safe Arrival of Allied Relief Envoy', mm: 'မဟာမိတ်ယာဉ်တန်း ဘေးကင်းစွာ ရောက်ရှိစေပါ' },
    ],
  },
  {
    id: 'ow_border_patrol',
    orderIndex: 7,
    regionId: 'BORDER',
    category: 'BORDER_PATROL',
    codeName: 'OW-07 // DAWNA PATROL',
    title: 'BORDER CANYON PATROL & OUTPOST SWEEP',
    titleMm: 'နယ်စပ်တောင်ကြား ကင်းလှည့်နှင့် စခန်းရှင်းလင်းရေး',
    description:
      'Push up the misty mountain pass into the Dawna Border Canyon, intercept hostile smuggling trucks, and secure the frontier border post.',
    descriptionMm:
      'မြူနှင်းများဖုံးနေသော နယ်စပ်တောင်ကြားကားလမ်းအတိုင်း ချီတက်ပြီး နယ်စပ်ဖြတ်ကျော် ရန်သူ့ယာဉ်တန်းနှင့် စခန်းကို ရှင်းလင်းသိမ်းပိုက်ပါ။',
    missionLocation: [-285, -365],
    arrivalRadiusMeters: 34,
    startBaseRegion: 'FOREST',
    routeWaypoints: [
      [-235, -140],
      [-295, -260],
      [-285, -365],
    ],
    recommendedVehicle: 'ford_raptor',
    defaultFaction: 'TATMADAW',
    recommendedDifficulty: 'ELITE',
    enemyCount: 14,
    convoyVehicleCount: 2,
    rewards: { baseXp: 940, baseCredits: 800 },
    prerequisiteMissionId: 'ow_forest_ambush',
    unlocksRegionId: 'MOUNTAIN',
    objectivesSummary: [
      { en: 'Drive Border Canyon Pass with Squad', mm: 'တပ်စိတ်နှင့်အတူ နယ်စပ်တောင်ကြားလမ်းသို့ မောင်းနှင်ပါ' },
      { en: 'Destroy 2 Border Escort Vehicles', mm: 'နယ်စပ်စောင့် ရန်သူ့ယာဉ် (၂) စီးကို ဖျက်ဆီးပါ' },
      { en: 'Capture Dawna Frontier Border Post', mm: 'နယ်စပ်စခန်းဂိတ်ကို သိမ်းပိုက်ပါ' },
    ],
  },
  {
    id: 'ow_mountain_assault',
    orderIndex: 8,
    regionId: 'MOUNTAIN',
    category: 'MOUNTAIN_OPERATIONS',
    codeName: 'OW-08 // SKYLINE SUMMIT',
    title: 'MOUNTAIN PASS SWITCHBACK & SUMMIT SIEGE',
    titleMm: 'တောင်တန်းစခန်း တက်ရောက်သိမ်းပိုက်ရေး စစ်ဆင်ရေး',
    description:
      'Climb steep rocky switchbacks in 4x4 high-torque off-road drive to reach the Highland Crest Radar Battery, break elite summit defenders, and liberate the mountain stronghold.',
    descriptionMm:
      'မတ်စောက်သော တောင်တက်ကားလမ်းအတိုင်း Ford Raptor 4x4 ဖြင့် တက်ရောက်ပြီး တောင်ထိပ်စစ်စခန်းရှိ အထူးတပ်ဖွဲ့များနှင့် သံချပ်ကာယာဉ်များကို ချေမှုန်းသိမ်းပိုက်ပါ။',
    missionLocation: [285, -375],
    arrivalRadiusMeters: 36,
    startBaseRegion: 'MILITARY_CAMP',
    routeWaypoints: [
      [275, -155],
      [325, -255],
      [285, -315],
      [285, -375],
    ],
    recommendedVehicle: 'ford_raptor',
    defaultFaction: 'EAO',
    recommendedDifficulty: 'ELITE',
    enemyCount: 16,
    convoyVehicleCount: 2,
    rewards: { baseXp: 1150, baseCredits: 980 },
    prerequisiteMissionId: 'ow_river_crossing',
    objectivesSummary: [
      { en: 'Ascend Rocky Switchbacks to Highland Crest', mm: 'တောင်တက်လမ်းအတိုင်း ဗျူဟာကုန်းထိပ်သို့ တက်ရောက်ပါ' },
      { en: 'Destroy Summit Armored Support Vehicles', mm: 'တောင်ထိပ်ရှိ ရန်သူ့သံချပ်ကာယာဉ်များ ဖျက်ဆီးပါ' },
      { en: 'Capture Highland Crest Radar Fortress', mm: 'တောင်တန်း ရေဒါခံတပ်ကြီးကို သိမ်းပိုက်ပါ' },
    ],
  },
  {
    id: 'ow_highway_vip_ambush',
    orderIndex: 9,
    regionId: 'HIGHWAY',
    category: 'VIP_ASSASSINATION',
    codeName: 'OW-09 // MOTORCADE HIT',
    title: 'ROADSIDE VIP MOTORCADE AMBUSH',
    titleMm: 'အမြန်လမ်း ရာထူးမြင့်အရာရှိ ယာဉ်တန်း ချုံခိုလုပ်ကြံရေး',
    description:
      'Deploy to the Highway 8 Toll Overlook, wait in roadside ambush until the enemy Commander’s armored SUV motorcade rolls up from the East, wreck the escort vehicles, and assassinate the High-Value Officer.',
    descriptionMm:
      'အမြန်လမ်းမကြီးဘေးတွင် ချုံခိုစောင့်ဆိုင်းနေပြီး ရန်သူ့ရာထူးမြင့်အရာရှိကြီး စီးနင်းလာသည့် မော်တော်ယာဉ်တန်း ဖြတ်သန်းလာချိန်တွင် ပစ်ခတ်တားဆီး၍ အရာရှိကြီးနှင့် ကိုယ်ရံတော်များကို လုပ်ကြံချေမှုန်းပါ။',
    missionLocation: [112, 52],
    arrivalRadiusMeters: 34,
    startBaseRegion: 'RIVER',
    routeWaypoints: [
      [-68, 52],
      [60, 50],
      [112, 52],
    ],
    convoyApproachOrigin: [250, -70],
    recommendedVehicle: 'ford_raptor',
    recommendedWeapon: 'svd_marksman',
    defaultFaction: 'EAO',
    recommendedDifficulty: 'VETERAN',
    enemyCount: 10,
    convoyVehicleCount: 3,
    rewards: { baseXp: 1050, baseCredits: 880 },
    prerequisiteMissionId: null,
    objectivesSummary: [
      { en: 'Set Roadside Ambush at Highway 8 Toll Gantry', mm: 'အမြန်လမ်း ဂိတ်အနီးတွင် ချုံခိုနေရာယူစောင့်ဆိုင်းပါ' },
      { en: 'Intercept & Wreck Approaching VIP SUV Motorcade (3 Vehicles)', mm: 'ကားလမ်းမှ ချဉ်းကပ်လာသော VIP ယာဉ်တန်း (၃) စီးကို တိုက်ခိုက်ဖျက်ဆီးပါ' },
      { en: 'Assassinate High-Ranking Commander (HVT) & Guards', mm: 'ရာထူးမြင့်တပ်မှူးကြီး (HVT) နှင့် ကိုယ်ရံတော်များကို ချေမှုန်းပါ' },
    ],
  },
  {
    id: 'ow_border_motorcade_strike',
    orderIndex: 10,
    regionId: 'BORDER',
    category: 'VIP_ASSASSINATION',
    codeName: 'OW-10 // CANYON VIP STRIKE',
    title: 'BORDER PASS GENERAL CONVOY AMBUSH',
    titleMm: 'နယ်စပ်တောင်ကြား ဗိုလ်ချုပ်ယာဉ်တန်း ချုံခိုလုပ်ကြံရေး',
    description:
      'Position your squad beside the Dawna Frontier pass road, wait for the opposing General’s armed staff convoy arriving from the northern frontier, destroy all 3 vehicles, and neutralize the HVT officer.',
    descriptionMm:
      'နယ်စပ်တောင်ကြားကားလမ်းဘေးမှ စောင့်ဆိုင်းပြီး မြောက်ဘက်နယ်စပ်မှ ဆင်းလာမည့် ဗိုလ်ချုပ်ကြီး၏ စစ်ယာဉ်တန်း (၃) စီးကို ချုံခိုဖြတ်တောက်၍ ဗိုလ်ချုပ်ကြီးကို လုပ်ကြံသုတ်သင်ပါ။',
    missionLocation: [-285, -355],
    arrivalRadiusMeters: 34,
    startBaseRegion: 'FOREST',
    routeWaypoints: [
      [-235, -140],
      [-270, -320],
      [-285, -355],
    ],
    convoyApproachOrigin: [-130, -395],
    recommendedVehicle: 'ford_raptor',
    recommendedWeapon: 'awm_sniper',
    defaultFaction: 'TATMADAW',
    recommendedDifficulty: 'ELITE',
    enemyCount: 12,
    convoyVehicleCount: 3,
    rewards: { baseXp: 1240, baseCredits: 1050 },
    prerequisiteMissionId: null,
    objectivesSummary: [
      { en: 'Hold Concealed Ambush Overlooking Border Gate Pass', mm: 'နယ်စပ်ဂိတ် ကားလမ်းအနီး ချုံခိုနေရာယူစောင့်ဆိုင်းပါ' },
      { en: 'Ambush Approaching Frontier Staff Motorcade (3 Vehicles)', mm: 'ချဉ်းကပ်လာသော ဗိုလ်ချုပ်ယာဉ်တန်း (၃) စီးကို ချေမှုန်းပါ' },
      { en: 'Eliminate Border Sector General (HVT)', mm: 'နယ်စပ်စစ်ဆင်ရေးမှူး ဗိုလ်ချုပ် (HVT) ကို လုပ်ကြံပါ' },
    ],
  },
  {
    id: 'ow_mountain_sniper_overwatch',
    orderIndex: 11,
    regionId: 'MOUNTAIN',
    category: 'SNIPER_OVERWATCH',
    codeName: 'OW-11 // EAGLE EYE RIDGE',
    title: 'HIGHLAND CREST SNIPER OVERWATCH',
    titleMm: 'တောင်ထိပ်စခန်း စနိုက်ပါ တာဝေးချောင်းမြောင်းပစ်ခတ်ရေး',
    description:
      'Deploy with an AWM .338 Magnum Sniper Rifle onto the stony mountain ridge overlooking the Highland Radar Battery. Eliminate enemy spotters, counter-snipers, and the base Commander at long range.',
    descriptionMm:
      'AWM စနိုက်ပါရိုင်ဖယ်ဖြင့် တောင်ထိပ်ရေဒါစခန်းကို အပေါ်စီးမြင်နိုင်သော ကျောက်တောင်ကုန်းမှနေ၍ ရန်သူ့စနိုက်ပါများနှင့် တပ်မှူးကို တာဝေးမှ တိကျစွာ ပစ်ခတ်ချေမှုန်းပါ။',
    missionLocation: [268, -342],
    arrivalRadiusMeters: 34,
    startBaseRegion: 'MILITARY_CAMP',
    routeWaypoints: [
      [275, -155],
      [325, -255],
      [268, -342],
    ],
    recommendedVehicle: 'ford_raptor',
    recommendedWeapon: 'awm_sniper',
    defaultFaction: 'EAO',
    recommendedDifficulty: 'ELITE',
    enemyCount: 12,
    convoyVehicleCount: 0,
    rewards: { baseXp: 1180, baseCredits: 990 },
    prerequisiteMissionId: null,
    objectivesSummary: [
      { en: 'Take Sniper Ridge Overwatch Near Radar Summit', mm: 'တောင်ထိပ်ရေဒါစခန်းအနီး စနိုက်ပါနေရာသို့ တက်ရောက်ပါ' },
      { en: 'Eliminate Counter-Snipers & Radar Battery Commander', mm: 'ရန်သူ့စနိုက်ပါများနှင့် စခန်းမှူးကို တာဝေးမှ ချေမှုန်းပါ' },
    ],
  },
  {
    id: 'ow_river_sniper_purge',
    orderIndex: 12,
    regionId: 'RIVER',
    category: 'SNIPER_OVERWATCH',
    codeName: 'OW-12 // GORGE MARKSMAN',
    title: 'EMERALD GORGE SNIPER OVERWATCH',
    titleMm: 'မြစ်ဝှမ်းတံတား စနိုက်ပါ တာဝေးရှင်းလင်းရေး',
    description:
      'Equip an SVD Dragunov Marksman Rifle and establish long-range overwatch on the elevated eastern canyon bank overlooking the Emerald River Bridge. Pick off bridge sentries and RPG gunners.',
    descriptionMm:
      'SVD စနိုက်ပါရိုင်ဖယ်ဖြင့် မြစ်ဝှမ်းတံတားကြီးကို အပေါ်စီးမြင်ရသော ကမ်းပါးမှ နေရာယူပြီး တံတားစောင့် ရန်သူများနှင့် RPG တပ်သားများကို တာဝေးမှ ပစ်ခတ်ရှင်းလင်းပါ။',
    missionLocation: [16, 44],
    arrivalRadiusMeters: 32,
    startBaseRegion: 'HIGHWAY',
    routeWaypoints: [
      [148, 86],
      [60, 50],
      [16, 44],
    ],
    recommendedVehicle: 'ford_raptor',
    recommendedWeapon: 'svd_marksman',
    defaultFaction: 'TATMADAW',
    recommendedDifficulty: 'VETERAN',
    enemyCount: 10,
    convoyVehicleCount: 0,
    rewards: { baseXp: 960, baseCredits: 820 },
    prerequisiteMissionId: null,
    objectivesSummary: [
      { en: 'Set Up Sniper Overwatch East of Emerald River Bridge', mm: 'မြစ်ကူးတံတားအရှေ့ဘက် ကမ်းပါးတွင် စနိုက်ပါနေရာယူပါ' },
      { en: 'Pick Off Bridgehead Officers & Heavy Sentries', mm: 'တံတားထိပ် ရန်သူ့အရာရှိနှင့် ကင်းတပ်များကို စနိုက်ပါဖြင့် ချေမှုန်းပါ' },
    ],
  },
];

export type OpenWorldJourneyStage =
  | 'IDLE'
  | 'BRIEFING'
  | 'BOARDING_SQUAD'
  | 'DRIVING_TO_MISSION'
  | 'MISSION_COMBAT'
  | 'COMPLETED';

export class WorldManager {
  public readonly regions = new RegionManager();
  private readonly completedMissionIds = new Set<OpenWorldMissionId>();
  private readonly listeners = new Set<() => void>();

  public selectedRegionId: RegionId = 'MILITARY_CAMP';
  public selectedMissionId: OpenWorldMissionId = 'ow_camp_capture';
  public selectedVehicleId: VehicleTypeId = 'military_truck';
  public selectedTruckCanopy = true;
  public timeOfDay: WorldTimeOfDay = 'DAY';
  public journeyStage: OpenWorldJourneyStage = 'IDLE';

  // Custom Open-World 30 vs 30 Battle Sandbox Configuration
  public plannerMode: 'PRESET' | 'CUSTOM' = 'PRESET';
  public customStagingRegionId: RegionId = 'MILITARY_CAMP';
  public customEnemyPins: Array<readonly [number, number]> = [[145, 55]];
  public customMapTool: 'REPLACE_ENEMY' | 'ADD_ENEMY_PIN' = 'REPLACE_ENEMY';
  public customAllyCount = 16;
  public customEnemyCount = 16;
  public customEnemyArmorCount = 1;
  public customBattleStyle: CustomBattleStyle = 'ASSAULT';

  public playerX = 275;
  public playerZ = -155;
  public playerYaw = 0.85;
  public vehicleX = 275;
  public vehicleZ = -155;
  public vehicleYaw = 0.85;

  public constructor() {
    this.recomputeRegionUnlocks();
  }

  public onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emitChange(): void {
    for (const fn of this.listeners) fn();
  }

  public getAllMissions(): readonly OpenWorldMissionSpec[] {
    return OPEN_WORLD_MISSIONS;
  }

  public getMissionById(id: OpenWorldMissionId): OpenWorldMissionSpec {
    if (id === 'ow_custom_battle') {
      return this.buildCustomMissionSpec();
    }
    return OPEN_WORLD_MISSIONS.find((m) => m.id === id) ?? OPEN_WORLD_MISSIONS[0];
  }

  public setPlannerMode(mode: 'PRESET' | 'CUSTOM'): void {
    this.plannerMode = mode;
    this.emitChange();
  }

  public setCustomStagingRegion(regionId: RegionId): void {
    this.customStagingRegionId = regionId;
    this.emitChange();
  }

  public setCustomMapTool(tool: 'REPLACE_ENEMY' | 'ADD_ENEMY_PIN'): void {
    this.customMapTool = tool;
    this.emitChange();
  }

  public setCustomBattleStyle(style: CustomBattleStyle): void {
    this.customBattleStyle = style;
    this.emitChange();
  }

  public setCustomForceCounts(params: {
    readonly allyCount?: number;
    readonly enemyCount?: number;
    readonly enemyArmorCount?: number;
  }): void {
    if (params.allyCount !== undefined) {
      this.customAllyCount = Math.max(1, Math.min(30, Math.round(params.allyCount)));
    }
    if (params.enemyCount !== undefined) {
      this.customEnemyCount = Math.max(1, Math.min(30, Math.round(params.enemyCount)));
    }
    if (params.enemyArmorCount !== undefined) {
      this.customEnemyArmorCount = Math.max(0, Math.min(4, Math.round(params.enemyArmorCount)));
    }
    this.emitChange();
  }

  public placeCustomEnemyPin(wx: number, wz: number): void {
    const cx = Math.max(-465, Math.min(465, Math.round(wx)));
    const cz = Math.max(-465, Math.min(465, Math.round(wz)));
    const stagingPad = this.regions.getRegion(this.customStagingRegionId).vehicleStagingPad;
    const dx = cx - stagingPad[0];
    const dz = cz - stagingPad[1];
    const dist = Math.hypot(dx, dz);
    // Keep enemy pin >= 58m from staging base so initial truck convoy staging is safe
    const finalX =
      dist < 58 ? Math.round(stagingPad[0] + (dx / Math.max(1, dist)) * 64) : cx;
    const finalZ =
      dist < 58 ? Math.round(stagingPad[1] + (dz / Math.max(1, dist)) * 64) : cz;

    if (this.customMapTool === 'ADD_ENEMY_PIN') {
      if (this.customEnemyPins.length >= 5) {
        this.customEnemyPins = [...this.customEnemyPins.slice(1), [finalX, finalZ]];
      } else {
        this.customEnemyPins = [...this.customEnemyPins, [finalX, finalZ]];
      }
    } else {
      this.customEnemyPins = [[finalX, finalZ]];
    }
    this.emitChange();
  }

  public removeLastCustomEnemyPin(): void {
    if (this.customEnemyPins.length > 1) {
      this.customEnemyPins = this.customEnemyPins.slice(0, -1);
      this.emitChange();
    }
  }

  public clearCustomEnemyPins(): void {
    const reg = this.regions.getRegion(this.customStagingRegionId);
    const fallbackTarget: readonly [number, number] =
      reg.id === 'HIGHWAY' ? [310, -180] : [145, 55];
    this.customEnemyPins = [fallbackTarget];
    this.emitChange();
  }

  public getConvoyRequirement(): {
    readonly allyTotal: number;
    readonly aiCompanionCount: number;
    readonly seatsPerVehicle: number;
    readonly vehicleCount: number;
  } {
    const desc = getVehicleDescriptor(this.selectedVehicleId);
    const seatsPerVehicle = Math.max(1, desc.seats.length);
    const allyTotal = Math.max(1, Math.min(30, this.customAllyCount));
    const vehicleCount = Math.max(1, Math.ceil(allyTotal / seatsPerVehicle));
    return {
      allyTotal,
      aiCompanionCount: Math.max(0, allyTotal - 1),
      seatsPerVehicle,
      vehicleCount,
    };
  }

  public buildCustomMissionSpec(): OpenWorldMissionSpec {
    const baseReg = this.regions.getRegion(this.customStagingRegionId);
    const pins =
      this.customEnemyPins.length > 0 ? this.customEnemyPins : ([[145, 55]] as const);
    const primaryPin = pins[0];
    const targetReg = this.regions.resolveRegionAtPosition(primaryPin[0], primaryPin[1]);
    const [sx, sz] = [baseReg.vehicleStagingPad[0], baseReg.vehicleStagingPad[1]];
    const [tx, tz] = primaryPin;

    // Auto-route across river bridge (-30, 40) if staging base and target lie on opposite banks
    const waypoints: Array<readonly [number, number]> = [[sx, sz]];
    const riverGuessX = -155;
    if ((sx - riverGuessX) * (tx - riverGuessX) < -800) {
      waypoints.push([-30, 40]);
    } else {
      waypoints.push([Math.round((sx + tx) * 0.5), Math.round((sz + tz) * 0.5)]);
    }
    waypoints.push([tx, tz]);

    const catByStyle: Record<CustomBattleStyle, OpenWorldMissionCategory> = {
      ASSAULT: 'FOREST_OPERATIONS',
      AMBUSH: 'HIGHWAY_OPERATIONS',
      CAPTURE: 'CAMP_CAPTURE',
      DEFEND: 'BORDER_PATROL',
      RESCUE: 'VILLAGE_SECURITY',
    };

    const styleTitleEn: Record<CustomBattleStyle, string> = {
      ASSAULT: 'CUSTOM ASSAULT OPERATION',
      AMBUSH: 'CUSTOM CONVOY AMBUSH',
      CAPTURE: 'CUSTOM ZONE CAPTURE',
      DEFEND: 'CUSTOM PERIMETER HOLD',
      RESCUE: 'CUSTOM CIVILIAN RESCUE',
    };

    const styleTitleMm: Record<CustomBattleStyle, string> = {
      ASSAULT: 'စိတ်ကြိုက် ထိုးစစ်ဆင်နွှဲမှု',
      AMBUSH: 'စိတ်ကြိုက် ချုံခိုတိုက်ခိုက်မှု',
      CAPTURE: 'စိတ်ကြိုက် နယ်မြေသိမ်းပိုက်မှု',
      DEFEND: 'စိတ်ကြိုက် ခံစစ်ထိန်းသိမ်းမှု',
      RESCUE: 'စိတ်ကြိုက် ပြည်သူကယ်ဆယ်ရေး',
    };

    return {
      id: 'ow_custom_battle',
      orderIndex: 99,
      regionId: targetReg.id,
      category: catByStyle[this.customBattleStyle],
      codeName: `CUSTOM // ${this.customAllyCount}v${this.customEnemyCount}`,
      title: `${styleTitleEn[this.customBattleStyle]} (${this.customAllyCount} vs ${this.customEnemyCount})`,
      titleMm: `${styleTitleMm[this.customBattleStyle]} (${this.customAllyCount} vs ${this.customEnemyCount})`,
      description: `Custom open-world deployment from ${baseReg.name} with ${this.getConvoyRequirement().vehicleCount} transport vehicles against ${this.customEnemyCount} hostiles across ${pins.length} marked pocket(s).`,
      descriptionMm: `${baseReg.nameMm} မှ စစ်ယာဉ်တန်း (${this.getConvoyRequirement().vehicleCount} စီး) ဖြင့် စစ်သည် ${this.customAllyCount} ဦး လိုက်ပါ၍ ရန်သူ ${this.customEnemyCount} ဦးကို တိုက်ခိုက်မည့် စစ်ဆင်ရေး။`,
      missionLocation: [tx, tz],
      arrivalRadiusMeters: 38,
      startBaseRegion: this.customStagingRegionId,
      routeWaypoints: waypoints,
      recommendedVehicle: this.selectedVehicleId,
      defaultFaction: 'TATMADAW',
      recommendedDifficulty: 'VETERAN',
      enemyCount: this.customEnemyCount,
      convoyVehicleCount:
        this.customBattleStyle === 'AMBUSH'
          ? Math.max(1, this.customEnemyArmorCount)
          : this.customEnemyArmorCount,
      rewards: {
        baseXp: 600 + this.customEnemyCount * 35 + this.customEnemyArmorCount * 120,
        baseCredits: 800 + this.customEnemyCount * 45 + this.customEnemyArmorCount * 160,
      },
      prerequisiteMissionId: null,
      objectivesSummary: [
        {
          en: `Lead your ${this.getConvoyRequirement().vehicleCount}-vehicle convoy (${this.customAllyCount} troops) to (${tx}, ${tz})`,
          mm: `စစ်ယာဉ်တန်း ${this.getConvoyRequirement().vehicleCount} စီး (စစ်သည် ${this.customAllyCount} ဦး) ဖြင့် နေရာ (${tx}, ${tz}) သို့ ချီတက်ပါ`,
        },
        {
          en: `Eliminate all ${this.customEnemyCount} placed enemy forces${this.customEnemyArmorCount > 0 ? ` & ${this.customEnemyArmorCount} armor` : ''}`,
          mm: `ရန်သူစစ်သည် ${this.customEnemyCount} ဦးကို ချေမှုန်းပါ`,
        },
      ],
    };
  }

  public getMissionsForRegion(regionId: RegionId): readonly OpenWorldMissionSpec[] {
    return OPEN_WORLD_MISSIONS.filter((m) => m.regionId === regionId);
  }

  public isMissionUnlocked(id: OpenWorldMissionId): boolean {
    const m = this.getMissionById(id);
    if (!this.regions.isRegionUnlocked(m.regionId)) return false;
    return m.prerequisiteMissionId === null || this.completedMissionIds.has(m.prerequisiteMissionId);
  }

  public isMissionCompleted(id: OpenWorldMissionId): boolean {
    return this.completedMissionIds.has(id);
  }

  public selectRegion(regionId: RegionId): void {
    this.selectedRegionId = regionId;
    const regionMissions = this.getMissionsForRegion(regionId);
    if (regionMissions.length > 0) {
      this.selectedMissionId = regionMissions[0].id;
    }
    this.emitChange();
  }

  public selectMission(missionId: OpenWorldMissionId): void {
    const m = this.getMissionById(missionId);
    this.selectedMissionId = m.id;
    this.selectedRegionId = m.regionId;
    this.selectedVehicleId = m.recommendedVehicle;
    this.emitChange();
  }

  public selectVehicle(vehicleId: VehicleTypeId): void {
    this.selectedVehicleId = vehicleId;
    this.emitChange();
  }

  public setTruckCanopy(enabled: boolean): void {
    this.selectedTruckCanopy = enabled;
    this.emitChange();
  }

  public setTimeOfDay(tod: WorldTimeOfDay): void {
    this.timeOfDay = tod;
    this.emitChange();
  }

  public setJourneyStage(stage: OpenWorldJourneyStage): void {
    this.journeyStage = stage;
    this.emitChange();
  }

  public updateLiveTransforms(params: {
    readonly playerX: number;
    readonly playerZ: number;
    readonly playerYaw: number;
    readonly vehicleX?: number;
    readonly vehicleZ?: number;
    readonly vehicleYaw?: number;
  }): void {
    this.playerX = params.playerX;
    this.playerZ = params.playerZ;
    this.playerYaw = params.playerYaw;
    if (params.vehicleX !== undefined) this.vehicleX = params.vehicleX;
    if (params.vehicleZ !== undefined) this.vehicleZ = params.vehicleZ;
    if (params.vehicleYaw !== undefined) this.vehicleYaw = params.vehicleYaw;
  }

  public getCurrentRegion(): WorldRegionDefinition {
    return this.regions.resolveRegionAtPosition(this.playerX, this.playerZ);
  }

  public recordOpenWorldMissionComplete(id: OpenWorldMissionId): readonly RegionId[] {
    this.completedMissionIds.add(id);
    const newlyUnlocked = this.recomputeRegionUnlocks();
    this.journeyStage = 'COMPLETED';
    this.emitChange();
    return newlyUnlocked;
  }

  public resetProgressForTesting(): void {
    this.completedMissionIds.clear();
    this.regions.resetToDefaultUnlocks();
    this.journeyStage = 'IDLE';
    this.emitChange();
  }

  private recomputeRegionUnlocks(): RegionId[] {
    const unlockedNow: RegionId[] = [];
    for (const m of OPEN_WORLD_MISSIONS) {
      if (this.completedMissionIds.has(m.id) && m.unlocksRegionId) {
        if (this.regions.unlockRegion(m.unlocksRegionId)) {
          unlockedNow.push(m.unlocksRegionId);
        }
      }
    }
    return unlockedNow;
  }
}
