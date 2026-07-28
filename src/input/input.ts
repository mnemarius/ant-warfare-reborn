// Input: translates raw mouse/keyboard events into camera motion, selection, and
// ant commands. RTS scheme:
//   left click        -> select the ant under the cursor (empty ground clears)
//   left drag         -> box-select all player ants inside the rectangle
//   right click       -> move-order the current selection (task-orders in later stages)
//   wheel             -> zoom toward cursor
//   middle drag / WASD -> pan
//
// The active selection rectangle is exposed in screen coordinates so the renderer can
// draw it as a screen-space overlay.

import type { Camera } from "../render/camera";
import type { World } from "../ecs/world";
import { CAMERA, Faction, Kind } from "../core/config";

const DRAG_THRESHOLD = 5; // screen px before a left-press becomes a box-select.
const PICK_PADDING = 6; // extra world units around an ant for click-picking.

export interface SelectionBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export class Input {
  private keys = new Set<string>();

  // Left-button selection drag.
  private selecting = false;
  private selStartX = 0;
  private selStartY = 0;
  private selCurX = 0;
  private selCurY = 0;

  // Middle-button pan drag.
  private panning = false;
  private lastPanX = 0;
  private lastPanY = 0;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly camera: Camera,
    private readonly world: World,
    /** Called when the player right-clicks a resource node with a selection. */
    private readonly onGatherResource: (sourceId: number) => void,
  ) {
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("pointerdown", this.onPointerDown);
    window.addEventListener("pointerup", this.onPointerUp);
    window.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    window.addEventListener("keydown", (e) => this.keys.add(e.key.toLowerCase()));
    window.addEventListener("keyup", (e) => this.keys.delete(e.key.toLowerCase()));
  }

  /** Current selection rectangle in screen coords, or null when not dragging one. */
  get selectionBox(): SelectionBox | null {
    if (!this.selecting) return null;
    const x = Math.min(this.selStartX, this.selCurX);
    const y = Math.min(this.selStartY, this.selCurY);
    return {
      x,
      y,
      w: Math.abs(this.selCurX - this.selStartX),
      h: Math.abs(this.selCurY - this.selStartY),
    };
  }

  /** Keyboard pan, applied once per rendered frame. */
  update(dtSeconds: number): void {
    let dx = 0;
    let dy = 0;
    if (this.keys.has("a") || this.keys.has("arrowleft")) dx -= 1;
    if (this.keys.has("d") || this.keys.has("arrowright")) dx += 1;
    if (this.keys.has("w") || this.keys.has("arrowup")) dy -= 1;
    if (this.keys.has("s") || this.keys.has("arrowdown")) dy += 1;
    if (dx !== 0 || dy !== 0) {
      const speed = (CAMERA.panSpeed / this.camera.zoom) * dtSeconds;
      this.camera.panBy(dx * speed, dy * speed);
    }
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button === 0) {
      this.selecting = true;
      this.selStartX = this.selCurX = e.offsetX;
      this.selStartY = this.selCurY = e.offsetY;
    } else if (e.button === 2) {
      const w = this.camera.screenToWorld(e.offsetX, e.offsetY);
      const resId = this.pickResourceAt(w.x, w.y);
      if (resId >= 0) this.onGatherResource(resId);
      else this.commandMove(w.x, w.y);
    } else if (e.button === 1) {
      this.panning = true;
      this.lastPanX = e.clientX;
      this.lastPanY = e.clientY;
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (e.button === 0 && this.selecting) {
      const moved = Math.hypot(this.selCurX - this.selStartX, this.selCurY - this.selStartY);
      if (moved < DRAG_THRESHOLD) {
        this.pickAt(this.selCurX, this.selCurY);
      } else {
        this.boxSelect();
      }
      this.selecting = false;
    } else if (e.button === 1) {
      this.panning = false;
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.selecting) {
      this.selCurX = e.offsetX;
      this.selCurY = e.offsetY;
    }
    if (this.panning) {
      const dx = (e.clientX - this.lastPanX) / this.camera.zoom;
      const dy = (e.clientY - this.lastPanY) / this.camera.zoom;
      this.lastPanX = e.clientX;
      this.lastPanY = e.clientY;
      this.camera.panBy(-dx, -dy);
    }
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? CAMERA.zoomStep : 1 / CAMERA.zoomStep;
    this.camera.zoomAt(e.offsetX, e.offsetY, factor);
  };

  // --- Selection ---

  private clearSelection(): void {
    const w = this.world;
    for (let id = 0; id < w.count; id++) w.selected[id] = 0;
  }

  /** Single-click: select the nearest player ant under the cursor, else clear. */
  private pickAt(screenX: number, screenY: number): void {
    const w = this.world;
    const p = this.camera.screenToWorld(screenX, screenY);
    let best = -1;
    let bestDist = Infinity;
    for (let id = 0; id < w.count; id++) {
      if (!w.alive[id] || w.faction[id] !== Faction.Player) continue;
      const d = Math.hypot(w.px[id] - p.x, w.py[id] - p.y);
      if (d <= w.radius[id] + PICK_PADDING && d < bestDist) {
        bestDist = d;
        best = id;
      }
    }
    this.clearSelection();
    if (best >= 0) w.selected[best] = 1;
  }

  /** Box drag: select all player ants whose centre lies inside the rectangle. */
  private boxSelect(): void {
    const w = this.world;
    const a = this.camera.screenToWorld(this.selStartX, this.selStartY);
    const b = this.camera.screenToWorld(this.selCurX, this.selCurY);
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);
    this.clearSelection();
    for (let id = 0; id < w.count; id++) {
      if (!w.alive[id] || w.faction[id] !== Faction.Player) continue;
      const x = w.px[id];
      const y = w.py[id];
      if (x >= minX && x <= maxX && y >= minY && y <= maxY) w.selected[id] = 1;
    }
  }

  // --- Commands ---

  private selectedPlayerAnts(): number[] {
    const w = this.world;
    const ids: number[] = [];
    for (let id = 0; id < w.count; id++) {
      if (
        w.alive[id] &&
        w.selected[id] &&
        w.kind[id] === Kind.Ant &&
        w.faction[id] === Faction.Player
      ) {
        ids.push(id);
      }
    }
    return ids;
  }

  /** Nearest resource node under the given world point, or -1. */
  private pickResourceAt(x: number, y: number): number {
    const w = this.world;
    let best = -1;
    let bestDist = Infinity;
    for (let id = 0; id < w.count; id++) {
      if (!w.alive[id] || w.kind[id] !== Kind.Resource) continue;
      const d = Math.hypot(w.px[id] - x, w.py[id] - y);
      if (d <= w.radius[id] + PICK_PADDING && d < bestDist) {
        bestDist = d;
        best = id;
      }
    }
    return best;
  }

  /** Move-order every selected ant into a grid formation, cancelling any gather. */
  private commandMove(x: number, y: number): void {
    const w = this.world;
    const ids = this.selectedPlayerAnts();
    if (ids.length === 0) return;

    const cols = Math.ceil(Math.sqrt(ids.length));
    let spacing = 0;
    for (const id of ids) spacing = Math.max(spacing, w.radius[id]);
    spacing = spacing * 2.4 + 2;
    const rows = Math.ceil(ids.length / cols);

    for (let i = 0; i < ids.length; i++) {
      const col = i % cols;
      const row = (i / cols) | 0;
      const ox = (col - (cols - 1) / 2) * spacing;
      const oy = (row - (rows - 1) / 2) * spacing;
      const id = ids[i];
      // A direct move-order overrides autonomy: drop any gather task, leave any convoy,
      // disengage from combat, and suppress re-engagement until arrival.
      w.gatherPhase[id] = 0;
      w.gatherTarget[id] = -1;
      w.convoySource[id] = -1;
      w.target[id] = -1;
      w.hasMoveTarget[id] = 1;
      w.moveOrdered[id] = 1;
      w.moveTx[id] = x + ox;
      w.moveTy[id] = y + oy;
    }
  }
}
