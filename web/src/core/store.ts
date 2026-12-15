// One store holds the app state; views derive from it through useSyncExternalStore.
import type { Playback, Tie } from "./stack";
import { EMPTY_STATS, type Pose, type Quat, type StatsState } from "./stats";
import type { FitJobs, GroupMeta } from "./types";
import type { SessionData } from "./session";
import type { CcgGrid, PairNode, SortNode, StyleNode, ThinNode } from "./grid";
import type { Wire } from "./wires";
import { families } from "../ext";
import type { BoardColor } from "../ui/panel/PixelBoard";

/** An object in the 3D space that can be selected and deleted: a tie is its board's id. */
export type Picked3 = { kind: "board" | "panel" | "network" | "tie" | "grid" | "cable" | "node" | "style" | "sort" | "thin"; id: string };   // a cable's id: "<what>|<grid>[|<test>]", see cutCable

export type Toast = { text: string; undo?: () => void } | null;

/** How links are coloured: by type, by strength in the network's segment, by change from `a` to `b`, or by on/off in `a` vs `b`. */
export type LinkColor = { kind: "type" | "strength" | "change" | "onoff" | "group" | "ends" | "input"; a: string; b: string };

/** What a link's dash and width stand for. */
export type LinkEncoding = { dash: "uncertain" | "off" | "unselected" | "none"; width: "strength" | "constant"; measure: "excess" | "cs" };

export type NetLayout = "physical" | "embedding" | "axes";

/** Everything a network's config panel sets. */
export type NetConfig = {
  segment: string; layout: NetLayout; axes: { x: string; y: string }; zMetric: string; spacing: number;
  neuronColor: string;   // 'type', 'random', 'area', 'rate:<seg>', 'ratio:<a>/<b>', 'spec:<name>', 'specv:<name>', 'place:<seg>'
  linkColor: LinkColor; encoding: LinkEncoding; linkAlpha: number; onOnly: boolean;
  cards: "focused" | "selected" | "shown";   // which of its pairs carry a CCG card
  inputColors?: Record<string, string>;   // by input port
};

/** A neuron network: the pairs cabled into it, a layer per session they span. *p* is its centre in the scene. */
export type Network = { id: string; label?: string; p: [number, number, number]; q?: Quat; s?: number; config: NetConfig; summon?: boolean; solo?: string };   // summon: bring it in front of the camera; solo: the one session layer shown

/** A panel in 3D at its pose; w and h in pixels. */
export type SpacePanel = { id: string; kind: string; w: number; h: number; collapsed?: boolean; closed?: boolean; pose?: Pose; summon?: boolean; ccg?: CcgOptions; pair?: string | null; board?: { session?: string; color: BoardColor; win?: number }; ext?: Record<string, Record<string, unknown>> };   // summon: bring it in front of the camera; ccg: an added CCG panel's own options; pair: "session|ref|tgt" last clicked in a grid it configures

export const CORE_METHODS = ["conv", "tailed", "global", "jitter"] as const;
export type BaselineMethod = string;   // a core method, a module's, or none: no strength, nothing loaded for it

/** The method picker's list: the core methods, every module's, then none. */
export const baselineMethods = (): BaselineMethod[] => [...CORE_METHODS, ...families().flatMap((f) => f.ids), "none"];

/** The CCG plot's options, as in the Qt panel; `norms` follow NeuroPy's NormalizeBy names and order. */
export type CcgOptions = {
  res: "lowres" | "highres"; ccg: boolean; baseline: boolean; acgRef: boolean; acgTgt: boolean; fit: boolean; line: boolean; window: boolean;
  method?: BaselineMethod;   // whose baseline the CCG draws: the Qt panel's methods; conv when unset
  p: boolean; pc: boolean; wf: boolean; jitter: boolean; norms: string[];
  extend: string;   // '' = the stored CCG; else '<name>|<window_ms>|<bin_ms>|<segment>' of a stored extend unit
  ratio: number;   // plot width over height, for the panel and its grid's cards
  trendLine: boolean;   // a stats card's fitted line, dashed
  labelPeak?: boolean;   // a click on a pair's plot or card sets its peak's centre, the next its edge
  hideZero?: boolean;   // the dashed line at 0 ms
  xlim?: [number | null, number | null];   // the lags (ms) the plot and its grids' cards show and scale to, null an open end
  colors?: Record<string, string>;   // per part (an option's key, or "ccg" / "zero"): its colour over the default
  randomColors?: boolean;   // every curve and part a colour of its own, the same each draw
  cs?: CsSettings;   // how strength is measured; unset fields keep NeuroPy's DisplayConfig defaults
  ext?: Record<string, Record<string, unknown>>;   // each module's own options, by its id; kept when it is absent
};

/** Connection-strength settings, named as NeuroPy's DisplayConfig fields so they pass to it as they are. */
export type CsSettings = { cs_metric?: "STG" | "JBSI"; test_window?: [number, number]; cs_nonneg?: boolean; cs_offzero?: boolean; cs_tail_extend?: string };

/** What is in focus: a pair or a neuron of a session, clicked on network *net* when it came from one. */
export type Focus = { kind: "pair"; session: string; ref: number; tgt: number; net?: string } | { kind: "neuron"; session: string; idx: number; net?: string } | null;

export type State = {
  project: string | null;
  projects: string[];
  projectLabels: Record<string, string>;   // display name per project folder
  workspace: string | null;   // the named arrangement of the project's space that is open
  workspaces: string[];
  picker: boolean;   // the project picker is up over an open project
  tool: string | null;   // the module whose launch screen is up
  sessions: string[];
  pairGroups: string[];
  neuronGroups: string[];
  groupMeta: Record<string, GroupMeta>;
  pairOrder: "strength" | "ref" | "type";   // the pair list's order, which the arrow keys step through
  data: Record<string, SessionData>;   // per session, loaded the first time anything shows it
  missingFits: string[];   // "session|segment" peak-fit blocks a view asked for that aren't stored, until the viewer answers
  fitJobs: FitJobs | null;   // blocks the server is fitting
  tracesLoaded: number;   // bumped as CCG traces land in io/traces, which holds them outside the store
  shownThemes: string[];
  cables: boolean;
  sweep: { on: boolean; open: Set<string> };   // minesweeper mode, "session|idx": each clicked neuron opens its neighbours too
  networks: Network[];
  objectScale: number;   // size of the objects placed in 3D (boards, panels, CCG cards), together
  cardScale: number;   // the CCG cards' own size, on top of objectScale
  ties: Tie[];   // stats boards cabled into a network: its input is the test's pairs
  wires: Wire[];   // the stored cables: grids' sources, configs, legends and styles, networks' inputs and panels
  stackCards: "picked" | "all";   // on a tied network, overlay cards for the picked pair or every pair in the test
  playback: Playback | null;
  picked3: Picked3 | null;   // the object selected in 3D: what Delete removes
  gizmo: boolean;   // the selection carries its transform gizmo: G toggles it
  more3: Picked3[];   // the rest of a shift-click selection; picked3 leads it
  grids: CcgGrid[];   // CCG grids placed in 3D
  pairNodes: PairNode[];   // pair sources cabled to grids and networks
  picks: Record<string, string[]>;   // per pair node, the pairs its pick resolved to
  styleNodes: StyleNode[];   // curve styles cabled to grids
  thinNodes: ThinNode[];   // spike thinning cabled to grids
  sortNodes: SortNode[];   // sorters cabled to grids
  tieOnAdd: boolean;   // a stats test added to the space brings in its networks: a network of its own, tied to its board
  unsaved: number;   // edits the server holds in memory, not yet written
  panels: SpacePanel[];
  ccg: CcgOptions;
  selection: { neurons: Set<string>; links: Set<string> };   // "session|idx" and "session|ref|tgt"
  cells: Set<string>;   // grid cells picked with shift or ⌘, "session|ref|tgt": hotkeys act on them
  focus: Focus;
  ext: Record<string, Record<string, unknown>>;   // each module's own app state, by its id
  toast: Toast;
  labelDraft: { key: string; center: number } | null;   // a peak label's centre, awaiting its edge
  busy: string | null;
  error: string | null;
  stats: StatsState;
};

/** An object's title text in world units at scale 1 (0.24-high label lines, the font 0.72 of that): every title matches it. */
export const TITLE_FONT = 0.24 * 0.72;

/** World units per panel pixel in 3D: a panel's 12px title as tall as an object's. */
export const PANEL_PX = TITLE_FONT / 12;

export const DEFAULT_CCG: CcgOptions = { res: "highres", ccg: true, baseline: true, acgRef: false, acgTgt: false, fit: true, line: false, window: true, p: false, pc: false, wf: false, jitter: false, norms: [], extend: "", ratio: 380 / 220, trendLine: false };

/** A CCG panel's options: the first panel's are the app's own, an added panel keeps its own; a gone panel gives the defaults. */
export const panelCcg = (s: State, id: string): CcgOptions => (id === "ccg" ? s.ccg : s.panels.find((p) => p.id === id)?.ccg ?? DEFAULT_CCG);

export const DEFAULT_NET: NetConfig = {
  segment: "all", layout: "physical", axes: { x: "rate", y: "out strength" }, zMetric: "log rate", spacing: 1, neuronColor: "type",
  linkColor: { kind: "type", a: "pre", b: "maze" }, encoding: { dash: "uncertain", width: "strength", measure: "excess" }, linkAlpha: 1, onOnly: false, cards: "selected",
};

export const DEFAULT_PANELS: SpacePanel[] = [
  { id: "ccg", kind: "ccg", w: 440, h: 330 },
  { id: "details", kind: "details", w: 430, h: 760 },
  { id: "pairs", kind: "pairs", w: 330, h: 760 },
  { id: "stats", kind: "stats", w: 760, h: 520, collapsed: true },
  { id: "legend", kind: "legend", w: 560, h: 150 },
  { id: "metadata", kind: "metadata", w: 300, h: 150, collapsed: true },
  { id: "board", kind: "board", w: 400, h: 480, closed: true },
];

export const initial: State = {
  project: null,
  projects: [],
  projectLabels: {},
  workspace: null,
  workspaces: [],
  picker: false,
  tool: null,
  sessions: [],
  pairGroups: [],
  neuronGroups: [],
  groupMeta: {},
  pairOrder: "strength",
  data: {},
  missingFits: [],
  fitJobs: null,
  tracesLoaded: 0,
  shownThemes: ["paradigm", "brainstates"],
  cables: true,
  sweep: { on: false, open: new Set() },
  networks: [],
  objectScale: 0.6,
  cardScale: 1,
  ties: [],
  wires: [],
  stackCards: "picked",
  playback: null,
  picked3: null,
  gizmo: false,
  more3: [],
  grids: [],
  pairNodes: [],
  picks: {},
  styleNodes: [],
  thinNodes: [],
  sortNodes: [],
  tieOnAdd: true,
  unsaved: 0,
  panels: DEFAULT_PANELS,
  ccg: DEFAULT_CCG,
  selection: { neurons: new Set(), links: new Set() },
  cells: new Set(),
  focus: null,
  ext: {},
  toast: null,
  labelDraft: null,
  busy: null,
  error: null,
  stats: EMPTY_STATS,
};

export class Store {
  private state: State = initial;
  private listeners = new Set<() => void>();

  get = (): State => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  set(patch: Partial<State>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  setStats(patch: Partial<StatsState>): void {
    this.set({ stats: { ...this.state.stats, ...patch } });
  }

}

export const store = new Store();

/** The network a focus came from, else none. */
export const focusNet = (s: State): Network | undefined => (s.focus?.net ? s.networks.find((n) => n.id === s.focus!.net) : undefined);

/** The segment the focused pair is shown in: its network's. */
export const focusSegment = (s: State): string => focusNet(s)?.config.segment ?? "all";

// a hot-swapped store would split the app between two states: reload the page instead
if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
