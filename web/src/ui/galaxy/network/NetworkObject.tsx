// A neuron network in 3D: the pairs cabled into it, a layer per session they span stacked along z, nothing until something
// is cabled in. Its frame's bar selects and drags it, corner ticks resize it, a tied board stands on its side wall.
import { useEffect, useMemo, useRef, useState } from "react";
import { Quaternion, Vector3, type Group } from "three";
import { useThree } from "@react-three/fiber";
import { clickNeuron, focusPair, moveNetwork, patchPanel, resizeNetwork, select, setNetworks, soloLayer } from "../../../actions";
import { netConfig } from "../../../core/wires";
import { newScale } from "../../../statsActions";
import { PANEL_PX } from "../Panels3D";
import { inputColor, linkStyle, neuronColors } from "../../../core/colors";
import { axesLayout, neighbourhood, physicalLayout } from "../../../core/derive";
import { pairKey, type SessionData } from "../../../core/session";
import { rowSegment, type StackRow } from "../../../core/stack";
import { axisQuat, type Quat, type Vec3 } from "../../../core/stats";
import { store, type NetConfig, type Network } from "../../../core/store";
import { linkKey, type Link, type Point3 } from "../../../core/types";
import { selected3 } from "../../../core/select";
import { arranged, netInputKeys, netPairs, stackOf } from "../../../stackActions";
import { moveBoard, pickPair } from "../../../statsActions";
import { useStore } from "../../useStore";
import { useSessions } from "../../useSessions";
import { CcgCards } from "../CcgCards";
import { barPress } from "../gesture";
import { positions3, probes, type Probe } from "../layout3";
import { NetworkFrame } from "../NetworkFrame";
import { buildBatches, Heads, LinkBatch, Neurons, ProbeShank } from "../networkParts";
import { claimMenu } from "../SpaceMenu";
import { useBody } from "../select3";
import { Corners } from "../stats/BoardCorners";
import { ROW_W } from "../stats/boardGeometry";
import { Label3D } from "../stats/Label3D";
import { OverlayCards } from "../tie/OverlayCards";
import { clearAhead, useObjectFrame } from "../tie/portAt";
import { TITLE_BAR, titleK } from "../TitleBar";

/** Share of the metric height a layer keeps when several stack, so layers stay thin. */
export const STACK_LIFT = 0.2;

/** Layer spacing: wider than a stacked layer's metric lift. */
const layerGap = (spacing: number) => 8 * spacing * STACK_LIFT + 4;

/** One session's layer: its neurons where the network's layout puts them (shifted and lowered into the stack), its pairs. */
export type DrawnLayer = { session: string; d: SessionData; dx: number; z: number; lift: number; rest: Point3[]; probes: Probe[]; shown: Link[] };

/** What the scene arranges around: the first network's box, in world units. */
export type SceneFrame = { center: Vector3; extent: number; box: { x0: number; x1: number; y0: number; y1: number; z: number }; ready: boolean };

function placed(cfg: NetConfig, d: SessionData, lift: number, expanded: Set<number>): Point3[] {
  const flat = cfg.layout === "axes" ? axesLayout(d.neurons, d.links, cfg.axes.x, cfg.axes.y, cfg.spacing) : physicalLayout(d.neurons, d.shanks, cfg.spacing);
  return positions3({ layout: cfg.layout, embedding3: d.embedding3, positions: flat, neurons: d.neurons, links: d.links, shanks: d.shanks, zMetric: cfg.zMetric, spacing: cfg.spacing, lift }, expanded);
}

const NONE = new Set<number>();

/** useMemo over a list of dependencies whose length may change. */
function useShallowMemo<T>(build: () => T, deps: unknown[]): T {
  const memo = useRef<{ deps: unknown[]; value: T } | null>(null);
  if (!memo.current || memo.current.deps.length !== deps.length || deps.some((x, i) => x !== memo.current!.deps[i])) memo.current = { deps, value: build() };
  return memo.current.value;
}

export function NetworkObject({ net, dark, onFrame }: { net: Network; dark: boolean; onFrame?: (f: SceneFrame) => void }) {
  const s = useStore();
  const cfg = net.config;
  const inputs = netInputKeys(net.id);
  const keyStr = inputs.map(([p, k]) => `${p}=${k.join(",")}`).join(";");
  const pairs = useMemo(() => netPairs(inputs.flatMap(([, k]) => k)), [keyStr]);
  // each pair's inputs' colours, in cabling order
  const owners = useMemo(() => {
    const out = new Map<string, string[]>();
    for (const [p, keys] of inputs) for (const k of keys) out.set(k, [...(out.get(k) ?? []), inputColor(cfg, p)]);
    return out;
  }, [keyStr, cfg.inputColors]);
  const sessions = [...pairs.keys()];
  const tie = s.ties.find((t) => t.network === net.id);
  const st = tie ? stackOf(tie.board) : null;
  const row = tie && st && s.playback?.board === tie.board ? st.rows[s.playback.row] ?? null : null;
  const colorSegs = cfg.linkColor.kind === "change" || cfg.linkColor.kind === "onoff" ? [cfg.linkColor.a, cfg.linkColor.b] : [];
  useSessions(sessions, [...new Set([cfg.segment, ...(row?.segments ?? []), ...colorSegs])]);
  const layers = useShallowMemo<DrawnLayer[]>(() => {
    const ready = sessions.filter((x) => s.data[x]);
    const lift = ready.length > 1 ? STACK_LIFT : 1;
    const gap = layerGap(cfg.spacing);
    const out: DrawnLayer[] = [];
    for (const [i, session] of ready.entries()) {
      const d = s.data[session]!;
      const keep = pairs.get(session)!;
      const pr = cfg.layout === "physical" ? probes(d.neurons, d.shanks, cfg.spacing) : [];
      // shift sideways so shanks with the same id sit over each other
      const home = new Map((out[0]?.probes ?? []).map((p) => [p.shank.id, p.x]));
      const shared = pr.filter((p) => home.has(p.shank.id));
      const dx = shared.length ? shared.reduce((a, p) => a + home.get(p.shank.id)! - p.x, 0) / shared.length : 0;
      const z = -i * gap;
      const rest = placed(cfg, d, lift, NONE).map((p) => ({ x: p.x + dx, y: p.y, z: p.z + z }));
      out.push({ session, d, dx, z, lift, rest, probes: pr.map((p) => ({ ...p, x: p.x + dx })), shown: d.links.filter((l) => keep.has(linkKey(l.ref, l.tgt))) });
    }
    return out;
  }, [pairs, cfg.layout, cfg.spacing, cfg.zMetric, cfg.axes.x, cfg.axes.y, ...sessions.map((x) => s.data[x])]);

  const box = useMemo(() => {
    const xs = layers.flatMap((l) => [...l.rest.map((p) => p.x), ...l.probes.map((p) => p.x)]);
    const ys = layers.flatMap((l) => [...l.rest.map((p) => p.y), ...l.probes.flatMap((p) => [p.y0 - 1, p.y1 + 1.5])]);
    const zs = layers.flatMap((l) => l.rest.map((p) => p.z));
    return xs.length
      ? { x0: Math.min(...xs) - 0.5, x1: Math.max(...xs) + 0.5, y0: Math.min(...ys), y1: Math.max(...ys), z: zs.reduce((a, b) => a + b, 0) / zs.length, z0: Math.min(...zs) - 0.5, z1: Math.max(...zs) + 0.5 }
      : { x0: -8, x1: 8, y0: -6, y1: 6, z: 0, z0: -0.5, z1: 0.5 };
  }, [layers]);
  const center = useMemo(() => new Vector3((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, box.z), [box]);
  const scale = net.s ?? 1;
  const turn = useMemo(() => new Quaternion(...(net.q ?? [0, 0, 0, 1])), [net.q?.join()]);
  // the group's origin, so the box's centre lands on p after the turn and the scale
  const toWorld = (v: Vec3) => new Vector3(...v).multiplyScalar(scale).applyQuaternion(turn).add(new Vector3(...net.p)).sub(center.clone().multiplyScalar(scale).applyQuaternion(turn));
  const origin = toWorld([0, 0, 0]).toArray() as Vec3;
  const extent = Math.max(box.x1 - box.x0, box.y1 - box.y0, 8);
  const group = useRef<Group>(null);
  const body = useBody("network", net.id, group);
  const picked = selected3(s, "network", net.id);
  const camera = useThree((t) => t.camera);
  // a new network comes to the middle of the view, near enough to fill most of it, its config panel beside it
  useEffect(() => {
    if (!net.summon) return;
    const at = camera.position.clone().addScaledVector(camera.getWorldDirection(new Vector3()), clearAhead(camera, extent * scale * 1.3, `net:${net.id}`));
    moveNetwork(net.id, at.toArray() as Vec3, camera.quaternion.toArray() as Quat);
    const panel = store.get().panels.find((p) => p.id === netConfig(store.get(), net.id));
    if (panel) {
      const k = newScale();
      const w = panel.w * PANEL_PX * store.get().objectScale * k;
      const right = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
      const p = at.clone().addScaledVector(right, ((box.x1 - box.x0) * scale) / 2 + w / 2 + 0.5);
      patchPanel(panel.id, { pose: { p: p.toArray() as Vec3, q: camera.quaternion.toArray() as Quat, s: k }, closed: false, collapsed: false });
    }
    setNetworks(store.get().networks.map((n) => (n.id === net.id ? { ...n, summon: undefined } : n)));
  }, [net.summon]);

  useObjectFrame(`net:${net.id}`, group, [box.x0, box.y0, box.x1, box.y1 + TITLE_BAR * titleK(scale)]);
  useEffect(() => {
    const at = new Vector3(...net.p);
    onFrame?.({ center: at, extent: extent * scale, box: { x0: net.p[0] + (box.x0 - center.x) * scale, x1: net.p[0] + (box.x1 - center.x) * scale, y0: net.p[1] + (box.y0 - center.y) * scale, y1: net.p[1] + (box.y1 - center.y) * scale, z: net.p[2] }, ready: layers.length > 0 });
  }, [net.p.join(), extent, scale, box, Boolean(onFrame), layers.length > 0]);

  // a new tie stands its board on the side wall once: right of the layers, facing +x, its rows running back along the stack
  useEffect(() => {
    if (!tie?.fresh || !layers.length) return;
    const timer = window.setTimeout(() => {
      const board = store.get().stats.boards.find((b) => b.id === tie.board);
      if (board) {
        const size = board.pose.s ?? 1;
        const clear = 3 + (ROW_W / 2) * size * store.get().objectScale / scale;
        const local: Vec3 = [box.x1 + clear, (box.y0 + box.y1) / 2, layers[layers.length - 1]!.z / 2];
        moveBoard(tie.board, { p: toWorld(local).toArray() as Vec3, q: turn.clone().multiply(new Quaternion(...axisQuat("+x"))).toArray() as Quat });
      }
      arranged(tie.board);
    }, 100);
    return () => window.clearTimeout(timer);
  }, [tie?.fresh, layers.length]);

  const [pickSession] = (s.stats.pick.pair ?? "").split("|");
  // a pick shows its own session's layer alone, in every network
  const hide = (session: string) => (Boolean(s.stats.pick.pair) && session !== pickSession) || (net.solo !== undefined && session !== net.solo);
  const label = net.label || `network · ${cfg.segment === "all" ? "whole session" : cfg.segment}`;
  return (
    <group ref={group} position={origin} quaternion={turn} scale={scale} {...body} onContextMenu={() => claimMenu({ kind: "network", id: net.id })}>
      <NetworkFrame box={[box.x0, box.y0, box.x1, box.y1]} z={[box.z0, box.z1]} k={titleK(scale)} port={`net:${net.id}`} label={label} picked={picked}
        onPress={barPress({ kind: "network", id: net.id })} onMenu={() => claimMenu({ kind: "network", id: net.id })} />
      {!sessions.length && <Label3D text="cable a grid, a pair filter or a stats board into this network" position={[center.x, center.y, box.z]} height={0.4} color="#8a8f98" />}
      {sessions.length > 0 && !layers.length && <Label3D text={`loading ${sessions.length} session${sessions.length > 1 ? "s" : ""}…`} position={[center.x, center.y, box.z]} height={0.4} color="#8a8f98" />}
      <group userData={{ card: true }}>
        {layers.map((l) => (hide(l.session) ? null : <Layer key={l.session} net={net} layer={l} owners={owners} row={row} board={tie?.board} labelled={layers.length > 1} dark={dark} onLabel={() => soloLayer(net.id, l.session)} />))}
        {tie && <OverlayCards board={tie.board} layers={layers} dark={dark} />}
      </group>
      {picked && <Corners group={group} box={[box.x0, box.y0, box.x1, box.y1]} size={scale} onResize={(k) => resizeNetwork(net.id, k)} />}
    </group>
  );
}

/** One session's layer: its probes, links, arrowheads and neurons, its label, and the CCG cards its pairs carry. */
function Layer({ net, layer, owners, row, board, labelled, dark, onLabel }: { net: Network; layer: DrawnLayer; owners: Map<string, string[]>; row: StackRow | null; board?: string; labelled: boolean; dark: boolean; onLabel(): void }) {
  const s = useStore();
  const cfg = net.config;
  const { session, d } = layer;
  const segment = (row && rowSegment(d, row)) ?? cfg.segment;
  const [hover, setHover] = useState<{ kind: "neuron"; idx: number } | { kind: "link"; key: string } | null>(null);
  const [hoverShank, setHoverShank] = useState<number | null>(null);
  const [pinned, setPinned] = useState<Set<number>>(new Set());
  // a shank opens from its probe and stays open while the pointer is on its neurons; it closes a moment after leaving
  const closeTimer = useRef(0);
  const openShank = (id: number | null) => {
    window.clearTimeout(closeTimer.current);
    if (id !== null) setHoverShank(id);
    else closeTimer.current = window.setTimeout(() => setHoverShank(null), 300);
  };
  const expanded = useMemo(() => new Set([...pinned, ...(hoverShank === null ? [] : [hoverShank])]), [pinned, hoverShank]);
  const pts = useMemo(() => (expanded.size ? placed(cfg, d, layer.lift, expanded).map((p) => ({ x: p.x + layer.dx, y: p.y, z: p.z + layer.z })) : layer.rest), [layer, expanded]);

  const focus = s.focus && s.focus.session === session && (!s.focus.net || s.focus.net === net.id) ? s.focus : null;
  const [pickSession, pickRef, pickTgt] = (s.stats.pick.pair ?? "").split("|");
  // a pair picked anywhere (board dot, link, grid cell) stays lit, drawn even when it is not an input; the rest dims
  const solo = pickSession === session ? d.links.find((l) => l.ref === Number(pickRef) && l.tgt === Number(pickTgt)) ?? null : null;
  const hood = useMemo(() => neighbourhood(s, session, layer.shown), [layer.shown, s.sweep, s.focus]);
  const drawn = useMemo(() => {
    const shown = hood ? layer.shown.filter(hood.keep) : layer.shown;
    return solo && !shown.includes(solo) ? [...shown, solo] : shown;
  }, [layer.shown, hood, solo]);
  const styles = useMemo(() => new Map(drawn.map((l) => [l.i, linkStyle(s, cfg, d, segment, l, owners.get(pairKey(session, l.ref, l.tgt)))])), [drawn, cfg, d, segment, s.groupMeta, owners]);
  const mine = `${session}|`;
  const pickedLinks = new Set([...[...s.selection.links].filter((k) => k.startsWith(mine)).map((k) => k.slice(mine.length).replace("|", "-")),
    ...(focus?.kind === "pair" ? [linkKey(focus.ref, focus.tgt)] : []), ...(hover?.kind === "link" ? [hover.key] : [])]);
  const touch = hover?.kind === "neuron" ? hover.idx : focus?.kind === "neuron" ? focus.idx : null;
  const focusKey = focus?.kind === "pair" ? linkKey(focus.ref, focus.tgt) : null;
  const batches = useMemo(() => buildBatches(drawn, styles, {
    solo, touch, picked: pickedLinks, alpha: cfg.linkAlpha, focus: focusKey, off: (l) => (cfg.onOnly || Boolean(row)) && d.segLinks[segment]?.on[l.i] === false,
    // picked is rebuilt each render; its contents are what matter
  }), [drawn, styles, solo, touch, [...pickedLinks].sort().join(), cfg.linkAlpha, cfg.onOnly, row, d.segLinks, segment, focusKey]);
  const colors = useMemo(() => neuronColors(cfg.neuronColor, d).colors, [d.neurons, d.neuronValues, cfg.neuronColor]);
  const lit = useMemo(() => new Set([...s.selection.neurons].filter((k) => k.startsWith(mine)).map((k) => Number(k.slice(mine.length)))), [s.selection.neurons]);
  const hidden = useMemo(() => (idx: number) => Boolean(hood && !hood.neurons.has(idx)), [hood]);
  const faded = useMemo(() => {
    if (focus?.kind === "pair") return (idx: number) => idx !== focus.ref && idx !== focus.tgt;
    const ends = new Set(drawn.flatMap((l) => [l.ref, l.tgt]));
    return (idx: number) => !ends.has(idx);
  }, [drawn, focusKey]);
  const onPick = (ref: number, tgt: number, add: boolean) => {
    if (board) pickPair(board, session, ref, tgt);
    else focusPair(session, ref, tgt, net.id);
    if (add) select(new Set(), new Set([pairKey(session, ref, tgt)]), true);
  };
  const hovered = hover?.kind === "neuron" ? d.neurons[hover.idx] : undefined;
  const hoverAt = hover?.kind === "neuron" ? pts[hover.idx] : undefined;
  const top = Math.max(...layer.probes.map((p) => p.y1), ...layer.rest.map((p) => p.y), 0) + 2.2;
  const x0 = Math.min(...layer.probes.map((p) => p.x), ...layer.rest.map((p) => p.x), 0);
  const rowLabel = row ? (rowSegment(d, row) ? ` · ${row.name} (${rowSegment(d, row)})` : ` · ${row.name}: not in this session`) : "";
  return (
    <>
      {(labelled || row) && <Label3D text={`${session}${rowLabel}`} position={[x0, top, layer.z]} height={0.5} color={dark ? "#e6e7ea" : "#23252a"} anchor="left" bold onClick={onLabel} />}
      {layer.probes.map((p, i) => (
        <group key={p.shank.id} position={[0, 0, layer.z]}>
          <ProbeShank probe={p} open={expanded.has(p.shank.id)} onHover={(on) => openShank(on ? p.shank.id : null)}
            onClick={() => setPinned((was) => {
              const next = new Set(was);
              if (!next.delete(p.shank.id)) next.add(p.shank.id);
              return next;
            })}
            label={{ text: `shank ${p.shank.id}${pinned.has(p.shank.id) ? " ●" : ""}`, dy: (i % 2) * 0.45 }} />
        </group>
      ))}
      {batches.map((b) => <LinkBatch key={b.key} batch={b} pts={pts} dark={dark} onHover={(key) => setHover(key ? { kind: "link", key } : null)} onPick={onPick} />)}
      <Heads links={drawn} styles={styles} pts={pts} touch={touch} />
      <Neurons neurons={d.neurons} colors={colors} lit={lit} pts={pts} touch={touch} hidden={hidden} faded={faded}
        onHover={(idx) => {
          setHover(idx === null ? null : { kind: "neuron", idx });
          if (hoverShank !== null) openShank(idx !== null && d.neurons[idx]?.probe_shank === hoverShank ? hoverShank : null);
        }}
        onClick={(idx, add) => {
          clickNeuron(session, idx, net.id);
          if (add) select(new Set([`${session}|${idx}`]), new Set(), true);
        }} />
      {hovered && hoverAt && <Label3D text={`#${hovered.id} ${hovered.type} · ${hovered.area} · ${hovered.rate.toFixed(1)} Hz`} position={[hoverAt.x, hoverAt.y + 0.5, hoverAt.z]} height={0.3} color={dark ? "#e6e7ea" : "#23252a"} />}
      <CcgCards net={net} session={session} d={d} segment={segment} links={drawn} pts={pts} dark={dark} />
    </>
  );
}
