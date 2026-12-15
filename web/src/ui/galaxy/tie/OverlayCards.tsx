// Overlay CCG cards on a tied network: one billboard per pair beside its link on its session's layer, one curve per test
// row that holds the pair (row colours, the CCG panel's norms). During playback the current row's curve is bold.
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { type CanvasTexture, Vector3, type Group } from "three";
import { splitPair } from "../../../core/session";
import { store, type CcgOptions } from "../../../core/store";
import { rowsWithPair, type StackRow } from "../../../core/stack";
import type { Trace } from "../../../core/types";
import { holdTraces, pairTrace, type Res } from "../../../io/traces";
import { stackOf } from "../../../stackActions";
import { useStore } from "../../useStore";
import { useSessions } from "../../useSessions";
import { ccgTexture, useDrawn } from "../ccgTexture";
import { curve, SEGMENTS } from "../curve";
import type { DrawnLayer } from "../network/NetworkObject";
import { frames } from "./portAt";
import { useNear } from "../useNear";

const SIZE = { w: 2.6, h: 1.5 };

type Curve = { row: StackRow; trace: Trace };

/** A pair's curves, one per row, on the CCG panel's plot; the playing row is bold. */
const drawOverlay = (curves: Curve[], title: string, bold: string | null, picked: boolean, options: CcgOptions, near = 0): CanvasTexture =>
  ccgTexture({ curves: curves.map(({ row, trace }) => ({ trace, color: row.color, name: row.name, base: row.color, bold: bold === row.name, faint: bold !== null && bold !== row.name })), fitScale: null, options, title }, picked, near);

type CardSpec = { key: string; layer: DrawnLayer; ref: number; tgt: number; at: Vector3; side: Vector3; curves: Curve[]; picked: boolean };

/** A pair's curve per row of *board* that holds it; *res* the board's. */
function rowCurves(board: string, pair: string, d: DrawnLayer["d"] | undefined): Curve[] {
  const st = stackOf(board);
  const { stats, ccg } = store.get();
  if (!st || !d) return [];
  const [, ref, tgt] = splitPair(pair);
  return rowsWithPair(st.result, stats.values, pair).flatMap((i) => {
    const trace = pairTrace(d, st.rows[i]!.segments, ref, tgt, st.result.resolution as "lowres" | "highres", ccg.norms, ccg.method);
    return trace ? [{ row: st.rows[i]!, trace }] : [];
  });
}

export function OverlayCards({ board, layers, dark }: { board: string; layers: DrawnLayer[]; dark: boolean }) {
  const s = useStore();
  const st = stackOf(board);
  const pickPair = s.stats.pick.pair;
  const bold = s.playback?.board === board && st ? st.rows[s.playback.row]?.name ?? null : null;
  const pairs = useMemo(() => {
    if (!st) return [];
    const { values } = s.stats;
    return s.stackCards === "all" ? [...new Set(st.result.rows.flatMap((r) => r.ids.map((id) => values[id]?.pair).filter((p): p is string => Boolean(p))))]
      : pickPair && rowsWithPair(st.result, values, pickPair).length ? [pickPair] : [];
  }, [st?.result, s.stackCards, pickPair, s.stats.values]);
  const segments = [...new Set(st?.rows.flatMap((r) => r.segments) ?? [])];
  const sessions = [...new Set(pairs.map((p) => p.split("|")[0]!))];
  useEffect(() => holdTraces(sessions.flatMap((session) => segments.map((seg): [string, string, Res] => [session, seg, st!.result.resolution as Res]))),
    [sessions.join(), segments.join(), st?.result.resolution]);
  const cards = useMemo<CardSpec[]>(() => pairs.flatMap((pair) => {
    const [session, ref, tgt] = splitPair(pair);
    const layer = layers.find((l) => l.session === session);
    const [a, b] = [layer?.rest[ref], layer?.rest[tgt]];
    if (!layer || !a || !b) return [];
    const curves = rowCurves(board, pair, layer.d);
    if (!curves.length) return [];
    const line = curve(new Vector3(a.x, a.y, a.z), new Vector3(b.x, b.y, b.z));
    const mid = line[SEGMENTS / 2]!;
    const side = mid.clone().sub(line[0]!.clone().add(line[SEGMENTS]!).multiplyScalar(0.5)).normalize();
    return [{ key: pair, layer, ref, tgt, at: mid, side: side.lengthSq() ? side : new Vector3(0, 1, 0), curves, picked: pair === pickPair }];
  }), [pairs, layers, pickPair, s.ccg.norms, s.tracesLoaded]);
  return <>{cards.map((c) => <OverlayCard key={c.key} card={c} bold={bold} dark={dark} scale={s.objectScale * s.cardScale} />)}</>;
}

function OverlayCard({ card, bold, dark, scale }: { card: CardSpec; bold: string | null; dark: boolean; scale: number }) {
  const options = useStore().ccg;
  const group = useRef<Group>(null);
  const camera = useThree((t) => t.camera);
  const a = card.layer.d.neurons[card.ref];
  const b = card.layer.d.neurons[card.tgt];
  const near = useNear(group, SIZE.w * scale);
  const [texture] = useDrawn(() => [drawOverlay(card.curves, `${card.layer.session} #${a?.id} → #${b?.id}`, bold, card.picked, options, near)],
    [card.curves, bold, card.picked, dark, a?.id, b?.id, card.layer.session, options, near]);
  const [w, h] = [SIZE.w * scale, SIZE.h * scale];
  const pos = useMemo(() => card.at.clone().addScaledVector(card.side, h * 0.6 + 0.3), [card.at, card.side, h]);
  useFrame(() => group.current?.quaternion.copy(camera.quaternion));   // a billboard: always faces the viewer
  return (
    <group ref={group} position={pos} renderOrder={card.picked ? 3 : 2}>
      <mesh>
        <planeGeometry args={[w, h]} />
        <meshBasicMaterial map={texture} transparent />
      </mesh>
    </group>
  );
}

/** The picked dot's pair on an untied board: one card left of the board's top, every row's curve. */
export function PickCard({ dark }: { dark: boolean }) {
  const s = useStore();
  const group = useRef<Group>(null);
  const camera = useThree((t) => t.camera);
  const pair = s.stats.pick.pair;
  const [session, ref, tgt] = pair ? splitPair(pair) : ["", 0, 0];
  const board = pair ? s.stats.boards.find((b) => !s.ties.some((t) => t.board === b.id) && stackOf(b.id) && rowsWithPair(stackOf(b.id)!.result, s.stats.values, pair).length)?.id : undefined;
  const st = board ? stackOf(board) : null;
  const segments = [...new Set(st?.rows.flatMap((r) => r.segments) ?? [])];
  useSessions(board ? [session] : [], segments, { traces: st ? [st.result.resolution as Res] : [] });
  const d = s.data[session];
  const curves = useMemo(() => (board && pair ? rowCurves(board, pair, d) : []), [board, pair, d, s.ccg.norms, s.tracesLoaded]);
  const [a, b] = [d?.neurons[ref], d?.neurons[tgt]];
  const [texture] = useDrawn(() => (curves.length ? [drawOverlay(curves, `${session} #${a?.id} → #${b?.id}`, null, true, s.ccg)] : []), [curves, dark, s.ccg]);
  const scale = s.objectScale * s.cardScale * 1.6;
  const [w, h] = [SIZE.w * scale, SIZE.h * scale];
  useFrame(() => {
    const g = group.current;
    const at = board ? frames.get(`board:${board}`)?.corner : undefined;
    if (!g || !at) return;
    g.quaternion.copy(camera.quaternion);
    g.position.copy(at).add(new Vector3(-w / 2 - 0.4, h / 2 + 0.6, 0).applyQuaternion(camera.quaternion));
  });
  if (!texture) return null;
  return (
    <group ref={group} renderOrder={4}>
      <mesh>
        <planeGeometry args={[w, h]} />
        <meshBasicMaterial map={texture} transparent />
      </mesh>
    </group>
  );
}
