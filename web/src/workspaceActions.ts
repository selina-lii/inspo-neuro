// Named workspaces: a project's space as arranged (open tests, boards, grids, ties, panels, networks), a file each on the server, saved as it changes.
import { addNetwork, fail, panelsFrom } from "./actions";
import { PICK_DEFAULTS, type CcgGrid, type PairNode, type SortNode, type StyleNode, type ThinNode } from "./core/grid";
import type { Tie } from "./core/stack";
import type { Board, Rule, StatsConfig } from "./core/stats";
import { initial, store, DEFAULT_NET, DEFAULT_PANELS, type CcgOptions, type Network, type SpacePanel, type State } from "./core/store";
import { remeasure } from "./sessionActions";
import { api } from "./io/api";
import { abandonLoads } from "./io/loading";
import { loadTies } from "./stackActions";
import { legacyWires } from "./wireActions";
import type { Wire } from "./core/wires";
import { loadStats } from "./statsActions";
import { beginLoad, endLoad, isCurrent, loadingSpace } from "./spaceLoad";
import { hooks } from "./ext";

type OldCopy = { id: string; segment: string; p: [number, number, number]; s?: number; input?: string | null };

export type WorkspaceDoc = {
  tests: { id: string; name: string; config: StatsConfig }[]; boards: Board[]; universal?: Rule[];
  view?: Partial<View>; ccg?: CcgOptions; grids?: CcgGrid[]; pairNodes?: PairNode[]; styleNodes?: StyleNode[]; sortNodes?: SortNode[]; thinNodes?: ThinNode[]; cells?: string[]; ties?: Tie[]; wires?: Wire[]; panels?: SpacePanel[]; nets?: Network[];
  // saved while there was an open session: its network ("main") and its copies, per session
  session?: string; networks?: Record<string, OldCopy[]>; mainHidden?: Record<string, boolean>; mainAt?: Record<string, [number, number, number]>;
};

let doc: WorkspaceDoc = { tests: [], boards: [] };
let timer = 0;
let pending: (() => void) | null = null;
let refs: unknown[] = [];

// what the viewer sets stays in its workspace: another opens with its own, else the defaults, never the last one's
const VIEW = ["ccg", "objectScale", "cardScale", "stackCards", "shownThemes", "cables", "pairOrder", "tieOnAdd"] as const;
type View = Pick<State, (typeof VIEW)[number]>;
const viewOf = (s: State): View => Object.fromEntries(VIEW.map((k) => [k, s[k]])) as View;

// the stats workspace this replaced carries only tests and boards: the rest was kept in this browser
function legacy<T>(key: string, fallback: T): T {
  if (doc.grids) return fallback;
  try {
    return (JSON.parse(window.localStorage.getItem(`neuromap:${key}`) ?? "null") as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}

const watched = () => {
  const s = store.get();
  return [s.workspace, ...VIEW.map((k) => s[k]), s.stats.tests, s.stats.boards, s.stats.universal, s.grids, s.pairNodes, s.styleNodes, s.sortNodes, s.thinNodes, s.cells, s.ties, s.wires, s.panels, s.networks];
};

function flush(): void {
  window.clearTimeout(timer);
  pending?.();
  pending = null;
}

store.subscribe(() => {
  const s = store.get();
  const now = watched();
  if (loadingSpace() || !s.workspace || now.every((x, i) => x === refs[i])) return;
  refs = now;
  doc = {
    tests: s.stats.tests.map((t) => ({ id: t.id, name: t.name, config: t.config })), boards: s.stats.boards, universal: s.stats.universal, view: viewOf(s),
    grids: s.grids, pairNodes: s.pairNodes, styleNodes: s.styleNodes, sortNodes: s.sortNodes, thinNodes: s.thinNodes, cells: [...s.cells], ties: s.ties, wires: s.wires, panels: s.panels, nets: s.networks,
  };
  const [name, body] = [s.workspace, doc];
  window.clearTimeout(timer);
  pending = () => void api.saveWorkspace(name, body).catch(fail);
  timer = window.setTimeout(flush, 600);
});

/** A workspace saved with an open session: its network becomes network "main" and its copies networks in their
 * segments, each with its config panel; what fed them (a grid, a tie) still does. */
function migrated(old: WorkspaceDoc, sessions: string[]): { nets: Network[]; wires: Wire[]; panels: SpacePanel[] } {
  // the project's sessions may not be known yet: the one it was saved with stands until they are
  const session = old.session && (!sessions.length || sessions.includes(old.session)) ? old.session : sessions[0]!;
  const at = old.mainAt?.[session] ?? [0, 0, 0];
  const copies = (old.networks?.[session] ?? []).map(({ input: _, ...n }) => n);
  const nets: Network[] = [
    ...(old.mainHidden?.[session] ? [] : [{ id: "main", p: at, config: DEFAULT_NET }]),
    ...copies.map((c) => ({ id: c.id, p: c.p, s: c.s, config: { ...DEFAULT_NET, segment: c.segment } })),
  ];
  const panels = nets.map((n): SpacePanel => ({ id: `net-${n.id}`, kind: "network", w: 420, h: 520 }));
  return { nets, panels, wires: nets.map((n) => ({ from: `panel:net-${n.id}`, to: `net:${n.id}` })) };
}

export async function openWorkspace(name: string): Promise<void> {
  flush();
  abandonLoads();
  const load = beginLoad(name);
  try {
    const got = await api.workspace(name);
    if (!isCurrent(load)) return;
    doc = got;
    const { sessions, project } = store.get();
    const grids: (CcgGrid & Record<string, unknown>)[] = doc.grids ?? legacy(`grids:${project}`, []);
    toExt(doc, grids);
    // a workspace from before the wires kept them on the grids and network copies
    const wires = doc.wires ?? legacyWires(grids, Object.values(doc.networks ?? {}).flat());
    const old = doc.nets ? null : migrated({ ...doc, wires }, sessions);
    const saved = { ...(doc.ccg && { ccg: doc.ccg }), ...doc.view };
    const view = { ...viewOf(initial), ...saved, ccg: { ...initial.ccg, ...saved.ccg } };
    const renorm = view.ccg.norms.join() !== store.get().ccg.norms.join();
    store.set({
      ...view, workspace: name, picked3: null, playback: null, labelDraft: null, selection: { neurons: new Set(), links: new Set() }, networks: doc.nets ?? old!.nets,
      panels: [...panelsFrom(doc.panels ?? legacy("panels", undefined)), ...(old?.panels ?? [])], wires: [...wires, ...(old?.wires ?? [])],
      grids: grids.map(({ source: _s, config: _c, legend: _l, style: _y, ...g }) => g as CcgGrid),
      // nodes saved as filters of another source take a pick's fields
      pairNodes: (doc.pairNodes ?? legacy(`pairNodes:${project}`, [])).map((n) => ({ ...PICK_DEFAULTS, ...n })), picks: {}, styleNodes: doc.styleNodes ?? [], sortNodes: doc.sortNodes ?? [], thinNodes: doc.thinNodes ?? [], cells: new Set(doc.cells ?? []),
    });
    if (renorm) remeasure();
    void loadStats(doc, load);
    loadTies(doc.ties ?? legacy(`ties:${project}`, []));
  } catch (error) {
    fail(error);
  } finally {
    if (isCurrent(load)) refs = watched();
    endLoad(load);
  }
}

/** Each module's fields an older workspace kept on its options and grids, moved into the module's ext. */
function toExt(d: WorkspaceDoc, grids: Record<string, unknown>[]): void {
  const ms = hooks("migrate");
  for (const o of [d.ccg, d.view?.ccg, ...(d.panels ?? []).map((p) => p.ccg)]) if (o) for (const m of ms) m.ccg?.(o as Record<string, unknown>);
  for (const g of grids) for (const m of ms) m.grid?.(g);
}

const BLANK: WorkspaceDoc = { tests: [], boards: [], grids: [], pairNodes: [], ties: [], nets: [] };

/** A new workspace, "untitled N": one empty network and its config panel with the default panels, or nothing in it. */
export async function newWorkspace(empty = false): Promise<void> {
  await openNew((n) => `untitled ${n}`, empty ? { ...BLANK, panels: DEFAULT_PANELS.map((p) => ({ ...p, closed: true })) } : BLANK);
  if (!empty) addNetwork();
}

/** The open workspace as it is now, under "<name> copy", opened. */
export function duplicateWorkspace(): Promise<void> {
  const from = store.get().workspace!;
  flush();
  return openNew((n) => `${from} copy${n > 1 ? ` ${n}` : ""}`, doc);
}

/** Save *body* under the first free name *names* gives, and open it. */
async function openNew(names: (n: number) => string, body: WorkspaceDoc): Promise<void> {
  abandonLoads();
  const taken = new Set(store.get().workspaces);
  let n = 1;
  while (taken.has(names(n))) n++;
  await api.saveWorkspace(names(n), body);
  store.set({ workspaces: [names(n), ...store.get().workspaces] });
  await openWorkspace(names(n));
}

/** The names on disk now: another tab or a cleanup may have changed them. */
export async function refreshWorkspaces(): Promise<void> {
  store.set({ workspaces: (await api.workspaces()).names });
}

export async function renameWorkspace(to: string): Promise<void> {
  const from = store.get().workspace!;
  flush();
  try {
    await api.renameWorkspace(from, to);
    store.set({ workspace: to, workspaces: store.get().workspaces.map((x) => (x === from ? to : x)) });
  } catch (error) {
    fail(error);
  }
}

/** Delete a workspace (the server keeps a backup); deleting the open one opens the next, or a new one. */
export async function deleteWorkspace(name: string): Promise<void> {
  if (name === store.get().workspace) [pending, refs] = [null, watched()];
  try {
    await api.deleteWorkspace(name);
    const rest = store.get().workspaces.filter((x) => x !== name);
    store.set({ workspaces: rest });
    if (name === store.get().workspace) await (rest[0] ? openWorkspace(rest[0]) : newWorkspace());
  } catch (error) {
    fail(error);
  }
}
