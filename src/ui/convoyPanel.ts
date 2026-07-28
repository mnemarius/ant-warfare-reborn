// Convoy panel: top-right list of active supply routes. One row per convoy showing the
// source type, live "assigned/desired" headcount, and controls to add/remove an ant or
// disband the route. Rebuilt only when the set of rows changes (cheap; rows are few).

import { ResourceType } from "../core/config";

export interface ConvoyRow {
  sourceId: number;
  resType: number;
  assigned: number;
  desired: number;
}

export interface ConvoyCallbacks {
  onAdd(sourceId: number): void;
  onRemove(sourceId: number): void;
  onCancel(sourceId: number): void;
}

export class ConvoyPanel {
  private readonly root: HTMLDivElement;
  private signature = "";

  constructor(private readonly cb: ConvoyCallbacks) {
    this.root = document.createElement("div");
    this.root.id = "convoys";
    document.body.appendChild(this.root);
  }

  update(rows: ConvoyRow[]): void {
    const sig = rows.map((r) => `${r.sourceId}:${r.assigned}/${r.desired}`).join(",");
    if (sig === this.signature) return;
    this.signature = sig;

    this.root.replaceChildren();
    if (rows.length === 0) return;

    const title = document.createElement("div");
    title.className = "convoy-title";
    title.textContent = "Convoys";
    this.root.appendChild(title);

    for (const r of rows) {
      const row = document.createElement("div");
      row.className = "convoy-row";

      const label = document.createElement("span");
      label.className = "convoy-label";
      const icon = r.resType === ResourceType.Food ? "🍬" : "🪵";
      label.textContent = `${icon} ${r.assigned}/${r.desired}`;
      row.appendChild(label);

      row.appendChild(this.miniButton("−", () => this.cb.onRemove(r.sourceId)));
      row.appendChild(this.miniButton("+", () => this.cb.onAdd(r.sourceId)));
      row.appendChild(this.miniButton("✕", () => this.cb.onCancel(r.sourceId)));

      this.root.appendChild(row);
    }
  }

  private miniButton(text: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement("button");
    b.className = "convoy-btn";
    b.textContent = text;
    b.addEventListener("click", onClick);
    return b;
  }
}
