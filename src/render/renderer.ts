// Renderer: mirrors ECS state into Pixi display objects each rendered frame. The
// `world` container is camera-transformed; everything inside is in world coordinates.
// Ant visuals are pooled Graphics keyed by entity id, created/destroyed as entities
// come and go.

import { Container, Graphics } from "pixi.js";
import type { World } from "../ecs/world";
import type { SelectionBox } from "../input/input";
import {
  ANT_STATS,
  Faction,
  Kind,
  RESOURCE,
  ResourceType,
  WORLD,
  type AntTypeId,
} from "../core/config";

export class Renderer {
  /** Camera-transformed root; everything below is in world space. */
  readonly world = new Container();

  private readonly ground = new Graphics();
  private readonly markers = new Graphics();
  private readonly structureLayer = new Container(); // nests + resources, under ants
  private readonly antLayer = new Container();
  private readonly sprites = new Map<number, Graphics>();
  /** Screen-space overlay (not camera-transformed): selection box, future HUD gizmos. */
  private readonly ui = new Graphics();

  constructor(stage: Container) {
    this.world.addChild(this.ground);
    this.world.addChild(this.structureLayer);
    this.world.addChild(this.antLayer);
    this.world.addChild(this.markers);
    stage.addChild(this.world);
    stage.addChild(this.ui);
    this.drawGround();
  }

  drawSelectionBox(box: SelectionBox | null): void {
    this.ui.clear();
    if (!box || (box.w < 1 && box.h < 1)) return;
    this.ui
      .rect(box.x, box.y, box.w, box.h)
      .fill({ color: 0x9fe8ff, alpha: 0.12 })
      .stroke({ color: 0x9fe8ff, width: 1 });
  }

  private drawGround(): void {
    const g = this.ground;
    g.clear();
    // Playfield.
    g.rect(0, 0, WORLD.width, WORLD.height).fill(0x2a2018);
    // Grid so camera motion is legible.
    const step = 200;
    for (let x = 0; x <= WORLD.width; x += step) {
      g.moveTo(x, 0).lineTo(x, WORLD.height);
    }
    for (let y = 0; y <= WORLD.height; y += step) {
      g.moveTo(0, y).lineTo(WORLD.width, y);
    }
    g.stroke({ color: 0x3a2e22, width: 1 });
    // Border.
    g.rect(0, 0, WORLD.width, WORLD.height).stroke({ color: 0x5a4a34, width: 3 });
  }

  private makeAntSprite(type: AntTypeId): Graphics {
    const stats = ANT_STATS[type];
    const g = new Graphics();
    // Body: an elongated ellipse pointing along +x (rotated to face velocity).
    g.ellipse(0, 0, stats.radius * 1.4, stats.radius * 0.85).fill(stats.color);
    // Head hint.
    g.circle(stats.radius * 1.2, 0, stats.radius * 0.6).fill(stats.color);
    // Carried-load pip (shown/hidden per frame), sits on the ant's back.
    const pip = new Graphics();
    pip.circle(-stats.radius * 0.6, 0, stats.radius * 0.5).fill(0xffffff);
    pip.label = "load";
    pip.visible = false;
    g.addChild(pip);
    return g;
  }

  private makeResourceSprite(resType: number): Graphics {
    const g = new Graphics();
    const r = RESOURCE.radius;
    if (resType === ResourceType.Food) {
      // Sugar cube: pale rounded square.
      g.roundRect(-r, -r, r * 2, r * 2, 4).fill(0xf2efe6).stroke({ color: 0xcfc8b4, width: 2 });
    } else {
      // Log: brown capsule.
      g.roundRect(-r * 1.3, -r * 0.7, r * 2.6, r * 1.4, r * 0.7).fill(0x8a5a32).stroke({
        color: 0x5e3c20,
        width: 2,
      });
    }
    return g;
  }

  // Nest drawn at a base radius of NEST_BASE; sync() scales it to the live radius so
  // colony growth is visible.
  private static readonly NEST_BASE = 40;
  private makeNestSprite(faction: number): Graphics {
    const r = Renderer.NEST_BASE;
    const enemy = faction === Faction.Enemy;
    const g = new Graphics();
    g.circle(0, 0, r)
      .fill(enemy ? 0x5a1f1f : 0x4a3420)
      .stroke({ color: enemy ? 0x9a3a3a : 0x7a5a34, width: 3 });
    g.circle(0, 0, r * 0.3).fill(0x22160c); // entrance hole
    return g;
  }

  sync(world: World): void {
    const { alive, px, py, vx, vy, antType, kind, resType, resAmount, carrying } = world;

    for (let id = 0; id < world.count; id++) {
      if (!alive[id]) {
        const dead = this.sprites.get(id);
        if (dead) {
          dead.destroy();
          this.sprites.delete(id);
        }
        continue;
      }

      let sprite = this.sprites.get(id);
      if (!sprite) {
        if (kind[id] === Kind.Resource) {
          sprite = this.makeResourceSprite(resType[id]);
          this.structureLayer.addChild(sprite);
        } else if (kind[id] === Kind.Nest) {
          sprite = this.makeNestSprite(world.faction[id]);
          this.structureLayer.addChild(sprite);
        } else {
          sprite = this.makeAntSprite(antType[id] as AntTypeId);
          // Enemy ants read red; player ants keep their type colour.
          if (world.faction[id] === Faction.Enemy) sprite.tint = 0xff6a6a;
          this.antLayer.addChild(sprite);
        }
        this.sprites.set(id, sprite);
      }

      sprite.x = px[id];
      sprite.y = py[id];

      if (kind[id] === Kind.Ant) {
        if (vx[id] !== 0 || vy[id] !== 0) sprite.rotation = Math.atan2(vy[id], vx[id]);
        const pip = sprite.getChildByLabel("load");
        if (pip) pip.visible = carrying[id] > 0;
      } else if (kind[id] === Kind.Resource) {
        // Shrink as it depletes so remaining amount reads at a glance.
        const s = 0.35 + 0.65 * (resAmount[id] / RESOURCE.capacity);
        sprite.scale.set(s);
      } else if (kind[id] === Kind.Nest) {
        // Scale to the live (level-driven) radius.
        sprite.scale.set(world.radius[id] / Renderer.NEST_BASE);
      }
    }

    this.drawMarkers(world);
  }

  private drawMarkers(world: World): void {
    const m = this.markers;
    m.clear();
    const { alive, kind, hasMoveTarget, moveTx, moveTy, selected, px, py, radius, hp, maxHp } = world;
    for (let id = 0; id < world.count; id++) {
      if (!alive[id]) continue;

      // Destination line only for selected player ants (keeps the field readable).
      if (selected[id] && hasMoveTarget[id]) {
        m.circle(moveTx[id], moveTy[id], 5).stroke({ color: 0x7fff7f, width: 1.5 });
        m.moveTo(px[id], py[id]).lineTo(moveTx[id], moveTy[id]).stroke({ color: 0x2f5f2f, width: 1 });
      }
      if (selected[id]) {
        m.circle(px[id], py[id], radius[id] + 4).stroke({ color: 0x9fe8ff, width: 1.5 });
      }

      // Health bar: nests always; ants only once hurt.
      const hasHp = kind[id] === Kind.Nest || (kind[id] === Kind.Ant && hp[id] < maxHp[id]);
      if (hasHp && maxHp[id] > 0) {
        const frac = Math.max(0, hp[id] / maxHp[id]);
        const w = kind[id] === Kind.Nest ? radius[id] * 1.4 : radius[id] * 2.2;
        const bx = px[id] - w / 2;
        const by = py[id] - radius[id] - (kind[id] === Kind.Nest ? 12 : 7);
        const h = kind[id] === Kind.Nest ? 4 : 2.5;
        m.rect(bx, by, w, h).fill({ color: 0x000000, alpha: 0.5 });
        const col = frac > 0.5 ? 0x66dd66 : frac > 0.25 ? 0xddcc44 : 0xdd4444;
        m.rect(bx, by, w * frac, h).fill(col);
      }
    }
  }
}
