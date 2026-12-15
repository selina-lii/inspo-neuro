// Cables are one list of directed wires: a drag's ends decide the role, one source per target, and old workspaces migrate.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch } from "./harness.mjs";
import { row, SEGMENTS } from "./fixture.mjs";

let app;
let t1;
let g;
before(async () => {
  app = await launch();
  await app.call("statsActions.ts", "newTest");
  t1 = await app.state((s) => s.stats.active);
  await app.call("statsActions.ts", "setRows", t1, SEGMENTS.map((seg, i) => row(i + 1, seg, [seg])));
  await app.call("statsActions.ts", "runTest", t1);
  await app.call("gridActions.ts", "addGrid");
  g = await app.state((s) => s.grids.at(-1).id);
});
after(() => app.close());

const wires = () => app.page.evaluate(async () => {
  const { wiresOf } = await import("/src/core/wires.ts");
  return wiresOf(window.neuromapStore.get()).map((w) => `${w.from}>${w.to}:${w.role}`).sort();
});

test("a new grid draws from nothing until a network is cabled into it", async () => {
  assert.ok(!(await wires()).some((w) => w.endsWith(`grid:${g}:pairs`)));
  await app.call("wireActions.ts", "connect", "net:main", `grid:${g}`);
  assert.ok((await wires()).includes(`net:main>grid:${g}:pairs`));
});

test("a drag's direction decides the role; a second pair source replaces the first", async () => {
  await app.call("wireActions.ts", "connect", `grid:${g}`, `board:${t1}`);
  // grid → board is a feed, not a source: the network stays the grid's source
  let w = await wires();
  assert.ok(w.includes(`net:main>grid:${g}:pairs`));
  assert.ok(w.includes(`grid:${g}>board:${t1}:feed`), "dragged from the grid, the grid feeds the test");
  await app.call("wireActions.ts", "cut", { from: `grid:${g}`, to: `board:${t1}` });
  await app.call("wireActions.ts", "connect", `board:${t1}`, `grid:${g}`);
  w = await wires();
  assert.ok(w.includes(`board:${t1}>grid:${g}:pairs`));
  assert.ok(!w.includes(`net:main>grid:${g}:pairs`), "one pair source per grid");
  assert.ok(!w.some((x) => x.endsWith(":feed")), "the cut feed is gone, with its rows");
  const fed = await app.state((s) => s.stats.tests.flatMap((t) => t.config.rows.filter((r) => r.fed)).length);
  assert.equal(fed, 0);
});

test("a tray shares its set's source; removing a grid takes its wires", async () => {
  const keys = await app.page.evaluate(async (id) => {
    const { gridPairs } = await import("/src/stackActions.ts");
    return gridPairs(window.neuromapStore.get().grids.find((x) => x.id === id)).slice(0, 5);
  }, g);
  await app.call("gridActions.ts", "sendToTray", g, keys, null, false);
  const tray = await app.state((s) => s.grids.at(-1).id);
  assert.equal(await app.page.evaluate(async (id) => (await import("/src/core/wires.ts")).gridSource(window.neuromapStore.get(), id), tray), `board:${t1}`);
  assert.ok((await wires()).includes(`grid:${g}>grid:${tray}:tray`), "a cable shows the trays' link");
  await app.call("gridActions.ts", "removeGrid", tray);
  assert.ok(!(await wires()).some((w) => w.includes(`grid:${tray}`)));
});

test("copied pairs stay in their tray and sit once in the other", async () => {
  const pairs = (id) => app.page.evaluate(async (id) => {
    const { gridPairs } = await import("/src/stackActions.ts");
    return gridPairs(window.neuromapStore.get().grids.find((x) => x.id === id));
  }, id);
  const all = await pairs(g);
  await app.call("gridActions.ts", "sendToTray", g, all.slice(0, 3), null, true);
  const tray = await app.state((s) => s.grids.at(-1).id);
  await app.call("gridActions.ts", "sendToTray", g, all.slice(0, 5), tray, true);
  assert.deepEqual((await pairs(tray)).sort(), all.slice(0, 5).sort(), "a pair sits once in a tray");
  assert.deepEqual((await pairs(g)).sort(), [...all].sort(), "a copy leaves the first tray whole");
  await app.call("gridActions.ts", "sendToTray", g, all.slice(0, 2), tray, false);
  assert.deepEqual((await pairs(g)).sort(), all.slice(2).sort(), "a move takes them out");
  await app.call("gridActions.ts", "removeGrid", g);
  const heir = await app.state((s) => s.grids.at(-1).id);
  assert.deepEqual((await pairs(heir)).sort(), all.slice(0, 5).sort(), "the next tray keeps only its own pairs");
  g = heir;
});

test("replacing a test hands its cables to the other test", async () => {
  await app.call("statsActions.ts", "newTest");
  const t2 = await app.state((s) => s.stats.active);
  await app.call("stackActions.ts", "tie", t1, "main");
  await app.call("wireActions.ts", "replace", `board:${t1}`, `board:${t2}`);
  const w = await wires();
  assert.ok(w.includes(`board:${t2}>grid:${g}:pairs`), "the grid now draws from the new test");
  assert.ok(w.some((x) => x.startsWith(`board:${t2}>net:`) && x.endsWith(":tie")), "and the tie moved");
  assert.ok(!w.some((x) => x.includes(`board:${t1}`)), "the old test keeps none");
  await app.call("wireActions.ts", "replace", `board:${t2}`, `board:${t1}`);
  await app.call("stackActions.ts", "untie", t1);
});

test("replacing a test with a new one hands it the old one's cables and place", async () => {
  const pose = await app.page.evaluate((id) => window.neuromapStore.get().stats.boards.find((b) => b.id === id)?.pose, t1);
  await app.page.evaluate(async (id) => {
    const { replaceTest, newTest } = await import("/src/statsActions.ts");
    await replaceTest(id, (x) => newTest(x));
  }, t1);
  const t2 = await app.state((s) => s.stats.active);
  const w = await wires();
  assert.ok(w.includes(`board:${t2}>grid:${g}:pairs`), "the grid now draws from the new test");
  assert.ok(!w.some((x) => x.includes(`board:${t1}`)), "the old test keeps none");
  assert.ok(!(await app.state((s) => s.stats.tests.map((t) => t.id))).includes(t1), "and closes");
  await app.call("statsActions.ts", "setRows", t2, SEGMENTS.map((seg, i) => row(i + 1, seg, [seg])));
  await app.call("statsActions.ts", "runTest", t2);
  await app.settle(800);
  const now = await app.page.evaluate((id) => window.neuromapStore.get().stats.boards.find((b) => b.id === id)?.pose, t2);
  assert.deepEqual(now, pose, "its board lands where the old one stood");
  t1 = t2;
});

test("a workspace saved with sources on the grids opens with them as wires", async () => {
  await app.settle(900);   // the open workspace is saved
  const ws = app.api.workspaces.main;
  ws.wires = undefined;
  ws.grids = ws.grids.map((x) => ({ ...x, source: `board:${t1}`, legend: "legend" }));
  await app.page.reload();
  await app.page.waitForFunction(() => window.neuromapStore?.get().stats.tests.length && window.neuromapStore.get().grids.length, null, { timeout: 60000 });
  const w = await wires();
  assert.ok(w.includes(`board:${t1}>grid:${g}:pairs`));
  assert.ok(w.includes(`grid:${g}>panel:legend:legend`));
  assert.ok(await app.state((s) => s.grids.every((x) => !("source" in x) && !("legend" in x))), "the old fields are gone from the grids");
});

test("no page errors", () => assert.deepEqual(app.errors, []));

test("a CCG panel cabled to three grids stays on the first; one added shows in view", async () => {
  await app.call("actions.ts", "openPanel", "ccg");
  const ids = [];
  for (const _ of [0, 1, 2]) {
    await app.call("gridActions.ts", "addGrid");
    ids.push(await app.state((s) => s.grids.at(-1).id));
    await app.call("wireActions.ts", "connect", "panel:ccg", `grid:${ids.at(-1)}`);
  }
  await app.settle(1000);
  const on = await app.page.evaluate(async () => (await import("/src/core/grid.ts")).dockedOn(window.neuromapStore.get(), "ccg"));
  assert.equal(on, ids[0]);
  await app.call("actions.ts", "addCcgPanel", "ccg");
  await app.settle(1500);
  const added = await app.state((s) => s.panels.at(-1).id);
  // the newest panel's element is the last one placed
  const box = await app.page.locator(".panel3d").last().boundingBox();
  assert.ok(box && box.x < 1600 && box.x + box.width > 0 && box.y < 900 && box.y + box.height > 0, `the new panel is on screen: ${JSON.stringify(box)}`);
  await app.call("actions.ts", "closePanel", added);
  for (const id of ids) await app.call("gridActions.ts", "removeGrid", id);
});

test("a CCG panel added while the first sits out of view comes to the camera", async () => {
  await app.call("actions.ts", "openPanel", "ccg");
  await app.settle(500);
  await app.call("actions.ts", "patchPanel", "ccg", { pose: { p: [500, 500, -500], q: [0, 0, 0, 1], s: 1 } });
  await app.call("actions.ts", "addCcgPanel", "ccg");
  await app.settle(1500);
  const added = await app.state((s) => s.panels.at(-1).id);
  const box = await app.page.locator(".panel3d").last().boundingBox();
  assert.ok(box && box.x < 1600 && box.x + box.width > 0 && box.y < 900 && box.y + box.height > 0, `the new panel is on screen: ${JSON.stringify(box)}`);
  await app.call("actions.ts", "closePanel", added);
});


test("a mouse drag from a network's port to a grid's cables the network into the grid", async () => {
  await app.call("gridActions.ts", "addGrid");
  const grid = await app.state((s) => s.grids.at(-1).id);
  await app.settle(1500);
  await app.page.evaluate(async () => {
    const { frames } = await import("/src/ui/galaxy/tie/portAt.ts");
    const all = [...frames.values()];
    const mid = all.reduce((m, c) => m.add(c.at), all[0].at.clone().set(0, 0, 0)).divideScalar(all.length);
    window.neuromapView.look(mid, mid.clone().set(0, 0, 1), mid.clone().set(0, 1, 0), 80);
  });
  await app.settle(800);
  const port = (id) => app.page.evaluate(async (k) => (await import("/src/ui/galaxy/tie/portAt.ts")).ports.get(k)?.toArray(), id);
  const [a, b] = [await app.screen(await port("net:main")), await app.screen(await port(`grid:${grid}`))];
  const { mouse } = app.page;
  await mouse.move(a.x, a.y);
  await mouse.down();
  for (let k = 1; k <= 12; k++) await mouse.move(a.x + ((b.x - a.x) * k) / 12, a.y + ((b.y - a.y) * k) / 12);
  await mouse.up();
  assert.ok((await wires()).includes(`net:main>grid:${grid}:pairs`), "the network is the grid's source");
  await app.page.waitForFunction(async (g) => (await import("/src/ui/galaxy/grid/gridCards.ts")).drawn.get(g)?.items.some((x) => x.curves.length), grid, { timeout: 30000 });
  await app.call("gridActions.ts", "removeGrid", grid);
});

test("a mouse drag from a grid's port to a network's makes the grid the network's input", async () => {
  await app.call("actions.ts", "addNetwork", undefined, true);
  await app.call("gridActions.ts", "addGrid");
  const [net, grid] = await app.state((s) => [s.networks.at(-1).id, s.grids.at(-1).id]);
  const port = (id) => app.page.evaluate(async (k) => (await import("/src/ui/galaxy/tie/portAt.ts")).ports.get(k)?.toArray(), id);
  for (let t = 0; !(await port(`grid:${grid}`)) || !(await port(`net:${net}`)); t++) assert.ok(t < 120, "both ports drawn"), await app.settle(500);
  await app.page.evaluate(async (k) => {
    const { ports } = await import("/src/ui/galaxy/tie/portAt.ts");
    const [a, b] = k.map((x) => ports.get(x));
    const mid = a.clone().add(b).multiplyScalar(0.5);
    window.neuromapView.look(mid, mid.clone().set(0, 0, 1), mid.clone().set(0, 1, 0), a.distanceTo(b) * 3 + 10);
  }, [`grid:${grid}`, `net:${net}`]);
  await app.settle(1500);
  const [a, b] = [await app.screen(await port(`grid:${grid}`)), await app.screen(await port(`net:${net}`))];
  const { mouse } = app.page;
  await mouse.move(a.x, a.y);
  await app.settle(300);
  await mouse.down();
  for (let k = 1; k <= 12; k++) await mouse.move(a.x + ((b.x - a.x) * k) / 12, a.y + ((b.y - a.y) * k) / 12);
  await mouse.up();
  assert.ok((await wires()).includes(`grid:${grid}>net:${net}:input`), "the grid feeds the network");
  await app.call("actions.ts", "removeNetwork", net);
  await app.call("gridActions.ts", "removeGrid", grid);
});

test("a network with no config panel gets a new one cabled in when asked for its config", async () => {
  const net = await app.call("actions.ts", "addNetwork");
  const old = await app.state((s) => s.wires.find((w) => w.to === `net:${s.networks.at(-1).id}` && w.from.startsWith("panel:")));
  await app.call("wireActions.ts", "cut", old);
  await app.call("actions.ts", "showNetConfig", net);
  const panel = await app.state((s) => s.wires.find((w) => w.to === `net:${s.networks.at(-1).id}` && w.from.startsWith("panel:"))?.from);
  assert.ok(panel && panel !== old.from, "a new config panel is cabled to the network");
  assert.equal(await app.state((s) => s.panels.find((p) => `panel:${p.id}` === `panel:${s.wires.find((w) => w.to === `net:${s.networks.at(-1).id}` && w.from.startsWith("panel:")).from.slice(6)}`)?.closed), false);
  await app.call("actions.ts", "removeNetwork", net);
});

test("Esc clears every highlight: focus, picked cards, selection and a network's lone layer", async () => {
  await app.call("actions.ts", "soloLayer", "main", "day1");
  await app.page.evaluate(() => window.neuromapStore.set({ cells: new Set(["day1|0|1"]), selection: { neurons: new Set(["day1|0"]), links: new Set(["day1|0|1"]) }, focus: { kind: "neuron", session: "day1", idx: 0 } }));
  await app.page.keyboard.press("Escape");
  assert.deepEqual(await app.state((s) => [s.focus, s.cells.size, s.selection.neurons.size, s.selection.links.size, s.networks.find((n) => n.id === "main").solo ?? null]), [null, 0, 0, 0, null]);
});

test("a sorter cabled by mouse orders a stats grid's line cards by their fitted slope, either way; a CCG grid keeps its own order", async () => {
  await app.call("gridActions.ts", "addGrid");
  const grid = await app.state((s) => s.grids.at(-1).id);
  // its own pair source: earlier tests rewire the main network
  await app.call("gridActions.ts", "addNode");
  const node = await app.state((s) => s.pairNodes.at(-1).id);
  await app.call("gridActions.ts", "patchNode", node, { sessions: ["day1"], summon: false, p: [0, -500, 0] });
  await app.call("wireActions.ts", "connect", `node:${node}`, `grid:${grid}`);
  await app.call("gridActions.ts", "patchGrid", grid, { view: "stats" });
  await app.call("gridActions.ts", "patchNode", node, { draw: SEGMENTS });
  // the other grids summoned to the same spot step aside, so the drop has one grid to land on
  for (const other of await app.state((s) => s.grids.map((x) => x.id))) if (other !== grid) await app.call("gridActions.ts", "patchGrid", other, { p: [0, 500, 0] });
  await app.call("gridActions.ts", "addSort");
  const sort = await app.state((s) => s.sortNodes.at(-1).id);
  const port = (id) => app.page.evaluate(async (k) => (await import("/src/ui/galaxy/tie/portAt.ts")).ports.get(k)?.toArray(), id);
  for (let t = 0; !(await port(`grid:${grid}`)) || !(await port(`sort:${sort}`)); t++) assert.ok(t < 120, "both ports drawn"), await app.settle(500);
  // set beside the grid, on its left, as a hand would before cabling
  const [corner, q] = await app.page.evaluate(async (g) => {
    const f = (await import("/src/ui/galaxy/tie/portAt.ts")).frames.get(`grid:${g}`);
    return [f.corner.clone().addScaledVector(f.corner.clone().set(1, 0, 0).applyQuaternion(f.q), -f.w * 0.6).toArray(), f.q.toArray()];
  }, grid);
  await app.call("gridActions.ts", "patchSort", sort, { p: corner, q });
  await app.settle(800);
  await app.page.evaluate(async (k) => {
    const { ports } = await import("/src/ui/galaxy/tie/portAt.ts");
    const [a, b] = k.map((x) => ports.get(x));
    const mid = a.clone().add(b).multiplyScalar(0.5);
    window.neuromapView.look(mid, mid.clone().set(0, 0, 1), mid.clone().set(0, 1, 0), a.distanceTo(b) * 3 + 10);
  }, [`sort:${sort}`, `grid:${grid}`]);
  await app.settle(1500);
  const [a, b] = [await app.screen(await port(`sort:${sort}`)), await app.screen(await port(`grid:${grid}`))];
  const { mouse } = app.page;
  await mouse.move(a.x, a.y);
  await app.settle(300);
  await mouse.down();
  for (let k = 1; k <= 12; k++) await mouse.move(a.x + ((b.x - a.x) * k) / 12, a.y + ((b.y - a.y) * k) / 12);
  await mouse.up();
  assert.ok((await wires()).includes(`sort:${sort}>grid:${grid}:sort`), `the sorter orders the grid: ${JSON.stringify([a, b, (await wires()).filter((w) => w.includes(sort) || w.includes(grid))])}`);
  // each drawn card's slope, in the order drawn
  const slopes = () => app.page.evaluate(async (g) => {
    const { drawn } = await import("/src/ui/galaxy/grid/gridCards.ts");
    const { fitLine } = await import("/src/core/grid.ts");
    const d = drawn.get(g);
    const labels = Object.keys(d?.look.series ?? {});
    return d?.look.series ? d.items.map((x) => fitLine(labels.map((l) => d.look.series[l][x.key] ?? null))?.slope ?? null) : null;
  }, grid);
  const ordered = (xs, down) => xs.every((x, i) => i === 0 || (down ? xs[i - 1] >= x : xs[i - 1] <= x));
  await app.call("gridActions.ts", "patchSort", sort, { by: "slope" });
  let xs = null;
  for (let t = 0; !((xs = await slopes()) && xs.length > 1 && ordered(xs, true)); t++) assert.ok(t < 60, `steepest rise first: ${JSON.stringify(xs)}`), await app.settle(500);
  await app.call("gridActions.ts", "patchSort", sort, { reverse: true });
  for (let t = 0; !((xs = await slopes()) && ordered(xs, false)); t++) assert.ok(t < 60, `reversed: ${JSON.stringify(xs)}`), await app.settle(500);
  assert.ok(new Set(xs).size > 1, "the slopes differ, so the order says something");
  const nets = () => app.page.evaluate(async (g) => {
    const d = (await import("/src/ui/galaxy/grid/gridCards.ts")).drawn.get(g);
    const labels = Object.keys(d.look.series);
    return d.items.map((x) => d.look.series[labels.at(-1)][x.key] - d.look.series[labels[0]][x.key]);
  }, grid);
  await app.call("gridActions.ts", "patchSort", sort, { by: "net", reverse: false });
  for (let t = 0; !ordered((xs = await nets()), true); t++) assert.ok(t < 60, `largest net rise first: ${JSON.stringify(xs)}`), await app.settle(500);
  const steps = () => app.page.evaluate(async (g) => {
    const d = (await import("/src/ui/galaxy/grid/gridCards.ts")).drawn.get(g);
    const ys = (k) => Object.keys(d.look.series).map((l) => d.look.series[l][k]).filter(Number.isFinite);
    return d.items.map((x) => ys(x.key).slice(1).reduce((a, y, i) => a + Math.sign(y - ys(x.key)[i]), 0));
  }, grid);
  await app.call("gridActions.ts", "patchSort", sort, { by: "steps" });
  for (let t = 0; !ordered((xs = await steps()), true); t++) assert.ok(t < 60, `most rising steps first: ${JSON.stringify(xs)}`), await app.settle(500);
  // CCG cards have no line: the grid keeps its own order, as with no sorter
  const keys = () => app.page.evaluate(async (g) => (await import("/src/ui/galaxy/grid/gridCards.ts")).drawn.get(g)?.items.map((x) => x.key).join(), grid);
  await app.call("gridActions.ts", "patchGrid", grid, { view: "ccg" });
  await app.settle(1500);
  const kept = await keys();
  await app.call("gridActions.ts", "removeSort", sort);
  await app.settle(1500);
  assert.equal(await keys(), kept, "a trend order on CCG cards leaves the grid's own order");
  await app.call("gridActions.ts", "removeGrid", grid);
  await app.call("gridActions.ts", "removeNode", node);
});

test("a sorter's peak latency and width orders rank pairs by how far their peak moves across segments, largest first", async () => {
  await app.call("gridActions.ts", "addGrid");
  const grid = await app.state((s) => s.grids.at(-1).id);
  await app.call("gridActions.ts", "addNode");
  const node = await app.state((s) => s.pairNodes.at(-1).id);
  await app.call("gridActions.ts", "patchNode", node, { sessions: ["day1"], summon: false, p: [0, -500, 0], draw: SEGMENTS });
  await app.call("wireActions.ts", "connect", `node:${node}`, `grid:${grid}`);
  await app.call("gridActions.ts", "addSort");
  const sort = await app.state((s) => s.sortNodes.at(-1).id);
  await app.call("wireActions.ts", "connect", `sort:${sort}`, `grid:${grid}`);
  const spread = (part) => app.page.evaluate(async ([g, k]) => {
    const { drawn } = await import("/src/ui/galaxy/grid/gridCards.ts");
    const { shapeChange } = await import("/src/core/grid.ts");
    return drawn.get(g)?.items.map((x) => shapeChange(x, k)) ?? null;
  }, [grid, part]);
  // the pairs with a peak in two curves first, largest spread first; the rest after
  const ranked = (xs) => {
    const n = xs.filter(Number.isFinite).length;
    return n > 1 && xs.slice(0, n).every((x, i) => Number.isFinite(x) && (i === 0 || xs[i - 1] >= x));
  };
  for (const part of ["latency", "width"]) {
    await app.call("gridActions.ts", "patchSort", sort, { by: part });
    let xs = null;
    for (let t = 0; !((xs = await spread(part)) && ranked(xs)); t++) assert.ok(t < 60, `${part}: largest change first: ${JSON.stringify(xs)}`), await app.settle(500);
  }
  await app.call("gridActions.ts", "removeSort", sort);
  await app.call("gridActions.ts", "removeGrid", grid);
  await app.call("gridActions.ts", "removeNode", node);
});
