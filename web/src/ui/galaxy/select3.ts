// Selection and transforms in 3D. A click selects the nearest object under it (empty space deselects); the gizmo's
// handles (at its top-left corner) and a drag on an object's body move it live on its own group; the store takes the pose on release.
import { useEffect, type RefObject } from "react";
import { Quaternion, Vector3, type Object3D, type Raycaster } from "three";
import { addCcgPanel, addNetwork, moveNetwork, patchPanel } from "../../actions";
import { axisQuat, type Quat, type Vec3 } from "../../core/stats";
import { same3, selection3 } from "../../core/select";
import { PANEL_PX, store, type Picked3 } from "../../core/store";
import { dockedOn } from "../../core/grid";
import { duplicateGrid, duplicateNode, patchGrid } from "../../gridActions";
import { allNodes, isNode, NODE_KINDS, nodesOf } from "../../nodeKinds";
import { pick3, settleTies, slideBoard } from "../../stackActions";
import { duplicateTest } from "../../statsActions";
import { netInputs } from "../../core/wires";
import { connect } from "../../wireActions";
import { frames } from "./tie/portAt";
import { pointer } from "./pointer";

export const TRIAD = "triad";

export const bodies = new Map<string, Object3D>();
export const bodyKey = (p: Picked3) => `${p.kind}:${p.id}`;

/** Mark and register an object's root group; spread the result on that group. */
export function useBody(kind: Picked3["kind"], id: string, group: RefObject<Object3D | null>): { userData: { pick: Picked3 } } {
  useEffect(() => {
    const key = bodyKey({ kind, id });
    bodies.set(key, group.current!);
    return () => void bodies.delete(key);
  }, [kind, id]);
  return { userData: { pick: { kind, id } } };
}

/** What the ray meets first: an object, the gizmo, or nothing. */
const EDGE_GRAB = 0.005;   // per unit of distance: about five pixels

const hits = (raycaster: Raycaster, scene: Object3D) => {
  const solids: Object3D[] = [], edges: Object3D[] = [];
  scene.traverse((o) => (o.userData.edge ? edges.push(o) : (o.type === "Mesh" || o.type === "InstancedMesh") && solids.push(o)));
  const out = raycaster.intersectObjects(solids, false);
  if (out.length) return out;
  // an outline catches a click a few pixels from it, however far away, where nothing solid is in the way
  for (const e of edges) {
    raycaster.params.Line!.threshold = EDGE_GRAB * raycaster.ray.origin.distanceTo(e.getWorldPosition(new Vector3()));
    out.push(...raycaster.intersectObject(e, false));
  }
  return out.sort((a, b) => a.distance - b.distance);
};

export function rayPick(raycaster: Raycaster, scene: Object3D): Picked3 | typeof TRIAD | null {
  for (const hit of hits(raycaster, scene)) {
    for (let o: Object3D | null = hit.object; o; o = o.parent) {
      const pick = o.userData.pick as Picked3 | typeof TRIAD | undefined;
      if (pick) return pick;
    }
  }
  return null;
}

/** A click's pick: the object under it (Shift or ⌘ adds it); nothing under it clears, unless adding. */
export function click3(hit: Picked3 | null): void {
  if (hit) pick3(hit.kind, hit.id);
  else if (!pointer.shift) store.set({ picked3: null, more3: [], gizmo: false });
}

/** A click in the canvas; the gizmo keeps the selection. */
export function pickAt(raycaster: Raycaster, scene: Object3D): void {
  // a click on an object's contents (a CCG card, a network's links and neurons) acts on them: the object stays as selected as it was
  for (let o: Object3D | null = hits(raycaster, scene)[0]?.object ?? null; o && !o.userData.pick; o = o.parent) if (o.userData.card) return;
  const hit = rayPick(raycaster, scene);
  if (hit !== TRIAD) click3(hit);
}

/** What moves this way: everything but the cables. */
export const movable = (p: Picked3) => p.kind !== "tie" && p.kind !== "cable";

/** What a press anywhere on it carries: a network fills the view, so a drag on it pans and only its bar moves it. */
export const carried = (p: Picked3) => movable(p) && p.kind !== "network";

/** An object's pose as stored, where its gizmo sits (its top-left corner), the point it turns about (its centre), and its
 * face's world width and height; null while it is not drawn. */
export type Placement = { p: Vec3; q: Quaternion; at: Vector3; pivot: Vector3; size: number; w: number; h: number };

/** A docked CCG panel moves as part of its grid. */
export const hostOf = (p: Picked3): Picked3 => {
  const grid = p.kind === "panel" ? dockedOn(store.get(), p.id) : undefined;
  return grid ? { kind: "grid", id: grid } : p;
};

/** The pose the store holds for an object drawn in 3D. */
function poseOf(p: Picked3): { p: Vec3; q?: Quat } | undefined {
  const s = store.get();
  if (p.kind === "board") return s.stats.boards.find((x) => x.id === p.id)?.pose;
  if (p.kind === "network") return s.networks.find((x) => x.id === p.id);
  const all: { id: string; p: Vec3; q: Quat }[] = p.kind === "grid" ? s.grids : isNode(p.kind) ? nodesOf(s, p.kind) : [];
  return all.find((x) => x.id === p.id);
}

export const frameKey = (p: Picked3) => `${p.kind === "network" ? "net" : p.kind}:${p.id}`;

export function placeOf(p: Picked3): Placement | null {
  p = hostOf(p);
  const s = store.get();
  if (p.kind === "panel") {
    const panel = s.panels.find((x) => x.id === p.id);
    if (!panel?.pose) return null;
    const q = new Quaternion(...panel.pose.q);
    const k = PANEL_PX * s.objectScale * (panel.pose.s ?? 1);
    const [w, h] = [panel.w * k, (panel.collapsed ? 32 : panel.h) * k];
    const centre = new Vector3(...panel.pose.p);
    return { p: panel.pose.p, q, at: new Vector3(-w / 2, h / 2, 0).applyQuaternion(q).add(centre), pivot: centre, size: w, w, h };
  }
  const pose = poseOf(p);
  const f = frames.get(frameKey(p));
  return pose && f ? { p: pose.p, q: new Quaternion(...(pose.q ?? [0, 0, 0, 1])), at: f.corner.clone(), pivot: f.at.clone(), size: f.size, w: f.w, h: f.h } : null;
}

/** The pose after moving by *shift* and turning by *turn* about the pivot. */
export function transformed(from: Placement, shift: Vector3, turn: Quaternion): { p: Vec3; q: Quat } {
  const p = new Vector3(...from.p).sub(from.pivot).applyQuaternion(turn).add(from.pivot).add(shift);
  return { p: p.toArray() as Vec3, q: turn.clone().multiply(from.q).toArray() as Quat };
}

/** Show a transform on the object's own group while dragging; a panel has none and takes it through the store. */
export function preview(p: Picked3, from: Placement, start: { position: Vector3; quaternion: Quaternion } | null, shift: Vector3, turn: Quaternion): void {
  p = hostOf(p);
  const body = bodies.get(bodyKey(p));
  if (!body || !start) return commit(p, transformed(from, shift, turn));
  body.position.copy(start.position).sub(from.pivot).applyQuaternion(turn).add(from.pivot).add(shift);
  body.quaternion.copy(turn).multiply(start.quaternion);
}

export function commit(p: Picked3, pose: { p: Vec3; q: Quat }): void {
  p = hostOf(p);
  const s = store.get();
  if (p.kind === "board") slideBoard(p.id, pose.p, pose.q);
  else if (p.kind === "grid") patchGrid(p.id, pose);
  else if (isNode(p.kind)) NODE_KINDS[p.kind].patch(p.id, pose);
  else if (p.kind === "network") moveNetwork(p.id, pose.p, pose.q);
  else if (p.kind === "panel") patchPanel(p.id, { pose: { ...s.panels.find((x) => x.id === p.id)!.pose!, ...pose } });
}

/** The rest of the selection as a drag of *lead* starts: they move and turn with it, rigidly, about its pivot. */
export type Group3 = { p: Picked3; from: Placement; start: ReturnType<typeof startOf> }[];

/** A board and the network it is tied to move as one. */
const partners = (p: Picked3): Picked3[] => store.get().ties.flatMap((t): Picked3[] =>
  p.kind === "board" && t.board === p.id ? [{ kind: "network" as const, id: t.network }] : p.kind === "network" && t.network === p.id ? [{ kind: "board" as const, id: t.board }] : []);

/** What a hand move carries along with *lead*; every board in it stops being placed by its stack, since the hand wins. */
export function groupOf(lead: Picked3, pivot: Vector3, withSelection = true): Group3 {
  const seen = [hostOf(lead)];
  const members = withSelection ? selection3(store.get()) : [];
  const all = [...members, ...[lead, ...members].flatMap(partners)];
  for (const o of [lead, ...all]) if (o.kind === "board") settleTies(o.id);
  return all.filter((o) => movable(o) && !seen.some((x) => same3(x, hostOf(o))) && seen.push(hostOf(o))).flatMap((o) => {
    const from = placeOf(o);
    return from ? [{ p: o, from: { ...from, pivot }, start: startOf(o) }] : [];
  });
}

export const previewGroup = (group: Group3, shift: Vector3, turn: Quaternion) => group.forEach((m) => preview(m.p, m.from, m.start, shift, turn));

export const commitGroup = (group: Group3, shift: Vector3, turn: Quaternion) => group.forEach((m) => commit(m.p, transformed(m.from, shift, turn)));

/** The group's pose as a drag starts, so the preview is relative to it. */
export const startOf = (p: Picked3) => {
  const body = bodies.get(bodyKey(hostOf(p)));
  return body ? { position: body.position.clone(), quaternion: body.quaternion.clone() } : null;
};

/** What a click on *target*'s menu acts on: the whole selection when it is in it, else just it. */
export const actsOn = (target: Picked3): Picked3[] => {
  const all = selection3(store.get());
  return all.some((p) => same3(p, target)) ? all : [target];
};

/** A copy of each that can be copied, a little to its right: boards, grids, nodes, CCG panels, networks. */
export function duplicate3(targets: Picked3[]): void {
  const s = store.get();
  for (const t of targets) {
    if (t.kind === "grid") duplicateGrid(t.id);
    else if (t.kind === "node" || t.kind === "style" || t.kind === "sort" || t.kind === "thin") duplicateNode(t.kind, t.id);
    else if (t.kind === "board") duplicateTest(t.id);
    else if (t.kind === "panel" && ["ccg", "legend"].includes(s.panels.find((p) => p.id === t.id)!.kind)) addCcgPanel(t.id);
    else if (t.kind === "network") {
      const net = s.networks.find((n) => n.id === t.id)!;
      const id = addNetwork(net.config);
      // a board feeds one network, so its tie stays
      for (const input of netInputs(s, t.id).filter((p) => !p.startsWith("board:"))) connect(input, `net:${id}`);
    }
  }
}

/** Turn each to *q*, about its own middle. */
const turnTo = (targets: Picked3[], q: Quaternion) => {
  for (const t of targets.filter(movable)) {
    const from = placeOf(t);
    if (from) commit(t, transformed(from, new Vector3(), q.clone().multiply(from.q.clone().invert())));
  }
};

/** Turn the others to *lead*'s orientation. */
export function align3(lead: Picked3, targets: Picked3[]): void {
  const to = placeOf(lead);
  if (to) turnTo(targets.filter((x) => !same3(x, lead)), to.q);
}

type Face = { c: Vector3; hw: number; hh: number };

const SLOTS = [[1, 0], [0, -1], [-1, 0], [0, 1]];   // right, below, left, above

/** Turn the others to *lead*'s front and set each in the first free place beside it or one already set: right, below,
 * left, above; sides keep top edges in line, above and below keep left edges in line. */
export function snapTo3(lead: Picked3, targets: Picked3[]): void {
  const to = placeOf(lead);
  if (!to) return;
  const s = store.get();
  const [right, up, normal] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(([x, y, z]) => new Vector3(x, y, z).applyQuaternion(to.q)) as [Vector3, Vector3, Vector3];
  const gap = 0.3 * s.objectScale;
  const face = (x: Placement): Face => ({ c: x.pivot.clone(), hw: x.w / 2, hh: x.h / 2 });
  const movers = targets.filter((x) => !same3(x, lead) && movable(x) && placeOf(x));
  const all: Picked3[] = [...s.stats.boards.map((b) => ({ kind: "board" as const, id: b.id })), ...s.grids.map((g) => ({ kind: "grid" as const, id: g.id })),
    ...allNodes(s),
    ...s.networks.map((n) => ({ kind: "network" as const, id: n.id })), ...s.panels.filter((p) => !p.closed && p.pose).map((p) => ({ kind: "panel" as const, id: p.id }))];
  // only what lies in the lead's plane can be in the way
  const taken = all.filter((o) => !same3(o, lead) && !movers.some((m) => same3(m, o))).flatMap((o) => placeOf(o) ?? []).map(face)
    .filter((f) => Math.abs(f.c.clone().sub(to.pivot).dot(normal)) < f.hw + f.hh);
  const overlaps = (a: Face, b: Face) => Math.abs(a.c.clone().sub(b.c).dot(right)) < a.hw + b.hw && Math.abs(a.c.clone().sub(b.c).dot(up)) < a.hh + b.hh;
  const beside = (b: Face, me: Face, [sx, sy]: number[]): Face => ({ ...me, c: b.c.clone()
    .addScaledVector(right, sx ? sx! * (b.hw + me.hw + gap) : me.hw - b.hw)
    .addScaledVector(up, sy ? sy! * (b.hh + me.hh + gap) : b.hh - me.hh) });
  const bases = [face(to)];
  for (const t of movers) {
    const from = placeOf(t)!;
    const me = face(from);
    const free = bases.flatMap((b) => SLOTS.map((slot) => beside(b, me, slot))).find((f) => !taken.some((o) => overlaps(o, f)));
    // every slot taken: right of the last one set
    const at = free ?? beside(bases[bases.length - 1]!, me, [1, 0]);
    commit(t, transformed(from, at.c.clone().sub(from.pivot), to.q.clone().multiply(from.q.clone().invert())));
    bases.push(at);
    taken.push(at);
  }
}

/** Face *target*, or its whole selection, toward an axis. */
export const snap3 = (target: Picked3, axis: string) => turnTo(actsOn(target), new Quaternion(...axisQuat(axis)));
