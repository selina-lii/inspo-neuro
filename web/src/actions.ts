// User actions: each reads the store, calls the API, and writes the result back.
import { orderedPairs, stepPair } from "./core/pairs";
import { pairKey, splitPair } from "./core/session";
import type { Pose, Quat } from "./core/stats";
import { panelKind } from "./panelKinds";
import { DEFAULT_CCG, DEFAULT_NET, DEFAULT_PANELS, panelCcg, store, type CcgOptions, type Focus, type NetConfig, type Network, type SpacePanel } from "./core/store";
import { linkKey, type Link, type Neuron } from "./core/types";
import { gridConfig, netConfig, panelNet } from "./core/wires";
import { hooks } from "./ext";
import { api } from "./io/api";
import { forgetTraces } from "./io/traces";
import { ensureSegLinks, forgetSessions, indexed, loadEmbedding3, patchSession, remeasure } from "./sessionActions";
import { netKeys } from "./stackActions";
import { dropPort } from "./wireActions";
import { newWorkspace, openWorkspace } from "./workspaceActions";
import { record, undo } from "./history";
import { clearPick } from "./statsActions";

export function fail(error: unknown): void {
  // a read cancelled by a switch is not an error
  if (error instanceof DOMException && error.name === "AbortError") return;
  store.set({ busy: null, error: error instanceof Error ? error.message : String(error) });
}

type Place = { project: string; workspace: string; focus: Focus };

function savedPlace(): Place | null {
  try {
    return JSON.parse(window.localStorage.getItem("neuromap:place") ?? "null");
  } catch {
    return null;
  }
}

// where the viewer is, so a reload (or a code change in dev) comes back to it
store.subscribe(() => {
  const { project, workspace, focus } = store.get();
  if (!project || !workspace) return;
  try {
    window.localStorage.setItem("neuromap:place", JSON.stringify({ project, workspace, focus }));
  } catch {
    // storage blocked: reloads start at the latest workspace
  }
});

// open on the server at launch: picked from the start screen, it comes back without a reload
export let resumable: string | null = null;

/** A project already open on the server comes back as it was, unless modules offer tools at launch; otherwise the picker asks for one. */
export async function boot(): Promise<void> {
  try {
    const { projects, labels, open } = await api.projects();
    store.set({ projects, projectLabels: labels });
    resumable = open;
    if (open && !hooks("launch").length) await resume(open);
  } catch (error) {
    fail(error);
  }
}

export async function resume(name: string): Promise<void> {
  resumable = null;
  try {
    await afterOpen(name, savedPlace());
  } catch (error) {
    fail(error);
  }
}

/** Shows *label* in place of the project's folder name; empty restores the folder name. */
export async function labelProject(name: string, label: string): Promise<void> {
  try {
    const r = await api.labelProject(name, label);
    store.set({ projectLabels: { ...store.get().projectLabels, [name]: r.label } });
  } catch (error) {
    fail(error);
  }
}

/** *back*: reopening the project already open, as a reload from disk does, comes back to where it was. */
export async function openProject(name: string, back = false): Promise<void> {
  const { unsaved, project } = store.get();
  if (unsaved && !window.confirm(`${unsaved} unsaved edit(s) in ${project}. Discard them and open ${name}?`)) return;
  store.set({ busy: `Opening ${name}…`, error: null });
  try {
    const place = back ? savedPlace() : null;
    await api.open(name, unsaved > 0);
    store.set({ unsaved: 0 });
    await afterOpen(name, place);
  } catch (error) {
    fail(error);
  }
}

// a project reopens the workspace it was on, else its latest; a new one only when it has none. The workspace lays out
// while the server is still loading the project, and its objects fill in as their data lands.
async function afterOpen(name: string, place: Place | null): Promise<void> {
  const { names } = await api.workspaces();
  forgetSessions();
  store.set({ workspaces: names, project: name, sessions: [], busy: null, focus: null, selection: { neurons: new Set(), links: new Set() } });
  const back = place?.project === name && names.includes(place.workspace) ? place : null;
  const opened = names.length ? openWorkspace(back?.workspace ?? names[0]!) : newWorkspace();
  const info = await api.sessions();
  countUnsaved();
  store.set({ sessions: info.sessions, pairGroups: info.pair_groups, neuronGroups: info.neuron_groups, groupMeta: info.group_meta });
  if (!info.sessions[0]) return store.set({ error: `${info.name} has no sessions with stored CCGs.` });
  await opened;
  if (back?.focus && info.sessions.includes(back.focus.session)) store.set({ focus: back.focus });
}

/** The CCG panel's options; new normalizations re-measure every segment's CS, the old one drawn until the new arrives. */
export function setCcgOptions(patch: Partial<CcgOptions>): void {
  const s = store.get();
  const ccg = { ...s.ccg, ...patch };
  const renorm = ccg.norms.join() !== s.ccg.norms.join();
  store.set({ ccg });
  if (renorm) remeasure();
}

/** A workspace's panels: the default ones as it left them, then its added CCG, network and module panels. */
export const panelsFrom = (saved: SpacePanel[] | undefined): SpacePanel[] =>
  (saved?.length ? [...DEFAULT_PANELS.map((d) => saved.find((p) => p.id === d.id) ?? d), ...saved.filter((p) => (p.ccg || p.kind === "network" || added(p)) && !DEFAULT_PANELS.some((d) => d.id === p.id))] : DEFAULT_PANELS)
    .map((p) => (p.ccg ? { ...p, ccg: { ...DEFAULT_CCG, ...p.ccg } } : p));

// a module's panel, its module installed or not
const added = (p: SpacePanel) => !panelKind(p.kind) || !!panelKind(p.kind)!.size;

/** Show a panel, expanded, in front of the camera. */
export function openPanel(id: string): void {
  patchPanel(id, { collapsed: false, closed: false, summon: true });
}

/** Show a panel at a place in 3D, as a CCG card's double-click does. */
export const openPanelAt = (id: string, pose: Pose): void => patchPanel(id, { collapsed: false, closed: false, pose });

export function setPanelCcg(id: string, patch: Partial<CcgOptions>): void {
  if (id === "ccg") return setCcgOptions(patch);
  patchPanel(id, { ccg: { ...panelCcg(store.get(), id), ...patch } });
}

const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** Another CCG panel, starting as a copy of *from*'s options, in front of the camera. */
export function addCcgPanel(from = "ccg"): string {
  const s = store.get();
  const src = s.panels.find((p) => p.id === from)!;
  const panel: SpacePanel = { ...src, id: newId("ccg-"), closed: false, collapsed: false, ccg: panelCcg(s, from), pose: undefined, summon: true };
  store.set({ panels: [...s.panels, panel] });
  return panel.id;
}

/** Another panel of a module's *kind*, in front of the camera. */
export function addPanel(kind: string): string {
  const [w, h] = panelKind(kind)!.size!;
  const id = newId(`${kind}-`);
  store.set({ panels: [...store.get().panels, { id, kind, w, h, summon: true }] });
  return id;
}

/** Bring a grid's CCG config panel in front of the camera, a new one cabled to it if it has none. */
export function showGridConfig(grid: string): void {
  const had = gridConfig(store.get(), grid);
  if (had) return openPanel(had);
  const panel = addCcgPanel();
  store.set({ wires: [...store.get().wires, { from: `panel:${panel}`, to: `grid:${grid}` }] });
}

/** Close a panel: an added one goes; either way its cables go, so what it configured falls back to the defaults. */
export function closePanel(id: string): void {
  dropPort(`panel:${id}`);
  if (DEFAULT_PANELS.some((d) => d.id === id)) return patchPanel(id, { closed: true });
  store.set({ panels: store.get().panels.filter((p) => p.id !== id) });
}

export function patchPanel(id: string, patch: Partial<SpacePanel>): void {
  store.set({ panels: store.get().panels.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
}

export function resetPanels(): void {
  const kept = store.get().panels.filter((p) => p.kind === "network" || added(p));
  store.set({ panels: [...DEFAULT_PANELS, ...kept.map((p) => ({ ...p, pose: undefined, closed: false }))] });
}

/** A new network, empty until something is cabled into it, with its config panel cabled to it: in front of the camera
 * when *summon*, else right of the others. */
export function addNetwork(config: NetConfig = DEFAULT_NET, summon = false): string {
  const s = store.get();
  const id = newId("n");
  const right = s.networks.length ? Math.max(...s.networks.map((n) => n.p[0])) + 30 : 0;
  setNetworks([...s.networks, { id, p: [right, 0, 0], config, summon }]);
  newNetConfig(id);
  return id;
}

/** A new config panel cabled to network *net*. */
function newNetConfig(net: string): string {
  const panel = newId("net-");
  store.set({ panels: [...store.get().panels, { id: panel, kind: "network", w: 420, h: 520 }], wires: [...store.get().wires, { from: `panel:${panel}`, to: `net:${net}` }] });
  return panel;
}

/** Bring a network's config panel in front of the camera, a new one if it has none. */
export const showNetConfig = (net: string) => openPanel(netConfig(store.get(), net) ?? newNetConfig(net));

/** Show one session's layer of a network alone; that session again shows them all. */
export const soloLayer = (net: string, session: string) => setNetworks(store.get().networks.map((n) => (n.id === net ? { ...n, solo: n.solo === session ? undefined : session } : n)));

/** Where a network's centre sits, and its turn; a pose without one keeps the turn it had. */
export const moveNetwork = (id: string, p: [number, number, number], q?: Quat) => setNetworks(store.get().networks.map((n) => (n.id === id ? { ...n, p, q: q ?? n.q } : n)));

export const resizeNetwork = (id: string, size: number) => setNetworks(store.get().networks.map((n) => (n.id === id ? { ...n, s: size } : n)));

/** A network goes with its config panel and its cables. */
export function removeNetwork(id: string): void {
  const panel = netConfig(store.get(), id);
  setNetworks(store.get().networks.filter((n) => n.id !== id));
  dropPort(`net:${id}`);
  if (panel) closePanel(panel);
}

export const setNetworks = (networks: Network[]) => store.set({ networks });

/** Change a network's config; what the new one shows loads as it is drawn. */
export function setNetConfig(id: string, patch: Partial<NetConfig>): void {
  const net = store.get().networks.find((n) => n.id === id)!;
  const config = { ...net.config, ...patch };
  setNetworks(store.get().networks.map((n) => (n.id === id ? { ...n, config } : n)));
  if (config.layout === "embedding" && patch.layout) for (const session of netSessions(id)) void loadEmbedding3(session);
  if (config.linkColor.kind === "change" || config.linkColor.kind === "onoff") {
    for (const session of netSessions(id)) for (const seg of [config.linkColor.a, config.linkColor.b]) ensureSegLinks(session, seg);
  }
}

/** The sessions a network's pairs span, in their input order. */
export const netSessions = (id: string): string[] => [...new Set((netKeys(id) ?? []).map((k) => k.split("|")[0]!))];

/** A pair focused in a network: CCG panels show it again rather than what a grid last showed them. */
export function focusPair(session: string, ref: number, tgt: number, net?: string): void {
  store.set({ focus: { kind: "pair", session, ref, tgt, net }, panels: store.get().panels.map((p) => (p.pair ? { ...p, pair: null } : p)) });
}

/** A click on a neuron: it takes the focus; in minesweeper mode it also opens (or closes again) its neighbourhood. */
export function clickNeuron(session: string, idx: number, net?: string): void {
  const { sweep } = store.get();
  if (sweep.on) {
    const open = new Set(sweep.open);
    const key = `${session}|${idx}`;
    if (!open.delete(key)) open.add(key);
    store.set({ sweep: { ...sweep, open } });
  }
  focusNeuron(session, idx, net);
}

export function focusNeuron(session: string, idx: number, net?: string): void {
  store.set({ focus: { kind: "neuron", session, idx, net } });
}

/** Neurons "session|idx" and pairs "session|ref|tgt" into the selection, or as it. */
export function select(neurons: Set<string>, links: Set<string>, add: boolean): void {
  const current = store.get().selection;
  store.set({
    selection: add
      ? { neurons: new Set([...current.neurons, ...neurons]), links: new Set([...current.links, ...links]) }
      : { neurons, links },
  });
}

export function clearSelection(): void {
  store.set({ selection: { neurons: new Set(), links: new Set() } });
}

let lastSave = "";

/** Edits stay on the server, unwritten, until this runs (the save button or ⌘S): into latest or a named snapshot. */
export async function saveEdits(): Promise<void> {
  const name = window.prompt("save the edits to \"latest\" or a named snapshot (not a date alone)", lastSave)?.trim();
  if (!name) return;
  store.set({ busy: "Saving…" });
  try {
    store.set({ ...(await api.save(name)), busy: null, toast: { text: `Saved as "${name}".` } });
    lastSave = name;
    for (const session of Object.keys(store.get().data)) takeSession(session, (await api.session(session)).links);
  } catch (error) {
    fail(error);
  }
}

/** A named snapshot in place of latest, in memory only: the view reloads as "reload from disk" does. */
export async function openSnapshot(name: string): Promise<void> {
  const { unsaved } = store.get();
  if (unsaved && !window.confirm(`${unsaved} unsaved edit(s). Discard them and open version "${name}"?`)) return;
  store.set({ busy: `Opening version ${name}…`, error: null });
  try {
    await api.openSnapshot(name, unsaved > 0);
    lastSave = name;
    await afterOpen(store.get().project!, savedPlace());
    store.set({ toast: { text: `Opened version "${name}". Latest on disk is unchanged.` } });
  } catch (error) {
    fail(error);
  }
}

export const countUnsaved = () => api.unsaved().then(({ unsaved }) => store.set({ unsaved }), fail);

/** Pairs by session. */
export type SessionPairs = Map<string, [number, number][]>;
type PairState = "sel" | "unsel" | "del";

// server edits run one after another: an undo pressed mid-save waits for the save it undoes
let edits = Promise.resolve(true);
const queued = (write: () => Promise<boolean>) => (edits = edits.then(write));

const linksOf = (session: string): Link[] => store.get().data[session]?.links ?? [];

/** A session's links (and neurons) as the server now has them; the fits already landed stay. */
function takeSession(session: string, links: Link[], neurons?: Neuron[]): void {
  const fits = new Map(linksOf(session).map((l) => [linkKey(l.ref, l.tgt), l.fit]));
  patchSession(session, { links: indexed(links).map((l) => ({ ...l, fit: fits.get(linkKey(l.ref, l.tgt)) ?? l.fit })), ...(neurons ? { neurons } : {}) });
}

/** Tag (or untag) the selected pairs or neurons, of whatever sessions. */
export function tagSelection(kind: "pair" | "neuron", group: string, op: "add" | "remove"): Promise<void> {
  const { selection, data } = store.get();
  if (kind === "pair") return tagPairs(keyedPairs(selection.links), group, op);
  const name = group.trim();
  const ids = new Map<string, number[]>();
  for (const key of selection.neurons) {
    const [session, idx] = [key.slice(0, key.lastIndexOf("|")), Number(key.slice(key.lastIndexOf("|") + 1))];
    const n = data[session]?.neurons[idx];
    if (n && n.groups.includes(name) === (op === "remove")) ids.set(session, [...(ids.get(session) ?? []), n.id]);
  }
  return editTags("neuron", name, op, ids);
}

/** Tag (or untag) pairs of any session that still need it. */
export function tagPairs(pairs: SessionPairs, group: string, op: "add" | "remove"): Promise<void> {
  const name = group.trim();
  const needs = new Map([...pairs].map(([session, ps]) => {
    const has = new Map(linksOf(session).map((l) => [linkKey(l.ref, l.tgt), l.groups.includes(name)]));
    // a pair of a session not loaded here goes as asked: the server's edit is a no-op where it already holds
    return [session, ps.filter(([r, t]) => (has.get(linkKey(r, t)) ?? op === "remove") === (op === "remove"))];
  }));
  return editTags("pair", name, op, needs);
}

/** One edit, however many sessions it spans: one undo step, one toast. */
async function editTags(kind: "pair" | "neuron", name: string, op: "add" | "remove", edits: Map<string, (number | number[])[]>): Promise<void> {
  const n = [...edits.values()].reduce((a, m) => a + m.length, 0);
  if (!name) return;
  if (!n) return store.set({ toast: { text: `Nothing to change for "${name}".` } });
  const write = (o: "add" | "remove") => queued(async () => {
    store.set({ busy: "Saving tags…", error: null });
    try {
      const changed = await api.tags({ kind, group: name, op: o, members: Object.fromEntries([...edits].filter(([, m]) => m.length)) });
      for (const [session, { neurons, links }] of Object.entries(changed)) takeSession(session, links, neurons);
      countUnsaved();
      const info = await api.sessions();
      store.set({ busy: null, pairGroups: info.pair_groups, neuronGroups: info.neuron_groups, groupMeta: info.group_meta });
      clearHighlight();   // the pairs are tagged: nothing stays lit for the next edit to pick up by mistake
      return true;
    } catch (error) {
      fail(error);
      return false;
    }
  });
  record({ undo: () => void write(op === "add" ? "remove" : "add"), redo: () => void write(op) });
  if (!(await write(op))) return;
  store.set({ toast: { text: `${op === "add" ? "Tagged" : "Untagged"} ${n} ${kind === "pair" ? "pairs" : "neurons"} "${name}".`, undo } });
}

/** Move pairs of one session to selected, unselected or deleted, as the Qt lists do. */
export const setPairState = (session: string, pairs: [number, number][], state: PairState) => movePairs(new Map([[session, pairs]]), state);

export async function movePairs(pairs: SessionPairs, state: PairState): Promise<void> {
  const before = new Map([...pairs.keys()].map((session) => [session, new Map(linksOf(session).map((l) => [linkKey(l.ref, l.tgt), l.state]))]));
  const write = (moves: [string, [number, number][], PairState][]) => queued(async () => {
    for (const [session, ps, st] of moves) if (ps.length && !(await writePairState(session, ps, st))) return false;
    countUnsaved();
    return true;
  });
  const forward = [...pairs].map(([session, ps]): [string, [number, number][], PairState] => [session, ps, state]);
  const back = [...pairs].flatMap(([session, ps]) => (["sel", "unsel", "del"] as const).map((st): [string, [number, number][], PairState] =>
    [session, ps.filter(([r, t]) => before.get(session)!.get(linkKey(r, t)) === st), st]));
  record({ undo: () => void write(back), redo: () => void write(forward) });
  if (!(await write(forward))) return;
  const n = forward.reduce((a, [, ps]) => a + ps.length, 0);
  store.set({ toast: { text: `${n} pair${n > 1 ? "s" : ""} → ${({ sel: "selected", unsel: "unselected", del: "deleted" })[state]} (unsaved: ⌘S saves).`, undo } });
}

async function writePairState(session: string, pairs: [number, number][], state: PairState): Promise<boolean> {
  const before = linksOf(session);
  const moving = new Set(pairs.map(([r, t]) => linkKey(r, t)));
  // the move shows at once; the server's answer replaces it, a refusal puts it back
  takeSession(session, before.map((l) => (moving.has(linkKey(l.ref, l.tgt)) ? { ...l, state } : l)));
  store.set({ error: null });
  try {
    const { links } = await api.pairState(session, pairs, state);
    takeSession(session, links);
    return true;
  } catch (error) {
    takeSession(session, before);
    fail(error);
    return false;
  }
}

/** Picked pairs the screen didn't pass onto their session's pointers, saved at once: they join the available pairs. */
export const admitPairs = (pairs: SessionPairs) => queued(async () => {
  store.set({ error: null });
  try {
    for (const [session, ps] of pairs) {
      const known = new Set(linksOf(session).map((l) => linkKey(l.ref, l.tgt)));
      const bare = ps.filter(([r, t]) => !known.has(linkKey(r, t)));
      if (!bare.length) continue;
      const { links } = await api.admit(session, bare);
      forgetTraces(session);
      takeSession(session, links);
    }
    return true;
  } catch (error) {
    fail(error);
    return false;
  }
});

/** What a hotkey acts on: the grid's picked cells, else the selected pairs, else the focused one. */
export function targetPairs(): SessionPairs {
  const s = store.get();
  if (s.cells.size) return keyedPairs(s.cells);
  if (s.selection.links.size) return keyedPairs(s.selection.links);
  return s.focus?.kind === "pair" ? keyedPairs([pairKey(s.focus.session, s.focus.ref, s.focus.tgt)]) : new Map();
}

/** `session|ref|tgt` keys, by session. */
export function keyedPairs(keys: Iterable<string>): SessionPairs {
  const out: SessionPairs = new Map();
  for (const key of keys) {
    const [session, r, t] = splitPair(key);
    out.set(session, [...(out.get(session) ?? []), [r, t]]);
  }
  return out;
}

/** Tag every target pair (those already in keep it), or untag them all; a group hotkey tags. */
export function tagTargets(group: string, op: "add" | "remove" = "add", pairs = targetPairs()): Promise<void> {
  if (!pairs.size) {
    store.set({ toast: { text: "Focus or select a pair first, then press a group's hotkey." } });
    return Promise.resolve();
  }
  return tagPairs(pairs, group, op);
}

/** The network the arrow keys step through: the focus's own, else the one cabled to the pair list, else the first. */
export function stepNet(): string | undefined {
  const s = store.get();
  return s.focus?.net ?? panelNet(s, "pairs") ?? s.networks[0]?.id;
}

/** A network's pairs as links, in the pair list's order. */
export function netList(net: string | null | undefined): { session: string; link: Link }[] {
  const s = store.get();
  if (!net) return [];
  const bySession = new Map<string, Set<string>>();
  for (const k of netKeys(net) ?? []) {
    const [session, r, t] = splitPair(k);
    bySession.set(session, (bySession.get(session) ?? new Set()).add(linkKey(r, t)));
  }
  return [...bySession].flatMap(([session, keys]) => {
    const d = s.data[session];
    return d ? orderedPairs(d.links.filter((l) => keys.has(linkKey(l.ref, l.tgt))), d.neurons, s.pairOrder).map((link) => ({ session, link })) : [];
  });
}

/** Focus the next (or previous) pair in the pair list's order. */
export function stepFocus(step: number): void {
  const s = store.get();
  const net = stepNet();
  const list = netList(net);
  const focus = s.focus?.kind === "pair" ? s.focus : null;
  const at = focus ? list.findIndex((x) => x.session === focus.session && x.link.ref === focus.ref && x.link.tgt === focus.tgt) : -1;
  const next = stepPair(list.map((x) => x.link), at >= 0 ? list[at]!.link : null, step);
  const hit = next && list.find((x) => x.link === next);
  if (hit) focusPair(hit.session, hit.link.ref, hit.link.tgt, net);
}

/** What Esc unlights: the focused pair, picked cards, open sweep rows and the stats pick. */
export function clearHighlight(): void {
  const s = store.get();
  store.set({ focus: null, cells: new Set(), sweep: { ...s.sweep, open: new Set() }, selection: { neurons: new Set(), links: new Set() }, networks: s.networks.map(({ solo: _, ...n }) => n) });
  clearPick();
}
