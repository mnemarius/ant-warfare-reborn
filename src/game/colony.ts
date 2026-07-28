// Player colony state that isn't per-entity: accumulated storage, level/pop-cap, and
// the nest entity that acts as the deposit point.

import { COLONY } from "../core/config";

export interface Colony {
  food: number;
  material: number;
  level: number;
  /** Entity id of the player's nest (deposit target). */
  nestId: number;
}

export function createColony(nestId: number): Colony {
  return { food: 0, material: 0, level: 1, nestId };
}

export function popCap(colony: Colony): number {
  return COLONY.popCapByLevel[colony.level - 1];
}

export function nestRadius(colony: Colony): number {
  return COLONY.nestRadiusByLevel[colony.level - 1];
}

/** Material cost of the next colony level, or null if already max. */
export function nextLevelCost(colony: Colony): number | null {
  if (colony.level >= COLONY.maxLevel) return null;
  return COLONY.levelUpCost[colony.level - 1];
}

export function soldierUnlocked(colony: Colony): boolean {
  return colony.level >= COLONY.soldierUnlockLevel;
}
