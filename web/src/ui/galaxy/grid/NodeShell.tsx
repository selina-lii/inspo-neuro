// A node in 3D: a title bar that drags it, a body, and its cable ports' places; a new one comes to the middle of the view.
import { useThree } from "@react-three/fiber";
import { useEffect, useRef, type ReactNode } from "react";
import { Vector3, type Group } from "three";
import type { Quat, Vec3 } from "../../../core/stats";
import { useStore } from "../../useStore";
import { PICK_COLOR } from "../../../core/colors";
import { selected3 } from "../../../core/select";
import { useBody } from "../select3";
import { claimMenu, type Target } from "../SpaceMenu";
import { rename, titleTip } from "../titleTip";
import { clearAhead, useObjectFrame } from "../tie/portAt";
import { barPress } from "../gesture";
import { TITLE_BAR, TitleBar, titleK } from "../TitleBar";
import { newScale } from "../../../statsActions";
import { NODE_KINDS, type NodeKind } from "../../../nodeKinds";

export const NODE_W = 3.2;
export const NODE_BAR = 0.44;

type Props = { target: Target; label?: string; height: number; pose: { p: Vec3; q: Quat; s?: number; summon?: boolean }; place(patch: { p: Vec3; q: Quat; s: number; summon?: false }): void; output: string; dark: boolean; children?: ReactNode };

export function NodeShell({ target, label, height, pose, place, output, dark, children }: Props) {
  const { objectScale } = useStore();
  const group = useRef<Group>(null);
  const camera = useThree((t) => t.camera);
  const kind = target.kind as NodeKind;
  // a label names the node, never hides what kind it is
  const title = label ? `${NODE_KINDS[kind].title}: ${label}` : NODE_KINDS[kind].title;
  const body = useBody(kind, target.id, group);
  const s = useStore();
  const picked = selected3(s, kind, target.id);
  const key = `${target.kind}:${target.id}`;

  const scale = objectScale * (pose.s ?? 1);
  const k = titleK(scale);

  useEffect(() => {
    if (!pose.summon) return;
    const n = pose.s ?? newScale();
    const at = camera.position.clone().addScaledVector(camera.getWorldDirection(new Vector3()), clearAhead(camera, 14 * n, key)).addScaledVector(new Vector3(1, 0, 0).applyQuaternion(camera.quaternion), (-NODE_W / 2) * objectScale * n);
    place({ summon: false, s: n, p: at.toArray() as Vec3, q: camera.quaternion.toArray() as Quat });
  }, [pose.summon]);

  useObjectFrame(key, group, [0, -height, NODE_W, TITLE_BAR * k]);

  return (
    <group ref={group} position={pose.p} quaternion={pose.q} scale={scale} {...body} onContextMenu={() => claimMenu(target)}>
      <TitleBar x={0} y={0} width={NODE_W} k={k} title={title} color={picked ? PICK_COLOR : "#3a6df0"} opacity={1} port={output}
        bar={{ onPointerDown: barPress({ kind, id: target.id }), ...titleTip(title), onDoubleClick: (e) => (e.stopPropagation(), rename({ kind, id: target.id })) }} />
      <mesh position={[NODE_W / 2, -height / 2 + NODE_BAR / 2, -0.02]}>
        <planeGeometry args={[NODE_W, height - NODE_BAR]} />
        <meshBasicMaterial color={dark ? "#20242b" : "#ffffff"} side={2} />
      </mesh>
      {children}
    </group>
  );
}
