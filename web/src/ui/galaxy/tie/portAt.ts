// Where things sit in the world, written each frame by the objects themselves: cable ports, and each object's frame.
import { useFrame } from "@react-three/fiber";
import { useEffect, type RefObject } from "react";
import { Plane, Quaternion, Vector3, type Camera, type Object3D, type Ray } from "three";

export const ports = new Map<string, Vector3>();

/** An object's face in the world, keyed "board:<id>", "grid:<id>", "node:<id>", "style:<id>" or "net:<id>": its centre,
 * turn, world width and height, its scale, and the top-left corner its toolbar stands on. */
export type Frame = { at: Vector3; q: Quaternion; w: number; h: number; size: number; scale: number; corner: Vector3 };

export const frames = new Map<string, Frame>();

/** Record *key*'s frame from its group and its face's box in the group's own units. */
export function writeFrame(key: string, g: Object3D, [x0, y0, x1, y1]: [number, number, number, number]): void {
  const scale = g.getWorldScale(new Vector3()).x;
  const [w, h] = [(x1 - x0) * scale, (y1 - y0) * scale];
  frames.set(key, {
    at: g.localToWorld(new Vector3((x0 + x1) / 2, (y0 + y1) / 2, 0)), q: g.getWorldQuaternion(new Quaternion()),
    w, h, size: Math.max(w, h), scale, corner: g.localToWorld(new Vector3(x0, y1, 0)),
  });
}

/** Keep *key*'s frame current while the object is drawn, and drop it when it goes. */
export function useObjectFrame(key: string, group: RefObject<Object3D | null>, box: [number, number, number, number]): void {
  useFrame(() => void (group.current && writeFrame(key, group.current, box)));
  useEffect(() => () => void frames.delete(key), [key]);
}

/** How far ahead of *camera* a new object goes: *d*, or nearer than every other object in view so none hides it. */
export function clearAhead(camera: Camera, d: number, self = ""): number {
  const ahead = camera.getWorldDirection(new Vector3());
  let near = d;
  for (const [key, f] of frames) {
    const z = f.at.clone().sub(camera.position).dot(ahead);
    const v = f.at.clone().project(camera);
    if (key !== self && z > 0 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1) near = Math.min(near, z * 0.8);
  }
  return near;
}

/** The nearest grid but *self* whose face *r* passes through. */
export function gridAt(r: Ray, self: string): string | null {
  let best: [number, string] | null = null;
  for (const [key, f] of frames) {
    if (!key.startsWith("grid:") || key === self) continue;
    const hit = r.intersectPlane(new Plane().setFromNormalAndCoplanarPoint(new Vector3(0, 0, 1).applyQuaternion(f.q), f.at), new Vector3());
    const local = hit?.clone().sub(f.at).applyQuaternion(f.q.clone().invert());
    const d = hit ? r.origin.distanceTo(hit) : Infinity;
    if (local && Math.abs(local.x) <= f.w / 2 && Math.abs(local.y) <= f.h / 2 && (!best || d < best[0])) best = [d, key.slice(5)];
  }
  return best?.[1] ?? null;
}
