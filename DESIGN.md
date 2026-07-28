# ant-warfare-reborn — v1 Design

A top-down, browser-based, single-player RTS where you command a colony of ants,
build an economy, and conquer the ant world by destroying every enemy nest.

Reborn from a game-jam prototype. This document is the agreed v1 spec.

---

## Platform & tech

- **Single-player, fully client-side** in the browser. AI enemies. No backend, no
  accounts. (Architecture keeps a future backend possible but does not build for it.)
- **TypeScript + PixiJS** (batched 2D renderer), **Vite** dev/build.
- Performance target ceiling: **~300–500 ants** on screen.
- **Lightweight ECS**: entities are IDs; data lives in typed component arrays;
  systems iterate each tick. Not a heavy library.
- **Spatial hash grid** for neighbor queries (autonomy, combat, gathering).
- **Fixed 30 Hz simulation** decoupled from render framerate (deterministic,
  refresh-rate independent).

## World

- **Fixed-size map.** Camera pans and zooms within it. Finite = conquerable.
- **No pathfinding.** Movement is steering + separation (flocking). Obstacles are
  sparse local blockers ants steer around; no A*, no flow-fields.

## Control model

- **Box-select:** hold left mouse button, drag a square; all ants inside are
  selected. The next command applies to the whole selection.
- **Command-with-priority:**
  - Move-order (click empty ground) → travel to the point, **ignore the world** en route.
  - Task-order (click a thing: sugar / log / enemy) → go and perform that task.
  - **Idle ants hold position** and only **auto-defend** (attack nearest enemy in range).

## Ants (3 types)

Each type = HP / damage / attack-cooldown / move-speed / carry-capacity / food-cost.

| Type    | Role               | HP   | Dmg  | Speed  | Carry | Food cost | Notes                    |
|---------|--------------------|------|------|--------|-------|-----------|--------------------------|
| Worker  | economic engine    | low  | v.low| medium | 5     | cheap     | best hauler, weak fighter|
| Scout   | fast skirmisher    | low  | med  | fast   | 1     | medium    |                          |
| Soldier | tank / brawler     | high | high | slow   | 2     | expensive | unlocks at colony L2     |

(Exact numbers are tuned during the balance pass.)

## Combat

- **Melee only.** Must be adjacent to attack.
- **Cooldown-based bites:** effective DPS = damage ÷ cooldown.
- **Nearest-target with lock:** hold target until it dies or leaves range, then re-pick.
- **Instant death** at 0 HP (optional brief corpse sprite for flavor).

## Economy & progression

- **Gather:** a sugar cube holds **100 food**, a log holds **100 resource**. Ants haul
  their carry-capacity per trip.
- **Convoys = persistent auto-managed supply routes.** Pick source ↔ colony, assign
  N ants; the game runs the haul loop (go → load → return → deposit → repeat) until
  cancelled.
- **Food → produce ants** (Worker cheap, Scout medium, Soldier expensive), each
  consuming a population slot.
- **Resources → buy discrete colony levels.** Each level raises the **population cap**,
  enlarges the **nest sprite** (the "physical growth"), and **unlocks ant types**.
- **No separate upgrade/tech tree in v1.** The two sinks are ants (food) and colony
  level (resources).

## Enemies & win/lose

- **Scripted threat colonies** (not simulated rivals): each nest holds a patrol and
  periodically emits a **raid party** (size/frequency scales with time or your colony
  level). Nests are **destructible**. No enemy economy. (Raid/spawn logic isolated so
  a real economic AI could replace it later.)
- **Lose:** raiders reaching your nest **damage it and skim stored food**; when
  **nest HP → 0**, game over. **No queen unit** — the nest itself is your heart/HP.
- **Win:** **destroy every enemy nest** on the map = you conquered the ant world.

## Scope (v1)

- **No save** in v1. Refresh = new match. (ECS state serializes easily if added later.)
- Defaults not otherwise specified: **placeholder / programmer art** (faction-colored
  sprites); minimal HUD (food & resource counts, population / cap, selection panel);
  scroll-to-zoom + edge/drag camera pan.

## Suggested build order (each stage playable)

1. **Render + camera + move-order ant** — ECS skeleton, spatial hash, 30 Hz loop,
   one ant obeys click-to-move; pannable/zoomable camera. ← *current stage*
2. Box-select + group commands.
3. Resources + gathering + storage HUD.
4. Ant production + population cap + colony levels.
5. Convoys.
6. Combat + enemy nests + raids.
7. Win/lose + balance pass.