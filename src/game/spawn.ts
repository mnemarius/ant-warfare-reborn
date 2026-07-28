// Single place that turns an ant type into a fully-statted entity, so the player's
// production and the enemy AI produce identical, balanced ants.

import type { World } from "../ecs/world";
import { ANT_STATS, type AntTypeId } from "../core/config";

export function spawnAnt(
  world: World,
  x: number,
  y: number,
  type: AntTypeId,
  faction: number,
): number {
  const id = world.spawnAnt(x, y, type, faction);
  const s = ANT_STATS[type];
  world.radius[id] = s.radius;
  world.maxSpeed[id] = s.maxSpeed;
  world.carryCap[id] = s.carry;
  world.hp[id] = s.hp;
  world.maxHp[id] = s.hp;
  world.attackDamage[id] = s.damage;
  world.attackCooldownDur[id] = s.attackCooldown;
  world.attackTimer[id] = 0;
  return id;
}
