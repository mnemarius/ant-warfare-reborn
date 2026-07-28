// Convoy system: turns a resource node into a persistent, self-maintaining supply
// route. Each convoy has a desired ant headcount (stored on the resource entity as
// convoyDesired). This system reconciles reality against that number every tick:
//   - too few assigned  -> recruit idle player ants
//   - too many assigned -> release the extras back to idle
//   - assigned but idle  -> re-arm the gather loop
//   - source depleted/gone -> disband, freeing its ants
// The actual hauling is done by the gather system; convoy membership just keeps ants
// pointed at the source. Runs before gatherSystem.

import type { World } from "../ecs/world";
import { AntType, Faction, Kind } from "../core/config";

function sourceValid(world: World, src: number): boolean {
  return (
    src >= 0 &&
    !!world.alive[src] &&
    world.kind[src] === Kind.Resource &&
    world.resAmount[src] > 0
  );
}

function assignToConvoy(world: World, id: number, src: number): void {
  world.convoySource[id] = src;
  world.gatherTarget[id] = src;
  world.gatherPhase[id] = 1; // ToResource
}

function releaseFromConvoy(world: World, id: number): void {
  world.convoySource[id] = -1;
  world.gatherPhase[id] = 0;
  world.gatherTarget[id] = -1;
  world.hasMoveTarget[id] = 0;
}

export function convoySystem(world: World): void {
  const assigned = new Map<number, number[]>();
  const idle: number[] = [];

  // Pass 1: bucket player ants into their convoy, drop members whose source is gone,
  // and collect genuinely idle ants as recruitment candidates.
  for (let id = 0; id < world.count; id++) {
    if (!world.alive[id] || world.kind[id] !== Kind.Ant || world.faction[id] !== Faction.Player) {
      continue;
    }
    const src = world.convoySource[id];
    if (src >= 0) {
      if (!sourceValid(world, src)) {
        // Source exhausted: leave the convoy. Any carried load is delivered/dropped by
        // the gather system on its own.
        world.convoySource[id] = -1;
        continue;
      }
      let arr = assigned.get(src);
      if (!arr) assigned.set(src, (arr = []));
      arr.push(id);
    } else if (
      world.antType[id] === AntType.Worker && // only workers get auto-drafted to haul
      world.gatherPhase[id] === 0 &&
      world.hasMoveTarget[id] === 0 &&
      world.selected[id] === 0
    ) {
      idle.push(id);
    }
  }

  // Which sources need reconciling: any with members, plus any advertising a desired
  // count via the panel.
  const sources = new Set<number>(assigned.keys());
  for (let id = 0; id < world.count; id++) {
    if (world.alive[id] && world.kind[id] === Kind.Resource && world.convoyDesired[id] > 0) {
      sources.add(id);
    }
  }

  // Pass 2: reconcile headcount per source.
  for (const src of sources) {
    const arr = assigned.get(src) ?? [];
    if (!sourceValid(world, src)) {
      for (const id of arr) world.convoySource[id] = -1;
      if (world.alive[src]) world.convoyDesired[src] = 0;
      continue;
    }
    const desired = world.convoyDesired[src];

    while (arr.length < desired && idle.length > 0) {
      const id = idle.pop()!;
      assignToConvoy(world, id, src);
      arr.push(id);
    }
    while (arr.length > desired) {
      releaseFromConvoy(world, arr.pop()!);
    }
    // Re-arm anyone who finished a trip and went idle while the source still has material.
    for (const id of arr) {
      if (world.gatherPhase[id] === 0) assignToConvoy(world, id, src);
    }
  }
}
