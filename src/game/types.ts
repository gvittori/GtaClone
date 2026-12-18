export const Config = {
  TILE_SIZE: 32,
  MAP_COLS: 256,
  MAP_ROWS: 256,
  FIXED_DT: 1 / 60,
  MAX_FRAME_DT: 0.05,

  // Three.js Top-Down Perspective Camera (FOV 46 deg) — closer 1997 framing
  CAMERA_FOV: 46,
  CAMERA_HEIGHT_NORMAL: 365,
  CAMERA_HEIGHT_WIDE: 960,
  CAMERA_HEIGHT_SPEED_MAX: 540,
  CAMERA_FOLLOW_RATE: 11.0,
  CAMERA_LOOKAHEAD: 0.2,
  CAMERA_ZOOM_RATE: 4.5,

  // Living City AI Pooling
  MAX_TRAFFIC_AI: 22,
  MAX_PEDESTRIANS: 56,
  LANE_OFFSET: 0,

  // Progression
  STAGE_CLEAR_SCORE: 50000,
  INITIAL_LIVES: 3,
} as const;

export const DIR_VECS = [
  { dx: 1, dy: 0, angle: 0 }, // 0: East (+X)
  { dx: 0, dy: 1, angle: Math.PI * 0.5 }, // 1: South (+Z)
  { dx: -1, dy: 0, angle: Math.PI }, // 2: West (-X)
  { dx: 0, dy: -1, angle: -Math.PI * 0.5 }, // 3: North (-Z)
] as const;

export const enum TileType {
  GRASS = 0,
  SIDEWALK = 1,
  ROAD_H = 2,
  ROAD_V = 3,
  ROAD_CROSS = 4,
  ROAD_T_N = 5,
  ROAD_T_S = 6,
  ROAD_T_E = 7,
  ROAD_T_W = 8,
  ROAD_CURVE_NE = 9,
  ROAD_CURVE_NW = 10,
  ROAD_CURVE_SE = 11,
  ROAD_CURVE_SW = 12,
  PARK_PATH = 13,
  WATER = 14,
  BUILDING = 15,
  PLAZA = 16,
  BRIDGE_H = 17,
  BRIDGE_V = 18,
  RAIL = 19,
}

export interface VehicleArchetype {
  id: string;
  name: string;
  category: string;
  length: number;
  width: number;
  height: number;
  mass: number;
  maxSpeed: number;
  reverseSpeed: number;
  accel: number;
  brakeDecel: number;
  drag: number;
  turnRate: number;
  lateralGrip: number;
  driftGrip: number;
  primaryColor: string;
  secondaryColor: string;
  roofColor: string;
  style: 'convertible' | 'muscle' | 'fastback' | 'taxi' | 'police' | 'bus' | 'supercar' | 'van';
  isPolice?: boolean;
}

export const VehicleArchetypes: Record<string, VehicleArchetype> = {
  SPORTS: {
    id: 'sports',
    name: 'Banshee GT',
    category: 'Sports',
    length: 32,
    width: 16,
    height: 9,
    mass: 1.0,
    maxSpeed: 405,
    reverseSpeed: 135,
    accel: 335,
    brakeDecel: 480,
    drag: 0.74,
    turnRate: 3.6,
    lateralGrip: 7.4,
    driftGrip: 2.3,
    primaryColor: '#76e8c4',
    secondaryColor: '#3aa888',
    roofColor: '#253138',
    style: 'convertible',
  },
  SUPER: {
    id: 'super',
    name: 'Infernus',
    category: 'Supercar',
    length: 33,
    width: 16,
    height: 8.5,
    mass: 1.05,
    maxSpeed: 435,
    reverseSpeed: 140,
    accel: 360,
    brakeDecel: 510,
    drag: 0.72,
    turnRate: 3.55,
    lateralGrip: 7.6,
    driftGrip: 2.4,
    primaryColor: '#e084b8',
    secondaryColor: '#9c4076',
    roofColor: '#f2b8d8',
    style: 'supercar',
  },
  FASTBACK: {
    id: 'fastback',
    name: 'Cheetah 97',
    category: 'Coupe',
    length: 32,
    width: 16,
    height: 9,
    mass: 1.15,
    maxSpeed: 385,
    reverseSpeed: 130,
    accel: 315,
    brakeDecel: 465,
    drag: 0.75,
    turnRate: 3.4,
    lateralGrip: 7.2,
    driftGrip: 2.2,
    primaryColor: '#d7dce8',
    secondaryColor: '#8d94a8',
    roofColor: '#eef2fa',
    style: 'fastback',
  },
  MUSCLE: {
    id: 'muscle',
    name: 'Stinger V8',
    category: 'Muscle',
    length: 33,
    width: 16.5,
    height: 9.5,
    mass: 1.3,
    maxSpeed: 365,
    reverseSpeed: 125,
    accel: 300,
    brakeDecel: 440,
    drag: 0.77,
    turnRate: 3.2,
    lateralGrip: 6.4,
    driftGrip: 1.85,
    primaryColor: '#94a836',
    secondaryColor: '#5c6b1c',
    roofColor: '#a8bd44',
    style: 'muscle',
  },
  TAXI: {
    id: 'taxi',
    name: 'Liberty Cab',
    category: 'Taxi',
    length: 32,
    width: 16,
    height: 9.5,
    mass: 1.25,
    maxSpeed: 325,
    reverseSpeed: 120,
    accel: 265,
    brakeDecel: 420,
    drag: 0.8,
    turnRate: 3.1,
    lateralGrip: 7.1,
    driftGrip: 2.5,
    primaryColor: '#e8a224',
    secondaryColor: '#a66d0c',
    roofColor: '#f5be42',
    style: 'taxi',
  },
  POLICE: {
    id: 'police',
    name: 'LCPD Cruiser',
    category: 'Police',
    length: 33,
    width: 16,
    height: 9.5,
    mass: 1.35,
    maxSpeed: 445,
    reverseSpeed: 150,
    accel: 410,
    brakeDecel: 520,
    drag: 0.74,
    turnRate: 3.45,
    lateralGrip: 7.8,
    driftGrip: 2.4,
    primaryColor: '#2f5ec4',
    secondaryColor: '#1b387d',
    roofColor: '#eef2f7',
    style: 'police',
    isPolice: true,
  },
  VAN: {
    id: 'van',
    name: 'Rumba Cargo',
    category: 'Van',
    length: 35,
    width: 17,
    height: 12,
    mass: 1.8,
    maxSpeed: 280,
    reverseSpeed: 105,
    accel: 205,
    brakeDecel: 365,
    drag: 0.85,
    turnRate: 2.55,
    lateralGrip: 6.5,
    driftGrip: 2.2,
    primaryColor: '#6d947c',
    secondaryColor: '#456350',
    roofColor: '#88ad96',
    style: 'van',
  },
  BUS: {
    id: 'bus',
    name: 'Metro Transit',
    category: 'Bus',
    length: 56,
    width: 18.5,
    height: 14,
    mass: 2.8,
    maxSpeed: 250,
    reverseSpeed: 95,
    accel: 160,
    brakeDecel: 320,
    drag: 0.9,
    turnRate: 1.95,
    lateralGrip: 5.9,
    driftGrip: 2.1,
    primaryColor: '#9fb4d1',
    secondaryColor: '#5c7291',
    roofColor: '#cbd9eb',
    style: 'bus',
  },
};

export interface WeaponDef {
  id: 'fists' | 'pistol' | 'smg' | 'rocket' | 'flamethrower';
  name: string;
  cooldown: number;
  damage: number;
  speed: number;
  range: number;
  spread: number;
  auto: boolean;
  heat: number;
  blastRadius?: number;
  maxAmmo: number; // -1 = unlimited
}

export const Weapons: WeaponDef[] = [
  { id: 'fists', name: 'Fists', cooldown: 0.3, damage: 34, speed: 0, range: 34, spread: 0, auto: false, heat: 8, maxAmmo: -1 },
  { id: 'pistol', name: 'Pistol', cooldown: 0.24, damage: 45, speed: 820, range: 430, spread: 0.03, auto: false, heat: 16, maxAmmo: 99 },
  { id: 'smg', name: 'Machine Gun', cooldown: 0.085, damage: 28, speed: 880, range: 450, spread: 0.085, auto: true, heat: 10, maxAmmo: 99 },
  { id: 'rocket', name: 'Rocket Launcher', cooldown: 0.78, damage: 155, speed: 560, range: 540, spread: 0.015, auto: false, heat: 42, blastRadius: 135, maxAmmo: 20 },
  { id: 'flamethrower', name: 'Flamethrower', cooldown: 0.055, damage: 16, speed: 340, range: 165, spread: 0.16, auto: true, heat: 12, maxAmmo: 99 },
];

export type GamePhase = 'TITLE' | 'PLAYING' | 'PAUSED' | 'STAGE_CLEAR';

export interface BladeSign {
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  dir: 'E' | 'W' | 'N' | 'S';
  label: string;
  bgColor: string;
  textColor: string;
}

export interface BuildingData {
  id: number;
  col: number;
  row: number;
  wTiles: number;
  hTiles: number;
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
  height: number; // world units (Z/Y vertical height)
  wallStyleIndex: number; // 0..3
  roofStyleIndex: number; // 0..3
  seed: number;
}

export interface TreeData {
  x: number;
  y: number;
  radius: number;
  variant: number;
  rotation: number;
}

export interface DrainData {
  x: number;
  y: number;
  angle: number;
}

export interface TrashBinData {
  x: number;
  y: number;
}

export interface PayphoneData {
  id: number;
  x: number;
  y: number;
  district: string;
  active: boolean;
}

export type MissionType = 'STEAL_CAR' | 'ELIMINATE_TARGET' | 'ESCAPE_COPS' | 'DELIVER_VEHICLE';

export interface ActiveMission {
  id: number;
  type: MissionType;
  title: string;
  briefing: string;
  reward: number;
  targetX: number;
  targetY: number;
  targetVehicleId?: number;
  targetPedId?: number;
  dropoffX?: number;
  dropoffY?: number;
  phase: 'PRIMARY' | 'DROPOFF';
  timer: number;
}

export interface Projectile {
  kind: 'bullet' | 'rocket' | 'flame';
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  angle: number;
  dist: number;
  maxRange: number;
  damage: number;
  blastRadius: number;
  fromPlayer: boolean;
  fromCop: boolean;
  ignoreVehicleId: number;
  smokeTimer: number;
}

export interface Particle {
  kind: 'fire' | 'smoke' | 'spark' | 'blood' | 'debris' | 'ring';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  endSize: number;
  life: number;
  maxLife: number;
  rot: number;
  vRot: number;
  color: number;
  spriteIndex: number;
  animFrames?: number;
}

export interface Decal {
  kind: 'skid' | 'blood' | 'crater';
  x: number;
  y: number;
  angle: number;
  w: number;
  h: number;
  alpha: number;
}

export interface LandmarkData {
  name: string;
  col: number;
  row: number;
  x: number;
  y: number;
  bayX: number;
  bayY: number;
}

export type PoliceStationData = LandmarkData;
export type HospitalData = LandmarkData;
export type SprayShopData = LandmarkData;
export type BombShopData = LandmarkData;
export type DockData = LandmarkData;

export interface JailFreeCardData {
  id: number;
  x: number;
  y: number;
  collected: boolean;
}

export interface CriminalRecord {
  pedsRunOver: number;
  carsStolen: number;
  bulletsFired: number;
  copsEliminated: number;
  bailPaid: number;
  jailFreeUsed: boolean;
}

export interface HudSnapshot {
  phase: GamePhase;
  fps: number;
  frameMs: number;
  score: number;
  multiplier: number;
  lives: number;
  health: number;
  armor: number;
  weaponIndex: number;
  weaponName: string;
  ammo: number;
  wantedLevel: number;
  bustProgress: number;
  downState: 'BUSTED' | 'WASTED' | null;
  hasJailFreeCard: boolean;
  criminalRecord: CriminalRecord | null;
  district: string;
  promptText: string;
  missionTitle: string;
  missionText: string;
  missionArrowAngle: number | null;
  missionArrowVisible: boolean;
  bannerTitle: string;
  bannerSub: string;
  bannerColor: string;
  bannerVisible: boolean;
  speedMph: number;
  zoomLabel: string;
  sfxEnabled: boolean;
  showRadar: boolean;
  debugWide: boolean;
}
