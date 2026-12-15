// The 3D space: networks, boards, grids, nodes and panels, the camera and the menus over it. Only this folder imports three.
import { GizmoHelper, GizmoViewport } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import { Quaternion, Vector3 } from "three";
import { useStore } from "../useStore";
import { CadControls, type CadHandle } from "./CadControls";
import { NetworkObject, type SceneFrame } from "./network/NetworkObject";
import { PANEL_PX, PanelLayer, Panels3D } from "./Panels3D";
import { frames } from "./tie/portAt";
import { PickCard } from "./tie/OverlayCards";
import { TiePorts } from "./tie/Ports";
import { resetClaim, SpaceMenu } from "./SpaceMenu";
import { actsOn } from "./select3";
import { GridObject } from "./grid/GridObject";
import { PairNodeObject } from "./grid/PairNodeObject";
import { StyleNodeObject } from "./grid/StyleNodeObject";
import { ThinNodeObject } from "./grid/ThinNodeObject";
import { SortNodeObject } from "./grid/SortNodeObject";
import { isNode, nodesOf } from "../../nodeKinds";
import { MoveTriad } from "./MoveTriad";
import { BoardToolbars } from "./stats/BoardOverlay";
import { StatsBoards } from "./stats/StatsBoards";
import { lookAtBoard, ViewButtons } from "./ViewButtons";
import { secondary } from "./pointer";
import { PanelSelect } from "./PanelSelect";

const EMPTY: SceneFrame = { center: new Vector3(), extent: 16, box: { x0: -8, x1: 8, y0: -6, y1: 6, z: 0 }, ready: false };

/** Aim the camera at the first network once per workspace; afterwards panning is the viewer's own. */
function RecenterOn({ controls, frame, when }: { controls: React.RefObject<CadHandle | null>; frame: SceneFrame; when: string }) {
  const camera = useThree((t) => t.camera);
  useEffect(() => {
    const c = controls.current;
    if (!c) return;
    c.target.copy(frame.center);
    camera.position.set(frame.center.x, frame.center.y - frame.extent * 0.2, frame.center.z + frame.extent * 1.25);   // far enough to see it whole
    c.update();
  }, [when, controls.current === null]);
  return null;
}

export function GalaxyView({ dark }: { dark: boolean }) {
  const s = useStore();
  const controls = useRef<CadHandle>(null);
  const rightDown = useRef<{ x: number; y: number } | null>(null);
  const panelHost = useRef<HTMLDivElement>(null);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const [frame, setFrame] = useState<SceneFrame>(EMPTY);
  const lead = s.networks[0]?.id;
  // the first network's first drawn layers aim the camera; its later changes do not
  const aimed = frame.ready ? "ready" : "";

  return (
    <div className="map galaxy"
      onPointerDown={(e) => secondary(e) && (resetClaim(), (rightDown.current = { x: e.clientX, y: e.clientY }))}
      onPointerUp={(e) => {
        const d = rightDown.current;
        rightDown.current = null;
        if (!secondary(e) || !d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return setMenuAt(null);   // a right-drag pans
        const r = e.currentTarget.getBoundingClientRect();
        setMenuAt({ x: e.clientX - r.left, y: e.clientY - r.top });
      }}>
      {/* flat: no film tone mapping, which washes out the flat colours of cards, boards and labels */}
      <Canvas flat style={{ zIndex: 2, pointerEvents: "none" }} camera={{ position: [0, -4, 22], fov: 45 }} gl={{ alpha: true, antialias: true }}>
        <ambientLight intensity={1.6} />
        <directionalLight position={[10, 10, 20]} intensity={0.9} />
        <CadControls ref={controls} />
        <RecenterOn controls={controls} frame={frame} when={`${s.project}:${s.workspace}:${aimed}`} />
        <GizmoHelper alignment="bottom-right" margin={[70, 70]}>
          <GizmoViewport labels={["x", "y", "z"]} axisColors={["#e05555", "#3fbf6b", "#3a6df0"]} labelColor="#fff" />
        </GizmoHelper>
        {s.networks.map((n) => <NetworkObject key={n.id} net={n} dark={dark} onFrame={n.id === lead ? setFrame : undefined} />)}
        <TiePorts />
        <StatsBoards center={frame.center.toArray()} extent={frame.extent} height={frame.box.y1 - frame.box.y0} dark={dark} onAdded={(board) => {
          const spot = frames.get(`board:${board}`);
          if (spot) controls.current?.center(spot.at, spot.size * 1.6);
        }} />
        <PanelLayer host={panelHost} box={frame.box} />
        <PickCard dark={dark} />
        {s.grids.map((g) => <GridObject key={g.id} grid={g} dark={dark} />)}
        {s.pairNodes.map((n) => <PairNodeObject key={n.id} node={n} dark={dark} />)}
        {s.styleNodes.map((n) => <StyleNodeObject key={n.id} node={n} dark={dark} />)}
        {s.sortNodes.map((n) => <SortNodeObject key={n.id} node={n} dark={dark} />)}
        {s.thinNodes.map((n) => <ThinNodeObject key={n.id} node={n} dark={dark} />)}
        <MoveTriad />
      </Canvas>
      <div className="panel-host" ref={panelHost} />
      <Panels3D />
      <BoardToolbars onNormalTo={(board, size) => controls.current && lookAtBoard(controls.current, board, size)} />
      <ViewButtons controls={controls} frame={frame} />
      <PanelSelect />
      <SpaceMenu at={menuAt} onClose={() => setMenuAt(null)} onCenter={(t, face) => {
        const c = controls.current;
        const panelSpot = (at: [number, number, number], w: number, h: number, k: number) => ({ at: new Vector3(...at), size: Math.max(w, h) * k, w: w * k, h: h * k });
        const spotOf = (u: { kind: string; id: string }) => {
          const p = s.panels.find((q) => q.id === u.id);
          return u.kind === "board" || u.kind === "tie" ? frames.get(`board:${u.id}`) : u.kind === "network" ? frames.get(`net:${u.id}`)
            : u.kind === "grid" || isNode(u.kind) ? frames.get(`${u.kind}:${u.id}`)
            : p?.pose ? panelSpot(p.pose.p, p.w, p.h, PANEL_PX * s.objectScale * (p.pose.s ?? 1)) : undefined;
        };
        const panel = s.panels.find((q) => q.id === t.id);
        // centring frames the whole selection the item is in; facing looks at the item alone
        const spots = (face || isNode(t.kind) ? [t] : actsOn({ kind: t.kind, id: t.id })).flatMap((u) => spotOf(u) ?? []);
        const mid = spots.reduce((m, x) => m.add(x.at), new Vector3()).divideScalar(spots.length || 1);
        const spot = spots.length > 1 ? { at: mid, size: Math.max(...spots.map((x) => 2 * x.at.distanceTo(mid) + x.size)) } : spotOf(t);
        if (!c || !spot) return;
        if (!face) return c.center(spot.at, spot.size);
        // the item's stored pose is its upright: front local +z, up local +y
        const pose = t.kind === "board" || t.kind === "tie" ? s.stats.boards.find((b) => b.id === t.id)?.pose.q : t.kind === "grid" ? s.grids.find((g) => g.id === t.id)?.q : isNode(t.kind) ? nodesOf(s, t.kind).find((n) => n.id === t.id)?.q : panel?.pose?.q;
        const q = pose ? new Quaternion(...pose) : new Quaternion();
        const own = spotOf(t)!;
        c.look(own.at, new Vector3(0, 0, 1).applyQuaternion(q), new Vector3(0, 1, 0).applyQuaternion(q), own.w, own.h);
      }} />
    </div>
  );
}
