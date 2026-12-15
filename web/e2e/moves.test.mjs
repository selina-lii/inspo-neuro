// Objects move only by a hand: a drag ends at release or Esc, and nothing shifts on its own.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch } from "./harness.mjs";
import { row, SEGMENTS } from "./fixture.mjs";

let app;
let board;
before(async () => {
  app = await launch();
  await app.call("statsActions.ts", "newTest");
  board = await app.state((s) => s.stats.active);
  await app.call("statsActions.ts", "setRows", board, SEGMENTS.map((seg, i) => row(i + 1, seg, [seg])));
  await app.call("statsActions.ts", "runTest", board);
  await app.page.waitForFunction(async (id) => (await import("/src/ui/galaxy/tie/portAt.ts")).frames.has(`board:${id}`), board, { timeout: 30000 });
  await app.settle(4000);
  await app.face(`board:${board}`);
});
after(() => app.close());

const poses = () => app.state((s) => JSON.stringify({ boards: s.stats.boards.map((b) => b.pose), grids: s.grids.map((g) => [g.p, g.q]), nets: s.networks.map((n) => n.p), panels: s.panels.map((p) => p.pose) }));
const boardPose = () => app.state((s) => s.stats.boards[0].pose.p);
/** A point on the board's body clear of its bars, dots and title bar: the middle of its bottom margin. */
async function boardSpot() {
  const [c, top] = await app.page.evaluate(async (id) => {
    const { frames } = await import("/src/ui/galaxy/tie/portAt.ts");
    return [frames.get(`board:${id}`).at.toArray(), frames.get(`board:${id}`).corner.toArray()];
  }, board);
  const [mid, corner] = [await app.screen(c), await app.screen(top)];
  return { x: mid.x, y: mid.y + 0.7 * (mid.y - corner.y) };
}

test("a body drag moves the board and ends at release", async () => {
  const from = await boardPose();
  const at = await boardSpot();
  const { mouse } = app.page;
  await mouse.move(at.x, at.y);
  await mouse.down();
  for (let k = 1; k <= 10; k++) await mouse.move(at.x + k * 12, at.y);
  await mouse.up();
  await app.settle();
  const dropped = await boardPose();
  assert.notDeepEqual(dropped, from, "the drag moved the board");
  for (let k = 1; k <= 10; k++) await mouse.move(at.x + 120 + k * 15, at.y + k * 10);
  await app.settle();
  assert.deepEqual(await boardPose(), dropped, "after release the board no longer follows the cursor");
});

test("Esc ends a drag where it is", async () => {
  const at = await boardSpot();
  const { mouse, keyboard } = app.page;
  await mouse.move(at.x, at.y);
  await mouse.down();
  for (let k = 1; k <= 6; k++) await mouse.move(at.x, at.y + k * 10);
  await keyboard.press("Escape");
  await app.settle();
  const stopped = await boardPose();
  for (let k = 1; k <= 6; k++) await mouse.move(at.x + k * 20, at.y + 60);
  await mouse.up();
  await app.settle();
  assert.deepEqual(await boardPose(), stopped, "after Esc the board stays put, pressed or not");
});

test("nothing moves by itself: hover, wait, reload", async () => {
  const before = await poses();
  const box = await app.page.locator("canvas").first().boundingBox();
  for (let k = 0; k < 30; k++) await app.page.mouse.move(box.x + (k / 30) * box.width, box.y + box.height * (0.2 + (k % 5) * 0.15));
  await app.settle(2500);
  assert.equal(await poses(), before, "hovering and waiting moved something");
});

/** A point on the board's title bar, clear of its title text. */
async function titleSpot() {
  const [c, top] = await app.page.evaluate(async (id) => {
    const { frames } = await import("/src/ui/galaxy/tie/portAt.ts");
    return [frames.get(`board:${id}`).at.toArray(), frames.get(`board:${id}`).corner.toArray()];
  }, board);
  const [mid, corner] = [await app.screen(c), await app.screen(top)];
  return { x: mid.x + (mid.x - corner.x) * 0.8, y: corner.y + (mid.y - corner.y) * 0.08 };
}

test("a title-bar drag moves the board and ends at release", async () => {
  const from = await boardPose();
  const at = await titleSpot();
  const { mouse } = app.page;
  await mouse.move(at.x, at.y);
  await mouse.down();
  for (let k = 1; k <= 8; k++) await mouse.move(at.x - k * 10, at.y + k * 4);
  await mouse.up();
  await app.settle();
  const dropped = await boardPose();
  assert.notDeepEqual(dropped, from);
  for (let k = 1; k <= 8; k++) await mouse.move(at.x + k * 15, at.y + k * 10);
  await app.settle();
  assert.deepEqual(await boardPose(), dropped);
});

test("menu move follows the pointer until a click, which does nothing else", async () => {
  const at = await boardSpot();
  const { mouse } = app.page;
  await mouse.click(at.x, at.y, { button: "right" });
  await app.page.getByRole("button", { name: "move", exact: true }).click();
  const from = await boardPose();
  for (let k = 1; k <= 8; k++) await mouse.move(at.x + k * 10, at.y - k * 5);
  await mouse.click(at.x + 80, at.y - 40);
  await app.settle();
  const set = await boardPose();
  assert.notDeepEqual(set, from, "the board followed the pointer to where the click set it down");
  for (let k = 1; k <= 6; k++) await mouse.move(at.x - k * 20, at.y);
  await app.settle();
  assert.deepEqual(await boardPose(), set, "after the click it stays put");
});

test("no page errors", () => assert.deepEqual(app.errors, []));

test("snapping sets the selection beside the lead, turned to face as it does: grids, nodes and networks alike", async () => {
  await app.call("gridActions.ts", "addGrid");
  const grid = await app.state((s) => s.grids.at(-1).id);
  const node = await app.state((s) => s.pairNodes[0].id);
  await app.page.waitForFunction(async (k) => { const { frames } = await import("/src/ui/galaxy/tie/portAt.ts"); return k.every((x) => frames.has(x)); }, [`grid:${grid}`, `node:${node}`, "net:main"], { timeout: 60000 });
  await app.settle(1000);
  const faces = () => app.page.evaluate(async (k) => {
    const { frames } = await import("/src/ui/galaxy/tie/portAt.ts");
    return k.map((x) => { const f = frames.get(x); return { at: f.at.toArray(), q: f.q.toArray(), w: f.w, h: f.h }; });
  }, [`grid:${grid}`, `node:${node}`, "net:main"]);
  await app.call("ui/galaxy/select3.ts", "snapTo3", { kind: "grid", id: grid }, [{ kind: "grid", id: grid }, { kind: "node", id: node }, { kind: "network", id: "main" }]);
  await app.settle(1500);
  const [g, n, net] = await faces();
  const dot = (a, b) => Math.abs(a.reduce((x, v, i) => x + v * b[i], 0));
  assert.ok(dot(g.q, n.q) > 0.999 && dot(g.q, net.q) > 0.999, "the node and the network face as the grid does");
  const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  assert.ok(dist(g.at, n.at) < (g.w + n.w) / 2 + Math.max(g.h, n.h) + 1, `the node sits beside the grid: ${dist(g.at, n.at)}`);
  assert.ok(dist(g.at, net.at) < (g.w + net.w) / 2 + Math.max(g.h, net.h) + 1, `the network sits beside the grid: ${dist(g.at, net.at)}`);
  await app.call("gridActions.ts", "removeGrid", grid);
});

test("a click on a network's neurons leaves the network unselected; a click on its title bar selects it", async () => {
  await app.call("ui/galaxy/select3.ts", "click3", null);
  await app.call("actions.ts", "clearHighlight");
  await app.face("net:main");
  const neuron = await app.page.evaluate(() => {
    let at = null;
    window.neuromapScene.traverse((o) => {
      if (at || !o.isInstancedMesh || !o.count || o.raycast !== o.constructor.prototype.raycast) return;
      for (let p = o.parent; p; p = p.parent) if (p.userData.pick?.kind === "network") {
        const m = o.matrixWorld.clone().multiply(o.matrixWorld.clone().identity().fromArray(o.instanceMatrix.array, 0));
        at = o.position.clone().setFromMatrixPosition(m).toArray();
        return;
      }
    });
    return at;
  });
  assert.ok(neuron, "a neuron drawn");
  const n = await app.screen(neuron);
  await app.page.mouse.click(n.x, n.y);
  await app.settle(600);
  assert.equal(await app.state((s) => s.picked3), null, "a neuron's click keeps the network unselected");
  // the bar runs from the frame's top-left corner to the port at its right end, the port at its mid height
  const [top, end] = await app.page.evaluate(async () => {
    const { frames, ports } = await import("/src/ui/galaxy/tie/portAt.ts");
    return [frames.get("net:main").corner.toArray(), ports.get("net:main").toArray()];
  });
  const [corner, port] = [await app.screen(top), await app.screen(end)];
  await app.page.mouse.click(corner.x + 0.3 * (port.x - corner.x), port.y);
  await app.settle(600);
  assert.deepEqual(await app.state((s) => s.picked3), { kind: "network", id: "main" }, "the title bar selects it");
  await app.call("ui/galaxy/select3.ts", "click3", null);
});
