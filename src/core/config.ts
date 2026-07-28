// Global tuning constants. Simulation runs at a fixed timestep independent of
// render framerate (see game loop). Distances are in world units (pixels at zoom 1).

export const TICK_HZ = 30;
export const TICK_DT = 1 / TICK_HZ; // seconds per simulation step

export const WORLD = {
  width: 4000,
  height: 3000,
} as const;

export const CAMERA = {
  minZoom: 0.25,
  maxZoom: 3,
  zoomStep: 1.1, // multiplier per wheel notch
  panSpeed: 900, // world units/sec for keyboard pan
  edgePan: false,
} as const;

// Faction ids.
export const Faction = {
  Player: 0,
  Enemy: 1,
  Neutral: 2,
} as const;
export type FactionId = (typeof Faction)[keyof typeof Faction];

// Entity kinds. Everything lives in the same SoA world; `kind` selects behaviour
// and rendering.
export const Kind = {
  Ant: 0,
  Resource: 1,
  Nest: 2,
} as const;
export type KindId = (typeof Kind)[keyof typeof Kind];

// The two harvestable resource classes.
export const ResourceType = {
  Food: 0, // sugar cubes -> colony food storage
  Material: 1, // logs -> colony resource storage (used for colony growth)
} as const;
export type ResourceTypeId = (typeof ResourceType)[keyof typeof ResourceType];

export const RESOURCE = {
  capacity: 100, // a full sugar cube / log holds this much.
  radius: 16,
  gatherRange: 14, // how close an ant must be to load.
  depositRange: 40, // how close to the nest to drop off.
} as const;

// Ant type ids (stats filled in a later stage).
export const AntType = {
  Worker: 0,
  Scout: 1,
  Soldier: 2,
} as const;
export type AntTypeId = (typeof AntType)[keyof typeof AntType];

// Per-type baseline stats. Only the fields stage 1 needs are meaningful so far.
export interface AntStats {
  radius: number;
  maxSpeed: number; // world units/sec
  carry: number; // resource units hauled per trip
  hp: number;
  damage: number; // per bite
  attackCooldown: number; // seconds between bites (DPS = damage / cooldown)
  color: number;
}

export const ANT_STATS: Record<AntTypeId, AntStats> = {
  [AntType.Worker]:  { radius: 6, maxSpeed: 90,  carry: 5, hp: 20, damage: 2,  attackCooldown: 1.0, color: 0xc9a86a },
  [AntType.Scout]:   { radius: 5, maxSpeed: 150, carry: 1, hp: 15, damage: 6,  attackCooldown: 0.6, color: 0x8fc9ff },
  [AntType.Soldier]: { radius: 9, maxSpeed: 55,  carry: 2, hp: 60, damage: 12, attackCooldown: 0.9, color: 0xff8f6a },
};

export const COMBAT = {
  aggroRange: 130, // how far an idle/enemy ant will notice a hostile.
  leash: 260, // drop a moving target beyond this (nests are never dropped).
  attackMargin: 4, // extra reach beyond touching radii.
} as const;

export const PLAYER_NEST_HP = 500;

export const ENEMY = {
  nestCount: 3,
  nestHp: 300,
  patrolPerNest: 4,
  minDistFromPlayer: 900,
  raidIntervalSec: 28,
  raidFirstDelaySec: 20,
  raidBaseSize: 3,
  raidGrowthPerWave: 1,
  raidMaxSize: 12,
} as const;

// Food cost to produce one ant of each type.
export const ANT_FOOD_COST: Record<AntTypeId, number> = {
  [AntType.Worker]: 10,
  [AntType.Scout]: 25,
  [AntType.Soldier]: 60,
};

// Colony growth. Levels are bought with resource (material) and gate population,
// nest size, and ant-type unlocks. Arrays are indexed by (level - 1).
export const COLONY = {
  maxLevel: 5,
  popCapByLevel: [10, 20, 35, 55, 80],
  nestRadiusByLevel: [40, 48, 58, 70, 84],
  /** Material cost to advance FROM level i+1 TO level i+2 (length maxLevel-1). */
  levelUpCost: [80, 180, 320, 520],
  soldierUnlockLevel: 2,
} as const;
