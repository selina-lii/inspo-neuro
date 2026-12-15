// A grid's pairs from its source (a network, a pair node or a stats test), each with a curve per grid segment or test row.
// One builder for every source and session, shared by every view of a grid: pairs are ordered without their curves, and
// curves are built, once per pair, only for the cards on show unless an order or a shared y range reads them all.
import { segCurveColor, TYPE_COLORS } from "../../../core/colors";
import { colsOf, gridSegments, optionsOf, pairDistance, shapeChange, sortItems, trendable, trendOf, TRENDS, windowed, type CcgGrid, type GridCurve, type GridItem, type SortBy, type Trend } from "../../../core/grid";
import { rowsWithPair, type StackRow } from "../../../core/stack";
import { linkOf, splitPair } from "../../../core/session";
import type { CcgOptions, State } from "../../../core/store";
import { familyOf, hooks, lagToolOn } from "../../../ext";
import { extendTraceOf, heldFit, pairNormed, traceVersion, type Thinning } from "../../../io/traces";
import { thinning } from "../../../io/thin";
import { gridPairs, stackOf } from "../../../stackActions";
import { useStore } from "../../useStore";
import { useSessions } from "../../useSessions";
import { gridConfig, gridSorter, gridSource, gridThin } from "../../../core/wires";
import { gridKey } from "../../panel/Legend";
import { useSeries } from "./gridSeries";

/** The curves a grid draws per pair: its segments, or a test's rows off a board. */
function curvesOf(s: State, grid: CcgGrid): StackRow[] {
  const [kind, id] = (gridSource(s, grid.id) ?? ":").split(":") as [string, string];
  const st = kind === "board" ? stackOf(id) : null;
  return st ? st.rows : gridSegments(s, grid).map((seg, _, all) => ({ name: seg, color: segCurveColor(all, seg), segments: [seg] }));
}

/** Each grid's last shown pair order: locking a sorter keeps it. */
export const shownOrder = new Map<string, string[]>();

// orders that read every pair's curves
const CURVED: SortBy[] = ["peak", "latency", "width"];

const same = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Per grid and stage, the last value and the inputs it was made from: every view of a grid reads one build. */
const stages = new Map<string, { deps: unknown[]; value: unknown }>();
function once<T>(key: string, deps: unknown[], make: () => T): T {
  const had = stages.get(key);
  if (had && same(had.deps, deps)) return had.value as T;
  const value = make();
  stages.set(key, { deps, value });
  return value;
}

type Made = { curves: GridCurve[]; done: boolean };
/** Per grid, each pair's curves under the inputs they were made from; a pair still loading is made again as data lands. */
const made = new Map<string, { deps: unknown[]; byKey: Map<string, Made> }>();

export function useGridItems(grid: CcgGrid): GridItem[] {
  const s = useStore();
  const keys = gridPairs(grid) ?? [];
  const keyStr = keys.join(",");
  const o = optionsOf(s, grid);
  const rows = curvesOf(s, grid);
  const rowStr = rows.map((r) => `${r.name}:${r.segments}:${r.color}`).join();
  const board = (gridSource(s, grid.id) ?? "").startsWith("board:") ? gridSource(s, grid.id)!.slice(6) : null;
  const sessions = [...new Set(keys.map((k) => k.split("|")[0]!))];
  useSessions(grid.collapsed ? [] : sessions, [...new Set(rows.flatMap((r) => r.segments))], { traces: [o.res], extend: o.extend || undefined });
  const sorter = s.sortNodes.find((n) => n.id === gridSorter(s, grid.id));
  const labels = gridKey(s, grid).map(([label]) => label);
  const series = useSeries(grid, grid.collapsed ? [] : keys)?.values;
  const thin = s.thinNodes.find((n) => n.id === gridThin(s, grid.id));
  // a trend order reads the cards' lines; a grid without them keeps its own order
  const lines = sorter && TRENDS.includes(sorter.by) && trendable(grid, labels.length);
  const by = sorter && (lines || !TRENDS.includes(sorter.by)) ? sorter.by : grid.sort;
  const key = hooks("sorts").flat().find((k) => k.id === by);
  const front = hooks("gridFront").flatMap((f) => f(grid));
  if (grid.collapsed) return [];
  const all = CURVED.includes(by) || Boolean(key) || Boolean(grid.sameScale);

  const light = once(`${grid.id}:light`, [keyStr, s.data, rowStr, board, s.stats.values, o.extend], () => keys.flatMap((k) => lightOf(s, k, rows, o, board)));

  // the segments the parent draws; "all" alone: the shown segment's family
  const among = [...new Set(rows.flatMap((r) => r.segments))].filter((x) => x !== "all");
  const curveDeps = [keyStr, s.data, rowStr, board, s.stats.values, o, thin, traceVersion];
  let cache = made.get(grid.id);
  if (!cache || !same(cache.deps, curveDeps)) made.set(grid.id, (cache = { deps: curveDeps, byKey: new Map() }));
  const byKey = cache.byKey;
  const bySession = thin && new Map(sessions.map((ses) => [ses, keys.filter((k) => k.startsWith(`${ses}|`)).map((k) => splitPair(k).slice(1) as [number, number])]));
  const thinOf = thin && ((session: string, ref: number, tgt: number) => thinning(thin, among, session, o.res, bySession!.get(session)!, ref, tgt));
  const curvesFor = (k: string): GridCurve[] => {
    const had = byKey.get(k);
    if (had?.done) return had.curves;
    const m = pairCurves(s, k, rows, o, board, thinOf);
    byKey.set(k, m);
    return m.curves;
  };
  const loading = (ks: Iterable<string>) => [...ks].some((k) => !byKey.get(k)?.done);

  // a stats view's strength is the value its cards show, the first curve's
  const shown = grid.view === "stats" && series ? series[labels[0] ?? ""] ?? Object.values(series)[0] : undefined;
  const sorted = once(`${grid.id}:sorted`, [light, shown, by, sorter?.reverse, sorter?.frozen, series, labels.join(), front.join(), all, all && o, all && loading(byKey.keys()) ? s.tracesLoaded : 0, all && byKey], () => {
    const items = light.map((x) => ({ ...x, ...(shown && { strength: shown[x.key] ?? NaN }), ...(all && { curves: curvesFor(x.key) }) }));
    const trend = lines && series ? new Map(keys.map((k) => [k, trendOf(labels.map((l) => series[l]?.[k] ?? null), by as Trend)])) : undefined;
    const ranks = key ? (x: GridItem) => key.rank(s, x, o) : by === "latency" || by === "width" ? (x: GridItem) => shapeChange(x, by)
      : by === "distance" ? (x: GridItem) => pairDistance(s, x) : null;
    const ranked = ranks ? new Map(items.map((x) => [x.key, ranks(x)])) : undefined;
    const live = sortItems(items, by, sessions, trend ?? ranked, sorter?.reverse);
    // a locked sorter keeps the order it locked; pairs new since then follow in the live order
    const at = sorter?.frozen?.[grid.id] && new Map(sorter.frozen[grid.id]!.map((k, i) => [k, i]));
    const kept = at ? [...live].sort((a, b) => (at.get(a.key) ?? at.size) - (at.get(b.key) ?? at.size)) : live;
    // a module's front pairs lead, in the grid's order
    const lead = new Set(front);
    const ordered = [...kept.filter((x) => lead.has(x.key)), ...kept.filter((x) => !lead.has(x.key))];
    shownOrder.set(grid.id, ordered.map((x) => x.key));
    return key?.decorate ? key.decorate(s, ordered, ranked!, o) : ordered;
  });
  if (all) return sorted;

  // the cards on show and the next page's, and the pair the grid's CCG panel enlarges
  const per = colsOf(grid) * grid.rows;
  const page = Math.min(grid.page, Math.max(0, Math.ceil(sorted.length / per) - 1));
  const panel = s.panels.find((p) => p.id === gridConfig(s, grid.id))?.pair;
  const want = new Set([...sorted.slice(page * per, (page + 2) * per).map((x) => x.key), ...(panel ? [panel] : [])]);
  return once(`${grid.id}:shown`, [sorted, [...want].join(","), byKey, loading(want) ? s.tracesLoaded : 0], () =>
    sorted.map((x) => (want.has(x.key) ? { ...x, curves: curvesFor(x.key) } : x)));
}

/** One pair's card without its curves: enough to order it. */
function lightOf(s: State, key: string, rows: StackRow[], o: CcgOptions, board: string | null): GridItem[] {
  const [session, ref, tgt] = splitPair(key);
  const d = s.data[session];
  if (!d) return [];
  const l = linkOf(d, ref, tgt);
  const [a, b] = [d.neurons[ref], d.neurons[tgt]];
  const held = heldRows(s, key, rows, board);
  const on = l ? held.filter((r) => r.segments.some((seg) => d.segLinks[seg]?.on[l.i])).length : 0;
  return [{
    key, session, ref, tgt, pair: `${a?.id}-${b?.id}`, ei: l?.ei ?? "E", title: `${session} #${a?.id} → #${b?.id}`, color: TYPE_COLORS[l?.type ?? ""] ?? "#888",
    strength: l?.strength ?? 0, on, groups: l?.groups ?? [], curves: [], n: o.extend ? 1 : held.filter((r) => r.segments.some((seg) => seg === "all" || d.segments.some((x) => x.name === seg))).length,
  }];
}

/** The rows a pair draws: a test's rows holding it, else the grid's. */
function heldRows(s: State, key: string, rows: StackRow[], board: string | null): StackRow[] {
  const st = board ? stackOf(board) : null;
  return st ? rowsWithPair(st.result, s.stats.values, key).map((i) => st.rows[i]!) : rows;
}

/** One pair's curves: a curve per row, or the extend unit's one trace; a pair the unit never computed draws none. *done* once nothing is loading. */
function pairCurves(s: State, key: string, rows: StackRow[], o: CcgOptions, board: string | null, thinOf?: (session: string, ref: number, tgt: number) => Thinning): Made {
  const [session, ref, tgt] = splitPair(key);
  const d = s.data[session];
  if (!d) return { curves: [], done: false };
  const l = linkOf(d, ref, tgt);
  const held = heldRows(s, key, rows, board);
  const cut = (c: GridCurve): GridCurve => (o.xlim ? { ...c, trace: windowed(c.trace, o.xlim) } : c);
  if (o.extend) {
    const ext = extendTraceOf(session, o.extend, ref, tgt);
    return { curves: ext ? [cut({ label: o.extend.split("|")[0]!, color: held[0]?.color ?? segCurveColor([], ""), trace: ext, segments: [] })] : [], done: ext !== undefined };
  }
  let done = true;
  const curves = held.flatMap((r) => {
    // a session draws the segments it has: the server reads a missing one as the whole session
    const segs = r.segments.filter((seg) => seg === "all" || d.segments.some((x) => x.name === seg));
    if (!segs.length) return [];
    const p = pairNormed(d, segs, ref, tgt, o.res, o.norms, o.method, thinOf?.(session, ref, tgt));
    if (p === undefined) done = false;
    // a fit is one segment's, in raw counts: summed rows, a subtracted baseline and a thinned draw have none; under a fit drawn alone only hand marks use it
    const alone = familyOf(o.method)?.alone;
    const asks = !thinOf && l && ((o.fit && !alone) || o.labelPeak || lagToolOn(o)) && segs.length === 1 && p;
    const one = asks ? heldFit(session, segs[0]!, ref, tgt, p.fitScale ?? 1) : undefined;
    if (asks && !one) done = false;
    // a hand-set peak's marks are lags: they draw under any method, resolution or norm, its template only where the fit would
    const fit = one && (!alone && o.res === "highres" && p!.fitScale !== null ? one : { fitted: false, confident: false, hand_label: one.hand_label && { ...one.hand_label, curve: null }, ...Object.fromEntries(hooks("marks").flat().map((m) => [m.field, one[m.field]])) });
    return p ? [cut({ label: r.name, color: r.color, trace: p.trace, fit, segments: segs })] : [];
  });
  return { curves, done };
}
