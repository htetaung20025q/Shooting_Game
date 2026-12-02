/**
 * Verified Real OpenStreetMap Road Names & Water/Lake Polygons for Eastern Bago (bago_east).
 * Auto-extracted directly from:
 *   - data/gis/bago_east/roads_utm46n.geojson (21 real named OSM streets)
 *   - data/gis/bago_east/waterways_utm46n.geojson (15 real lake/moat polygons + 2 named rivers)
 * Coordinate system: EPSG:32646 (UTM 46N) shifted by origin (870852, 1920011) -> Three.js local (+X East, -Z North).
 * Attribution: © OpenStreetMap contributors (ODbL 1.0).
 */

export type BagoRoadHighwayClass =
  | "trunk"
  | "primary"
  | "secondary"
  | "tertiary"
  | "unclassified"
  | "residential";

export interface BagoRealNamedRoad {
  readonly id: string;
  readonly osmName: string;
  readonly hw: BagoRoadHighwayClass;
  readonly nameEn: string;
  readonly nameMm: string;
  readonly labelX: number;
  readonly labelZ: number;
  readonly angleRad: number;
  readonly lengthM: number;
  readonly segments: ReadonlyArray<ReadonlyArray<readonly [number, number]>>;
}

export interface BagoRealLakePolygon {
  readonly id: string;
  readonly osmId: number;
  readonly kind: "lake" | "moat";
  readonly nameEn: string;
  readonly nameMm: string;
  readonly cx: number;
  readonly cz: number;
  readonly areaSqM: number;
  readonly ring: ReadonlyArray<readonly [number, number]>;
}

export interface BagoRealWaterLabel {
  readonly id: string;
  readonly kind: "river" | "lake" | "moat";
  readonly nameEn: string;
  readonly nameMm: string;
  readonly x: number;
  readonly z: number;
  readonly angleRad: number;
}

export interface BagoStreetSignpost {
  readonly id: string;
  readonly roadId: string;
  readonly nameEn: string;
  readonly nameMm: string;
  readonly hw: BagoRoadHighwayClass;
  readonly x: number;
  readonly z: number;
  readonly rotY: number;
}

export const BAGO_REAL_NAMED_ROADS: readonly BagoRealNamedRoad[] = [
  {
    "id": "road_18",
    "osmName": "ပဲခူး - ရန်ကုန် လမ်းမကြီး",
    "hw": "trunk",
    "nameEn": "Bago–Yangon Highway",
    "nameMm": "ပဲခူး - ရန်ကုန် လမ်းမကြီး",
    "labelX": 19.6,
    "labelZ": -449.9,
    "angleRad": -0.682,
    "lengthM": 2852.9,
    "segments": [
      [
        [
          -502.5,
          22.8
        ],
        [
          -376.8,
          -88
        ],
        [
          -332.1,
          -129.6
        ],
        [
          -310.9,
          -151.4
        ],
        [
          -252.4,
          -196.7
        ],
        [
          -174.1,
          -269.2
        ],
        [
          -107.5,
          -325.8
        ],
        [
          -76.3,
          -355.9
        ],
        [
          30.4,
          -448.8
        ],
        [
          107.9,
          -517.2
        ],
        [
          205,
          -598.2
        ],
        [
          317.7,
          -706.8
        ],
        [
          416.6,
          -799.8
        ],
        [
          430.5,
          -812.1
        ],
        [
          541.5,
          -919.8
        ],
        [
          553.7,
          -930.8
        ]
      ],
      [
        [
          545.4,
          -933.4
        ],
        [
          408.6,
          -801.2
        ],
        [
          312.7,
          -712.1
        ],
        [
          203.3,
          -607.5
        ],
        [
          103,
          -522.6
        ],
        [
          43,
          -468.9
        ],
        [
          18,
          -448.6
        ],
        [
          -81.3,
          -361.2
        ],
        [
          -107.4,
          -334.6
        ],
        [
          -178.9,
          -274.7
        ],
        [
          -254.5,
          -205.4
        ],
        [
          -319.3,
          -153.1
        ],
        [
          -338.3,
          -137.4
        ],
        [
          -366,
          -113.3
        ],
        [
          -427.5,
          -55.5
        ],
        [
          -515.4,
          23.5
        ]
      ]
    ]
  },
  {
    "id": "road_02",
    "osmName": "Thanatpin Road",
    "hw": "secondary",
    "nameEn": "Thanatpin Road",
    "nameMm": "သနပ်ပင်လမ်း",
    "labelX": 459.9,
    "labelZ": 20.7,
    "angleRad": 0.007,
    "lengthM": 1819.3,
    "segments": [
      [
        [
          -395.4,
          13.5
        ],
        [
          -349.5,
          15.3
        ],
        [
          -334.1,
          14.5
        ],
        [
          -315.1,
          14.5
        ],
        [
          -270.7,
          11.4
        ],
        [
          -191.2,
          11.4
        ],
        [
          -123.7,
          16.7
        ],
        [
          -57.5,
          20.5
        ],
        [
          74.3,
          22.7
        ],
        [
          152.4,
          21.1
        ],
        [
          263.9,
          20.1
        ],
        [
          346.2,
          20
        ],
        [
          499.7,
          21
        ],
        [
          680.4,
          19.1
        ],
        [
          749.2,
          20.7
        ],
        [
          899,
          28
        ],
        [
          1037.4,
          20.3
        ],
        [
          1113.1,
          17.7
        ],
        [
          1131.8,
          18.3
        ],
        [
          1143.1,
          17.8
        ],
        [
          1263.5,
          17.4
        ],
        [
          1315.3,
          17.9
        ]
      ],
      [
        [
          -502.5,
          22.8
        ],
        [
          -468,
          17.7
        ],
        [
          -395.4,
          13.5
        ]
      ]
    ]
  },
  {
    "id": "road_01",
    "osmName": "Pagoda Road",
    "hw": "tertiary",
    "nameEn": "Pagoda Road",
    "nameMm": "ရွှေမော်ဓောဘုရားလမ်း",
    "labelX": 167.2,
    "labelZ": -156.7,
    "angleRad": -0.044,
    "lengthM": 1995.6,
    "segments": [
      [
        [
          665.5,
          -183
        ],
        [
          628.6,
          -180.8
        ],
        [
          515,
          -175.4
        ],
        [
          337.2,
          -170.3
        ],
        [
          141,
          -161.5
        ],
        [
          63,
          -160.2
        ],
        [
          -211.3,
          -151.9
        ],
        [
          -289.4,
          -151
        ],
        [
          -310.9,
          -151.4
        ],
        [
          -319.3,
          -153.1
        ],
        [
          -330.5,
          -150.3
        ]
      ],
      [
        [
          -330.5,
          -150.3
        ],
        [
          -325.9,
          -147.3
        ],
        [
          -317.6,
          -144.6
        ],
        [
          -292,
          -143.7
        ],
        [
          -264.2,
          -143.6
        ],
        [
          -117.7,
          -149
        ],
        [
          63.4,
          -154.2
        ],
        [
          141.4,
          -155.6
        ],
        [
          337.4,
          -164.3
        ],
        [
          378.9,
          -164.9
        ],
        [
          489,
          -167.8
        ],
        [
          556.2,
          -171.9
        ],
        [
          629,
          -174.8
        ],
        [
          666,
          -177
        ]
      ]
    ]
  },
  {
    "id": "road_17",
    "osmName": "Kan Nar road",
    "hw": "tertiary",
    "nameEn": "Kan Nar Road",
    "nameMm": "ကမ်းနားလမ်း",
    "labelX": -691.9,
    "labelZ": 567.7,
    "angleRad": 1.011,
    "lengthM": 900.1,
    "segments": [
      [
        [
          -611.5,
          1007.1
        ],
        [
          -614.2,
          951.2
        ],
        [
          -618.8,
          876.9
        ],
        [
          -642.7,
          758.5
        ],
        [
          -674.4,
          595.6
        ],
        [
          -701.5,
          552.4
        ],
        [
          -729.5,
          518.9
        ],
        [
          -865.3,
          206.4
        ],
        [
          -883,
          162.3
        ]
      ]
    ]
  },
  {
    "id": "road_15",
    "osmName": "San Taw Tywin street",
    "hw": "tertiary",
    "nameEn": "San Taw Twin Street",
    "nameMm": "ဆံတော်တွင်းလမ်း",
    "labelX": 925.8,
    "labelZ": 452.8,
    "angleRad": 1.489,
    "lengthM": 851.4,
    "segments": [
      [
        [
          899,
          28
        ],
        [
          903.7,
          80.9
        ],
        [
          912.7,
          272.4
        ],
        [
          919.9,
          380.5
        ],
        [
          930,
          503.8
        ],
        [
          933.9,
          564.2
        ],
        [
          941.2,
          708.8
        ],
        [
          944.7,
          761.9
        ],
        [
          946.7,
          783.8
        ],
        [
          951.1,
          815
        ],
        [
          970.6,
          874.4
        ]
      ]
    ]
  },
  {
    "id": "road_19",
    "osmName": "မင်းလမ်း",
    "hw": "unclassified",
    "nameEn": "Min Road",
    "nameMm": "မင်းလမ်း",
    "labelX": -1239.5,
    "labelZ": 5,
    "angleRad": 1.323,
    "lengthM": 478.4,
    "segments": [
      [
        [
          -1184.5,
          237.8
        ],
        [
          -1204.5,
          157.8
        ],
        [
          -1235.2,
          22.2
        ],
        [
          -1275.9,
          -138.8
        ],
        [
          -1277.6,
          -167.3
        ],
        [
          -1277.3,
          -187.7
        ],
        [
          -1274.8,
          -211
        ],
        [
          -1275.8,
          -226.7
        ],
        [
          -1277.1,
          -229.1
        ]
      ]
    ]
  },
  {
    "id": "road_10",
    "osmName": "ဥသာသီရိ၁လမ်း",
    "hw": "residential",
    "nameEn": "Okktha Thiri 1st St",
    "nameMm": "ဥသာသီရိ(၁)လမ်း",
    "labelX": 278.1,
    "labelZ": 923.5,
    "angleRad": 0.058,
    "lengthM": 1152.5,
    "segments": [
      [
        [
          -295.8,
          926.2
        ],
        [
          115.8,
          914.1
        ],
        [
          332.7,
          926.6
        ],
        [
          432.4,
          928.5
        ],
        [
          539.6,
          937.4
        ],
        [
          699.1,
          938.2
        ],
        [
          852,
          937
        ]
      ],
      [
        [
          852,
          937
        ],
        [
          855.8,
          936.9
        ]
      ]
    ]
  },
  {
    "id": "road_16",
    "osmName": "ညောင်ဝိုင်းလမ်း",
    "hw": "residential",
    "nameEn": "Nyaung Wine Road",
    "nameMm": "ညောင်ဝိုင်းလမ်း",
    "labelX": -965.4,
    "labelZ": -217.8,
    "angleRad": 1.343,
    "lengthM": 755.4,
    "segments": [
      [
        [
          -888.1,
          151.8
        ],
        [
          -892.2,
          138.8
        ],
        [
          -925.4,
          -24.1
        ],
        [
          -934.8,
          -74.1
        ],
        [
          -954.4,
          -170.4
        ],
        [
          -977.6,
          -270.7
        ],
        [
          -985.4,
          -320.5
        ],
        [
          -994.9,
          -375
        ],
        [
          -1005.8,
          -428.7
        ],
        [
          -1032.8,
          -581.1
        ],
        [
          -1033.5,
          -584.5
        ],
        [
          -1034.9,
          -586.2
        ],
        [
          -1037.2,
          -586.9
        ]
      ]
    ]
  },
  {
    "id": "road_05",
    "osmName": "Magatic Main Road",
    "hw": "residential",
    "nameEn": "Magatic Main Road",
    "nameMm": "မဂ္ဂတစ်လမ်းမကြီး",
    "labelX": 96.8,
    "labelZ": 387.3,
    "angleRad": 1.502,
    "lengthM": 730.8,
    "segments": [
      [
        [
          107.2,
          752.5
        ],
        [
          105.4,
          698.6
        ],
        [
          104.2,
          639.5
        ],
        [
          101.4,
          587.5
        ],
        [
          99.4,
          425
        ],
        [
          91.4,
          309.6
        ],
        [
          83.9,
          183.2
        ],
        [
          80.7,
          97.2
        ],
        [
          74.3,
          22.7
        ]
      ]
    ]
  },
  {
    "id": "road_13",
    "osmName": "Kannar street",
    "hw": "residential",
    "nameEn": "Kannar Street",
    "nameMm": "ကမ်းနားလမ်းသွယ်",
    "labelX": -907.4,
    "labelZ": 509.3,
    "angleRad": 1.444,
    "lengthM": 674.6,
    "segments": [
      [
        [
          -866,
          824.7
        ],
        [
          -861.9,
          789.6
        ],
        [
          -863.8,
          767.5
        ],
        [
          -895.3,
          604.1
        ],
        [
          -909.5,
          492.7
        ],
        [
          -916.9,
          454.1
        ],
        [
          -925.1,
          421.6
        ],
        [
          -985.6,
          259.1
        ],
        [
          -1006.1,
          206.5
        ]
      ],
      [
        [
          -870.2,
          860.2
        ],
        [
          -866,
          824.7
        ]
      ]
    ]
  },
  {
    "id": "road_09",
    "osmName": "ဆိုရှယ်လစ်(၂)လမ်း",
    "hw": "residential",
    "nameEn": "Socialist 2nd St",
    "nameMm": "ဆိုရှယ်လစ်(၂)လမ်း",
    "labelX": 349,
    "labelZ": 444.8,
    "angleRad": -1.55,
    "lengthM": 639,
    "segments": [
      [
        [
          334.3,
          764
        ],
        [
          337,
          707.3
        ],
        [
          343.2,
          599.2
        ],
        [
          348.2,
          483.9
        ],
        [
          350.3,
          380.8
        ],
        [
          236.3,
          373.9
        ],
        [
          95.2,
          367.6
        ]
      ]
    ]
  },
  {
    "id": "road_08",
    "osmName": "Hmaw Kan 7th Street",
    "hw": "residential",
    "nameEn": "Hmaw Kan 7th St",
    "nameMm": "မှော်ကန် ၇ လမ်း",
    "labelX": 29.2,
    "labelZ": 694.7,
    "angleRad": 0.051,
    "lengthM": 616.1,
    "segments": [
      [
        [
          -278.4,
          678
        ],
        [
          -44.8,
          691
        ],
        [
          105.4,
          698.6
        ],
        [
          337,
          707.3
        ]
      ]
    ]
  },
  {
    "id": "road_12",
    "osmName": "ညောင်ဝိုင်း(၇)လမ်း",
    "hw": "residential",
    "nameEn": "Nyaung Wine 7th St",
    "nameMm": "ညောင်ဝိုင်း(၇)လမ်း",
    "labelX": -964.3,
    "labelZ": -436.1,
    "angleRad": -0.205,
    "lengthM": 471.9,
    "segments": [
      [
        [
          -1195.8,
          -401
        ],
        [
          -1190.3,
          -398.3
        ],
        [
          -1126,
          -403.4
        ],
        [
          -1071.8,
          -410.2
        ],
        [
          -1005.8,
          -428.7
        ],
        [
          -966.3,
          -435.7
        ],
        [
          -924.5,
          -444.4
        ],
        [
          -886.5,
          -448.4
        ],
        [
          -825.4,
          -451.8
        ],
        [
          -730.2,
          -463.5
        ]
      ]
    ]
  },
  {
    "id": "road_04",
    "osmName": "U Ba Thin Street",
    "hw": "residential",
    "nameEn": "U Ba Thin Street",
    "nameMm": "ဦးဘသင်လမ်း",
    "labelX": 285.2,
    "labelZ": 111.2,
    "angleRad": 0.073,
    "lengthM": 410,
    "segments": [
      [
        [
          80.7,
          97.2
        ],
        [
          163.4,
          102.3
        ],
        [
          489.7,
          126.2
        ]
      ]
    ]
  },
  {
    "id": "road_11",
    "osmName": "Tapin Shwe Htee Street",
    "hw": "residential",
    "nameEn": "Tapin Shwe Htee St",
    "nameMm": "တပင်ရွှေထီးလမ်း",
    "labelX": -169.8,
    "labelZ": -447.7,
    "angleRad": -0.001,
    "lengthM": 400.5,
    "segments": [
      [
        [
          30.4,
          -448.8
        ],
        [
          -106,
          -447.7
        ],
        [
          -370.1,
          -447.5
        ]
      ]
    ]
  },
  {
    "id": "road_03",
    "osmName": "Nantawkone 1 Street",
    "hw": "residential",
    "nameEn": "Nantawkone 1st St",
    "nameMm": "နန်းတော်ကုန်း ၁ လမ်း",
    "labelX": 673.1,
    "labelZ": 305.9,
    "angleRad": -0.003,
    "lengthM": 370.6,
    "segments": [
      [
        [
          487.8,
          306.4
        ],
        [
          739.4,
          305.7
        ],
        [
          858.4,
          303.4
        ]
      ]
    ]
  },
  {
    "id": "road_20",
    "osmName": "Ponnasu 1st Street",
    "hw": "residential",
    "nameEn": "Ponnasu 1st St",
    "nameMm": "ပုဏ္ဏားစု ၁ လမ်း",
    "labelX": -423.8,
    "labelZ": 720.8,
    "angleRad": -0.011,
    "lengthM": 268.7,
    "segments": [
      [
        [
          -293.8,
          737
        ],
        [
          -309.3,
          725.1
        ],
        [
          -348.9,
          720
        ],
        [
          -429.2,
          720.9
        ],
        [
          -457.6,
          727.1
        ],
        [
          -475.6,
          764.1
        ],
        [
          -484.1,
          791.3
        ],
        [
          -490.8,
          820.8
        ]
      ]
    ]
  },
  {
    "id": "road_21",
    "osmName": "Ponnasu 5th Street",
    "hw": "residential",
    "nameEn": "Ponnasu 5th St",
    "nameMm": "ပုဏ္ဏားစု ၅ လမ်း",
    "labelX": -389.4,
    "labelZ": 929.7,
    "angleRad": -0.037,
    "lengthM": 187.3,
    "segments": [
      [
        [
          -483,
          933.2
        ],
        [
          -295.8,
          926.2
        ]
      ]
    ]
  },
  {
    "id": "road_14",
    "osmName": "Han Thar Thiri street",
    "hw": "residential",
    "nameEn": "Han Thar Thiri St",
    "nameMm": "ဟံသာသီရိလမ်း",
    "labelX": 341.8,
    "labelZ": -72.2,
    "angleRad": 1.523,
    "lengthM": 184.5,
    "segments": [
      [
        [
          346.2,
          20
        ],
        [
          337.4,
          -164.3
        ]
      ]
    ]
  },
  {
    "id": "road_06",
    "osmName": "Koe Min Koe Chin",
    "hw": "residential",
    "nameEn": "Koe Min Koe Chin St",
    "nameMm": "ကိုးမင်းကိုးချင်းလမ်း",
    "labelX": -355.5,
    "labelZ": -36.8,
    "angleRad": 1.176,
    "lengthM": 111,
    "segments": [
      [
        [
          -334.1,
          14.5
        ],
        [
          -376.8,
          -88
        ]
      ]
    ]
  },
  {
    "id": "road_07",
    "osmName": "Street 28",
    "hw": "residential",
    "nameEn": "Street 28",
    "nameMm": "၂၈ လမ်း",
    "labelX": -410.7,
    "labelZ": -21.4,
    "angleRad": 1.157,
    "lengthM": 76.2,
    "segments": [
      [
        [
          -395.4,
          13.5
        ],
        [
          -422.4,
          -47.9
        ],
        [
          -427.5,
          -55.5
        ]
      ]
    ]
  }
];

export const BAGO_REAL_LAKES: readonly BagoRealLakePolygon[] = [
  {
    "id": "lake_01",
    "osmId": 105898829,
    "kind": "lake",
    "nameEn": "",
    "nameMm": "",
    "cx": 540.4,
    "cz": -755.7,
    "areaSqM": 3667.9,
    "ring": [
      [
        503.7,
        -773.2
      ],
      [
        505.3,
        -739.4
      ],
      [
        514.3,
        -742.5
      ],
      [
        515.9,
        -774.6
      ],
      [
        522.1,
        -780.1
      ],
      [
        547.5,
        -780.1
      ],
      [
        551.1,
        -772.3
      ],
      [
        555.3,
        -779.1
      ],
      [
        584,
        -775.9
      ],
      [
        583.8,
        -765.9
      ],
      [
        587.9,
        -759.9
      ],
      [
        584,
        -754.1
      ],
      [
        583.8,
        -741.9
      ],
      [
        571.9,
        -733.9
      ],
      [
        557.6,
        -734.4
      ],
      [
        553.8,
        -727.8
      ],
      [
        546.4,
        -733.7
      ],
      [
        539,
        -736.1
      ],
      [
        529.1,
        -733.1
      ],
      [
        519.9,
        -733.9
      ],
      [
        511.2,
        -738.5
      ],
      [
        503.5,
        -732
      ],
      [
        487.1,
        -738.1
      ],
      [
        492.5,
        -750.7
      ],
      [
        488.1,
        -766
      ],
      [
        489.8,
        -772.3
      ],
      [
        493.2,
        -770.3
      ],
      [
        498.6,
        -777.9
      ]
    ]
  },
  {
    "id": "lake_02",
    "osmId": 106083614,
    "kind": "lake",
    "nameEn": "",
    "nameMm": "",
    "cx": -14.2,
    "cz": 846.8,
    "areaSqM": 13964.4,
    "ring": [
      [
        -55.1,
        785.1
      ],
      [
        28.8,
        786.1
      ],
      [
        41.7,
        797.2
      ],
      [
        39.3,
        804.1
      ],
      [
        44.5,
        850.2
      ],
      [
        51.2,
        895.1
      ],
      [
        50.7,
        901.1
      ],
      [
        47.9,
        903.7
      ],
      [
        42.5,
        904.3
      ],
      [
        24.6,
        904.9
      ],
      [
        -3.2,
        905.8
      ],
      [
        -60.1,
        907.9
      ],
      [
        -67.8,
        901.4
      ],
      [
        -73.8,
        851.8
      ],
      [
        -74.4,
        825.4
      ],
      [
        -76.2,
        815.7
      ],
      [
        -77.3,
        811.8
      ],
      [
        -72.7,
        810.1
      ],
      [
        -73.3,
        792.3
      ]
    ]
  },
  {
    "id": "lake_03",
    "osmId": 106083631,
    "kind": "lake",
    "nameEn": "",
    "nameMm": "",
    "cx": 748.2,
    "cz": -427.4,
    "areaSqM": 2861,
    "ring": [
      [
        782.8,
        -450.4
      ],
      [
        781.4,
        -437
      ],
      [
        774.6,
        -431.5
      ],
      [
        777,
        -424.9
      ],
      [
        783.2,
        -424.4
      ],
      [
        779.3,
        -405
      ],
      [
        725.8,
        -406
      ],
      [
        718.4,
        -402.9
      ],
      [
        713.4,
        -409
      ],
      [
        715.9,
        -415.3
      ],
      [
        715.7,
        -448.7
      ]
    ]
  },
  {
    "id": "lake_04",
    "osmId": 106083633,
    "kind": "lake",
    "nameEn": "",
    "nameMm": "",
    "cx": 1084.2,
    "cz": 263.1,
    "areaSqM": 1444.4,
    "ring": [
      [
        1062,
        248.7
      ],
      [
        1064.5,
        246.9
      ],
      [
        1068.3,
        246.4
      ],
      [
        1102.6,
        248.9
      ],
      [
        1105.6,
        249.4
      ],
      [
        1108,
        251.1
      ],
      [
        1108.2,
        253.8
      ],
      [
        1107.8,
        275.5
      ],
      [
        1107.3,
        278
      ],
      [
        1105.5,
        279
      ],
      [
        1102.5,
        279.2
      ],
      [
        1075.3,
        278
      ],
      [
        1063.4,
        277.4
      ],
      [
        1061.7,
        276.3
      ],
      [
        1060.5,
        274.9
      ],
      [
        1060.1,
        271.8
      ],
      [
        1060.7,
        251.4
      ]
    ]
  },
  {
    "id": "lake_05",
    "osmId": 106542678,
    "kind": "lake",
    "nameEn": "Okktha Lake",
    "nameMm": "ဥဿာကန်",
    "cx": 764.6,
    "cz": 969.5,
    "areaSqM": 2249.6,
    "ring": [
      [
        732.8,
        991.3
      ],
      [
        731.5,
        966.2
      ],
      [
        733.8,
        955.5
      ],
      [
        743.2,
        952.9
      ],
      [
        765.4,
        954.8
      ],
      [
        791.8,
        953.3
      ],
      [
        811.4,
        952.8
      ],
      [
        825.9,
        953.1
      ],
      [
        750.8,
        994
      ],
      [
        732,
        995.1
      ]
    ]
  },
  {
    "id": "lake_06",
    "osmId": 111450556,
    "kind": "lake",
    "nameEn": "",
    "nameMm": "",
    "cx": -955.7,
    "cz": 22.5,
    "areaSqM": 116884.3,
    "ring": [
      [
        -702.6,
        916.7
      ],
      [
        -703.1,
        909.7
      ],
      [
        -707.8,
        844
      ],
      [
        -735.8,
        740.5
      ],
      [
        -833.3,
        482.4
      ],
      [
        -897.7,
        322.5
      ],
      [
        -950.5,
        222.1
      ],
      [
        -1004.3,
        123.8
      ],
      [
        -1065.8,
        -7.9
      ],
      [
        -1100.1,
        -56.2
      ],
      [
        -1124.9,
        -102
      ],
      [
        -1187.9,
        -181.6
      ],
      [
        -1230.9,
        -243.2
      ],
      [
        -1268.5,
        -278.2
      ],
      [
        -1230.1,
        -499.7
      ],
      [
        -1209.4,
        -564
      ],
      [
        -1167.2,
        -623.8
      ],
      [
        -1073.2,
        -778.8
      ],
      [
        -1043.6,
        -878.1
      ],
      [
        -1042.6,
        -923.3
      ],
      [
        -950.2,
        -940.6
      ],
      [
        -951.8,
        -900.7
      ],
      [
        -980.1,
        -835.1
      ],
      [
        -1049.5,
        -693.5
      ],
      [
        -1119.6,
        -598.7
      ],
      [
        -1155.4,
        -553.8
      ],
      [
        -1190.1,
        -518.1
      ],
      [
        -1216.4,
        -454
      ],
      [
        -1242.4,
        -374.3
      ],
      [
        -1233.4,
        -313.3
      ],
      [
        -1184.2,
        -263.6
      ],
      [
        -1117.8,
        -192.6
      ],
      [
        -1060.4,
        -122.4
      ],
      [
        -1045.7,
        -87.9
      ],
      [
        -1022.5,
        -53.6
      ],
      [
        -998.3,
        -7.9
      ],
      [
        -980.7,
        50.2
      ],
      [
        -935.2,
        130.8
      ],
      [
        -889.4,
        205.4
      ],
      [
        -816,
        358.7
      ],
      [
        -733.5,
        582
      ],
      [
        -689.1,
        722.8
      ],
      [
        -673.4,
        782
      ],
      [
        -667,
        788.4
      ],
      [
        -662.4,
        797.5
      ],
      [
        -662.1,
        800.5
      ],
      [
        -661.2,
        803.6
      ],
      [
        -660.7,
        807
      ],
      [
        -659.5,
        826.6
      ],
      [
        -653.5,
        877
      ],
      [
        -653.1,
        884.1
      ],
      [
        -653,
        891.4
      ],
      [
        -652.3,
        899.1
      ],
      [
        -650.2,
        906.1
      ],
      [
        -647.4,
        919.1
      ],
      [
        -644.6,
        929
      ],
      [
        -643.6,
        936.9
      ],
      [
        -643.2,
        944.3
      ],
      [
        -642.8,
        966.2
      ],
      [
        -641.8,
        972.4
      ],
      [
        -640.3,
        978.9
      ],
      [
        -637.6,
        985.1
      ],
      [
        -634.1,
        1006.2
      ],
      [
        -695.4,
        1003.8
      ]
    ]
  },
  {
    "id": "lake_07",
    "osmId": 160708019,
    "kind": "lake",
    "nameEn": "",
    "nameMm": "",
    "cx": -488.7,
    "cz": -643.9,
    "areaSqM": 860.1,
    "ring": [
      [
        -501.3,
        -658.2
      ],
      [
        -474.9,
        -660.5
      ],
      [
        -474.4,
        -628.7
      ],
      [
        -505.4,
        -630
      ]
    ]
  },
  {
    "id": "lake_08",
    "osmId": 160708027,
    "kind": "lake",
    "nameEn": "",
    "nameMm": "",
    "cx": -295.5,
    "cz": -857.4,
    "areaSqM": 3186.9,
    "ring": [
      [
        -260.4,
        -834.3
      ],
      [
        -330.2,
        -834
      ],
      [
        -328.3,
        -882
      ],
      [
        -262.2,
        -880.1
      ]
    ]
  },
  {
    "id": "lake_09",
    "osmId": 160708028,
    "kind": "lake",
    "nameEn": "",
    "nameMm": "",
    "cx": -645.1,
    "cz": -138.4,
    "areaSqM": 22470.9,
    "ring": [
      [
        -621,
        -336.5
      ],
      [
        -615.9,
        -37.3
      ],
      [
        -611.4,
        68.1
      ],
      [
        -645.7,
        71.2
      ],
      [
        -659.4,
        72.5
      ],
      [
        -675.9,
        -126.9
      ],
      [
        -678.8,
        -332.3
      ]
    ]
  },
  {
    "id": "lake_10",
    "osmId": 160708035,
    "kind": "moat",
    "nameEn": "Bago Historic Moat",
    "nameMm": "ကျုံးဟောင်း",
    "cx": -178.8,
    "cz": -761.8,
    "areaSqM": 30946.3,
    "ring": [
      [
        -164,
        -801.1
      ],
      [
        19.4,
        -795.5
      ],
      [
        23.6,
        -721.1
      ],
      [
        -180,
        -722.9
      ],
      [
        -369.3,
        -722.3
      ],
      [
        -373.4,
        -806.1
      ]
    ]
  },
  {
    "id": "lake_11",
    "osmId": 160721149,
    "kind": "lake",
    "nameEn": "",
    "nameMm": "",
    "cx": -996,
    "cz": 696.1,
    "areaSqM": 1945.5,
    "ring": [
      [
        -978,
        668.5
      ],
      [
        -979.3,
        725.7
      ],
      [
        -1012.4,
        723.2
      ],
      [
        -1014.9,
        669.2
      ]
    ]
  },
  {
    "id": "lake_12",
    "osmId": 601146114,
    "kind": "lake",
    "nameEn": "",
    "nameMm": "",
    "cx": 654.7,
    "cz": 596.6,
    "areaSqM": 986.4,
    "ring": [
      [
        642.7,
        575.7
      ],
      [
        666.1,
        575.4
      ],
      [
        666.6,
        617.6
      ],
      [
        643.2,
        617.8
      ]
    ]
  },
  {
    "id": "lake_13",
    "osmId": 864081658,
    "kind": "lake",
    "nameEn": "Lake Pyar Kan",
    "nameMm": "လိပ်ပြာကန်",
    "cx": -242.7,
    "cz": 117.7,
    "areaSqM": 33906.5,
    "ring": [
      [
        -147.3,
        33.8
      ],
      [
        -142.2,
        203.8
      ],
      [
        -337,
        206.1
      ],
      [
        -340.9,
        26.8
      ]
    ]
  },
  {
    "id": "lake_14",
    "osmId": 865264973,
    "kind": "moat",
    "nameEn": "Bago Historic Moat",
    "nameMm": "ကျုံးဟောင်း",
    "cx": -608.5,
    "cz": -642,
    "areaSqM": 42153,
    "ring": [
      [
        -700.6,
        -779.5
      ],
      [
        -417,
        -801.1
      ],
      [
        -413.3,
        -725.1
      ],
      [
        -634.7,
        -715.4
      ],
      [
        -622.8,
        -357.3
      ],
      [
        -681.4,
        -353.9
      ]
    ]
  },
  {
    "id": "lake_15",
    "osmId": 865264974,
    "kind": "moat",
    "nameEn": "Bago Historic Moat",
    "nameMm": "ကျုံးဟောင်း",
    "cx": 186.4,
    "cz": -759.9,
    "areaSqM": 25751,
    "ring": [
      [
        210,
        -799
      ],
      [
        386.4,
        -795.4
      ],
      [
        283.2,
        -711.9
      ],
      [
        40.5,
        -717.2
      ],
      [
        33.6,
        -806.2
      ]
    ]
  }
];

export const BAGO_REAL_WATER_LABELS: readonly BagoRealWaterLabel[] = [
  {
    "id": "river_40479277",
    "kind": "river",
    "nameEn": "Bago River",
    "nameMm": "ပဲခူးမြစ်",
    "x": -885.3,
    "z": 310.3,
    "angleRad": 1.113
  },
  {
    "id": "river_160721143",
    "kind": "river",
    "nameEn": "Mazin Creek",
    "nameMm": "မဇင်းချောင်း",
    "x": -957,
    "z": 822.2,
    "angleRad": -0.084
  },
  {
    "id": "wlabel_lake_05",
    "kind": "lake",
    "nameEn": "Okktha Lake",
    "nameMm": "ဥဿာကန်",
    "x": 764.6,
    "z": 969.5,
    "angleRad": 0
  },
  {
    "id": "wlabel_lake_14",
    "kind": "moat",
    "nameEn": "Bago Historic Moat",
    "nameMm": "ကျုံးဟောင်း",
    "x": -608.5,
    "z": -642,
    "angleRad": 0
  },
  {
    "id": "wlabel_lake_13",
    "kind": "lake",
    "nameEn": "Lake Pyar Kan",
    "nameMm": "လိပ်ပြာကန်",
    "x": -242.7,
    "z": 117.7,
    "angleRad": 0
  }
];

export const BAGO_STREET_SIGNPOSTS: readonly BagoStreetSignpost[] = [
  {
    "id": "sign_road_18",
    "roadId": "road_18",
    "nameEn": "Bago–Yangon Highway",
    "nameMm": "ပဲခူး - ရန်ကုန် လမ်းမကြီး",
    "hw": "trunk",
    "x": 24.3,
    "z": -444.1,
    "rotY": 0.682
  },
  {
    "id": "sign_road_02",
    "roadId": "road_02",
    "nameEn": "Thanatpin Road",
    "nameMm": "သနပ်ပင်လမ်း",
    "hw": "secondary",
    "x": 459.8,
    "z": 28.2,
    "rotY": -0.007
  },
  {
    "id": "sign_road_01",
    "roadId": "road_01",
    "nameEn": "Pagoda Road",
    "nameMm": "ရွှေမော်ဓောဘုရားလမ်း",
    "hw": "tertiary",
    "x": 167.5,
    "z": -149.2,
    "rotY": 0.044
  },
  {
    "id": "sign_road_17",
    "roadId": "road_17",
    "nameEn": "Kan Nar Road",
    "nameMm": "ကမ်းနားလမ်း",
    "hw": "tertiary",
    "x": -698.3,
    "z": 571.7,
    "rotY": -1.011
  },
  {
    "id": "sign_road_15",
    "roadId": "road_15",
    "nameEn": "San Taw Twin Street",
    "nameMm": "ဆံတော်တွင်းလမ်း",
    "hw": "tertiary",
    "x": 918.3,
    "z": 453.4,
    "rotY": -1.489
  },
  {
    "id": "sign_road_19",
    "roadId": "road_19",
    "nameEn": "Min Road",
    "nameMm": "မင်းလမ်း",
    "hw": "unclassified",
    "x": -1246.8,
    "z": 6.8,
    "rotY": -1.323
  },
  {
    "id": "sign_road_10",
    "roadId": "road_10",
    "nameEn": "Okktha Thiri 1st St",
    "nameMm": "ဥသာသီရိ(၁)လမ်း",
    "hw": "residential",
    "x": 277.7,
    "z": 931,
    "rotY": -0.058
  },
  {
    "id": "sign_road_16",
    "roadId": "road_16",
    "nameEn": "Nyaung Wine Road",
    "nameMm": "ညောင်ဝိုင်းလမ်း",
    "hw": "residential",
    "x": -972.7,
    "z": -216.1,
    "rotY": -1.343
  },
  {
    "id": "sign_road_05",
    "roadId": "road_05",
    "nameEn": "Magatic Main Road",
    "nameMm": "မဂ္ဂတစ်လမ်းမကြီး",
    "hw": "residential",
    "x": 89.3,
    "z": 387.8,
    "rotY": -1.502
  },
  {
    "id": "sign_road_13",
    "roadId": "road_13",
    "nameEn": "Kannar Street",
    "nameMm": "ကမ်းနားလမ်းသွယ်",
    "hw": "residential",
    "x": -914.8,
    "z": 510.2,
    "rotY": -1.444
  },
  {
    "id": "sign_road_09",
    "roadId": "road_09",
    "nameEn": "Socialist 2nd St",
    "nameMm": "ဆိုရှယ်လစ်(၂)လမ်း",
    "hw": "residential",
    "x": 356.5,
    "z": 445,
    "rotY": 1.55
  },
  {
    "id": "sign_road_08",
    "roadId": "road_08",
    "nameEn": "Hmaw Kan 7th St",
    "nameMm": "မှော်ကန် ၇ လမ်း",
    "hw": "residential",
    "x": 28.8,
    "z": 702.2,
    "rotY": -0.051
  }
];

function distPointToSegmentSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) {
    const ex = px - ax;
    const ez = pz - az;
    return ex * ex + ez * ez;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  const projX = ax + t * dx;
  const projZ = az + t * dz;
  const ex = px - projX;
  const ez = pz - projZ;
  return ex * ex + ez * ez;
}

/**
 * Returns the nearest real OpenStreetMap Eastern Bago street within `maxDistM` meters
 * of world position `(x, z)`, or `null` if off-street.
 */
export function sampleNearestBagoRoadName(
  x: number,
  z: number,
  maxDistM = 28
): { readonly id: string; readonly nameEn: string; readonly nameMm: string; readonly hw: BagoRoadHighwayClass } | null {
  let bestDistSq = maxDistM * maxDistM;
  let best: BagoRealNamedRoad | null = null;

  for (const road of BAGO_REAL_NAMED_ROADS) {
    for (const seg of road.segments) {
      for (let i = 1; i < seg.length; i++) {
        const dSq = distPointToSegmentSq(x, z, seg[i - 1][0], seg[i - 1][1], seg[i][0], seg[i][1]);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          best = road;
        }
      }
    }
  }

  if (!best) return null;
  return {
    id: best.id,
    nameEn: best.nameEn,
    nameMm: best.nameMm,
    hw: best.hw,
  };
}
