// Movement system: steers entities toward their move-target, integrates velocity,
// and keeps them inside the world bounds. Stage 1 handles move-orders only
// (command-with-priority: a move-order ignores the world en route). Separation and
// autonomous behaviours are layered on in later stages.

import type { World } from "../ecs/world";
import { WORLD } from "../core/config";

const ARRIVE_EPS = 2; // world units; close enough to consider the order fulfilled.

export function movementSystem(world: World, dt: number): void {
  const {
    alive,
    px, py, vx, vy,
    hasMoveTarget, moveTx, moveTy, moveOrdered,
    maxSpeed,
  } = world;

  for (let id = 0; id < world.count; id++) {
    if (!alive[id]) continue;

    if (hasMoveTarget[id]) {
      const dx = moveTx[id] - px[id];
      const dy = moveTy[id] - py[id];
      const dist = Math.hypot(dx, dy);

      if (dist <= ARRIVE_EPS) {
        // Reached the destination: clear the order (autonomy resumes), come to rest.
        hasMoveTarget[id] = 0;
        moveOrdered[id] = 0;
        vx[id] = 0;
        vy[id] = 0;
      } else {
        const speed = maxSpeed[id];
        // Arrival: ease down over the last `speed*dt` units so we don't overshoot.
        const step = speed * dt;
        const scale = dist > step ? speed / dist : (dist / dt) / dist;
        vx[id] = dx * scale;
        vy[id] = dy * scale;
      }
    } else {
      // No order: hold position (idle ants only auto-defend, added later).
      vx[id] = 0;
      vy[id] = 0;
    }

    // Integrate.
    px[id] += vx[id] * dt;
    py[id] += vy[id] * dt;

    // Clamp to world bounds.
    const r = world.radius[id];
    if (px[id] < r) px[id] = r;
    else if (px[id] > WORLD.width - r) px[id] = WORLD.width - r;
    if (py[id] < r) py[id] = r;
    else if (py[id] > WORLD.height - r) py[id] = WORLD.height - r;
  }
}
