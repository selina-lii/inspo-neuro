// Stats 1 gives the pairs, a tray of them feeds stats 2: every value on the way must belong to its own pair.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch } from "./harness.mjs";
import { row, SEGMENTS, valueOf } from "./fixture.mjs";

let app;
before(async () => void (app = await launch()));
after(() => app.close());

const ROWS = SEGMENTS.map((seg, i) => row(i + 1, seg, [seg]));
const expected = (key, segments, offset = 0) => {
  const [s, r, t] = key.split("|");
  return segments.reduce((a, seg) => a + valueOf(s, Number(r), Number(t), seg), 0) / segments.length + offset;
};

async function newRunTest(rows) {
  await app.call("statsActions.ts", "newTest");
  const id = await app.state((s) => s.stats.active);
  if (rows) await app.call("statsActions.ts", "setRows", id, rows);
  return id;
}

/** The grid's stats-view values as its cards read them. */
const series = (grid, keys) => app.page.evaluate(async ([g, k]) => {
  const { seriesResult } = await import("/src/ui/galaxy/grid/gridSeries.ts");
  const s = window.neuromapStore.get();
  return seriesResult(s, s.grids.find((x) => x.id === g), k)?.series ?? null;
}, [grid, keys]);

const gridKeys = (grid) => app.page.evaluate(async (g) => {
  const { gridPairs } = await import("/src/stackActions.ts");
  return gridPairs(window.neuromapStore.get().grids.find((x) => x.id === g));
}, grid);

test("a tray with a CCG config of its own follows that alone", async () => {
  await app.call("gridActions.ts", "addGrid");
  const g1 = await app.state((s) => s.grids.at(-1).id);
  await app.call("wireActions.ts", "connect", "panel:ccg", `grid:${g1}`);
  await app.call("gridActions.ts", "sendToTray", g1, [], null, false);
  const g2 = await app.state((s) => s.grids.at(-1).id);
  const own = await app.call("actions.ts", "addCcgPanel");
  await app.call("wireActions.ts", "connect", `panel:${own}`, `grid:${g2}`);
  await app.call("actions.ts", "setPanelCcg", own, { ratio: 3 });
  await app.call("actions.ts", "setCcgOptions", { ratio: 1.5 });
  const ratios = await app.page.evaluate(async (ids) => {
    const { optionsOf } = await import("/src/core/grid.ts");
    const s = window.neuromapStore.get();
    return ids.map((id) => optionsOf(s, s.grids.find((g) => g.id === id)).ratio);
  }, [g1, g2]);
  assert.deepEqual(ratios, [1.5, 3], "the first tray follows the main config, the derived tray its own");
});

test("stats 1 → tray → stats 2 keeps every pair's own values", async () => {
  const t1 = await newRunTest(ROWS);
  await app.call("statsActions.ts", "runTest", t1);
  const values = await app.state((s) => s.stats.values);
  for (const v of Object.values(values)) assert.equal(v.raw, expected(v.pair, [v.row]), `stats 1 value of ${v.pair} in ${v.row}`);

  await app.call("gridActions.ts", "addGrid");
  const g1 = await app.state((s) => s.grids.at(-1).id);
  await app.call("wireActions.ts", "connect", `board:${t1}`, `grid:${g1}`);
  await app.call("gridActions.ts", "patchGrid", g1, { view: "stats" });
  await app.settle(1500);
  const all = await gridKeys(g1);
  assert.equal(all.length, 80, "the grid holds stats 1's pairs, both sessions");

  // a tray of pairs from both sessions, including the same ref-tgt in two sessions where there is one
  const picked = all.filter((_, i) => i % 3 === 0);
  await app.call("gridActions.ts", "sendToTray", g1, picked, null, false);
  const g2 = await app.state((s) => s.grids.at(-1).id);
  assert.deepEqual((await gridKeys(g2)).sort(), [...picked].sort(), "the new tray holds exactly the moved pairs");
  assert.equal((await gridKeys(g1)).filter((k) => picked.includes(k)).length, 0, "a pair lives in one tray");

  // stats 2 measures under its own CS settings: its values differ from stats 1's for the same pair
  const t2 = await newRunTest();
  await app.call("statsActions.ts", "updateConfig", t2, { display: { offset: 10 } });
  await app.call("wireActions.ts", "connect", `grid:${g2}`, `board:${t2}`);
  await app.settle(800);
  const fed = await app.page.evaluate((id) => window.neuromapStore.get().stats.tests.find((t) => t.id === id).config.rows, t2);
  assert.equal(fed.length, 4, "one fed row per grid curve");
  for (const r of fed) {
    assert.deepEqual([...r.pairs].sort(), [...picked].sort(), `${r.name} draws from the tray's pairs alone`);
    assert.deepEqual(r.segments, [r.curve], `${r.name} measures its own curve's segment`);
  }

  await app.call("statsActions.ts", "runTest", t2);
  await app.settle(800);
  const s2 = await series(g2, picked);
  assert.ok(s2, "the tray's stats view reads stats 2");
  for (const seg of SEGMENTS) for (const k of picked) assert.equal(s2[seg][k], expected(k, [seg], 10), `tray card ${k}, curve ${seg}: stats 2's value`);

  const rest = await gridKeys(g1);
  const s1 = await series(g1, rest);
  for (const seg of SEGMENTS) for (const k of rest) assert.equal(s1[seg][k], expected(k, [seg]), `first tray card ${k}, curve ${seg}`);

  // the CCG panel's resolution reaches the cards of a board-fed grid
  await app.call("wireActions.ts", "connect", "panel:ccg", `grid:${g1}`);
  await app.call("actions.ts", "setCcgOptions", { res: "lowres" });
  const peaks = await app.page.evaluate(async () => {
    const { loadTraces, pairTrace } = await import("/src/io/traces.ts");
    await Promise.all(["lowres", "highres"].map((res) => loadTraces("day1", "P1", res)));
    const d = window.neuromapStore.get().data.day1;
    const l = d.links[0];
    return ["lowres", "highres"].map((res) => Math.max(...pairTrace(d, ["P1"], l.ref, l.tgt, res, []).ccg));
  });
  await app.page.waitForFunction(async (g) => {
    const { drawn } = await import("/src/ui/galaxy/grid/gridCards.ts");
    return drawn.get(g)?.items.some((x) => x.curves.length);
  }, g1, { timeout: 30000 });
  const card = await app.page.evaluate(async (g) => {
    const { drawn } = await import("/src/ui/galaxy/grid/gridCards.ts");
    const x = drawn.get(g).items.find((i) => i.curves.length && i.session === "day1" && i.curves[0].label === "P1");
    const { pairTrace } = await import("/src/io/traces.ts");
    const d = window.neuromapStore.get().data.day1;
    return x ? [Math.max(...x.curves[0].trace.ccg), Math.max(...pairTrace(d, ["P1"], x.ref, x.tgt, "lowres", []).ccg)] : null;
  }, g1);
  assert.ok(card && Math.abs(card[0] - card[1]) < 1e-6, `the cards draw at the CCG panel's lo-res: ${card}`);
  assert.ok(peaks[1] > peaks[0], `highres cards draw highres traces: ${peaks}`);
  assert.deepEqual(app.errors, []);
});

test("a workspace reopens its saved test, result and all; a test whose file is missing keeps its name", async () => {
  const config = { rows: ROWS, test: {}, view: {}, display: null };
  app.api.saved.s1 = config;
  app.api.workspaces.reopen = { tests: [{ id: "tsaved", name: "s1", config }, { id: "tgone", name: "gone", config }], boards: [], session: "day1" };
  await app.call("workspaceActions.ts", "openWorkspace", "reopen");
  await app.settle(1000);
  const tests = await app.state((s) => s.stats.tests.map((t) => [t.id, t.name, t.results.length]));
  assert.deepEqual(tests, [["tsaved", "s1", 1], ["tgone", "gone", 0]]);
  await app.call("gridActions.ts", "addGrid");
  const g = await app.state((s) => s.grids.at(-1).id);
  await app.call("wireActions.ts", "connect", "board:tsaved", `grid:${g}`);
  await app.settle(1500);
  assert.equal((await gridKeys(g)).length, 80, "a grid fed by the reopened test holds its pairs");
});

test("a grid cabled to another grid joins its tray set, its pairs kept; the set has one source", async () => {
  const t1 = await newRunTest(ROWS);
  await app.call("statsActions.ts", "runTest", t1);
  const ids = [];
  for (const _ of [0, 1]) {
    await app.call("gridActions.ts", "addGrid");
    ids.push(await app.state((s) => s.grids.at(-1).id));
    await app.call("wireActions.ts", "connect", `board:${t1}`, `grid:${ids.at(-1)}`);
  }
  const [a, b] = ids;
  await app.settle(1500);
  const held = (await gridKeys(b)).slice(0, 5);
  await app.call("gridActions.ts", "patchGrid", b, { keys: held, tray: b });
  await app.call("wireActions.ts", "connect", `grid:${a}`, `grid:${b}`);
  await app.settle(500);
  const [ga, gb] = await app.page.evaluate((ids) => ids.map((id) => window.neuromapStore.get().grids.find((g) => g.id === id)), ids);
  assert.equal(gb.tray, ga.tray ?? ga.id, "b joined a's set");
  assert.deepEqual((await gridKeys(b)).sort(), [...held].sort(), "the joining tray keeps its own pairs");
  // recabling any tray recables the set, and the link between trays cannot be cut
  const t2 = await newRunTest(ROWS);
  await app.call("statsActions.ts", "runTest", t2);
  await app.call("wireActions.ts", "connect", `board:${t2}`, `grid:${b}`);
  const sources = await app.page.evaluate(async (ids) => {
    const { gridSource, wiresOf } = await import("/src/core/wires.ts");
    const s = window.neuromapStore.get();
    return [ids.map((id) => gridSource(s, id)), wiresOf(s).filter((w) => w.role === "tray").length];
  }, ids);
  assert.deepEqual(sources, [[`board:${t2}`, `board:${t2}`], 1]);
  for (const id of ids) await app.call("gridActions.ts", "removeGrid", id);
});
