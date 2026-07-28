// Bottom-of-screen control bar: buttons to produce ants (spend food) and grow the
// colony (spend material). Pure DOM overlay; the game feeds it a state snapshot each
// frame and it refreshes labels + disabled/locked states. Clicks fire callbacks.

import { AntType, type AntTypeId } from "../core/config";

export interface ControlsState {
  food: number;
  material: number;
  pop: number;
  popCap: number;
  level: number;
  maxLevel: number;
  soldierUnlocked: boolean;
  cost: Record<AntTypeId, number>;
  growCost: number | null;
}

export interface ControlsCallbacks {
  onProduce(type: AntTypeId): void;
  onGrow(): void;
}

export class Controls {
  private readonly root: HTMLDivElement;
  private readonly btnWorker: HTMLButtonElement;
  private readonly btnScout: HTMLButtonElement;
  private readonly btnSoldier: HTMLButtonElement;
  private readonly btnGrow: HTMLButtonElement;

  constructor(cb: ControlsCallbacks) {
    this.root = document.createElement("div");
    this.root.id = "controls";

    this.btnWorker = this.makeButton(() => cb.onProduce(AntType.Worker));
    this.btnScout = this.makeButton(() => cb.onProduce(AntType.Scout));
    this.btnSoldier = this.makeButton(() => cb.onProduce(AntType.Soldier));
    this.btnGrow = this.makeButton(() => cb.onGrow());

    this.root.append(this.btnWorker, this.btnScout, this.btnSoldier, this.btnGrow);
    document.body.appendChild(this.root);
  }

  private makeButton(onClick: () => void): HTMLButtonElement {
    const b = document.createElement("button");
    b.className = "ctrl-btn";
    b.addEventListener("click", onClick);
    return b;
  }

  update(s: ControlsState): void {
    const capped = s.pop >= s.popCap;

    this.setButton(this.btnWorker, `Worker\n🍬${s.cost[AntType.Worker]}`,
      s.food < s.cost[AntType.Worker] || capped);
    this.setButton(this.btnScout, `Scout\n🍬${s.cost[AntType.Scout]}`,
      s.food < s.cost[AntType.Scout] || capped);

    if (s.soldierUnlocked) {
      this.setButton(this.btnSoldier, `Soldier\n🍬${s.cost[AntType.Soldier]}`,
        s.food < s.cost[AntType.Soldier] || capped);
    } else {
      this.setButton(this.btnSoldier, `Soldier\n🔒 L2`, true);
    }

    if (s.growCost === null) {
      this.setButton(this.btnGrow, `Colony Lv.${s.level}\nMAX`, true);
    } else {
      this.setButton(this.btnGrow, `Grow → Lv.${s.level + 1}\n🪵${s.growCost}`,
        s.material < s.growCost);
    }
  }

  // Cache last-applied label/disabled per button so we only touch the DOM (and trigger
  // layout) when something actually changed — not 60 times a second.
  private readonly applied = new WeakMap<HTMLButtonElement, string>();

  private setButton(b: HTMLButtonElement, label: string, disabled: boolean): void {
    const key = `${disabled ? 1 : 0}|${label}`;
    if (this.applied.get(b) === key) return;
    this.applied.set(b, key);
    b.textContent = label;
    b.disabled = disabled;
  }
}
