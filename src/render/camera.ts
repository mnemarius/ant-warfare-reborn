// Camera: maps world space <-> screen space and drives the Pixi world container's
// transform. Holds a focus point (world coords at screen centre) and a zoom factor.

import { CAMERA, WORLD } from "../core/config";

export class Camera {
  /** World coordinate shown at the centre of the screen. */
  x = WORLD.width / 2;
  y = WORLD.height / 2;
  zoom = 1;

  private screenW = 1;
  private screenH = 1;

  resize(w: number, h: number): void {
    this.screenW = w;
    this.screenH = h;
  }

  setZoom(z: number): void {
    this.zoom = Math.min(CAMERA.maxZoom, Math.max(CAMERA.minZoom, z));
  }

  /** Zoom toward a screen anchor point so the world point under the cursor stays put. */
  zoomAt(screenX: number, screenY: number, factor: number): void {
    const before = this.screenToWorld(screenX, screenY);
    this.setZoom(this.zoom * factor);
    const after = this.screenToWorld(screenX, screenY);
    this.x += before.x - after.x;
    this.y += before.y - after.y;
    this.clampToWorld();
  }

  panBy(dxWorld: number, dyWorld: number): void {
    this.x += dxWorld;
    this.y += dyWorld;
    this.clampToWorld();
  }

  private clampToWorld(): void {
    this.x = Math.min(WORLD.width, Math.max(0, this.x));
    this.y = Math.min(WORLD.height, Math.max(0, this.y));
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return {
      x: (sx - this.screenW / 2) / this.zoom + this.x,
      y: (sy - this.screenH / 2) / this.zoom + this.y,
    };
  }

  /** Apply this camera to the world container (called once per rendered frame). */
  apply(container: { position: { set(x: number, y: number): void }; scale: { set(s: number): void } }): void {
    container.scale.set(this.zoom);
    container.position.set(
      this.screenW / 2 - this.x * this.zoom,
      this.screenH / 2 - this.y * this.zoom,
    );
  }
}
