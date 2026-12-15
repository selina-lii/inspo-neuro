// One session's data as the app holds it: loaded the first time a network, grid or panel shows the session. No React.
import type { ExtendUnit, Link, Neuron, NeuronValues, Point3, SegLinks, Segment, Shank } from "./types";

export type SessionData = {
  session: string; neurons: Neuron[]; links: Link[]; shanks: Shank[]; segments: Segment[]; bounds: [number, number];
  segLinks: Record<string, SegLinks>;   // per segment, loaded on first use
  themes: Record<string, [number, number, string][]>; extendUnits: ExtendUnit[]; neuronValues: NeuronValues | null;
  embedding3: Point3[] | null;   // its 3D t-SNE, fetched when a network first lays it out that way
};

/** A segment's length in hours, the whole session for 'all'. */
export function segmentHours(d: SessionData | undefined, segment: string): number {
  if (!d) return 1;
  const seg = d.segments.find((x) => x.name === segment);
  return (seg ? seg.duration : d.bounds[1] - d.bounds[0]) / 3600;
}

/** A pair's link in its session, by position. */
export const linkOf = (d: SessionData | undefined, ref: number, tgt: number): Link | undefined => d?.links.find((l) => l.ref === ref && l.tgt === tgt);

export const pairKey = (session: string, ref: number, tgt: number) => `${session}|${ref}|${tgt}`;

export function splitPair(key: string): [string, number, number] {
  const [session, r, t] = key.split("|") as [string, string, string];
  return [session, Number(r), Number(t)];
}

/** Every segment name of the loaded sessions, in the order they first appear. */
export const knownSegments = (data: Record<string, SessionData>): string[] => [...new Set(Object.values(data).flatMap((d) => d.segments.map((x) => x.name)))];
