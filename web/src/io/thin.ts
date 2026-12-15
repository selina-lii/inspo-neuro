// One thinned draw of the CCGs a grid shows, per (session, segment, resolution, thinning settings): one request for all its pairs.
import type { ThinNode } from "../core/grid";
import { store } from "../core/store";
import type { Trace } from "../core/types";
import { api } from "./api";
import { requests } from "./requests";
import type { Thinning } from "./traces";

const KEEP = 24;
const held = new Map<string, Map<string, Float32Array>>();   // per request, "ref-tgt" → its CCG row then its baseline row
const pending = requests<void>(false);

/** The thinning *node* applies to *pairs* of *session*, each neuron at its lowest rate over *among*: each trace becomes its thinned draw, its CCG and conv baseline. */
export function thinning(node: ThinNode, among: string[], session: string, res: string, pairs: [number, number][], ref: number, tgt: number): Thinning {
  const cfg = { mode: node.mode, among, burst_ms: node.burstMs, seed: node.seed };
  return (segment: string, t: Trace) => {
    const key = JSON.stringify([session, segment, res, cfg, pairs]);
    const have = held.get(key);
    if (!have) {
      void pending.get(key, () => api.thinCcgs({ session, segment, res, pairs, ...cfg }).then((rows) => {
        const n = 2 * t.lags.length;
        return new Map(pairs.map(([r, g], i): [string, Float32Array] => [`${r}-${g}`, rows.subarray(i * n, (i + 1) * n)]));
      }, (error) => (store.set({ error: `thinning: ${error instanceof Error ? error.message : String(error)}` }), new Map<string, Float32Array>())).then((rows) => {
        while (held.size >= KEEP) held.delete(held.keys().next().value!);
        held.set(key, rows);
        store.set({ tracesLoaded: store.get().tracesLoaded + 1 });
      }));
      return undefined;
    }
    const row = have.get(`${ref}-${tgt}`);
    const n = t.lags.length;
    return row ? { lags: t.lags, ccg: Array.from(row.subarray(0, n)), baseline: Array.from(row.subarray(n)), acgs: t.acgs } : null;
  };
}
