// A CCG grid in 3D: the front page's images, one outline behind it when there are more pages; the title bar drags it, ⇲ sets rows × cols.
import { useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { BufferGeometry, Float32BufferAttribute, Plane, Vector3, type Group } from "three";
import { focusPair, openPanelAt, patchPanel } from "../../../actions";
import { PICK_COLOR } from "../../../core/colors";
import { CELL, cellSize, colsOf, gridSegments, optionsOf, pageSize, slotAt, traysOf, type CcgGrid, type GridItem } from "../../../core/grid";
import type { Quat, Vec3 } from "../../../core/stats";
import { store, type State } from "../../../core/store";
import { canTake, moveToGrid, patchGrid } from "../../../gridActions";
import { useBody } from "../select3";
import { useStore } from "../../useStore";
import { PANEL_PX } from "../Panels3D";
import { modKey } from "../pointer";
import { begin, type Gesture } from "../gesture";
import { claimMenu } from "../SpaceMenu";
import { Corners } from "../stats/BoardCorners";
import { Label3D } from "../stats/Label3D";
import { clearAhead, gridAt, useObjectFrame } from "../tie/portAt";
import { useGridItems } from "./gridItems";
import { useSeries } from "./gridSeries";
import { cardsOf, drawn, type Look } from "./gridCards";
import { syncFeeds, testsFedBy } from "../../../feedActions";
import { newScale, pickPair } from "../../../statsActions";
import { useNear } from "../useNear";
import { useDrawn } from "../ccgTexture";
import { selected3 } from "../../../core/select";
import { gridConfig, gridLegend, gridSource, gridStyle } from "../../../core/wires";
import { rename, titleTip } from "../titleTip";
import { barPress } from "../gesture";
import { labelClick } from "../../../labelActions";
import { hooks, lagToolOn } from "../../../ext";
import { lagAt } from "../../panel/CcgPlot";
import { BODY_LINE, TITLE_BAR, TitleBar, titleK } from "../TitleBar";

const HINT_PAGES = 1;   // one outline says there are more pages

const rect = (x0: number, y0: number, x1: number, y1: number, z: number) => [x0, y0, z, x1, y0, z, x1, y0, z, x1, y1, z, x1, y1, z, x0, y1, z, x0, y1, z, x0, y0, z];

export function GridObject({ grid, dark }: { grid: CcgGrid; dark: boolean }) {
  const s = useStore();
  const items = useGridItems(grid);
  const group = useRef<Group>(null);
  const camera = useThree((t) => t.camera);
  const n = grid.segMode === "series" && (grid.view ?? "ccg") === "ccg" ? items.reduce((m, x) => Math.max(m, x.n), 1) : 1;
  const per = colsOf(grid) * grid.rows;
  const order = useMemo(() => items.map((x) => x.key), [items]);
  const pages = Math.max(1, Math.ceil(items.length / per));
  const page = Math.min(grid.page, pages - 1);
  const ratio = optionsOf(s, grid).ratio;
  const page0 = pageSize(grid, n, ratio);
  const { w } = page0, h = grid.collapsed ? 0 : page0.h;
  const picked = selected3(s, "grid", grid.id);
  const body = useBody("grid", grid.id, group);
  const scale = s.objectScale * (grid.s ?? 1);
  const k = titleK(scale);
  const top = TITLE_BAR * k;

  useEffect(() => {
    if (!grid.summon) return;
    // a new grid comes to the middle of the view, facing the camera
    const ahead = camera.getWorldDirection(new Vector3());
    const right = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const up = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    // near enough to fill most of the view, so it sits in front of everything else
    const k = grid.s ?? newScale();
    const size = s.objectScale * k;
    const at = camera.position.clone().addScaledVector(ahead, clearAhead(camera, Math.max(w, h * 1.6) * size * 1.1, `grid:${grid.id}`)).addScaledVector(right, (-w / 2) * size).addScaledVector(up, (h / 2) * size);
    patchGrid(grid.id, { summon: false, s: k, p: at.toArray() as Vec3, q: camera.quaternion.toArray() as Quat });
  }, [grid.summon]);

  useEffect(() => void (!grid.collapsed && grid.page > pages - 1 && patchGrid(grid.id, { page: pages - 1 })), [grid.page, pages]);

  const fetched = useSeries(grid, order);
  const series = fetched?.values ?? null;
  const o = optionsOf(s, grid);
  // one y range for every card in the grid, across its pages
  const ylim = useMemo((): [number, number] | undefined => {
    if (!grid.sameScale) return undefined;
    const ys = grid.view === "stats"
      ? Object.values(series ?? {}).flatMap((byPair) => order.flatMap((k) => (byPair[k] == null ? [] : [byPair[k]!])))
      : items.flatMap((it) => it.curves.flatMap((c) => [...c.trace.ccg, ...(o.baseline ? c.trace.baseline : [])])).filter(Number.isFinite);
    if (!ys.length) return undefined;
    // a loop, not a spread: a grid's every CCG bin is more arguments than the stack holds
    const [lo, hi] = ys.reduce(([a, b], y) => [Math.min(a, y), Math.max(b, y)], [0, 0]);
    return grid.view === "stats" ? [lo, hi || 1] : [lo * 1.08, hi * 1.08 || 1];
  }, [grid.sameScale, grid.view, series, items, order, o.baseline]);
  // an open legend cabled to the grid keys every cell at once
  const keyed = s.panels.some((p) => p.id === gridLegend(s, grid.id) && !p.closed);
  const metric = fetched?.metric ?? "";
  const look = useMemo((): Look => ({ keyed, ylim, series, metric }), [keyed, ylim?.join(), series, metric]);
  drawn.set(grid.id, { items, look });
  const feeds = testsFedBy(grid.id).map((t) => t.id).join();
  const source = gridSource(s, grid.id);
  // a folded grid has no cards: its tests keep the pairs they had
  useEffect(() => void (!grid.collapsed && s.stats.options && syncFeeds(grid, order)), [order.join(), gridSegments(s, grid).join(), source, items, feeds, grid.collapsed, s.stats.options]);   // fed rows take the options' types

  // a pair focused elsewhere brings up the page that holds it
  const focusKey = s.stats.pick.pair ?? (s.focus?.kind === "pair" ? `${s.focus.session}|${s.focus.ref}|${s.focus.tgt}` : null);
  useEffect(() => {
    const at = focusKey ? order.indexOf(focusKey) : -1;
    if (at >= 0 && Math.floor(at / per) !== page) patchGrid(grid.id, { page: Math.floor(at / per) });
  }, [focusKey]);

  useObjectFrame(`grid:${grid.id}`, group, [0, -h, w, top]);

  const hints = useMemo(() => {
    const out: number[] = [];
    const later = Math.min(HINT_PAGES, pages - page - 1);
    for (let k = 1; k <= later; k++) out.push(...rect(0, -h, w, 0, -k * CELL.depth));
    return new BufferGeometry().setAttribute("position", new Float32BufferAttribute(out, 3));
  }, [w, h, page, pages]);
  const frame = useMemo(() => new BufferGeometry().setAttribute("position", new Float32BufferAttribute(rect(-0.1, -h - 0.1, w + 0.1, top, 0), 3)), [w, h, top]);
  const trays = traysOf(s, grid);
  const title = `${grid.label ? `CCG grid: ${grid.label}` : "CCG grid"} · ${sourceLabel(source)}${trays.length > 1 ? ` · tray ${trays.indexOf(grid) + 1}/${trays.length}` : ""}${grid.collapsed ? " · collapsed" : ` · ${items.length} pairs`}${pages > 1 ? ` · page ${page + 1}/${pages}` : ""}${hooks("gridTitle").map((f) => f(grid)).join("")}`;

  return (
    <group ref={group} position={grid.p} quaternion={grid.q} scale={scale} {...body} onContextMenu={() => claimMenu({ kind: "grid", id: grid.id })}>
      {hooks("GridEffect").map((Effect, k) => <Effect key={k} grid={grid} />)}
      <TitleBar x={-0.1} y={0} width={w + 0.2} k={k} title={title} color={picked ? PICK_COLOR : "#3a6df0"} port={`grid:${grid.id}`}
        fold={{ folded: !!grid.collapsed, toggle: () => patchGrid(grid.id, { collapsed: !grid.collapsed }) }}
        bar={{ onPointerDown: barPress({ kind: "grid", id: grid.id }), ...titleTip(title), onDoubleClick: (e) => (e.stopPropagation(), rename({ kind: "grid", id: grid.id })) }} />
      <lineSegments geometry={frame}><lineBasicMaterial color={picked ? PICK_COLOR : "#3a6df0"} transparent opacity={0.6} /></lineSegments>
      <group {...titleTip(`${grid.label ? `CCG grid: ${grid.label}` : "CCG grid"} · ${items.length} pairs`)}>
        {items.slice(page * per, (page + 1) * per).map((item, i) => (
          <Cell key={item.key} item={item} grid={grid} n={n} at={slotAt(grid, n, i, ratio)} dark={dark} group={group} order={order} look={look} />
        ))}
      </group>
      {/* later pages: outlines only; a click on one brings its page to the front */}
      {!grid.collapsed && <lineSegments geometry={hints}><lineBasicMaterial color={dark ? "#8b919c" : "#7a7f88"} transparent opacity={0.35} /></lineSegments>}
      {Array.from({ length: Math.min(HINT_PAGES, pages - page - 1) }, (_, k) => (
        <mesh key={k} position={[w / 2, -h / 2, -(k + 1) * CELL.depth]} onClick={(e) => e.delta <= 4 && (e.stopPropagation(), patchGrid(grid.id, { page: page + k + 1 }))}>
          <planeGeometry args={[w, h]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} side={2} />
        </mesh>
      ))}
      {picked && (
        <>
          <Corners group={group} box={[-0.1, -h - 0.1, w + 0.1, top]} size={grid.s ?? 1} onResize={(k) => patchGrid(grid.id, { s: k })} />
          <SlotHandle grid={grid} n={n} at={[w + 0.1, -h - 0.1]} group={group} />
        </>
      )}
    </group>
  );
}

const sourceLabel = (source: string | null) => {
  if (!source) return "not cabled";
  const [kind, id] = source.split(":");
  if (kind === "node") return "pair filter";
  if (kind === "board") return store.get().stats.tests.find((t) => t.id === id)?.name || "unsaved test";
  const net = store.get().networks.find((x) => x.id === id);
  return net?.label || `network · ${net?.config.segment ?? id}`;
};

/** One pair: its curves overlaid in one image, or one image per curve in series. */
// the card a shift-click runs from: the last one clicked in any grid
let anchor = "";
// a drag across cards in select mode: from where, adding or dropping, over what was picked before
let sweep: { order: string[]; from: number; add: boolean; base: Set<string> } | null = null;

function paint(key: string): void {
  if (!sweep) return;
  const to = sweep.order.indexOf(key);
  const cells = new Set(sweep.base);
  for (const k of sweep.order.slice(Math.min(sweep.from, to), Math.max(sweep.from, to) + 1)) sweep.add ? cells.add(k) : cells.delete(k);
  store.set({ cells });
}

/** A pair a neuron focused or selected in the network feeding the grid is an end of: its connections light up here as there. */
function touched(s: State, grid: CcgGrid, item: GridItem): boolean {
  const source = gridSource(s, grid.id);
  if (!source?.startsWith("net:")) return false;
  const f = s.focus?.kind === "neuron" && (!s.focus.net || `net:${s.focus.net}` === source) ? s.focus : null;
  const ends = [`${item.session}|${item.ref}`, `${item.session}|${item.tgt}`];
  return (f !== null && ends.includes(`${f.session}|${f.idx}`)) || ends.some((k) => s.selection.neurons.has(k));
}

export const CURSOR_COLOR = "#2fbf5b";

function Cell({ item, grid, n, at, dark, group, order, look }: { item: GridItem; grid: CcgGrid; n: number; at: [number, number]; dark: boolean; group: React.RefObject<Group | null>; order: string[]; look: Look }) {
  const s = useStore();
  const o = optionsOf(s, grid);
  const cells = useRef<Group>(null);
  const near = useNear(cells, CELL.w);
  const cursor = s.focus?.kind === "pair" && s.focus.session === item.session && s.focus.ref === item.ref && s.focus.tgt === item.tgt;
  const focused = s.cells.has(item.key) || (s.stats.pick.pair ? s.stats.pick.pair === item.key : cursor) || touched(s, grid, item);
  // a list's info line names the pair once, so its cards carry only their segment
  const title = grid.list ? "" : item.title;
  const style = s.styleNodes.find((n) => n.id === gridStyle(s, grid.id));
  // curves keep their identity until their pair's data changes (gridItems caches them per pair); a live view's data lands on its own
  const live = hooks("views").flat().some((v) => v.id === grid.view && v.live);
  const textures = useDrawn(() => cardsOf(s, grid, item, look, title).map((c) => c.draw(focused, near)), [item.title, item.strength, item.curves, grid.segMode, focused, dark, o, near, title, style, look, grid.view, live && s.tracesLoaded]);
  const c = cellSize(grid, n, o.ratio);
  const cardH = CELL.w / o.ratio;
  const step = grid.axis === "x" ? [CELL.w, 0] : [0, -cardH];
  const first = grid.segMode === "series" ? [at[0] - c.w / 2 + CELL.w / 2, at[1] + c.h / 2 - cardH / 2] : at;
  // a pair clicked here does what its dot on the board does; without a board, it focuses the pair
  const pick = (it: GridItem, e: ThreeEvent<MouseEvent>) => {
    for (const f of hooks("cardClick")) f(grid, it.key);
    // a click picks this card alone, ⌘ picks or drops one, shift picks the run from the last one clicked; tags and moves act on them
    const from = order.indexOf(anchor), to = order.indexOf(it.key);
    if (e.shiftKey && from >= 0) return store.set({ cells: new Set([...s.cells, ...order.slice(Math.min(from, to), Math.max(from, to) + 1)]) });
    anchor = it.key;
    if (modKey(e.nativeEvent)) {
      const cells = new Set(s.cells);
      if (!cells.delete(it.key)) cells.add(it.key);
      return store.set({ cells });
    }
    store.set({ cells: new Set([it.key]) });
    const [kind, id] = (gridSource(s, grid.id) ?? ":").split(":");
    const board = kind === "board" ? id : s.ties.find((t) => t.network === id)?.board;
    if (board) pickPair(board, it.session, it.ref, it.tgt);
    else focusPair(it.session, it.ref, it.tgt, kind === "net" ? id : undefined);
    // the CCG config cabled to this grid shows the clicked pair, whatever its session
    const config = gridConfig(s, grid.id);
    if (config) patchPanel(config, { pair: it.key });
  };
  const open = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    focusPair(item.session, item.ref, item.tgt);
    const g = group.current!;
    const st = store.get();
    const panel = st.panels.find((p) => p.id === "ccg")!;
    const p = g.localToWorld(new Vector3(at[0] + c.w / 2 + (panel.w * PANEL_PX) / 2 / (grid.s ?? 1) + 0.3, at[1], 0.1));
    openPanelAt("ccg", { ...panel.pose, p: p.toArray() as Vec3, q: grid.q });
  };
  if (!textures.length) {
    const outline = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(rect(at[0] - c.w / 2, at[1] - c.h / 2, at[0] + c.w / 2, at[1] + c.h / 2, 0), 3));
    return <lineSegments geometry={outline}><lineBasicMaterial color="#9aa0a6" transparent opacity={0.6} /></lineSegments>;
  }
  const groups = item.groups.filter((g) => !g.startsWith("__"));
  const segs = gridSegments(s, grid).length;
  const info = `${item.title} · ${Number.isNaN(item.strength) ? "—" : item.strength.toFixed(2)}${segs > 1 ? ` · on ${item.on}/${segs}` : ""}${groups.length ? ` · ${groups.join(", ")}` : ""}`;
  return (
    <group ref={cells}>
      {cursor && <lineSegments geometry={new BufferGeometry().setAttribute("position", new Float32BufferAttribute(rect(at[0] - c.w / 2 - 0.05, at[1] - c.h / 2 - 0.05, at[0] + c.w / 2 + 0.05, at[1] + c.h / 2 + 0.05, 0.02), 3))}>
        <lineBasicMaterial color={CURSOR_COLOR} />
      </lineSegments>}
      {hooks("CardMark").map((Mark, k) => <Mark key={k} grid={grid} item={item} o={o} at={at} w={c.w} h={c.h} cursor={cursor} />)}
      {grid.list && <Label3D text={info} position={[at[0] - c.w / 2 - CELL.info + 0.1, at[1], 0]} height={BODY_LINE} color={focused ? PICK_COLOR : dark ? "#e3e6ea" : "#2a2d33"} anchor="left" />}
      {textures.map((t, k) => (
        <mesh key={k} userData={{ card: true }} position={[first[0]! + step[0]! * k, first[1]! + step[1]! * k, 0]}
          onClick={(e) => e.delta <= 4 && (e.stopPropagation(), !grid.picking && ((o.labelPeak || lagToolOn(o)) && e.uv && item.curves[0] && (grid.view ?? "ccg") === "ccg"
            ? labelClick(o, item.session, item.ref, item.tgt, lagAt(item.curves[0].trace.lags, e.uv.x)) : pick(item, e)))} onDoubleClick={open}
          onPointerDown={(e) => {
            if (e.button === 0 && !grid.picking && s.cells.has(item.key)) return (e.stopPropagation(), begin(dragCards(grid.id, order.filter((k) => s.cells.has(k)), e.clientX, e.clientY)));
            if (!grid.picking || e.button !== 0) return;
            e.stopPropagation();
            // select mode: the press picks (or drops) this card, and a drag on sweeps every card in between
            anchor = item.key;
            sweep = { order, from: order.indexOf(item.key), add: !s.cells.has(item.key), base: new Set(s.cells) };
            paint(item.key);
            begin({ move() {}, end: () => void (sweep = null) });
          }}
          onPointerEnter={() => sweep?.order === order && paint(item.key)}>
          <planeGeometry args={[CELL.w, cardH]} />
          <meshBasicMaterial map={t} transparent opacity={s.stats.pick.pair && s.stats.pick.pair !== item.key ? 0.15 : 1} />
        </mesh>
      ))}
    </group>
  );
}

/** A press on a picked card: past a few pixels a note follows the pointer, and a release over another grid moves the picked cards there. */
function dragCards(from: string, keys: string[], x: number, y: number): Gesture {
  const note = Object.assign(document.createElement("div"), { className: "drag-note" });
  let to: string | null = null;
  return {
    move(r, e) {
      if (!note.isConnected && Math.hypot(e.clientX - x, e.clientY - y) < 6) return;
      document.body.append(note);
      const at = gridAt(r.ray, `grid:${from}`);
      to = at && canTake(store.get(), at) ? at : null;
      note.textContent = to ? `move ${keys.length} pairs here` : at ? "this grid's feed takes no pairs" : `${keys.length} pairs: drop on a grid`;
      Object.assign(note.style, { left: `${e.clientX + 14}px`, top: `${e.clientY + 10}px` });
    },
    end() {
      note.remove();
      if (to) moveToGrid(from, keys, to);
    },
  };
}

/** ⇲ at the bottom-right corner: drag it to set how many columns and rows a page holds. */
function SlotHandle({ grid, n, at, group }: { grid: CcgGrid; n: number; at: [number, number]; group: React.RefObject<Group | null> }) {
  const c = cellSize(grid, n, optionsOf(useStore(), grid).ratio);
  return (
    <group position={[at[0], at[1], 0.02]}>
      <mesh
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          const g = group.current!;
          const plane = new Plane().setFromNormalAndCoplanarPoint(new Vector3(0, 0, 1).applyQuaternion(g.getWorldQuaternion(g.quaternion.clone())), g.getWorldPosition(new Vector3()));
          let last = [grid.cols, grid.rows];
          begin({
            move(r) {
              const hit = r.ray.intersectPlane(plane, new Vector3());
              if (!hit) return;
              const local = group.current!.worldToLocal(hit);
              const cols = grid.list ? grid.cols : Math.max(1, Math.round(local.x / c.w));
              const rows = Math.max(1, Math.round(-local.y / c.h));
              if (cols !== last[0] || rows !== last[1]) patchGrid(grid.id, { cols, rows, page: 0 });
              last = [cols, rows];
            },
            end() {},
          });
        }}>
        <circleGeometry args={[0.28, 20]} />
        <meshBasicMaterial color={PICK_COLOR} />
      </mesh>
      <Label3D text="⇲" position={[0, 0, 0.01]} height={0.3} color="#ffffff" />
    </group>
  );
}
