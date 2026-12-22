export type ShotType = 'T1' | 'T2' | 'SS';

export type MapSide = 'A' | 'B';

export type FacingDirection = 'right' | 'left';

export type MobileCategory = 'Machine' | 'Bionic' | 'Shield';

export type SpecialBehavior =
  | 'standard'
  | 'spread_3'
  | 'trico_spin'
  | 'turtle_fork'
  | 'nak_underground'
  | 'boomer_hook'
  | 'grub_bounce'
  | 'asate_laser'
  | 'knight_sword'
  | 'aduka_thor'
  | 'raon_mine'
  | 'bigfoot_barrage'
  | 'ss_split';

export interface ShotSpec {
  name: string;
  description: string;
  gravity: number; // Classic GunBound gravity constant (e.g., 73.5 for Armor)
  windEffect: number; // Wind sensitivity multiplier (e.g., 0.74 for Armor, 1.42 for Boomer)
  powerScale: number; // px/s per power bar (0.0 - 4.0)
  delay: number;
  damage: string;
  explosionRadius: number;
  specialBehavior: SpecialBehavior;
  splitTimeSec?: number; // Time when SS/T2 splits or opens (e.g. Armor SS, Turtle SS)
  spreadAngleDeg?: number; // Spread half-angle for multi-shot (Bigfoot, Dragon, etc.)
  projectileCount?: number;
}

export interface MobileSpec {
  id: string;
  name: string;
  shortName: string;
  category: MobileCategory;
  weightClass: 'Muito Leve' | 'Leve' | 'Médio' | 'Pesado';
  color: string;
  accentColor: string;
  trueAngleMin: number;
  trueAngleMax: number;
  stats: {
    hp: number;
    shield: number;
    attack: number; // 1-10
    defense: number; // 1-10
    mobility: number; // 1-10
    bunge: number; // 1-10
  };
  shots: Record<ShotType, ShotSpec>;
}

export interface WindState {
  strength: number; // 0 to 26
  angleDeg: number; // 0 = right (3h), 90 = up (12h), 180 = left (9h), 270 = down (6h)
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface TrajectoryPoint {
  x: number;
  y: number;
  vx: number;
  vy: number;
  t: number;
  underground?: boolean;
}

export interface SecondaryPath {
  label: string;
  color: string;
  dashed?: boolean;
  points: TrajectoryPoint[];
  impact: Vec2 | null;
}

export interface TrajectoryResult {
  points: TrajectoryPoint[];
  impact: Vec2 | null;
  impactType: 'terrain' | 'out_of_bounds' | 'sky_timeout';
  flightTime: number;
  maxHeight: number; // px above launch point
  horizontalDistance: number; // signed px from launch point
  screenDistance: number; // in SD (1 SD = 800px)
  splitPoint: TrajectoryPoint | null;
  secondaryPaths: SecondaryPath[];
  backshotDetected: boolean;
  satellitePoint: Vec2 | null;
}

export interface MapTheme {
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  surfaceColor: string;
  surfaceHighlight: string;
  dirtColor: string;
  deepDirtColor: string;
  accentColor: string;
  hasWater?: boolean;
  waterColor?: string;
  hasStars?: boolean;
  hasClouds?: boolean;
}

export interface SideBSpec {
  offsetX: number;
  width: number;
  height: number;
  bottomPadding?: number;
}

export interface MapDefinition {
  id: string;
  xfsPrefix: string;
  name: string;
  subtitle: string;
  bungeRisk: 'Baixo' | 'Médio' | 'Alto' | 'Extremo';
  width: number;
  height: number;
  worldWidth: number;
  worldHeight: number;
  cropTop: number;
  cropBottom: number;
  sideB?: SideBSpec;
  theme: MapTheme;
  defaultSpawnA: Vec2;
  defaultSpawnB: Vec2;
}

export interface TerrainSampler {
  width: number;
  height: number;
  isSolid: (x: number, y: number) => boolean;
  findGroundY: (x: number, startY?: number) => number | null;
}
