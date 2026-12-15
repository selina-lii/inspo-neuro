// The CCG's baseline picker: every core method draws its own baseline.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch } from "./harness.mjs";
import { DATA } from "./fixture.mjs";

let app;
before(async () => {
  app = await launch();
  await app.call("actions.ts", "openPanel", "ccg");
  await app.settle(800);
});
after(() => app.close());

const baselineD = () => app.page.evaluate(() => document.querySelector(".panel3d .ccg .baseline")?.getAttribute("d") ?? null);

/** Pick *method* from the details panel's baseline select, as a click on its list does. */
async function pick(method) {
  const select = app.page.locator(".panel3d select", { has: app.page.locator("option[value=conv]") }).first();
  await select.dispatchEvent("mousedown");
  const list = app.page.locator(".panel-select");
  await list.waitFor({ timeout: 5000 });
  await list.locator("button", { hasText: new RegExp(`\\b${method}$`) }).click();
  await app.page.waitForFunction((m) => window.neuromapStore.get().ccg.method === m, method);
  await app.settle(800);
}

test("each baseline method draws its own baseline on the focused pair", async () => {
  const l = DATA.day1.links[0];
  await app.call("actions.ts", "focusPair", "day1", l.ref, l.tgt);
  await app.settle(1500);
  const seen = new Set();
  for (const m of ["conv", "tailed", "global", "jitter"]) {
    await pick(m);
    const d = await baselineD();
    assert.ok(d && !d.includes("NaN"), `${m}: a baseline drawn, no NaN in its path`);
    seen.add(d);
  }
  assert.equal(seen.size, 4, "every method's baseline differs");
  if (process.env.SHOT) await app.page.screenshot({ path: process.env.SHOT });
  assert.deepEqual(app.errors, []);
});

test("CCG Config's lag window keeps only the lags inside it; clearing both ends shows them all", async () => {
  const l = DATA.day1.links[0];
  await app.call("actions.ts", "focusPair", "day1", l.ref, l.tgt);
  await app.settle(1500);
  const lag = (i) => app.page.locator('input[title^="lag window"]').nth(i);
  assert.equal(await app.page.locator('.board-tools input[title^="lag window"]').count(), 0, "a grid's bar has no lag window");
  await lag(0).fill("-2");
  await lag(1).fill("2");
  assert.deepEqual(await app.state((s) => s.ccg.xlim), [-2, 2]);
  const lags = await app.page.evaluate(async () => {
    const { windowed } = await import("/src/core/grid.ts");
    const t = { lags: [-10, -5, 0, 5, 10], ccg: [1, 2, 3, 4, 5], baseline: [0, 0, 0, 0, 0], overlays: { fit: [0, 1, 2, 1, 0] } };
    const w = windowed(t, [-5, null]);
    return [w.ccg, w.overlays.fit];
  });
  assert.deepEqual(lags, [[2, 3, 4, 5], [1, 2, 1, 0]]);
  await app.settle(800);
  if (process.env.SHOTS) await app.page.locator(".panel3d svg.ccg").first().screenshot({ path: `${process.env.SHOTS}/lag.png` });
  const ticks = await app.page.evaluate(() => [...document.querySelectorAll(".panel3d svg.ccg text.tick")].map((t) => t.textContent));
  assert.ok(ticks.includes("-2") && ticks.includes("2") && !ticks.includes("-4"), `the plot's lag axis runs -2…2: ${ticks}`);
  await lag(0).fill("");
  await lag(1).fill("");
  assert.equal(await app.state((s) => s.ccg.xlim), undefined);
});

test("CCG Config's label peak: a click on the plot sets the centre, the next the edge; the template draws and clear drops it", async () => {
  const l = DATA.day1.links[1];
  await app.call("actions.ts", "focusPair", "day1", l.ref, l.tgt);
  await app.settle(1500);
  await app.page.getByRole("button", { name: "label peak" }).click();
  assert.equal(await app.state((s) => s.ccg.labelPeak), true);
  const plot = app.page.locator(".panel3d svg.ccg").first();
  const box = await plot.boundingBox();
  const at = async (fx) => plot.click({ position: { x: box.width * fx, y: box.height / 2 } });
  await at(0.55);
  const draft = await app.state((s) => s.labelDraft);
  assert.equal(draft?.key, `day1|${l.ref}|${l.tgt}`, "the first click holds the centre");
  await at(0.6);
  assert.equal(await app.state((s) => s.labelDraft), null, "the second click sets the edge");
  const stored = app.api.labels[`day1|${l.ref}|${l.tgt}`];
  assert.ok(stored && stored.edge > stored.center, `label stored: ${JSON.stringify(stored)}`);
  await app.settle(800);
  assert.equal(await plot.locator(".handlabel").count(), 1, "the plot draws the label and its template");
  assert.ok(await app.page.getByText(/template FWHM/).first().isVisible(), "the config names the template");
  if (process.env.SHOTS) await plot.screenshot({ path: `${process.env.SHOTS}/label.png` });
  await app.page.getByRole("button", { name: "clear", exact: true }).click();
  await app.settle(800);
  assert.equal(app.api.labels[`day1|${l.ref}|${l.tgt}`], undefined);
  assert.equal(await plot.locator(".handlabel").count(), 0);
  await app.page.getByRole("button", { name: "label peak" }).click();
  assert.deepEqual(app.errors, []);
});

test("label peak on a grid card open in the CCG panel: the label draws at lowres too, and the config names it", async () => {
  await app.call("gridActions.ts", "addGrid");
  const grid = await app.state((s) => s.grids.at(-1).id);
  await app.call("wireActions.ts", "connect", "net:main", `grid:${grid}`);
  await app.call("wireActions.ts", "connect", "panel:ccg", `grid:${grid}`);
  const l = DATA.day1.links[1];
  const key = `day1|${l.ref}|${l.tgt}`;
  await app.call("actions.ts", "patchPanel", "ccg", { pair: key });
  await app.call("actions.ts", "setPanelCcg", "ccg", { res: "lowres", labelPeak: true });
  await app.settle(1500);
  const plot = app.page.locator(".panel3d svg.ccg").first();
  const box = await plot.boundingBox();
  // the grid sits over the panel in the scene: the click goes to the plot itself
  const at = (fx) => plot.dispatchEvent("click", { clientX: box.x + box.width * fx, clientY: box.y + box.height / 2 });
  await at(0.55);
  assert.equal((await app.state((s) => s.labelDraft))?.key, key);
  await at(0.6);
  await app.settle(1000);
  assert.ok(app.api.labels[key], "label stored");
  assert.equal(await plot.locator(".handlabel").count(), 1, "the card's plot draws the label");
  assert.ok(await app.page.getByRole("button", { name: "clear", exact: true }).isVisible(), "the config lists the card's label");
  await app.page.getByRole("button", { name: "clear", exact: true }).click();
  await app.settle(800);
  assert.equal(await plot.locator(".handlabel").count(), 0);
  await app.call("actions.ts", "setPanelCcg", "ccg", { res: "highres", labelPeak: false });
  assert.deepEqual(app.errors, []);
});
