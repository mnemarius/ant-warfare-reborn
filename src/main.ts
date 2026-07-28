// Entry point: boot the Pixi renderer, size it to the window, and start the game.

import { Application } from "pixi.js";
import { Game } from "./game/game";

async function main(): Promise<void> {
  const app = new Application();
  await app.init({
    background: "#1a1410",
    resizeTo: window,
    antialias: true,
    autoDensity: true,
    // Cap at 2: beyond that the backing buffer grows quadratically for no visible gain
    // on a top-down 2D game, which can tank framerate on high-DPI/scaled displays.
    resolution: Math.min(window.devicePixelRatio || 1, 2),
  });

  const mount = document.getElementById("app")!;
  mount.appendChild(app.canvas);

  const game = new Game(app);
  game.start();
}

main().catch((err) => {
  console.error(err);
  document.body.innerHTML = `<pre style="color:#f88;padding:16px">${String(err)}</pre>`;
});
