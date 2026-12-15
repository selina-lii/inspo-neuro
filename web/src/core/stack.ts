// A stats test cabled into a network: the sessions it spans, the rows that cover each. No React, no three.
import type { SessionData } from "./session";
import { resolveFollows, type StatsConfig, type StatsOptions, type StatsResult, type StatsValue } from "./stats";

/** A board cabled into a network, its input; `fresh` until the scene has arranged it. `at`: where the board stood once
 * arranged; the network's layers move by the board's offset from there. */
export type Tie = { board: string; network: string; fresh?: boolean; at?: [number, number, number]; owned?: boolean };   // owned: the network was made for this test and goes with it

export type Playback = { board: string; row: number; playing: boolean; ms: number };

export type StackRow = { name: string; color: string; segments: string[] };

/** Sessions with values on the result, in the order its rows first show them. */
export function testSessions(result: StatsResult, values: Record<string, StatsValue>): string[] {
  return [...new Set(result.rows.flatMap((r) => r.ids.map((id) => values[id]?.session).filter((s): s is string => Boolean(s))))];
}

/** Each result row with the segments its values were measured in, 'all' for the whole session. */
export function stackRows(result: StatsResult, config: StatsConfig, options: StatsOptions): StackRow[] {
  const rows = resolveFollows(config.rows, options);
  return result.rows.map((r) => ({
    name: r.name, color: r.color,
    segments: (rows.find((c) => c.name === r.name)?.segments ?? []).map((s) => (s === options.all_segments ? "all" : s)),
  }));
}

/** Indices of the rows holding a pair ("session|ref|tgt"). */
export const rowsWithPair = (result: StatsResult, values: Record<string, StatsValue>, pair: string): number[] =>
  result.rows.flatMap((r, i) => (r.ids.some((id) => values[id]?.pair === pair) ? [i] : []));

/** The segment a row shows on a session's layer: its first one the session has. */
export const rowSegment = (d: SessionData, row: StackRow): string | null => row.segments.find((s) => s === "all" || d.segments.some((x) => x.name === s)) ?? null;
