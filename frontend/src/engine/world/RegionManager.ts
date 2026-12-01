import type { RegionId } from '../../contracts/game.contracts';

export interface RegionAtmosphereSpec {
  readonly skyColorHex: number;
  readonly fogColorHex: number;
  readonly fogDensity: number;
  readonly sunColorHex: number;
  readonly sunIntensity: number;
  readonly hemiSkyHex: number;
  readonly hemiGroundHex: number;
}

export interface WorldRegionDefinition {
  readonly id: RegionId;
  readonly code: string;
  readonly name: string;
  readonly nameMm: string;
  readonly subtitle: string;
  readonly description: string;
  readonly descriptionMm: string;
  readonly center: readonly [number, number];
  readonly radiusMeters: number;
  readonly baseElevationMeters: number;
  readonly vehicleStagingPad: readonly [number, number, number]; // [x, z, yaw]
  readonly connectedRegions: readonly RegionId[];
  readonly unlockedByDefault: boolean;
  readonly unlockHint: string;
  readonly unlockHintMm: string;
  readonly atmosphere: RegionAtmosphereSpec;
}

export const WORLD_REGIONS: readonly WorldRegionDefinition[] = [
  {
    id: 'MILITARY_CAMP',
    code: 'REG-01 // FOB PYIDAUNG',
    name: 'MILITARY CAMP REGION',
    nameMm: 'ရှေ့တန်းတပ်စခန်း နယ်မြေ',
    subtitle: 'Barracks • Motor Pool • Watchtowers • Training Range',
    description:
      'Fortified forward operations base housing vehicle motor pools, sandbagged command bunkers, training ranges, and armored staging bays.',
    descriptionMm:
      'စစ်ယာဉ်တန်းရပ်နားစခန်းများ၊ ကင်းမျှော်စင်များ၊ တပ်စခန်းအဆောက်အဦများနှင့် လေ့ကျင့်ရေးကွင်းများ ပါဝင်သော ရှေ့တန်းအခြေစိုက်စခန်း။',
    center: [310, -180],
    radiusMeters: 155,
    baseElevationMeters: 3.5,
    vehicleStagingPad: [275, -155, 0.85],
    connectedRegions: ['HIGHWAY', 'MOUNTAIN'],
    unlockedByDefault: true,
    unlockHint: 'Initial Forward Staging Base',
    unlockHintMm: 'ကနဦး ရှေ့တန်းအခြေစိုက်စခန်း',
    atmosphere: {
      skyColorHex: 0x6f8fa0,
      fogColorHex: 0x9eb4a8,
      fogDensity: 0.0022,
      sunColorHex: 0xfff0d4,
      sunIntensity: 3.1,
      hemiSkyHex: 0xcde4f5,
      hemiGroundHex: 0x2f3b26,
    },
  },
  {
    id: 'HIGHWAY',
    code: 'REG-02 // ROUTE 8',
    name: 'HIGHWAY REGION',
    nameMm: 'အမြန်လမ်းမကြီး နယ်မြေ',
    subtitle: 'Asphalt Highway • Intersections • Bridges • Checkpoints',
    description:
      'Main paved two-lane Southeast Asian military supply highway with concrete checkpoints, overpasses, and high-speed convoy intersections.',
    descriptionMm:
      'စစ်ဆေးရေးဂိတ်များ၊ လမ်းဆုံများ၊ တံတားများနှင့် ယာဉ်တန်းသွားလာနိုင်သော နှစ်လမ်းသွား ကတ္တရာအမြန်လမ်းမကြီး။',
    center: [120, 60],
    radiusMeters: 165,
    baseElevationMeters: 1.8,
    vehicleStagingPad: [148, 86, -0.62],
    connectedRegions: ['MILITARY_CAMP', 'RIVER', 'VILLAGE', 'FOREST'],
    unlockedByDefault: true,
    unlockHint: 'Open Central Supply Corridor',
    unlockHintMm: 'ပွင့်လင်းသော ဗဟိုထောက်ပံ့ရေးလမ်းမ',
    atmosphere: {
      skyColorHex: 0x7699ab,
      fogColorHex: 0xaabeb4,
      fogDensity: 0.0018,
      sunColorHex: 0xfff4df,
      sunIntensity: 3.3,
      hemiSkyHex: 0xd5ecfa,
      hemiGroundHex: 0x3b3d30,
    },
  },
  {
    id: 'FOREST',
    code: 'REG-03 // TEAK CANOPY',
    name: 'FOREST REGION',
    nameMm: 'အပူပိုင်းသစ်တော နယ်မြေ',
    subtitle: 'Dense Rainforest • Rolling Hills • Dirt Trails • Lumber Outposts',
    description:
      'Dense multi-tier dipterocarp and bamboo highland jungle laced with muddy logging tracks, ambush ridges, and hidden timber camps.',
    descriptionMm:
      'ကျွန်းသစ်တောကြီးများ၊ ဝါးတောတောင်ကုန်းများ၊ တောတွင်းမြေသားလမ်းများနှင့် လျှို့ဝှက်စခန်းငယ်များ ရှိသော နယ်မြေ။',
    center: [-280, -180],
    radiusMeters: 185,
    baseElevationMeters: 4.2,
    vehicleStagingPad: [-235, -140, 0.72],
    connectedRegions: ['HIGHWAY', 'RIVER', 'BORDER'],
    unlockedByDefault: true,
    unlockHint: 'Accessible via West Forest Trail',
    unlockHintMm: 'အနောက်တောတွင်းလမ်းမှ ဝင်ရောက်နိုင်သည်',
    atmosphere: {
      skyColorHex: 0x5c7d78,
      fogColorHex: 0x7da089,
      fogDensity: 0.0034,
      sunColorHex: 0xffe6bd,
      sunIntensity: 2.75,
      hemiSkyHex: 0xb7dac8,
      hemiGroundHex: 0x20351d,
    },
  },
  {
    id: 'RIVER',
    code: 'REG-04 // EMERALD GORGE',
    name: 'RIVER REGION',
    nameMm: 'မြစ်ဝှမ်းနှင့် တံတား နယ်မြေ',
    subtitle: 'Winding River • Steel & Teak Bridges • Riverbanks • Water Mist',
    description:
      'Broad jade mountain river basin crossed by strategic heavy-vehicle bridges, sandy floodplains, and mist-draped bamboo banks.',
    descriptionMm:
      'ကျယ်ပြန့်သော တောင်ကျမြစ်ကြီး၊ မြစ်ကူးတံတားကြီးများ၊ သဲသောင်ပြင်နှင့် ရေခိုးရေငွေ့များ ဖုံးလွှမ်းသော မြစ်ဝှမ်းဒေသ။',
    center: [-30, 40],
    radiusMeters: 160,
    baseElevationMeters: 0.6,
    vehicleStagingPad: [-68, 52, -1.57],
    connectedRegions: ['HIGHWAY', 'FOREST', 'VILLAGE'],
    unlockedByDefault: true,
    unlockHint: 'Central River Crossing Zone',
    unlockHintMm: 'ဗဟို မြစ်ကူးတံတား စစ်နယ်မြေ',
    atmosphere: {
      skyColorHex: 0x6a909e,
      fogColorHex: 0x97b7b5,
      fogDensity: 0.0028,
      sunColorHex: 0xfff1d6,
      sunIntensity: 3.1,
      hemiSkyHex: 0xc8e7f4,
      hemiGroundHex: 0x283f32,
    },
  },
  {
    id: 'VILLAGE',
    code: 'REG-05 // THAZIN PLAINS',
    name: 'VILLAGE REGION',
    nameMm: 'ကျေးလက်ရွာနှင့် လယ်ကွင်း နယ်မြေ',
    subtitle: 'Stilt Houses • Paddy Fields • Dirt Roads • Community Wells',
    description:
      'Traditional Southeast Asian rural farming plains with elevated timber stilt homes, irrigated rice terraces, market stalls, and dirt tracks.',
    descriptionMm:
      'သစ်သားတိုင်ထူအိမ်များ၊ စပါးစိုက်ခင်းများ၊ ကျေးလက်မြေနီလမ်းများနှင့် ရွာသူရွာသားများ နေထိုင်ရာ ကျေးရွာနယ်မြေ။',
    center: [-310, 240],
    radiusMeters: 165,
    baseElevationMeters: 1.1,
    vehicleStagingPad: [-265, 215, 0.9],
    connectedRegions: ['RIVER', 'HIGHWAY'],
    unlockedByDefault: true,
    unlockHint: 'South-West Agricultural Sector',
    unlockHintMm: 'အနောက်တောင် စိုက်ပျိုးရေး ကျေးရွာနယ်မြေ',
    atmosphere: {
      skyColorHex: 0x7b98a2,
      fogColorHex: 0xb4bfa8,
      fogDensity: 0.002,
      sunColorHex: 0xffe8c2,
      sunIntensity: 3.25,
      hemiSkyHex: 0xdcebf2,
      hemiGroundHex: 0x3b4826,
    },
  },
  {
    id: 'BORDER',
    code: 'REG-06 // DAWNA FRONTIER',
    name: 'BORDER REGION',
    nameMm: 'နယ်စပ်တောင်ကြား နယ်မြေ',
    subtitle: 'Mountain Border • River Valley • Frontier Roads • Settlements',
    description:
      'Rugged misty frontier canyon winding along shallow border streams, mountain passes, bamboo checkpoints, and remote ridge settlements.',
    descriptionMm:
      'နယ်စပ်မြစ်ဝှမ်းတစ်လျှောက် တောင်ကြားကားလမ်းများ၊ နယ်စပ်စစ်ဆေးရေးစခန်းနှင့် တောင်ပေါ်ရွာငယ်များ တည်ရှိသော နယ်စပ်ဒေသ။',
    center: [-290, -370],
    radiusMeters: 170,
    baseElevationMeters: 8.5,
    vehicleStagingPad: [-265, -310, 0.35],
    connectedRegions: ['FOREST', 'MOUNTAIN'],
    unlockedByDefault: false,
    unlockHint: 'Complete Forest or Highway Mission to Unlock Border Sector',
    unlockHintMm: 'သစ်တော သို့မဟုတ် အမြန်လမ်း စစ်ဆင်ရေးပြီးမှ နယ်စပ်နယ်မြေ ပွင့်မည်',
    atmosphere: {
      skyColorHex: 0x5c7388,
      fogColorHex: 0x8ea4b0,
      fogDensity: 0.0031,
      sunColorHex: 0xffdfc0,
      sunIntensity: 2.85,
      hemiSkyHex: 0xb9d0e4,
      hemiGroundHex: 0x2d3428,
    },
  },
  {
    id: 'MOUNTAIN',
    code: 'REG-07 // HIGHLAND CREST',
    name: 'MOUNTAIN REGION',
    nameMm: 'မြင့်မားသော တောင်တန်း နယ်မြေ',
    subtitle: 'Alpine Cliffs • Switchback Roads • Rocky Peaks • Sparse Pines',
    description:
      'High-altitude limestone cliffs and steep off-road switchbacks climbing past rocky crags, radar towers, and alpine ridge batteries.',
    descriptionMm:
      'ကျောက်တောင်ကမ်းပါးကြီးများ၊ ကွေ့ကောက်မြင့်မားသော တောင်တက်ကားလမ်းများနှင့် ရေဒါတောင်ထိပ်စခန်းများ ရှိသော တောင်တန်းနယ်မြေ။',
    center: [280, -380],
    radiusMeters: 175,
    baseElevationMeters: 15.0,
    vehicleStagingPad: [285, -315, 0.25],
    connectedRegions: ['MILITARY_CAMP', 'BORDER'],
    unlockedByDefault: false,
    unlockHint: 'Complete Border Patrol or River Crossing Mission to Unlock',
    unlockHintMm: 'နယ်စပ်ကင်းလှည့် သို့မဟုတ် မြစ်ကူးစစ်ဆင်ရေး ပြီးမြောက်မှ ပွင့်မည်',
    atmosphere: {
      skyColorHex: 0x6281a0,
      fogColorHex: 0xa4b8cc,
      fogDensity: 0.0024,
      sunColorHex: 0xfff5e4,
      sunIntensity: 3.4,
      hemiSkyHex: 0xd0e4f7,
      hemiGroundHex: 0x3b3d3a,
    },
  },
];

export class RegionManager {
  private readonly unlockedRegions = new Set<RegionId>();
  private readonly regionMap = new Map<RegionId, WorldRegionDefinition>();

  public constructor() {
    for (const reg of WORLD_REGIONS) {
      this.regionMap.set(reg.id, reg);
      if (reg.unlockedByDefault) {
        this.unlockedRegions.add(reg.id);
      }
    }
  }

  public getAllRegions(): readonly WorldRegionDefinition[] {
    return WORLD_REGIONS;
  }

  public getRegion(id: RegionId): WorldRegionDefinition {
    return this.regionMap.get(id) ?? WORLD_REGIONS[0];
  }

  public isRegionUnlocked(id: RegionId): boolean {
    return this.unlockedRegions.has(id);
  }

  public unlockRegion(id: RegionId): boolean {
    if (this.unlockedRegions.has(id)) return false;
    this.unlockedRegions.add(id);
    return true;
  }

  public resetToDefaultUnlocks(): void {
    this.unlockedRegions.clear();
    for (const reg of WORLD_REGIONS) {
      if (reg.unlockedByDefault) {
        this.unlockedRegions.add(reg.id);
      }
    }
  }

  public resolveRegionAtPosition(x: number, z: number): WorldRegionDefinition {
    let best = WORLD_REGIONS[0];
    let bestScore = Infinity;

    for (const reg of WORLD_REGIONS) {
      const dist = Math.hypot(x - reg.center[0], z - reg.center[1]);
      // Normalize by region radius so distinct regions claim intuitive Voronoi territories
      const normalized = dist / Math.max(1, reg.radiusMeters);
      if (normalized < bestScore) {
        bestScore = normalized;
        best = reg;
      }
    }
    return best;
  }
}
