// The blue bar on every 3D object: one size on screen whatever the object's own scale, its link dot off the right end.
import { useFrame, type ThreeElements } from "@react-three/fiber";
import { useRef } from "react";
import { Vector3, type Group } from "three";
import { store } from "../../core/store";
import { newScale } from "../../statsActions";
import { Label3D } from "./stats/Label3D";
import { ports } from "./tie/portAt";

export const TITLE_BAR = 0.44;
export const PORT_GAP = 0.25;
export const BODY_LINE = 0.22;   // a 3D panel's 11px body text

/** From an object's own units to the shared title size, given the object's world scale. */
export const titleK = (worldScale: number) => (store.get().objectScale * newScale()) / worldScale;

type Props = { x: number; y: number; z?: number; width: number; k: number; title: string; color: string; opacity?: number; bar?: ThreeElements["mesh"]; port?: string; fold?: { folded: boolean; toggle(): void } };

export function TitleBar({ x, y, z = 0, width, k, title, color, opacity = 0.85, bar, port, fold }: Props) {
  const g = useRef<Group>(null);
  useFrame(() => void (port && g.current && ports.set(port, g.current.localToWorld(new Vector3(width / k + PORT_GAP, TITLE_BAR / 2, 0)))));
  return (
    <group ref={g} position={[x, y, z]} scale={k}>
      <mesh position={[width / k / 2, TITLE_BAR / 2, -0.01]} {...bar}>
        <planeGeometry args={[width / k, TITLE_BAR]} />
        <meshBasicMaterial color={color} transparent opacity={opacity} side={2} />
      </mesh>
      <Label3D text={title} position={[0.12, TITLE_BAR / 2, 0]} height={0.24} color="#ffffff" anchor="left" bold />
      {fold && (
        <mesh position={[width / k - TITLE_BAR / 2, TITLE_BAR / 2, 0.005]} onClick={(e) => (e.stopPropagation(), fold.toggle())} onPointerDown={(e) => e.stopPropagation()}>
          <planeGeometry args={[TITLE_BAR, TITLE_BAR]} />
          <meshBasicMaterial color={color} side={2} />
          <Label3D text={fold.folded ? "▸" : "▾"} position={[0, 0, 0.005]} height={0.3} color="#ffffff" />
        </mesh>
      )}
    </group>
  );
}
