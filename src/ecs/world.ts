// Lightweight ECS using Structure-of-Arrays storage. Entities are integer ids;
// component data lives in parallel typed arrays indexed by id. A free-list recycles
// ids so arrays stay compact. Systems iterate `alive` and read/write the arrays.
//
// This is deliberately not a generic ECS library: for a few hundred ants, explicit
// typed arrays are cache-friendly, allocation-free per tick, and trivial to extend
// (add an array here, touch it in the systems that care).

import { AntType, Faction, Kind } from "../core/config";

export class World {
  readonly capacity: number;
  private freeList: number[] = [];
  private nextId = 0;

  /** 1 if the entity slot is live, 0 otherwise. */
  readonly alive: Uint8Array;

  // --- Transform ---
  readonly px: Float32Array;
  readonly py: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly radius: Float32Array;

  // --- Identity ---
  /** Entity kind: Kind.Ant | Kind.Resource | Kind.Nest. */
  readonly kind: Uint8Array;
  readonly faction: Uint8Array;
  readonly antType: Uint8Array;

  // --- Resource node (kind === Resource) ---
  readonly resType: Uint8Array; // ResourceType.Food | Material
  readonly resAmount: Float32Array; // remaining units (0..RESOURCE.capacity)
  /** Desired ant headcount for the convoy hauling from this node (0 = no convoy). */
  readonly convoyDesired: Float32Array;

  // --- Convoy membership (kind === Ant) ---
  /** Resource id of the convoy this ant belongs to, or -1. */
  readonly convoySource: Int32Array;

  // --- Gathering (kind === Ant) ---
  readonly carryCap: Float32Array; // max units this ant can haul
  readonly carrying: Float32Array; // units currently held
  readonly carryType: Uint8Array; // which ResourceType is held
  /** Resource entity id this ant is assigned to, or -1. */
  readonly gatherTarget: Int32Array;
  /** 0 = none, 1 = heading to resource, 2 = returning to nest. */
  readonly gatherPhase: Uint8Array;

  // --- Movement order (command-with-priority) ---
  /** 1 if the entity has an active move target (low-level; any system may set it). */
  readonly hasMoveTarget: Uint8Array;
  readonly moveTx: Float32Array;
  readonly moveTy: Float32Array;
  readonly maxSpeed: Float32Array;
  /** 1 if the current move is an explicit player order (suppresses autonomy en route). */
  readonly moveOrdered: Uint8Array;

  // --- Combat (kind === Ant, and nests as targets) ---
  readonly hp: Float32Array;
  readonly maxHp: Float32Array;
  readonly attackDamage: Float32Array;
  readonly attackCooldownDur: Float32Array;
  readonly attackTimer: Float32Array; // counts down to 0, then a bite is ready
  /** Current combat target entity id, or -1. */
  readonly target: Int32Array;

  // --- Enemy fallback movement (kind === Ant, faction Enemy) ---
  readonly hasRally: Uint8Array;
  readonly rallyX: Float32Array;
  readonly rallyY: Float32Array;

  // --- Selection (used from stage 2 onward; harmless now) ---
  readonly selected: Uint8Array;

  constructor(capacity = 2048) {
    this.capacity = capacity;
    this.alive = new Uint8Array(capacity);
    this.px = new Float32Array(capacity);
    this.py = new Float32Array(capacity);
    this.vx = new Float32Array(capacity);
    this.vy = new Float32Array(capacity);
    this.radius = new Float32Array(capacity);
    this.kind = new Uint8Array(capacity);
    this.faction = new Uint8Array(capacity);
    this.antType = new Uint8Array(capacity);
    this.resType = new Uint8Array(capacity);
    this.resAmount = new Float32Array(capacity);
    this.convoyDesired = new Float32Array(capacity);
    this.convoySource = new Int32Array(capacity);
    this.carryCap = new Float32Array(capacity);
    this.carrying = new Float32Array(capacity);
    this.carryType = new Uint8Array(capacity);
    this.gatherTarget = new Int32Array(capacity);
    this.gatherPhase = new Uint8Array(capacity);
    this.hasMoveTarget = new Uint8Array(capacity);
    this.moveTx = new Float32Array(capacity);
    this.moveTy = new Float32Array(capacity);
    this.maxSpeed = new Float32Array(capacity);
    this.moveOrdered = new Uint8Array(capacity);
    this.hp = new Float32Array(capacity);
    this.maxHp = new Float32Array(capacity);
    this.attackDamage = new Float32Array(capacity);
    this.attackCooldownDur = new Float32Array(capacity);
    this.attackTimer = new Float32Array(capacity);
    this.target = new Int32Array(capacity);
    this.hasRally = new Uint8Array(capacity);
    this.rallyX = new Float32Array(capacity);
    this.rallyY = new Float32Array(capacity);
    this.selected = new Uint8Array(capacity);
  }

  create(): number {
    const id = this.freeList.pop() ?? this.nextId++;
    if (id >= this.capacity) {
      throw new Error(`World capacity ${this.capacity} exceeded`);
    }
    this.alive[id] = 1;
    return id;
  }

  destroy(id: number): void {
    if (!this.alive[id]) return;
    this.alive[id] = 0;
    // Reset the fields that would otherwise leak into a recycled id.
    this.vx[id] = 0;
    this.vy[id] = 0;
    this.hasMoveTarget[id] = 0;
    this.moveOrdered[id] = 0;
    this.selected[id] = 0;
    this.carrying[id] = 0;
    this.gatherTarget[id] = -1;
    this.gatherPhase[id] = 0;
    this.convoySource[id] = -1;
    this.convoyDesired[id] = 0;
    this.target[id] = -1;
    this.hasRally[id] = 0;
    this.freeList.push(id);
  }

  /** Highest id ever allocated + 1. Iterate `[0, count)` and test `alive`. */
  get count(): number {
    return this.nextId;
  }

  /** Convenience factory for an ant entity. */
  spawnAnt(
    x: number,
    y: number,
    type: number = AntType.Worker,
    faction: number = Faction.Player,
  ): number {
    const id = this.create();
    this.px[id] = x;
    this.py[id] = y;
    this.vx[id] = 0;
    this.vy[id] = 0;
    this.kind[id] = Kind.Ant;
    this.antType[id] = type;
    this.faction[id] = faction;
    this.hasMoveTarget[id] = 0;
    this.moveOrdered[id] = 0;
    this.carrying[id] = 0;
    this.gatherTarget[id] = -1;
    this.gatherPhase[id] = 0;
    this.convoySource[id] = -1;
    this.target[id] = -1;
    this.attackTimer[id] = 0;
    this.hasRally[id] = 0;
    return id;
  }

  /** A harvestable resource node (sugar cube or log). */
  spawnResource(x: number, y: number, resType: number, amount: number, radius: number): number {
    const id = this.create();
    this.px[id] = x;
    this.py[id] = y;
    this.kind[id] = Kind.Resource;
    this.faction[id] = Faction.Neutral;
    this.resType[id] = resType;
    this.resAmount[id] = amount;
    this.convoyDesired[id] = 0;
    this.radius[id] = radius;
    return id;
  }

  /** A colony nest structure (deposit point / destructible objective). */
  spawnNest(x: number, y: number, faction: number, radius: number, hp: number): number {
    const id = this.create();
    this.px[id] = x;
    this.py[id] = y;
    this.kind[id] = Kind.Nest;
    this.faction[id] = faction;
    this.radius[id] = radius;
    this.hp[id] = hp;
    this.maxHp[id] = hp;
    this.target[id] = -1;
    return id;
  }
}
