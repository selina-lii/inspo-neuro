// Panels in 3D: a select opens a flat list at the page's size, and picking from it changes the setting.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch } from "./harness.mjs";
import { DATA } from "./fixture.mjs";

let app;
before(async () => {
  app = await launch();
  await app.call("statsActions.ts", "newTest");
  await app.call("actions.ts", "openPanel", "stats");
  await app.settle(1500);
});
after(() => app.close());
/** WebGL draw calls in one frame. */
const draws = () => app.page.evaluate(() => new Promise((done) => {
  const gl = document.querySelector("canvas").getContext("webgl2");
  const [de, da] = [gl.drawElements, gl.drawArrays];
  let n = 0;
  gl.drawElements = (...a) => (n++, de.apply(gl, a));
  gl.drawArrays = (...a) => (n++, da.apply(gl, a));
  requestAnimationFrame(() => (n = 0, requestAnimationFrame(() => ((gl.drawElements = de), (gl.drawArrays = da), done(n)))));
}));

test("a select in a 3D panel opens a flat list that sets the value", async () => {
  const select = app.page.locator(".panel3d select", { has: app.page.locator("option", { hasText: "Repeated-measures ANOVA" }) }).first();
  const before = await select.inputValue();
  await select.dispatchEvent("mousedown");
  const list = app.page.locator(".panel-select");
  await list.waitFor({ timeout: 5000 });
  const size = await list.locator("button").first().evaluate((b) => parseFloat(getComputedStyle(b).fontSize));
  assert.ok(size <= 14, `list text ${size}px`);
  await list.locator("button", { hasText: "Repeated-measures ANOVA" }).click();
  assert.notEqual(await select.inputValue(), before, "picking from the list changed the select");
  assert.equal(await app.state((s) => s.stats.tests[0].config.test.test_type), "Repeated-measures ANOVA", "and the test's setting");
  assert.equal(await list.count(), 0, "the list closes");
});

test("tagging picked cards tags them in every session and unlights them, as Esc would", async () => {
  const [a, b] = [DATA.day1.links[0], DATA.day2.links[1]];
  const picked = [`day1|${a.ref}|${a.tgt}`, `day2|${b.ref}|${b.tgt}`];
  await app.page.evaluate((k) => window.neuromapStore.set({ cells: new Set(k) }), picked);
  await app.call("actions.ts", "tagTargets", "tagged");
  await app.settle(500);
  assert.ok(a.groups.includes("tagged") && b.groups.includes("tagged"), "both sessions' pairs are tagged");
  assert.equal(await app.state((s) => s.cells.size), 0, "the picked cards are unlit");
});

test("a grid's tag picker makes a new tag on the spot", async () => {
  await app.call("gridActions.ts", "addGrid");
  await app.call("wireActions.ts", "connect", "net:main", `grid:${await app.state((s) => s.grids.at(-1).id)}`);
  await app.settle(800);
  const l = DATA.day1.links[2];
  await app.page.evaluate((k) => window.neuromapStore.set({ cells: new Set([k]) }), `day1|${l.ref}|${l.tgt}`);
  app.page.once("dialog", (d) => d.accept("fresh"));
  await app.page.locator('select[title^="tag every picked pair"]').last().selectOption({ label: "new tag…" });
  await app.settle(500);
  assert.ok(l.groups.includes("fresh"));
});

test("picked cards export a PNG each, named by session, pair and segment alone", async () => {
  const grid = await app.state((s) => s.grids.at(-1).id);
  await app.page.waitForFunction(async (id) => {
    const { drawn } = await import("/src/ui/galaxy/grid/gridCards.ts");
    return drawn.get(id)?.items.filter((x) => x.curves.length).length >= 2;
  }, grid, { timeout: 30000 });
  await app.page.evaluate(async (id) => {
    const { drawn, exportCards } = await import("/src/ui/galaxy/grid/gridCards.ts");
    const keys = drawn.get(id).items.slice(0, 2).map((x) => x.key);
    await exportCards(window.neuromapStore.get().grids.find((g) => g.id === id), keys);
  }, grid);
  const acgs = await app.page.evaluate(async (id) => (await import("/src/ui/galaxy/grid/gridCards.ts")).drawn.get(id).items.find((x) => x.curves.length).curves[0].trace.acgs, grid);
  assert.ok(acgs?.ref?.length && acgs.tgt?.length, "cards carry their pair's ACGs");
  const names = Object.keys(app.api.images);
  assert.equal(names.length, 2);
  for (const n of names) assert.match(n, /^day\d_\d+-\d+_\w+(\+\w+)*$/);
  assert.ok(Object.values(app.api.images).every((png) => png.startsWith("iVBOR")), "PNG data");
});

test("strength sorts inhibitory pairs by how negative, and mixed E/I by size", async () => {
  const order = await app.page.evaluate(async () => {
    const { sortItems } = await import("/src/core/grid.ts");
    const it = (key, ei, strength) => ({ key, ei, strength });
    const keys = (xs) => sortItems(xs, "strength", []).map((x) => x.key).join("");
    return [keys([it("a", "I", -0.1), it("b", "I", -0.9)]), keys([it("a", "E", 0.5), it("b", "I", -0.9), it("c", "E", 0.7)])];
  });
  assert.deepEqual(order, ["ba", "bca"]);
});

test("duplicating a workspace saves its copy and opens it", async () => {
  const grids = await app.state((s) => s.grids.length);
  await app.call("workspaceActions.ts", "duplicateWorkspace");
  assert.equal(await app.state((s) => s.workspace), "main copy");
  assert.equal(app.api.workspaces["main copy"].grids.length, grids);
  assert.equal(await app.state((s) => s.grids.length), grids);
});

test("switching or making a workspace drops what is still loading and switches at once", async () => {
  app.api.slow.ms = 20000;
  app.api.slow.only = "/traces/";
  await app.page.evaluate(async () => {
    const { loadTraces } = await import("/src/io/traces.ts");
    window.__stalled = loadTraces("day1", "never asked").then(() => "landed", (e) => e.name);
  });
  await app.settle(600);
  const t0 = Date.now();
  await app.call("workspaceActions.ts", "newWorkspace");
  assert.ok(Date.now() - t0 < 3000, "the switch waits for nothing");
  assert.match(await app.state((s) => s.workspace), /^untitled/);
  assert.equal(await app.page.evaluate(() => window.__stalled), "AbortError");
  assert.equal(await app.state((s) => s.error), null);
  // two switches in a row: the later one wins
  const other = await app.state((s) => s.workspace);
  await app.page.evaluate(async (o) => {
    const { openWorkspace } = await import("/src/workspaceActions.ts");
    await Promise.all([openWorkspace("main"), openWorkspace(o)]);
  }, other);
  assert.equal(await app.state((s) => s.workspace), other);
  app.api.slow.ms = 0;
  app.api.slow.only = "";
  await app.call("workspaceActions.ts", "openWorkspace", "main");
});

test("a pair node's rule stays open while edited, and its values pick as a list does", async () => {
  await app.call("gridActions.ts", "addNode");
  const node = await app.state((s) => s.pairNodes.at(-1).id);
  await app.call("stackActions.ts", "pick3", "node", node);
  await app.settle(800);
  // the bar lies on the node in 3D, wherever the camera is: press it as a click event would
  await app.page.locator(`[data-bar="node:${node}"] button`, { hasText: "all pairs" }).dispatchEvent("click");
  await app.page.locator(".rules-pop button", { hasText: "+ rule" }).click();
  const label = (v) => app.page.locator(".rules-pop .rule-values label", { hasText: v });
  // the row's text, not its checkbox
  const value = (v) => ({ click: (o) => label(v).click({ ...o, position: { x: 40, y: 6 } }), locator: (q) => label(v).locator(q) });
  // the draft's picks, as the popover shows them
  const picked = () => app.page.$$eval(".rules-pop .rule-values label", (ls) => ls.filter((l) => l.querySelector("input").checked).map((l) => l.textContent));
  const stored = () => app.page.evaluate((id) => window.neuromapStore.get().pairNodes.find((n) => n.id === id), node);
  const away = () => app.page.evaluate(() => document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
  const not = app.page.locator(".rules-pop .rule button", { hasText: /^not$/ });
  await not.click();
  assert.match(await not.getAttribute("class"), /on/, "not shows as on");
  assert.deepEqual((await stored()).rules, [], "nothing changes before the pointer leaves the node");
  await not.click();
  await value("a").click();
  await value("c").click({ modifiers: ["Shift"] });
  assert.deepEqual(await picked(), ["a", "b", "c"]);
  await value("b").click({ modifiers: ["ControlOrMeta"] });
  assert.deepEqual(await picked(), ["a", "c"]);
  await value("d").click();
  assert.deepEqual(await picked(), ["d"]);
  await value("b").locator("input").click();
  assert.deepEqual(await picked(), ["b", "d"], "a checkbox adds its value");
  await value("d").locator("input").click();
  assert.deepEqual(await picked(), ["b"], "and takes it out again");
  await away();
  assert.deepEqual((await stored()).rules[0].values, ["b"], "leaving the node applies the draft");
  await app.page.locator(`[data-bar="node:${node}"] button`, { hasText: "on in any segment" }).dispatchEvent("click");
  await app.page.locator(".picker-pop label", { hasText: /^on in all$/ }).click();
  await away();
  assert.deepEqual((await stored()).segments, ["all"], "a segment keeps the pairs on in it");
});

test("flipping one grid's page redraws its own cards alone; the View menu hides cables", async () => {
  const ids = [];
  for (const _ of [0, 1]) {
    await app.call("gridActions.ts", "addGrid");
    ids.push(await app.state((s) => s.grids.at(-1).id));
    await app.call("wireActions.ts", "connect", "net:main", `grid:${ids.at(-1)}`);
  }
  await app.settle(2500);
  await app.page.evaluate(() => {
    window.__canvases = 0;
    const make = document.createElement.bind(document);
    document.createElement = (tag, ...a) => (tag === "canvas" && new Error().stack.includes("ccgTexture") && window.__canvases++, make(tag, ...a));
  });
  await app.call("gridActions.ts", "patchGrid", ids[0], { page: 1 });
  await app.settle(1500);
  const drawn = await app.page.evaluate(() => window.__canvases);
  await app.call("wireActions.ts", "connect", `grid:${ids[0]}`, "panel:legend");
  await app.settle(800);
  const shown = await draws();
  await app.page.evaluate(() => window.neuromapStore.set({ cables: false }));
  await app.settle(300);
  const hidden = await draws();
  await app.page.evaluate(() => window.neuromapStore.set({ cables: true }));
  for (const id of ids) await app.call("gridActions.ts", "removeGrid", id);
  assert.equal(drawn, 12, "the flipped grid's page of 12 cards, and nothing in the other grid");
  assert.ok(hidden < shown, `hiding cables draws less: ${shown} → ${hidden}`);
});

test("a pair picked in another session hides this session's layer whole", async () => {
  const shown = await draws();
  const l = DATA.day1.links[0];
  await app.page.evaluate((pair) => window.neuromapStore.setStats({ pick: { ids: new Set(), pair, lineage: false } }), `day2|${l.ref}|${l.tgt}`);
  await app.settle(300);
  const away = await draws();
  await app.call("statsActions.ts", "clearPick");
  assert.ok(away < shown, `the network drops out: ${shown} → ${away}`);
});

test("cards sit still while peak fits land in the background", async () => {
  app.api.fitting.polls = 3;
  await app.page.evaluate(async () => {
    const { data } = window.neuromapStore.get();
    window.neuromapStore.set({ data: Object.fromEntries(Object.entries(data).filter(([k]) => k !== "day1")) });
    await (await import("/src/sessionActions.ts")).loadSession("day1");
  });
  await app.call("gridActions.ts", "addGrid");
  const g = await app.state((s) => s.grids.at(-1).id);
  await app.call("wireActions.ts", "connect", "net:main", `grid:${g}`);
  await app.settle(2500);
  await app.page.evaluate(() => {
    window.__canvases = 0;
    const make = document.createElement.bind(document);
    document.createElement = (tag, ...a) => (tag === "canvas" && new Error().stack.includes("ccgTexture") && window.__canvases++, make(tag, ...a));
  });
  await app.page.waitForFunction(() => window.neuromapStore.get().data.day1.links.filter((l) => l.fit).length >= 3, null, { timeout: 20000 });
  await app.settle(500);
  const drawn = await app.page.evaluate(() => window.__canvases);
  await app.call("gridActions.ts", "removeGrid", g);
  assert.equal(drawn, 0, "no card redraws");
});

test("a grid's cards and its enlarged card draw the peak fit, one line per curve", async () => {
  await app.call("gridActions.ts", "addGrid");
  const g = await app.state((s) => s.grids.at(-1).id);
  await app.call("wireActions.ts", "connect", "net:main", `grid:${g}`);
  await app.call("wireActions.ts", "connect", "panel:ccg", `grid:${g}`);
  await app.call("actions.ts", "setCcgOptions", { res: "highres", fit: true });
  await app.settle(2500);
  const key = await app.page.evaluate(async (id) => {
    const { drawn } = await import("/src/ui/galaxy/grid/gridCards.ts");
    const item = drawn.get(id).items[0];
    window.neuromapStore.set({ panels: window.neuromapStore.get().panels.map((p) => (p.id === "ccg" ? { ...p, pair: item.key, closed: false } : p)) });
    return item.curves.every((c) => c.fit?.curve) && item.key;
  }, g);
  assert.ok(key, "every curve of a card holds its fit");
  const lines = await app.page.waitForFunction(() => document.querySelectorAll(".ccgpanel svg .fitcurve, svg.ccg .fitcurve").length, null, { timeout: 15000 }).then((h) => h.jsonValue(), () => 0);
  await app.call("actions.ts", "setCcgOptions", { res: "lowres", fit: false });
  await app.call("gridActions.ts", "removeGrid", g);
  assert.ok(lines >= 1, "the enlarged card draws its fit");
});

test("a 3D panel's title bar collapses and expands it", async () => {
  const collapsed = () => app.state((s) => s.panels.find((p) => p.kind === "stats").collapsed);
  const toggle = app.page.locator(".panel3d .space-panel-head button[title=collapse], .panel3d .space-panel-head button[title=expand]").first();
  await toggle.dispatchEvent("click");
  assert.equal(await collapsed(), true);
  await toggle.dispatchEvent("click");
  assert.equal(await collapsed(), false);
});

test("slow data shows as loading at the bottom, and the notice clears when it lands", async () => {
  app.api.slow.ms = 1500;
  const opening = app.page.evaluate(async () => {
    const { data } = window.neuromapStore.get();
    window.neuromapStore.set({ data: Object.fromEntries(Object.entries(data).filter(([k]) => k !== "day2")) });
    await (await import("/src/sessionActions.ts")).loadSession("day2");
  });
  const notice = app.page.locator(".toast.loading");
  await notice.waitFor({ timeout: 5000 });
  assert.match(await notice.innerText(), /day2/);
  await opening;
  app.api.slow.ms = 0;
  await notice.waitFor({ state: "detached", timeout: 20000 });
});

test("no page errors", () => assert.deepEqual(app.errors, []));

test("a grid's bar holds no sort or segments; the pair filter and the sorter open as sectioned panels", async () => {
  await app.call("gridActions.ts", "addGrid");
  const grid = await app.state((s) => s.grids.at(-1).id);
  await app.call("stackActions.ts", "pick3", "grid", grid);
  await app.settle(800);
  const gridBar = app.page.locator(`[data-bar="grid:${grid}"]`);
  assert.equal(await gridBar.locator("option", { hasText: "strength" }).count(), 0, "no sort in the grid bar");
  assert.equal(await gridBar.locator(".picker button", { hasText: "all" }).count(), 0, "no segments in the grid bar");
  // a shot of one bar alone: the others and any open list hide
  const alone = (id) => app.page.evaluate((id) => {
    document.querySelectorAll(".picker-float, .rules-pop").forEach((el) => (el.style.display = "none"));
    document.querySelectorAll("[data-bar], .panel3d").forEach((el) => (el.style.visibility = el.dataset.bar === id ? "visible" : "hidden"));
  }, id);
  if (process.env.SHOTS) await alone(`grid:${grid}`), await gridBar.screenshot({ path: `${process.env.SHOTS}/gridbar.png` });
  await app.call("gridActions.ts", "addNode");
  const node = await app.state((s) => s.pairNodes.at(-1).id);
  await app.call("stackActions.ts", "pick3", "node", node);
  await app.settle(800);
  const nodeBar = app.page.locator(`[data-bar="node:${node}"]`);
  assert.deepEqual(await nodeBar.locator("summary").allTextContents(), ["Pairs", "Value ranges", "Grid"]);
  if (process.env.SHOTS) await alone(`node:${node}`), await nodeBar.screenshot({ path: `${process.env.SHOTS}/pairfilter.png` });
  await app.call("gridActions.ts", "addSort");
  const sort = await app.state((s) => s.sortNodes.at(-1).id);
  await app.call("stackActions.ts", "pick3", "sort", sort);
  await app.settle(800);
  const sortBar = app.page.locator(`[data-bar="sort:${sort}"]`);
  await sortBar.locator("select").selectOption("ref");
  assert.equal(await app.state((s) => s.sortNodes.at(-1).by), "ref");
  if (process.env.SHOTS) await alone(`sort:${sort}`), await sortBar.screenshot({ path: `${process.env.SHOTS}/sorter.png` });
});

test("a segment family folds its members under its row, and a whole family picked reads as the family", async () => {
  // the fixture has no family: P1-P4 make one here
  await app.page.evaluate(() => {
    const st = window.neuromapStore;
    const o = st.get().stats.options;
    st.setStats({ options: { ...o, family_prefix: "⊞ ", families: { P: ["P1", "P2", "P3", "P4"] }, pickers: { ...o.pickers, seg: { ...o.pickers.seg, items: ["⊞ P", ...o.pickers.seg.items] } } } });
  });
  await app.call("gridActions.ts", "addNode");
  const node = await app.state((s) => s.pairNodes.at(-1).id);
  await app.call("gridActions.ts", "patchNode", node, { draw: ["P1", "P2", "P3", "P4"] });
  await app.call("stackActions.ts", "pick3", "node", node);
  await app.settle(800);
  const draws = app.page.locator(`[data-bar="node:${node}"] .picker button`, { hasText: "⊞ P ×4" });
  assert.equal(await draws.count(), 1, "the whole family reads as one");
  await draws.dispatchEvent("click");
  const rows = () => app.page.$$eval(".picker-pop .picker-list label", (ls) => ls.map((l) => l.textContent.replace(/\s+/g, " ").trim()));
  assert.ok(!(await rows()).some((r) => /^P\d/.test(r)), `its members fold under it: ${await rows()}`);
  await app.page.locator(".picker-pop .fold").first().click();
  assert.ok((await rows()).filter((r) => /^P\d/.test(r)).length === 4, `unfolded, its members show: ${await rows()}`);
  await app.page.evaluate(() => document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
  await app.call("gridActions.ts", "removeNode", node);
});
