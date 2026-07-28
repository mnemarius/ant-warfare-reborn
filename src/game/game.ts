// Game: owns the world, systems, camera, input and render loop. The simulation
// advances in fixed 30 Hz steps accumulated against wall-clock time, so behaviour is
// deterministic and independent of the render framerate. Rendering interpolation is
// not needed at this scale, so we render latest state directly after stepping.

import type { Application } from "pixi.js";
import { World } from "../ecs/world";
import { SpatialHash } from "../core/spatialHash";
import { Renderer } from "../render/renderer";
import { Camera } from "../render/camera";
import { Input } from "../input/input";
import { movementSystem } from "../systems/movement";
import { gatherSystem } from "../systems/gather";
import { convoySystem } from "../systems/convoy";
import { combatSystem } from "../systems/combat";
import { ConvoyPanel, type ConvoyRow } from "../ui/convoyPanel";
import {
  createColony,
  nestRadius,
  nextLevelCost,
  popCap,
  soldierUnlocked,
  type Colony,
} from "./colony";
import { EnemyDirector } from "./enemyAI";
import { spawnAnt } from "./spawn";
import { Controls } from "../ui/controls";
import {
  ANT_FOOD_COST,
  AntType,
  COLONY,
  ENEMY,
  Faction,
  Kind,
  PLAYER_NEST_HP,
  RESOURCE,
  ResourceType,
  TICK_DT,
  WORLD,
  type AntTypeId,
} from "../core/config";

const MAX_STEPS_PER_FRAME = 5; // avoid spiral-of-death after a long tab stall.

type GameState = "playing" | "won" | "lost";

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export class Game {
  private readonly app: Application;
  private readonly world = new World();
  private readonly grid = new SpatialHash(WORLD.width, WORLD.height, 64);
  private readonly camera = new Camera();
  private readonly renderer: Renderer;
  private readonly input: Input;
  private readonly hud = document.getElementById("hud")!;
  private readonly controls: Controls;
  private readonly convoyPanel: ConvoyPanel;
  private readonly enemy = new EnemyDirector(this.world);
  private readonly banner = document.getElementById("banner")!;
  private colony!: Colony;
  private state: GameState = "playing";

  private accumulator = 0;
  private lastTime = 0;

  // Smoothed frame-time for the on-screen perf meter.
  private frameMs = 16.7;
  private lastHud = "";

  constructor(app: Application) {
    this.app = app;
    // We drive rendering ourselves from a single rAF loop; stop Pixi's auto-ticker so
    // the stage isn't rendered twice per frame by two competing loops.
    app.ticker.stop();
    this.renderer = new Renderer(app.stage);
    this.camera.resize(app.renderer.width, app.renderer.height);
    this.input = new Input(
      app.canvas as HTMLCanvasElement,
      this.camera,
      this.world,
      (src) => this.assignConvoyFromSelection(src),
    );
    this.controls = new Controls({
      onProduce: (t) => this.produceAnt(t),
      onGrow: () => this.growColony(),
    });
    this.convoyPanel = new ConvoyPanel({
      onAdd: (src) => this.adjustConvoy(src, +1),
      onRemove: (src) => this.adjustConvoy(src, -1),
      onCancel: (src) => this.cancelConvoy(src),
    });

    this.seedWorld();

    app.renderer.on("resize", (w: number, h: number) => this.camera.resize(w, h));
  }

  private seedWorld(): void {
    const cx = WORLD.width / 2;
    const cy = WORLD.height / 2;

    // Player nest (deposit point + heart) at the map centre.
    const nestId = this.world.spawnNest(cx, cy, Faction.Player, COLONY.nestRadiusByLevel[0], PLAYER_NEST_HP);
    this.colony = createColony(nestId);
    // Bootstrap stock so production/growth are immediately testable (balance later).
    this.colony.food = 40;
    this.colony.material = 40;

    // Starting workers — the player grows from here by gathering + producing.
    for (let i = 0; i < 3; i++) {
      const angle = (i / 3) * Math.PI * 2;
      this.spawnAnt(cx + Math.cos(angle) * 80, cy + Math.sin(angle) * 80, AntType.Worker, Faction.Player);
    }

    // Scatter sugar cubes and logs in a ring around the nest.
    const nodes = 10;
    for (let i = 0; i < nodes; i++) {
      const angle = (i / nodes) * Math.PI * 2 + 0.3;
      const dist = 350 + (i % 3) * 160;
      const x = cx + Math.cos(angle) * dist;
      const y = cy + Math.sin(angle) * dist;
      const resType = i % 2 === 0 ? ResourceType.Food : ResourceType.Material;
      this.world.spawnResource(x, y, resType, RESOURCE.capacity, RESOURCE.radius);
    }

    // Enemy colonies, ringed at range around the player, each with a patrol.
    for (let i = 0; i < ENEMY.nestCount; i++) {
      const angle = (i / ENEMY.nestCount) * Math.PI * 2 + 0.5;
      const dist = ENEMY.minDistFromPlayer + Math.random() * 400;
      const ex = clamp(cx + Math.cos(angle) * dist, 120, WORLD.width - 120);
      const ey = clamp(cy + Math.sin(angle) * dist, 120, WORLD.height - 120);
      const enestId = this.world.spawnNest(ex, ey, Faction.Enemy, COLONY.nestRadiusByLevel[0], ENEMY.nestHp);
      this.enemy.registerNest(enestId);
    }

    this.camera.x = cx;
    this.camera.y = cy;
  }

  private spawnAnt(x: number, y: number, type: AntTypeId, faction: number): number {
    return spawnAnt(this.world, x, y, type, faction);
  }

  /** Live population of player ants (counts against the colony cap). */
  private population(): number {
    let n = 0;
    for (let id = 0; id < this.world.count; id++) {
      if (this.world.alive[id] && this.world.kind[id] === Kind.Ant &&
          this.world.faction[id] === Faction.Player) n++;
    }
    return n;
  }

  /** Spend food to spawn an ant at the nest, if affordable, unlocked, and under cap. */
  private produceAnt(type: AntTypeId): void {
    const cost = ANT_FOOD_COST[type];
    if (this.colony.food < cost) return;
    if (this.population() >= popCap(this.colony)) return;
    if (type === AntType.Soldier && !soldierUnlocked(this.colony)) return;

    this.colony.food -= cost;
    const nest = this.colony.nestId;
    const r = this.world.radius[nest] + 12;
    const angle = Math.random() * Math.PI * 2;
    this.spawnAnt(
      this.world.px[nest] + Math.cos(angle) * r,
      this.world.py[nest] + Math.sin(angle) * r,
      type,
      Faction.Player,
    );
  }

  private isResource(src: number): boolean {
    return src >= 0 && !!this.world.alive[src] && this.world.kind[src] === Kind.Resource;
  }

  /** Right-click a resource: add the selected ants to that node's convoy and bump the
   *  route's desired headcount by however many newly joined. */
  private assignConvoyFromSelection(src: number): void {
    if (!this.isResource(src)) return;
    const w = this.world;
    let added = 0;
    for (let id = 0; id < w.count; id++) {
      if (!w.alive[id] || w.kind[id] !== Kind.Ant || w.faction[id] !== Faction.Player) continue;
      if (!w.selected[id] || w.convoySource[id] === src) continue;
      w.convoySource[id] = src;
      w.gatherTarget[id] = src;
      w.gatherPhase[id] = 1; // ToResource
      added++;
    }
    if (added > 0) w.convoyDesired[src] += added;
  }

  /** Panel +/-: nudge a route's desired headcount (system recruits/releases to match). */
  private adjustConvoy(src: number, delta: number): void {
    if (!this.isResource(src)) return;
    this.world.convoyDesired[src] = Math.max(0, this.world.convoyDesired[src] + delta);
  }

  /** Panel ✕: disband the route (system frees its ants next tick). */
  private cancelConvoy(src: number): void {
    if (src >= 0 && this.world.alive[src]) this.world.convoyDesired[src] = 0;
  }

  /** Snapshot of active convoys for the panel. */
  private convoyRows(): ConvoyRow[] {
    const w = this.world;
    const counts = new Map<number, number>();
    for (let id = 0; id < w.count; id++) {
      if (w.alive[id] && w.kind[id] === Kind.Ant && w.convoySource[id] >= 0) {
        const s = w.convoySource[id];
        counts.set(s, (counts.get(s) ?? 0) + 1);
      }
    }
    const rows: ConvoyRow[] = [];
    for (let id = 0; id < w.count; id++) {
      if (!w.alive[id] || w.kind[id] !== Kind.Resource) continue;
      const desired = w.convoyDesired[id];
      const assigned = counts.get(id) ?? 0;
      if (desired > 0 || assigned > 0) {
        rows.push({ sourceId: id, resType: w.resType[id], assigned, desired });
      }
    }
    return rows;
  }

  /** Spend material to advance the colony one level: bigger nest, higher cap, unlocks. */
  private growColony(): void {
    const cost = nextLevelCost(this.colony);
    if (cost === null || this.colony.material < cost) return;
    this.colony.material -= cost;
    this.colony.level += 1;
    this.world.radius[this.colony.nestId] = nestRadius(this.colony);
  }

  start(): void {
    this.lastTime = performance.now();
    const frame = (now: number) => {
      this.tick(now);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  private tick(now: number): void {
    let frameDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    // Exponential moving average of frame time for the perf meter.
    this.frameMs += ((frameDt * 1000) - this.frameMs) * 0.1;
    if (frameDt > 0.25) frameDt = 0.25; // clamp huge stalls.

    // Render-rate concerns (camera pan) use real frame dt.
    this.input.update(frameDt);

    // Fixed-step simulation (frozen once the match is decided).
    if (this.state === "playing") {
      this.accumulator += frameDt;
      let steps = 0;
      while (this.accumulator >= TICK_DT && steps < MAX_STEPS_PER_FRAME) {
        this.step(TICK_DT);
        this.accumulator -= TICK_DT;
        steps++;
      }
    } else {
      this.accumulator = 0;
    }

    // Render.
    this.camera.apply(this.renderer.world);
    this.renderer.sync(this.world);
    this.renderer.drawSelectionBox(this.input.selectionBox);
    this.drawHud();
    this.controls.update({
      food: this.colony.food,
      material: this.colony.material,
      pop: this.population(),
      popCap: popCap(this.colony),
      level: this.colony.level,
      maxLevel: COLONY.maxLevel,
      soldierUnlocked: soldierUnlocked(this.colony),
      cost: ANT_FOOD_COST,
      growCost: nextLevelCost(this.colony),
    });
    this.convoyPanel.update(this.convoyRows());

    // Single explicit render for the frame (Pixi's auto-ticker is stopped).
    this.app.render();
  }

  private step(dt: number): void {
    // Enemy director may spawn raiders/patrols; do it before building the broad-phase.
    this.enemy.update(dt, this.colony.nestId);

    // Rebuild the broad-phase from current positions.
    this.grid.clear();
    for (let id = 0; id < this.world.count; id++) {
      if (this.world.alive[id]) this.grid.insert(id, this.world.px[id], this.world.py[id]);
    }

    convoySystem(this.world); // maintain route headcounts, re-arm haul loops
    combatSystem(this.world, this.grid, dt, {
      onNestHit: (nestId, faction, dmg) => this.onNestHit(nestId, faction, dmg),
    });
    gatherSystem(this.world, this.colony); // sets move-targets for harvesting ants
    movementSystem(this.world, dt);

    this.resolveNests();
  }

  /** Enemy bite on the player nest also skims stored food (design: raiders steal). */
  private onNestHit(nestId: number, faction: number, dmg: number): void {
    if (nestId === this.colony.nestId && faction === Faction.Enemy) {
      this.colony.food = Math.max(0, this.colony.food - dmg);
    }
  }

  /** Destroy dead nests and check win/lose. */
  private resolveNests(): void {
    const w = this.world;
    // Player nest destroyed -> loss.
    if (!w.alive[this.colony.nestId] || w.hp[this.colony.nestId] <= 0) {
      if (w.alive[this.colony.nestId]) w.destroy(this.colony.nestId);
      this.endGame("lost");
      return;
    }
    // Destroy dead enemy nests; win when none remain.
    let enemyNests = 0;
    for (let id = 0; id < w.count; id++) {
      if (!w.alive[id] || w.kind[id] !== Kind.Nest || w.faction[id] !== Faction.Enemy) continue;
      if (w.hp[id] <= 0) {
        w.destroy(id);
      } else {
        enemyNests++;
      }
    }
    if (enemyNests === 0) this.endGame("won");
  }

  private endGame(result: GameState): void {
    if (this.state !== "playing") return;
    this.state = result;
    this.banner.textContent =
      result === "won"
        ? "🏆 VICTORY — the ant world is yours"
        : "💀 DEFEAT — your colony has fallen";
    this.banner.className = `show ${result}`;
  }

  private drawHud(): void {
    let selected = 0;
    let enemyNests = 0;
    let enemyAnts = 0;
    const w = this.world;
    for (let id = 0; id < w.count; id++) {
      if (!w.alive[id]) continue;
      if (w.kind[id] === Kind.Ant && w.selected[id]) selected++;
      if (w.faction[id] === Faction.Enemy) {
        if (w.kind[id] === Kind.Nest) enemyNests++;
        else if (w.kind[id] === Kind.Ant) enemyAnts++;
      }
    }
    const nestHp = Math.max(0, Math.ceil(w.hp[this.colony.nestId]));
    const fps = this.frameMs > 0 ? 1000 / this.frameMs : 0;
    const text =
      `ant-warfare-reborn — stage 6    ${fps.toFixed(0)} fps (${this.frameMs.toFixed(1)} ms)\n` +
      `🍬 food: ${Math.floor(this.colony.food)}   🪵 resource: ${Math.floor(this.colony.material)}   🏰 nest HP: ${nestHp}\n` +
      `ants: ${this.population()}/${popCap(this.colony)}   Lv.${this.colony.level}   selected: ${selected}   enemies: ${enemyAnts} ants / ${enemyNests} nests\n` +
      `left-drag: select   right-click resource: convoy   right-click ground: move   march ants onto enemy nests to destroy them`;
    // Only touch the DOM when the text actually changed (avoids per-frame reflow).
    if (text !== this.lastHud) {
      this.hud.textContent = text;
      this.lastHud = text;
    }
  }
}
