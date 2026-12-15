// What a network or grid draws from its input (a grid, a pair node, a tied stats board), ties, row playback, and 3D picks.
import { closePanel, removeNetwork } from "./actions";
import { closeTest, moveBoard } from "./statsActions";
import { cutCable, removeGrid } from "./gridActions";
import { isNode, NODE_KINDS } from "./nodeKinds";
import { stackRows, testSessions, type StackRow, type Tie } from "./core/stack";
import { shownResult, type Quat, type StatsResult, type StatsTest, type Vec3 } from "./core/stats";
import { store, type Picked3 } from "./core/store";
import { nodePairs, trayKeys, type CcgGrid } from "./core/grid";
import { gridSource, idOf, netInputs, type Port } from "./core/wires";
import { setNetConfig } from "./actions";
import { undo } from "./history";
import { same3, selection3 } from "./core/select";
import { pointer } from "./ui/galaxy/pointer";

export const setTies = (ties: Tie[]) => store.set({ ties });

/** The workspace's ties whose boards and networks are open; called once its boards are back. */
export function loadTies(saved: Tie[]): void {
  const s = store.get();
  const boards = new Set(s.stats.boards.map((b) => b.id));
  // a board stays where it was left: only a new tie places it
  store.set({ ties: saved.filter((t) => boards.has(t.board) && s.networks.some((n) => n.id === t.network)).map(({ fresh: _, ...t }) => t) });
}

/** A board becomes one of a network's inputs; a network takes one board, a board feeds one network. */
export function tie(board: string, network: string, owned = false): void {
  const s = store.get();
  const was = s.ties.find((t) => t.board === board);
  if (was?.owned && was.network !== network) removeNetwork(was.network);
  setTies([...store.get().ties.filter((t) => t.board !== board && t.network !== network), { board, network, fresh: true, owned: owned || (was?.owned && was.network === network) }]);
  colourByInput(network);
}

/** A network's links take their inputs' colours once it has two. */
export function colourByInput(network: string): void {
  const net = store.get().networks.find((n) => n.id === network)!;
  if (netInputs(store.get(), network).length > 1 && net.config.linkColor.kind !== "input") setNetConfig(network, { linkColor: { ...net.config.linkColor, kind: "input" } });
}

/** Boards still being placed on their networks stay where they are now. */
export const settleTies = (board?: string) => store.get().ties.filter((t) => t.fresh && (!board || t.board === board)).forEach((t) => arranged(t.board));

export function arranged(board: string): void {
  const at = store.get().stats.boards.find((b) => b.id === board)!.pose.p;
  setTies(store.get().ties.map((t) => (t.board === board ? { ...t, fresh: undefined, at } : t)));
}

/** The board alone moves by its title bar: its tie's reference point moves too, so the layers it brought in stay. */
export function slideBoard(board: string, p: Vec3, q: Quat): void {
  const old = store.get().stats.boards.find((b) => b.id === board)!.pose.p;
  moveBoard(board, { p, q });
  setTies(store.get().ties.map((t) => (t.board === board && t.at ? { ...t, at: t.at.map((v, i) => v + p[i]! - old[i]!) as Vec3 } : t)));
}

export function untie(board: string): void {
  const t = store.get().ties.find((x) => x.board === board);
  setTies(store.get().ties.filter((x) => x.board !== board));
  if (t?.owned) removeNetwork(t.network);
  if (store.get().playback?.board === board) stopPlayback();
}

let timer = 0;

export function playRows(board: string): void {
  const pb = store.get().playback;
  const ms = pb?.ms ?? 1200;
  store.set({ playback: { board, row: pb?.board === board ? pb.row : 0, playing: true, ms } });
  window.clearInterval(timer);
  timer = window.setInterval(() => stepRow(1), ms);
}

export function pausePlayback(): void {
  window.clearInterval(timer);
  const pb = store.get().playback;
  if (pb) store.set({ playback: { ...pb, playing: false } });
}

export function stopPlayback(): void {
  window.clearInterval(timer);
  store.set({ playback: null });
}

export function stepRow(d: number, board?: string): void {
  const pb = store.get().playback ?? (board ? { board, row: -d, playing: false, ms: 1200 } : null);
  const n = pb && stackOf(pb.board)?.rows.length;
  if (!pb || !n) return;
  store.set({ playback: { ...pb, row: (((pb.row + d) % n) + n) % n } });
}

export function setPlaybackSpeed(ms: number): void {
  const pb = store.get().playback;
  if (!pb) return;
  store.set({ playback: { ...pb, ms } });
  if (pb.playing) playRows(pb.board);
}

/** What a tied board's network is built from: its test, the result it shows, the sessions and rows. */
export function stackOf(board: string): { test: StatsTest; result: StatsResult; sessions: string[]; rows: StackRow[] } | null {
  const { stats } = store.get();
  const test = stats.tests.find((t) => t.id === board);
  const b = stats.boards.find((x) => x.id === board);
  const full = test?.results.find((r) => r.resolution === b?.res) ?? test?.results[0];
  if (!test || !full || !stats.options) return null;
  // a row the board hides is gone from all it feeds too
  const result = shownResult(full, b?.hidden);
  return { test, result, sessions: testSessions(result, stats.values), rows: stackRows(result, test.config, stats.options) };
}

/** Every pair ("session|ref|tgt") a board's shown result holds. */
const boardKeys = (board: string): string[] | null => {
  const st = stackOf(board);
  return st && [...new Set(st.result.rows.flatMap((r) => r.ids.flatMap((v) => store.get().stats.values[v]?.pair ?? [])))];
};

/** A grid's own pairs ("session|ref|tgt"): its source's, then its tray's share; a derived tray holds its own whatever the source passes. */
export function gridPairs(grid: CcgGrid, seen = new Set<string>()): string[] | null {
  const s = store.get();
  const [kind, id] = (gridSource(s, grid.id) ?? ":").split(":") as [string, string];
  const tray = trayKeys(s, grid);
  if (tray.own && kind !== "board") return [...tray.keys];
  const node = kind === "node" ? s.pairNodes.find((n) => n.id === id) : undefined;
  const fromNet = kind === "net" ? netKeys(id, seen) : null;
  const all = kind === "board" ? boardKeys(id) : node ? nodePairs(s, node) : fromNet && (grid.pairs === "selected" ? fromNet.filter((k) => s.selection.links.has(k)) : fromNet);
  return all && all.filter((k) => tray.keys.has(k) === tray.own);
}

/** Each of a network's inputs with the pairs ("session|ref|tgt") it gives. */
export function netInputKeys(network: string, seen = new Set<string>()): [Port, string[]][] {
  // a loop of grids and networks stops at the network it started from
  if (seen.has(network)) return [];
  const s = store.get();
  const inner = new Set([...seen, network]);
  return netInputs(s, network).map((p) => [p, portKeys(p, inner) ?? []]);
}

/** The pairs ("session|ref|tgt") a board, pair node, grid or network gives. */
export function portKeys(p: Port, seen = new Set<string>()): string[] | null {
  const s = store.get();
  const [kind, id] = [p.slice(0, p.indexOf(":")), idOf(p)];
  const node = kind === "node" ? s.pairNodes.find((n) => n.id === id) : undefined;
  const grid = kind === "grid" ? s.grids.find((g) => g.id === id) : undefined;
  return kind === "board" ? boardKeys(id) : kind === "net" ? netKeys(id, seen) : node ? nodePairs(s, node) : grid ? gridPairs(grid, seen) : null;
}

/** A network's pairs ("session|ref|tgt"), every input's in turn; null with nothing cabled in. */
export function netKeys(network: string, seen = new Set<string>()): string[] | null {
  const all = netInputKeys(network, seen);
  return all.length ? [...new Set(all.flatMap(([, k]) => k))] : null;
}

/** Pairs ("session|ref|tgt") as "ref-tgt" by session, in order. */
export function netPairs(keys: string[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const k of keys) {
    const [session, r, t] = k.split("|") as [string, string, string];
    out.set(session, (out.get(session) ?? new Set()).add(`${r}-${t}`));
  }
  return out;
}

/** Delete whatever is selected in 3D: close a board's test or a panel, remove a network, cut a cable. */
export function deletePicked(): void {
  const all = selection3(store.get());
  if (!all.length) return;
  store.set({ picked3: null, more3: [], toast: { text: `Removed ${all.length > 1 ? `${all.length} objects` : all[0]!.kind}`, undo } });
  all.forEach(remove3);
}

/** Remove one object: close a test or panel, remove a network with its ties, cut a cable. */
export function remove3(p: Picked3): void {
  if (p.kind === "board") closeTest(p.id);
  else if (p.kind === "panel") closePanel(p.id);
  else if (p.kind === "tie") untie(p.id);
  else if (p.kind === "cable") cutCable(p.id);
  else if (isNode(p.kind)) NODE_KINDS[p.kind].remove(p.id);
  else if (p.kind === "grid") removeGrid(p.id);
  else {
    for (const t of store.get().ties.filter((x) => x.network === p.id)) untie(t.board);
    removeNetwork(p.id);
  }
}

/** Select an object in 3D; it stays selected until another is, or Escape; with Shift held it joins or leaves the selection. */
export const pick3 = (kind: Picked3["kind"], id: string) => {
  const s = store.get();
  const p = { kind, id };
  if (pointer.shift && s.picked3) {
    const all = selection3(s);
    const rest = all.some((x) => same3(x, p)) ? all.filter((x) => !same3(x, p)) : [...all, p];
    return void store.set({ picked3: rest[0] ?? null, more3: rest.slice(1), gizmo: false });
  }
  const cur = s.picked3;
  if (cur?.kind !== kind || cur.id !== id) store.set({ picked3: p, more3: [], gizmo: false });
};
