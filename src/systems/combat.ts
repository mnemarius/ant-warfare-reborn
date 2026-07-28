// Combat system: melee, cooldown-based bites, nearest-target with lock.
//
// Command priority (design): an explicit player move-order or an active gather/convoy
// task suppresses autonomy — those ants ignore the enemy and don't fight. Everyone
// else (idle player ants = auto-defenders, and all enemy ants) acquires the nearest
// hostile within aggro range, locks it, chases to melee range, and bites on cooldown.
// Enemy ants with no target fall back to marching toward their rally point (their home
// nest for patrols, the player nest for raiders).
//
// Ant deaths are resolved here (entity destroyed). Nest damage is reported through the
// `onNestHit` hook so the game can apply food-skim and win/lose checks; nests are not
// destroyed here.

import type { World } from "../ecs/world";
import type { SpatialHash } from "../core/spatialHash";
import { COMBAT, Faction, Kind } from "../core/config";

export interface CombatHooks {
  /** Called each time a nest takes a bite. */
  onNestHit(nestId: number, attackerFaction: number, damage: number): void;
}

function isHostileTarget(world: World, self: number, t: number): boolean {
  if (t < 0 || !world.alive[t]) return false;
  if (world.faction[t] === world.faction[self]) return false;
  const k = world.kind[t];
  return k === Kind.Ant || k === Kind.Nest;
}

/** Keep a locked target if it's still hostile & alive and either a nest (never dropped)
 *  or within leash range. */
function targetStillValid(world: World, self: number, t: number): boolean {
  if (!isHostileTarget(world, self, t)) return false;
  if (world.kind[t] === Kind.Nest) return true;
  const dx = world.px[t] - world.px[self];
  const dy = world.py[t] - world.py[self];
  return dx * dx + dy * dy <= COMBAT.leash * COMBAT.leash;
}

function acquireTarget(world: World, grid: SpatialHash, self: number): number {
  const sx = world.px[self];
  const sy = world.py[self];
  let best = -1;
  let bestD2 = COMBAT.aggroRange * COMBAT.aggroRange;
  grid.queryRadius(sx, sy, COMBAT.aggroRange, (t) => {
    if (t === self || !isHostileTarget(world, self, t)) return;
    const dx = world.px[t] - sx;
    const dy = world.py[t] - sy;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = t;
    }
  });
  return best;
}

export function combatSystem(
  world: World,
  grid: SpatialHash,
  dt: number,
  hooks: CombatHooks,
): void {
  // Tick attack cooldowns.
  for (let id = 0; id < world.count; id++) {
    if (world.alive[id] && world.kind[id] === Kind.Ant && world.attackTimer[id] > 0) {
      world.attackTimer[id] = Math.max(0, world.attackTimer[id] - dt);
    }
  }

  for (let id = 0; id < world.count; id++) {
    if (!world.alive[id] || world.kind[id] !== Kind.Ant) continue;

    // Autonomy suppression: player ants under a direct move-order or busy hauling
    // don't engage.
    if (
      world.faction[id] === Faction.Player &&
      (world.moveOrdered[id] || world.gatherPhase[id] !== 0)
    ) {
      world.target[id] = -1;
      continue;
    }

    let t = world.target[id];
    if (!targetStillValid(world, id, t)) t = acquireTarget(world, grid, id);
    world.target[id] = t;

    if (t >= 0) {
      const dx = world.px[t] - world.px[id];
      const dy = world.py[t] - world.py[id];
      const dist = Math.hypot(dx, dy);
      const reach = world.radius[id] + world.radius[t] + COMBAT.attackMargin;
      if (dist <= reach) {
        // In range: hold and bite on cooldown.
        world.hasMoveTarget[id] = 0;
        if (world.attackTimer[id] <= 0) {
          world.attackTimer[id] = world.attackCooldownDur[id];
          const dmg = world.attackDamage[id];
          world.hp[t] -= dmg;
          if (world.kind[t] === Kind.Nest) {
            hooks.onNestHit(t, world.faction[id], dmg);
          } else if (world.hp[t] <= 0) {
            world.destroy(t); // ant killed
            world.target[id] = -1;
          }
        }
      } else {
        // Chase to melee range.
        world.hasMoveTarget[id] = 1;
        world.moveTx[id] = world.px[t];
        world.moveTy[id] = world.py[t];
      }
    } else if (world.faction[id] === Faction.Enemy && world.hasRally[id]) {
      // No hostile in range: advance toward rally point (raid objective / home).
      world.hasMoveTarget[id] = 1;
      world.moveTx[id] = world.rallyX[id];
      world.moveTy[id] = world.rallyY[id];
    } else {
      // Idle player ant with nothing to fight: hold position.
      world.hasMoveTarget[id] = 0;
    }
  }
}
