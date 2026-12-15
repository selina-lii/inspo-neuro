// A stats grid's cards: one curve shows its value as large text, several draw a line.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch } from "./harness.mjs";

let app, grid;
before(async () => {
  app = await launch();
  await app.call("gridActions.ts", "addGrid");
  grid = await app.state((s) => s.grids.at(-1).id);
  await app.call("gridActions.ts", "addNode");
  const node = await app.state((s) => s.pairNodes.at(-1).id);
  await app.call("gridActions.ts", "patchNode", node, { sessions: ["day1"], summon: false });
  await app.call("wireActions.ts", "connect", `node:${node}`, `grid:${grid}`);
  await app.call("gridActions.ts", "patchGrid", grid, { view: "stats" });
  await app.call("gridActions.ts", "patchNode", node, { draw: ["all"] });
  await app.call("actions.ts", "openPanel", "ccg");
  await app.call("wireActions.ts", "connect", "panel:ccg", `grid:${grid}`);
});
after(() => app.close());

const series = () => app.page.evaluate(async (g) => (await import("/src/ui/galaxy/grid/gridCards.ts")).drawn.get(g)?.look.series ?? null, grid);
const values = async () => {
  for (let t = 0; t < 60; t++) {
    const s = await series();
    if (s && Object.keys(s).length) return Object.values(s)[0];
    await app.settle(300);
  }
  assert.fail("series never landed");
};

test("sorted by strength, a stats view's cards run from the largest value they show", async () => {
  await values();
  await app.call("gridActions.ts", "patchGrid", grid, { sort: "strength" });
  await app.settle(1500);
  const shown = await app.page.evaluate(async (g) => {
    const d = (await import("/src/ui/galaxy/grid/gridCards.ts")).drawn.get(g);
    const vals = Object.values(d.look.series)[0];
    return d.items.map((x) => vals[x.key] ?? null);
  }, grid);
  const known = shown.filter((v) => v !== null);
  assert.ok(known.length > 1, "values drawn");
  assert.deepEqual(known, [...known].sort((a, b) => b - a));
  assert.deepEqual(shown.slice(known.length), shown.slice(known.length).map(() => null), "pairs without a value last");
  assert.deepEqual(app.errors, []);
});
