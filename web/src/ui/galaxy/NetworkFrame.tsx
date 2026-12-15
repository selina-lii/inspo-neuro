// A network's selection box: a box round its layers and a title bar above it. Click the bar to select the network
// (pink outline, corner ticks where it can be resized); drag it to move a network that can move; Delete closes it.
import type { ThreeEvent } from "@react-three/fiber";
import { useMemo } from "react";
import { BufferGeometry, Float32BufferAttribute } from "three";
import { PICK_COLOR } from "../../core/colors";
import { TITLE_BAR, TitleBar } from "./TitleBar";

type Props = {
  box: [number, number, number, number]; z: [number, number]; k: number; port: string; label: string; picked: boolean; onMenu(): void;
  onPress?: (e: ThreeEvent<PointerEvent>) => void;
};

export function NetworkFrame({ box: [x0, y0, x1, y1], z: [z0, z1], k, port, label, picked, onMenu, onPress }: Props) {
  const top = y1 + TITLE_BAR * k;
  const outline = useMemo(() => {
    const face = (z: number) => [x0, y0, z, x1, y0, z, x1, y0, z, x1, top, z, x1, top, z, x0, top, z, x0, top, z, x0, y0, z];
    const edges = [[x0, y0], [x1, y0], [x1, top], [x0, top]].flatMap(([x, y]) => [x!, y!, z0, x!, y!, z1]);
    return new BufferGeometry().setAttribute("position", new Float32BufferAttribute([...face(z0), ...face(z1), ...edges], 3));
  }, [x0, y0, x1, top, z0, z1]);
  return (
    <group onContextMenu={onMenu}>
      <lineSegments geometry={outline} userData={{ edge: true }}>
        <lineBasicMaterial color={picked ? PICK_COLOR : "#8a8f98"} transparent opacity={picked ? 0.5 : 0.12} depthWrite={false} />
      </lineSegments>
      <TitleBar x={x0} y={y1} z={z1 + 0.01} width={x1 - x0} k={k} title={label} color={picked ? PICK_COLOR : "#3a6df0"} bar={{ onPointerDown: onPress }} port={port} />
    </group>
  );
}
