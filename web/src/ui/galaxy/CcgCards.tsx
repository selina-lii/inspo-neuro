// CCG cards on a network layer: one small billboard per pair beside its link (the focused one, the selection, or every
// link, as the network's config says), drawn into a canvas texture so a large group stays cheap. Click a card to focus its
// pair and get its corner ticks; double-click opens the CCG panel beside it.
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { type CanvasTexture, type Group, Vector3 } from "three";
import { focusPair, openPanelAt } from "../../actions";
import { paletteColor, TYPE_COLORS } from "../../core/colors";
import { pairKey, type SessionData } from "../../core/session";
import type { Quat, Vec3 } from "../../core/stats";
import { store, type CcgOptions, type Network } from "../../core/store";
import { linkKey, type Link, type Point3, type Trace } from "../../core/types";
import { holdTraces, pairTrace } from "../../io/traces";
import { useStore } from "../useStore";
import { ccgTexture, useDrawn } from "./ccgTexture";
import { curve, SEGMENTS } from "./curve";
import { PANEL_PX } from "./Panels3D";
import { Corners } from "./stats/BoardCorners";
import { useNear } from "./useNear";

const SIZE = { w: 2.4, h: 1.4 };   // 3D units at objectScale 1

/** What the CCG panel's options make of a card: its baseline in the segment's colour. */
export type CardLook = { options: CcgOptions; base: string; width?: number; alpha?: number; ylim?: [number, number] };

/** One CCG card: the CCG panel's plot of it. */
const drawCcg = (trace: Trace, title: string, color: string, focused: boolean, look: CardLook, near = 0): CanvasTexture =>
  ccgTexture({ curves: [{ trace, color, base: look.base, width: look.width, alpha: look.alpha }], fitScale: null, options: look.options, title, ylim: look.ylim }, focused, near);

type CardProps = { net: string; session: string; d: SessionData; segment: string; link: Link; at: Vector3; side: Vector3; focused: boolean; dark: boolean; scale: number };

function Card({ net, session, d, segment, link, at, side, focused, dark, scale }: CardProps) {
  const s = useStore();
  const group = useRef<Group>(null);
  const camera = useThree((t) => t.camera);
  const [a, b] = [d.neurons[link.ref], d.neurons[link.tgt]];
  const near = useNear(group, SIZE.w * scale);
  const trace = pairTrace(d, [segment], link.ref, link.tgt, s.ccg.res, s.ccg.norms, s.ccg.method);
  const [texture] = useDrawn(() => (trace ? [drawCcg(trace, `#${a?.id} → #${b?.id}`, TYPE_COLORS[link.type] ?? "#888", focused, { options: s.ccg, base: paletteColor(segment) }, near)] : []),
    [Boolean(trace), s.tracesLoaded, session, segment, link, s.ccg, focused, dark, a, b, near]);
  const [w, h] = [SIZE.w * scale, SIZE.h * scale];
  const pos = useMemo(() => at.clone().addScaledVector(side, (h * 0.5 + 0.3) * (focused ? 1.6 : 1)), [at, side, h, focused]);
  useFrame(() => group.current?.quaternion.copy(camera.quaternion));   // a billboard: always faces the viewer
  const extend = () => {
    const st = store.get();
    const panel = st.panels.find((p) => p.id === "ccg")!;
    const right = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const world = group.current!.getWorldPosition(new Vector3()).addScaledVector(right, w / 2 + (panel.w * PANEL_PX * st.objectScale) / 2 + 0.3);
    openPanelAt("ccg", { ...panel.pose, p: world.toArray() as Vec3, q: camera.quaternion.toArray() as Quat });
  };
  if (!texture) return null;
  return (
    <group ref={group} position={pos} renderOrder={focused ? 3 : 2}>
      <mesh onClick={(e) => e.delta <= 4 && (e.stopPropagation(), focusPair(session, link.ref, link.tgt, net))}
        onDoubleClick={(e) => (e.stopPropagation(), extend())}>
        <planeGeometry args={[w, h]} />
        <meshBasicMaterial map={texture} transparent />
      </mesh>
      {focused && <Corners group={group} box={[-w / 2, -h / 2, w / 2, h / 2]} size={s.cardScale} onResize={(k) => store.set({ cardScale: k })} />}
    </group>
  );
}

/** Every pair of the layer that carries a card under its network's "cards" setting, each beside the middle of its link. */
export function CcgCards({ net, session, d, segment, links, pts, dark }: { net: Network; session: string; d: SessionData; segment: string; links: Link[]; pts: Point3[]; dark: boolean }) {
  const s = useStore();
  const focusKey = s.focus?.kind === "pair" && s.focus.session === session && (!s.focus.net || s.focus.net === net.id) ? linkKey(s.focus.ref, s.focus.tgt) : null;
  const shown = net.config.cards;
  const want = (l: Link) => linkKey(l.ref, l.tgt) === focusKey || shown === "shown" || (shown === "selected" && s.selection.links.has(pairKey(session, l.ref, l.tgt)));
  const cards = links.filter(want).flatMap((l) => {
    const [a, b] = [pts[l.ref], pts[l.tgt]];
    if (!a || !b) return [];
    const line = curve(new Vector3(a.x, a.y, a.z), new Vector3(b.x, b.y, b.z));
    const mid = line[SEGMENTS / 2]!;
    // the card sits off the bow of its curve, away from the straight line between the neurons
    const side = mid.clone().sub(line[0]!.clone().add(line[SEGMENTS]!).multiplyScalar(0.5)).normalize();
    return [{ link: l, at: mid, side: side.lengthSq() ? side : new Vector3(0, 1, 0) }];
  });
  useEffect(() => holdTraces(cards.length ? [[session, segment, s.ccg.res]] : []), [cards.length > 0, session, segment, s.ccg.res]);
  return <>{cards.map((c) => <Card key={linkKey(c.link.ref, c.link.tgt)} net={net.id} session={session} d={d} segment={segment} {...c} focused={linkKey(c.link.ref, c.link.tgt) === focusKey} dark={dark} scale={s.objectScale * s.cardScale} />)}</>;
}
