// Scripted enemy director (v1): each enemy nest keeps a home patrol and periodically
// launches a raid wave toward the player nest. Waves grow over time. This is deliberately
// not a simulated economy — it's a timer-driven threat generator, isolated here so a
// real economic AI could replace it later without touching the rest of the game.

import type { World } from "../ecs/world";
import { spawnAnt } from "./spawn";
import { AntType, ENEMY, Faction, Kind } from "../core/config";

interface NestState {
  timer: number; // seconds until next raid
  wave: number; // waves launched so far
}

export class EnemyDirector {
  private readonly nests = new Map<number, NestState>();

  constructor(private readonly world: World) {}

  /** Register an enemy nest and spawn its initial home patrol. */
  registerNest(nestId: number): void {
    this.nests.set(nestId, { timer: ENEMY.raidFirstDelaySec, wave: 0 });
    const w = this.world;
    for (let i = 0; i < ENEMY.patrolPerNest; i++) {
      const a = (i / ENEMY.patrolPerNest) * Math.PI * 2;
      const r = w.radius[nestId] + 30;
      const type = i % 2 === 0 ? AntType.Scout : AntType.Soldier;
      const id = spawnAnt(w, w.px[nestId] + Math.cos(a) * r, w.py[nestId] + Math.sin(a) * r, type, Faction.Enemy);
      this.setRally(id, w.px[nestId], w.py[nestId]); // patrol holds near home
    }
  }

  update(dt: number, playerNestId: number): void {
    const w = this.world;
    const playerAlive = playerNestId >= 0 && !!w.alive[playerNestId];

    for (const [nestId, state] of this.nests) {
      if (!w.alive[nestId]) {
        this.nests.delete(nestId);
        continue;
      }
      if (!playerAlive) continue;

      state.timer -= dt;
      if (state.timer <= 0) {
        state.timer = ENEMY.raidIntervalSec;
        this.launchRaid(nestId, state.wave, playerNestId);
        state.wave++;
      }
    }
  }

  private launchRaid(nestId: number, wave: number, playerNestId: number): void {
    const w = this.world;
    const size = Math.min(ENEMY.raidBaseSize + wave * ENEMY.raidGrowthPerWave, ENEMY.raidMaxSize);
    for (let i = 0; i < size; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = w.radius[nestId] + 20 + Math.random() * 20;
      // Raiders skew toward soldiers as waves escalate.
      const type = i % 3 === 0 && wave >= 2 ? AntType.Soldier : AntType.Scout;
      const id = spawnAnt(w, w.px[nestId] + Math.cos(a) * r, w.py[nestId] + Math.sin(a) * r, type, Faction.Enemy);
      this.setRally(id, w.px[playerNestId], w.py[playerNestId]); // march on the player
    }
  }

  private setRally(id: number, x: number, y: number): void {
    const w = this.world;
    if (w.kind[id] !== Kind.Ant) return;
    w.hasRally[id] = 1;
    w.rallyX[id] = x;
    w.rallyY[id] = y;
  }
}
