// A CCG grid: small CCG images of many pairs as one object in 3D, sorted and paged. No React, no three.
import type { Quat, Rule, Vec3 } from "./stats";
import { DEFAULT_CCG, panelCcg, type CcgOptions, type State } from "./store";
import { strongestFirst } from "./pairs";
import type { PairDetail, Trace } from "./types";
import { gridConfig, gridLegend, gridSource, gridStyle } from "./wires";

export type GridSort = "session" | "strength" | "on" | "ref" | "peak";
/** A sorter's orders: a grid's own, and three that read a stats card's line, x = curve, y = value: its fitted slope, its last minus first, and its rises minus falls. */
export type CoreSort = GridSort | "slope" | "net" | "steps" | "latency" | "width" | "distance";
export type SortBy = CoreSort | string;   // a module's sort keys besides
export type Trend = "slope" | "net" | "steps";
export const TRENDS: SortBy[] = ["slope", "net", "steps"];

export type ThinMode = "pre" | "post" | "both";
/** A thinning node: the CCGs of the grids cabled to it, each neuron thinned to its lowest rate where the pair is on, over the segments its grid draws; one draw at *seed*. */
export type ThinNode = { id: string; p: Vec3; q: Quat; s?: number; summon?: boolean; label?: string; mode: ThinMode; burstMs: number; draws: number; seed: number };
/** Orders the grids cabled to it; `reverse` flips the order; `frozen` locks each grid's pair order. */
export type SortNode = { id: string; p: Vec3; q: Quat; s?: number; summon?: boolean; label?: string; by: SortBy; reverse: boolean; frozen?: Record<string, string[]> };

/** A grid whose cards are lines: a stats view with two curves or more. */
export const trendable = (grid: CcgGrid, curves: number) => grid.view === "stats" && curves >= 2;

/** The least-squares line through a card's points, x its curve's place; null with fewer than two. */
export function fitLine(ys: (number | null)[]): { slope: number; at0: number } | null {
  const pts = ys.flatMap((y, x) => (y === null || !Number.isFinite(y) ? [] : [[x, y] as const]));
  if (pts.length < 2) return null;
  const [mx, my] = [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
  const slope = pts.reduce((a, [x, y]) => a + (x - mx) * (y - my), 0) / pts.reduce((a, [x]) => a + (x - mx) ** 2, 0);
  return { slope, at0: my - slope * mx };
}

/** How a card's line changes: its fitted slope, its last point minus its first, or its rising steps minus its falling ones. */
export function trendOf(ys: (number | null)[], by: Trend): number {
  if (by === "slope") return fitLine(ys)?.slope ?? NaN;
  const kept = ys.filter((y): y is number => y !== null && Number.isFinite(y));
  if (kept.length < 2) return NaN;
  return by === "net" ? kept.at(-1)! - kept[0]! : kept.slice(1).reduce((a, y, i) => a + Math.sign(y - kept[i]!), 0);
}

/** Pages past the first stack behind it; what it is cabled to lives in the wires. */
export type CcgGrid = {
  id: string; p: Vec3; q: Quat; s?: number; label?: string;
  cols: number; rows: number; sort: GridSort; segMode: "overlay" | "series"; axis: "x" | "y";
  segments: string[]; pairs: "shown" | "selected"; page: number; summon?: boolean;
  picking?: boolean;   // select mode: a click picks a card, a drag sweeps a run of them
  tray?: string;   // the set of trays it shares its source's pairs with; a pair may sit in several, once in each
  keys?: string[];   // the pairs this tray holds; the set's first tray has none and holds every pair but its `out`
  out?: string[];
  list?: boolean;   // one column, an info line beside each pair
  view?: string;   // "ccg"; stats: each card plots the pair's value per curve, as its linked test measures it; else a module's view
  metric?: string;   // the stats metric that view plots
  sameScale?: boolean;   // every card on one y range, the grid's whole
  layoutOpen?: boolean;   // its bar shows the layout settings
  collapsed?: boolean;   // folded to its title bar: builds no cards, so loads nothing
  ext?: Record<string, Record<string, unknown>>;   // each module's own fields, by its id; kept when it is absent
};

/** How one segment's curves draw on the grids cabled to a style node. */
export type CurveStyle = { label: string; color: string; width: number; alpha: number };

/** Its curves' order is the draw order: later ones lie on top. */
export type StyleNode = { id: string; p: Vec3; q: Quat; s?: number; summon?: boolean; curves: CurveStyle[]; label?: string };

export const CURVE_DEFAULT = { width: 1.4, alpha: 1 };

/** A curve as the grid's style node draws it, and its layer: unstyled curves lie under the styled ones. */
export function styledCurve<C extends { label: string; color: string }>(s: State, grid: CcgGrid, c: C): C & { width?: number; alpha?: number; layer: number } {
  const curves = s.styleNodes.find((n) => n.id === gridStyle(s, grid.id))?.curves ?? [];
  const i = curves.findIndex((x) => x.label === c.label);
  return i < 0 ? { ...c, layer: -1 } : { ...c, color: curves[i]!.color, width: curves[i]!.width, alpha: curves[i]!.alpha, layer: i };
}

/** A value a pick keeps between `lo` and `hi`: a pair's strength or CS, or a neuron's firing rate, in one segment. */
export type PairRange = { field: "strength" | "cs" | "rate"; segment: string; side: string; lo: number | null; hi: number | null };

/** A pair source: the server resolves its sessions, rules, states and ranges; pairs added by hand join them. */
export type PairNode = {
  id: string; p: Vec3; q: Quat; s?: number; summon?: boolean; label?: string;
  sessions: string[]; conn_types: string[]; segments: string[]; rules: Rule[]; states: string[]; ranges: PairRange[]; added: string[];
  draw: string[];   // the segments a grid it feeds draws, on in them or not
};

export const PICK_DEFAULTS = { sessions: [], conn_types: [], segments: [], rules: [], states: [], ranges: [], added: [], draw: ["all"] };

/** What the server resolves a node's pick from. */
export const pickQuery = (n: PairNode) => ({ sessions: n.sessions, conn_types: n.conn_types, segments: n.segments, rules: n.rules, states: n.states, ranges: n.ranges });

/** A node's pairs: its pick's, then the ones added by hand. */
export const nodePairs = (s: State, n: PairNode): string[] => [...new Set([...(s.picks[n.id] ?? []), ...n.added])];

/** The grid a CCG or legend panel sits on: the first one cabled to it, a derived tray as much as its set's first. */
export const dockedOn = (s: State, panel: string): string | undefined =>
  s.grids.find((g) => gridConfig(s, g.id) === panel || gridLegend(s, g.id) === panel)?.id;

/** The segments a grid draws: its pair filter's, else its own. */
export const gridSegments = (s: State, grid: CcgGrid): string[] => {
  const src = gridSource(s, grid.id);
  return s.pairNodes.find((n) => src === `node:${n.id}`)?.draw ?? grid.segments;
};

/** A grid draws with the options of the CCG panel cabled to it, the defaults without one. */
export const optionsOf = (s: State, grid: CcgGrid): CcgOptions => {
  const panel = gridConfig(s, grid.id);
  return panel ? panelCcg(s, panel) : DEFAULT_CCG;
};

export type GridCurve = { label: string; color: string; trace: Trace; fit?: PairDetail["fit"]; segments: string[]; compare?: Compared[] };

/** Another method's baseline drawn beside the curve's, on its own lags and norms; *dash* marks it apart. */
export type Compared = { label: string; ys: number[]; part: string; dash?: string };

export type GridItem = { key: string; session: string; ref: number; tgt: number; pair: string; ei: "E" | "I"; title: string; color: string; strength: number; on: number; groups: string[]; curves: GridCurve[]; n: number };   // n: the curves it draws once they are built

/** *trace* cut to the lags inside *xlim*. */
export function windowed(trace: Trace, [lo, hi]: [number | null, number | null]): Trace {
  const keep = trace.lags.flatMap((x, i) => (x >= (lo ?? -Infinity) && x <= (hi ?? Infinity) ? [i] : []));
  const cut = <T extends number[] | null | undefined>(ys: T) => (ys && keep.map((i) => ys[i]!)) as T;
  const acgs = trace.acgs && { ref: cut(trace.acgs.ref), tgt: cut(trace.acgs.tgt) };
  const overlays = trace.overlays && Object.fromEntries(Object.entries(trace.overlays).map(([k, ys]) => [k, cut(ys)]));
  return { lags: cut(trace.lags), ccg: cut(trace.ccg), baseline: cut(trace.baseline), p: cut(trace.p), pc: cut(trace.pc), acgs, ...(overlays && { overlays }), ...(trace.marks && { marks: trace.marks }) };
}

export const CELL = { w: 2.4, depth: 1.2, info: 4 };   // cells sit edge to edge

export const colsOf = (grid: CcgGrid) => (grid.list ? 1 : grid.cols);

/** The pairs a tray keeps: its own keys, or all but its `out`. */
export function trayKeys(s: State, grid: CcgGrid): { own: boolean; keys: Set<string> } {
  if (grid.keys) return { own: true, keys: new Set(grid.keys) };
  // first trays saved before copies existed left out whatever their siblings held
  return { own: false, keys: new Set(grid.out ?? s.grids.filter((g) => g.tray && g.tray === grid.tray && g.keys).flatMap((g) => g.keys!)) };
}

/** The trays in a grid's set, the first one first. */
export const traysOf = (s: State, grid: CcgGrid): CcgGrid[] => (grid.tray ? s.grids.filter((g) => g.tray === grid.tray).sort((a, b) => Number(Boolean(a.keys)) - Number(Boolean(b.keys))) : [grid]);


/** Order a grid's cards; a trend or ranked order reads *trend* (by pair key), the largest first, cards without one last. */
export function sortItems(items: GridItem[], sort: SortBy, sessions: string[], trend?: Map<string, number>, reverse = false): GridItem[] {
  const order = new Map(sessions.map((s, i) => [s, i]));
  const strong = strongestFirst(items);
  // the tallest bin as drawn: across its curves, inside the lag window
  const top = new Map(sort === "peak" ? items.map((x) => [x.key, Math.max(-Infinity, ...x.curves.flatMap((c) => c.trace.ccg.filter(Number.isFinite)))]) : []);
  const rise = (x: GridItem) => trend?.get(x.key) ?? NaN;
  const by: Record<CoreSort, (a: GridItem, b: GridItem) => number> = {
    session: (a, b) => (order.get(a.session) ?? 0) - (order.get(b.session) ?? 0) || a.ref - b.ref || a.tgt - b.tgt,
    strength: strong,
    on: (a, b) => b.on - a.on || strong(a, b),
    ref: (a, b) => a.ref - b.ref || a.tgt - b.tgt,
    peak: (a, b) => top.get(b.key)! - top.get(a.key)! || strong(a, b),
    slope: (a, b) => Number(Number.isNaN(rise(a))) - Number(Number.isNaN(rise(b))) || rise(b) - rise(a) || strong(a, b),
    net: (a, b) => by.slope(a, b),
    steps: (a, b) => by.slope(a, b),
    latency: (a, b) => by.slope(a, b),
    width: (a, b) => by.slope(a, b),
    distance: (a, b) => by.slope(a, b),
  };
  // a module's key ranks by its own value, as the trends do
  const sorted = [...items].sort(by[sort as CoreSort] ?? by.slope);
  return reverse ? sorted.reverse() : sorted;
}

/** A curve's peak over its baseline, its trough for an inhibitory pair: the peak's lag and its width at half height; NaN without one. */
export function peakShape(t: Trace, ei: string): { latency: number; width: number } {
  const ex = t.ccg.map((v, i) => (ei === "I" ? -1 : 1) * (v - t.baseline[i]!));
  let top = -1;
  ex.forEach((v, i) => v > (ex[top] ?? 0) && (top = i));
  if (top < 0) return { latency: NaN, width: NaN };
  let [lo, hi] = [top, top];
  while (lo > 0 && ex[lo - 1]! >= ex[top]! / 2) lo--;
  while (hi < ex.length - 1 && ex[hi + 1]! >= ex[top]! / 2) hi++;
  return { latency: t.lags[top]!, width: (hi - lo + 1) * (t.lags[1]! - t.lags[0]!) };
}

/** How far a pair's peak lag or width spreads across its curves, largest minus smallest; NaN under two curves with a peak. */
/** The pair's two neurons apart on the probe, in µm; NaN until its session is loaded. */
export function pairDistance(s: State, x: GridItem): number {
  const n = s.data[x.session]?.neurons;
  return n ? Math.hypot(n[x.ref]!.x - n[x.tgt]!.x, n[x.ref]!.y - n[x.tgt]!.y) : NaN;
}

export function shapeChange(x: GridItem, part: "latency" | "width"): number {
  const vs = x.curves.map((c) => peakShape(c.trace, x.ei)[part]).filter(Number.isFinite);
  return vs.length > 1 ? Math.max(...vs) - Math.min(...vs) : NaN;
}

/** One pair's footprint: a single image when overlaid, its curves side by side along the axis in series. */
export function cellSize(grid: CcgGrid, n: number, ratio: number): { w: number; h: number } {
  const k = grid.segMode === "series" ? Math.max(n, 1) : 1;
  return { w: CELL.w * (grid.axis === "x" ? k : 1), h: (CELL.w / ratio) * (grid.axis === "y" ? k : 1) };
}

/** The grid's front face, in its own frame: left edge at x 0, top edge at y 0. */
export function pageSize(grid: CcgGrid, n: number, ratio: number): { w: number; h: number } {
  const c = cellSize(grid, n, ratio);
  return { w: (grid.list ? CELL.info : 0) + colsOf(grid) * c.w, h: grid.rows * c.h };
}

/** The centre of slot *i* on a page. */
export function slotAt(grid: CcgGrid, n: number, i: number, ratio: number): [number, number] {
  const c = cellSize(grid, n, ratio);
  const [col, row] = [i % colsOf(grid), Math.floor(i / colsOf(grid))];
  return [(grid.list ? CELL.info : 0) + col * c.w + c.w / 2, -(row * c.h + c.h / 2)];
}
