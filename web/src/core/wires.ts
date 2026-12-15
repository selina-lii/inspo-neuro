// Every cable in the space as one directed wire, source port → target port; what a wire does follows from its two ends.
// Grids' sources, configs, legends and styles, networks' inputs, configs and panels are stored here; ties, feeds and the stats editor's
// cable are read from the ties, the fed rows and the active test, which already hold them; a tray set's links, from its trays.
import type { State } from "./store";
import { panelKind as kindEntry } from "../panelKinds";
import { traysOf } from "./grid";

/** "kind:id": board, grid, net, node, style, sort, thin or panel. */
export type Port = string;
export type Wire = { from: Port; to: Port };
export type Role = "pairs" | "config" | "legend" | "style" | "sort" | "thin" | "input" | "tie" | "feed" | "edit" | "tray" | "list";

const kindOf = (p: Port) => p.slice(0, p.indexOf(":"));
export const idOf = (p: Port) => p.slice(p.indexOf(":") + 1);
/** Whether panel *kind* has a cable port. */
export const ported = (kind: string) => !!kindEntry(kind)?.ported;
const panelKind = (s: State, p: Port) => (kindOf(p) === "panel" ? s.panels.find((x) => x.id === idOf(p))?.kind : undefined);

/** What a wire from *from* to *to* does; null when those two ends do not connect that way round. */
export function roleOf(s: State, from: Port, to: Port): Role | null {
  const [f, t] = [kindOf(from), kindOf(to)];
  if (t === "grid") {
    if (f === "board" || f === "node" || f === "net") return "pairs";
    if (f === "style") return "style";
    if (f === "sort") return "sort";
    if (f === "thin") return "thin";
    if (panelKind(s, from) === "ccg") return "config";
    if (f === "grid") return "tray";
  }
  if (kindEntry(panelKind(s, to) ?? "")?.pairs && f === "node") return "pairs";
  if (f === "grid") {
    if (t === "board") return "feed";
    if (t === "net") return "input";
    if (panelKind(s, to) === "legend") return "legend";
  }
  if (t === "net") {
    if (f === "node") return "input";
    if (f === "board") return "tie";
    if (panelKind(s, from) === "network") return "config";
  }
  if (f === "net") {
    if (panelKind(s, to) === "pairs") return "list";
    if (panelKind(s, to) === "legend") return "legend";
  }
  if (panelKind(s, from) === "stats" && t === "board") return "edit";
  return null;
}

/** Every wire, stored and read off the objects that hold them. */
export function wiresOf(s: State): (Wire & { role: Role })[] {
  const fed = s.stats.tests.flatMap((t) => [...new Set(t.config.rows.flatMap((r) => (r.fed ? [r.fed] : [])))].map((g) => ({ from: `grid:${g}`, to: `board:${t.id}`, role: "feed" as const })));
  return [
    ...s.wires.map((w) => ({ ...w, role: roleOf(s, w.from, w.to)! })).filter((w) => w.role),
    ...s.ties.map((t) => ({ from: `board:${t.board}`, to: `net:${t.network}`, role: "tie" as const })),
    ...fed,
    ...(s.stats.active ? [{ from: "panel:stats", to: `board:${s.stats.active}`, role: "edit" as const }] : []),
    ...s.grids.flatMap((g) => {
      const first = traysOf(s, g)[0]!;
      return first === g ? [] : [{ from: `grid:${first.id}`, to: `grid:${g.id}`, role: "tray" as const }];
    }),
  ];
}

/** The other end of the stored wire at *port* in *role*: a grid's source, config, style or legend, a network's input. */
function endOf(s: State, port: Port, role: Role): Port | null {
  const w = s.wires.find((x) => (x.to === port || x.from === port) && roleOf(s, x.from, x.to) === role);
  return w ? (w.to === port ? w.from : w.to) : null;
}
const endId = (s: State, port: Port, role: Role) => {
  const end = endOf(s, port, role);
  return end && idOf(end);
};

/** The ports of *grid*'s tray set: itself alone when it is in none. */
export const traySet = (s: State, grid: string): Port[] => {
  const g = s.grids.find((x) => x.id === grid);
  return g ? traysOf(s, g).map((x) => `grid:${x.id}`) : [`grid:${grid}`];
};

/** A grid's pair source port ("board:…", "node:…" or "net:…"), or null: a tray set has one, the last cabled into any of its trays. */
export const gridSource = (s: State, grid: string): Port | null => {
  const set = traySet(s, grid);
  return [...s.wires].reverse().find((w) => set.includes(w.to) && roleOf(s, w.from, w.to) === "pairs")?.from ?? null;
};
export const gridConfig = (s: State, grid: string) => endId(s, `grid:${grid}`, "config");
export const gridStyle = (s: State, grid: string) => endId(s, `grid:${grid}`, "style");
export const gridThin = (s: State, grid: string) => endId(s, `grid:${grid}`, "thin");
export const gridSorter = (s: State, grid: string) => endId(s, `grid:${grid}`, "sort");
export const gridLegend = (s: State, grid: string) => endId(s, `grid:${grid}`, "legend");
/** A network's inputs in cabling order: grids and pair nodes, then its tied board. */
export const netInputs = (s: State, net: string): Port[] => [
  ...s.wires.filter((w) => w.to === `net:${net}` && roleOf(s, w.from, w.to) === "input").map((w) => w.from),
  ...s.ties.filter((t) => t.network === net).map((t) => `board:${t.board}`),
];

/** A grid's, pair node's or board's name. */
export function portName(s: State, p: Port): string {
  const [k, id] = [kindOf(p), idOf(p)];
  const name = k === "grid" ? s.grids.find((g) => g.id === id)?.label : k === "node" ? s.pairNodes.find((n) => n.id === id)?.label : s.stats.tests.find((t) => t.id === id)?.name;
  return name || (k === "node" ? "pair filter" : `${k} ${id}`);
}
/** The pair filter cabled into a pixel board, or null. */
export const panelSource = (s: State, panel: string): Port | null => endOf(s, `panel:${panel}`, "pairs");
export const netConfig = (s: State, net: string) => endId(s, `net:${net}`, "config");
/** The network a network config, pair list or legend panel is cabled to. */
export const panelNet = (s: State, panel: string): string | null => {
  const w = s.wires.find((x) => (x.to === `panel:${panel}` || x.from === `panel:${panel}`) && ["config", "list", "legend"].includes(roleOf(s, x.from, x.to) ?? "") && (x.from.startsWith("net:") || x.to.startsWith("net:")));
  return w ? idOf(w.from.startsWith("net:") ? w.from : w.to) : null;
};
