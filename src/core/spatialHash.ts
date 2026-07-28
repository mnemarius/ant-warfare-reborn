// Uniform spatial hash grid for neighbor queries. Rebuilt each tick from live
// entity positions; systems query it instead of doing O(n^2) scans. Combat,
// gathering, separation and auto-defend all lean on this from later stages.

export class SpatialHash {
  private readonly invCell: number;
  private readonly cols: number;
  private readonly rows: number;
  // One array of entity ids per cell. Cleared, not reallocated, each rebuild.
  private readonly cells: number[][];

  constructor(worldWidth: number, worldHeight: number, cellSize: number) {
    this.invCell = 1 / cellSize;
    this.cols = Math.max(1, Math.ceil(worldWidth / cellSize));
    this.rows = Math.max(1, Math.ceil(worldHeight / cellSize));
    this.cells = Array.from({ length: this.cols * this.rows }, () => []);
  }

  clear(): void {
    for (const cell of this.cells) cell.length = 0;
  }

  private cellIndex(x: number, y: number): number {
    let cx = (x * this.invCell) | 0;
    let cy = (y * this.invCell) | 0;
    if (cx < 0) cx = 0;
    else if (cx >= this.cols) cx = this.cols - 1;
    if (cy < 0) cy = 0;
    else if (cy >= this.rows) cy = this.rows - 1;
    return cy * this.cols + cx;
  }

  insert(id: number, x: number, y: number): void {
    this.cells[this.cellIndex(x, y)].push(id);
  }

  /** Invoke `fn` for every entity id within `radius` of (x, y) (broad-phase: the
   *  callback still gets ids in nearby cells, so callers must do the exact check). */
  queryRadius(
    x: number,
    y: number,
    radius: number,
    fn: (id: number) => void,
  ): void {
    const minCx = Math.max(0, ((x - radius) * this.invCell) | 0);
    const maxCx = Math.min(this.cols - 1, ((x + radius) * this.invCell) | 0);
    const minCy = Math.max(0, ((y - radius) * this.invCell) | 0);
    const maxCy = Math.min(this.rows - 1, ((y + radius) * this.invCell) | 0);
    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const cell = this.cells[cy * this.cols + cx];
        for (let i = 0; i < cell.length; i++) fn(cell[i]);
      }
    }
  }
}
