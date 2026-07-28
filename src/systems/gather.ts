// Gather system: drives the harvest round-trip for ants that have been task-ordered
// onto a resource node. State machine per ant (gatherPhase):
//   1 (ToResource): steer to the node; when in range, load up to carry capacity.
//   2 (ToNest):     steer to the nest; when in range, deposit into colony storage.
// After depositing, loop back to the node if it still has material, else stop.
//
// Movement itself is delegated to the movement system: this system only sets each
// ant's move-target and mutates carry/storage state. Runs before movementSystem.

import type { World } from "../ecs/world";
import type { Colony } from "../game/colony";
import { Kind, RESOURCE, ResourceType } from "../core/config";

const ToResource = 1;
const ToNest = 2;

function stopGather(world: World, id: number): void {
  world.gatherPhase[id] = 0;
  world.gatherTarget[id] = -1;
  world.hasMoveTarget[id] = 0;
}

function isValidResource(world: World, resId: number): boolean {
  return (
    resId >= 0 &&
    !!world.alive[resId] &&
    world.kind[resId] === Kind.Resource &&
    world.resAmount[resId] > 0
  );
}

export function gatherSystem(world: World, colony: Colony): void {
  const nest = colony.nestId;
  const nestValid = nest >= 0 && !!world.alive[nest];

  for (let id = 0; id < world.count; id++) {
    if (!world.alive[id] || world.kind[id] !== Kind.Ant) continue;
    const phase = world.gatherPhase[id];
    if (phase === 0) continue;

    if (phase === ToResource) {
      const res = world.gatherTarget[id];
      if (!isValidResource(world, res)) {
        // Node exhausted/gone: deliver whatever we already hold, else give up.
        if (world.carrying[id] > 0) world.gatherPhase[id] = ToNest;
        else stopGather(world, id);
        continue;
      }
      // Head to the node.
      world.hasMoveTarget[id] = 1;
      world.moveTx[id] = world.px[res];
      world.moveTy[id] = world.py[res];
      const dist = Math.hypot(world.px[id] - world.px[res], world.py[id] - world.py[res]);
      if (dist <= world.radius[res] + RESOURCE.gatherRange) {
        const space = world.carryCap[id] - world.carrying[id];
        const load = Math.min(space, world.resAmount[res]);
        world.carrying[id] += load;
        world.carryType[id] = world.resType[res];
        world.resAmount[res] -= load;
        if (world.resAmount[res] <= 0) {
          world.destroy(res);
          world.gatherTarget[id] = -1; // node consumed; don't loop back to it.
        }
        world.gatherPhase[id] = ToNest;
      }
    } else if (phase === ToNest) {
      if (!nestValid) {
        stopGather(world, id);
        continue;
      }
      world.hasMoveTarget[id] = 1;
      world.moveTx[id] = world.px[nest];
      world.moveTy[id] = world.py[nest];
      const dist = Math.hypot(world.px[id] - world.px[nest], world.py[id] - world.py[nest]);
      if (dist <= world.radius[nest] + RESOURCE.depositRange) {
        if (world.carryType[id] === ResourceType.Food) colony.food += world.carrying[id];
        else colony.material += world.carrying[id];
        world.carrying[id] = 0;
        // Loop if the node still has material, otherwise the trip is done.
        if (isValidResource(world, world.gatherTarget[id])) world.gatherPhase[id] = ToResource;
        else stopGather(world, id);
      }
    }
  }
}
