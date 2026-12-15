// CCG traces per (session, segment, resolution), fetched once in bulk and held as typed arrays: a click draws from memory. Every
// view that draws a pair's CCG reads it through pairTrace.
import { normalize } from "../core/norms";
import { segmentHours, type SessionData } from "../core/session";
import { store, type BaselineMethod } from "../core/store";
import type { ExtendUnit, PairDetail, Trace } from "../core/types";
import { familyOf, hooks } from "../ext";
import { api } from "./api";
import { requests } from "./requests";
import { noteMissing } from "../fitActions";

export type Res = "lowres" | "highres";
type Block = { index: Map<string, number>; lags: number[]; rows: Float32Array; acg: Float32Array; p: Float32Array; pc: Float32Array; bins: number; made: Map<string, Trace>; acgs: Map<number, number[]> };

const KEEP = 24;   // (session, segment, resolution)s held at once; the least recently asked for that no view holds is dropped
const held = new Map<string, Block>();
const inUse = new Map<string, number>();   // views drawing each block: never dropped while one does
const pending = requests<void>(false);
const metas = requests<{ pairs: [number, number][]; lowres_lags: number[]; highres_lags: number[] }>(false);
const fits = requests<PairDetail["fit"] | undefined>(true);
const fitsHeld = new Map<string, PairDetail["fit"]>();
const fitBlocks = requests<Record<string, PairDetail["fit"]> | null>(true);   // every screened pair's fits of a (session, segment), in one request

/** Bumped whenever held data is dropped or rewritten, not when it merely lands: views that keep what they built check it. */
export let traceVersion = 0;

let bump = 0;
// fetches land in bursts: one redraw per burst, not one per fetch
export const landed = () => void (bump ||= window.setTimeout(() => (bump = 0, store.set({ tracesLoaded: store.get().tracesLoaded + 1 })), 50));

const tracesKey = (session: string, segment: string, res: Res, unscreened = false): string => `${session}:${segment}:${res}${unscreened ? ":unscreened" : ""}`;

/** One resolution of a segment's traces: a view loads only the resolution it draws; *unscreened* the pairs the screen didn't pass. */
export function loadTraces(session: string, segment: string, res: Res, unscreened = false): Promise<void> {
  const key = tracesKey(session, segment, res, unscreened);
  const have = held.get(key);
  if (have) return held.delete(key), held.set(key, have), Promise.resolve();
  return pending.get(key, () => Promise.all([
    metas.get(`${session}:${segment}:${unscreened}`, () => api.traces(session, segment, unscreened)),
    ...["", "_acg", "_p", "_pc"].map((f) => api.tracesBin(session, `${res}${f}`, segment, unscreened)),
  ]).then(([t, rows, acg, p, pc]) => {
    for (const old of [...held.keys()].filter((k) => !inUse.has(k)).slice(0, Math.max(0, held.size + 1 - KEEP))) dropTraces(old);
    const lags = res === "lowres" ? t.lowres_lags : t.highres_lags;
    held.set(key, { index: new Map(t.pairs.map(([r, g], i) => [`${r}-${g}`, i])), lags, rows: rows!, acg: acg!, p: p!, pc: pc!, bins: lags.length, made: new Map(), acgs: new Map() });
    landed();
  }));
}

/** Load blocks and keep them while a view draws them; the returned function lets them go. A segment the session lacks is skipped. */
export function holdTraces(blocks: [string, string, Res][]): () => void {
  const has = ([session, seg]: [string, string, Res]) => seg === "all" || !store.get().data[session] || store.get().data[session]!.segments.some((d) => d.name === seg);
  const mine = blocks.filter(has);
  const keys = mine.map(([session, seg, res]) => tracesKey(session, seg, res));
  for (const k of keys) inUse.set(k, (inUse.get(k) ?? 0) + 1);
  for (const [session, seg, res] of mine) void loadTraces(session, seg, res);
  return () => keys.forEach((k) => (inUse.get(k)! > 1 ? inUse.set(k, inUse.get(k)! - 1) : inUse.delete(k)));
}

/** After an admit: the session's pairs moved between its screened and unscreened traces. */
export function forgetTraces(session: string): void {
  traceVersion++;
  for (const k of [...held.keys()]) if (k.startsWith(`${session}:`)) dropTraces(k);
  metas.forget((k) => k.startsWith(`${session}:`));
}

/** Everything held from *session* dropped, so the views ask the server again. */
export function reloadSession(session: string): void {
  traceVersion++;
  const mine = (k: string) => k.startsWith(`${session}:`);
  forgetTraces(session);
  for (const k of [...bases.keys()]) if (mine(k)) bases.delete(k);
  for (const k of [...fitsHeld.keys()]) if (mine(k)) fitsHeld.delete(k);
  fits.forget(mine);
  fitBlocks.forget(mine);
  for (const f of hooks("reload")) f(session);
  landed();
}

const bases = new Map<string, Float32Array>();   // held only while their traces are: a cap of their own evicts rows a view still draws
const basesPending = requests<void>(false);

function dropTraces(key: string): void {
  held.delete(key);
  for (const k of [...bases.keys()]) if (k.startsWith(`${key}|`)) bases.delete(k);
}

/** Drop what was built from *session*'s *method* fits: the server rewrote them. */
export function forgetMethod(session: string, method: BaselineMethod): void {
  traceVersion++;
  const mine = (k: string) => k.startsWith(`${session}:`);
  const rows = [method, ...Object.keys(familyOf(method)?.rows ?? {}).map((r) => `${method}_${r}`)];
  for (const k of [...bases.keys()]) if (mine(k) && rows.some((m) => k.endsWith(`|${m}`))) bases.delete(k);
  for (const [k, b] of held) if (mine(k)) for (const m of [...b.made.keys()]) if (m.includes(`|${method}|`)) b.made.delete(m);
  for (const f of hooks("forget")) f(session, method);
  landed();
}

/** A method's baseline rows for a segment's traces, fetched once; conv's ride in the traces themselves. */
function baseRows(session: string, segment: string, res: Res, method: string, unscreened = false): Float32Array | undefined {
  const key = `${tracesKey(session, segment, res, unscreened)}|${method}`;
  const have = bases.get(key);
  if (have) return have;
  void basesPending.get(key, () => api.baselinesBin(session, method, res, segment, unscreened).then((rows) => {
    bases.set(key, rows);
    landed();
  }));
  return undefined;
}

// a module's per-bin rows must land before its traces draw
export const tracesHeld = (session: string, segment: string, res: Res, method: BaselineMethod = "conv"): boolean =>
  held.has(tracesKey(session, segment, res)) && (method === "conv" || method === "none" || baseRows(session, segment, res, method) !== undefined)
  && Object.entries(familyOf(method)?.rows ?? {}).every(([r, kind]) => kind === "one" || baseRows(session, segment, res, `${method}_${r}`) !== undefined);

/** A pair's trace: undefined while its block loads, null when no block holds it. */
export function traceOf(session: string, segment: string, ref: number, tgt: number, res: Res, method: BaselineMethod = "conv"): Trace | null | undefined {
  let unscreened = false;
  let t = held.get(tracesKey(session, segment, res));
  let row = t?.index.get(`${ref}-${tgt}`);
  if (t && row === undefined) {
    // a pair the screen didn't pass: its session's unscreened traces, loaded the first time one is asked for
    unscreened = true;
    t = held.get(tracesKey(session, segment, res, true));
    row = t?.index.get(`${ref}-${tgt}`);
    if (!t) return void loadTraces(session, segment, res, true);
  }
  if (!t || row === undefined) return null;
  const { lags, rows, p, pc, bins } = t;
  const start = row * bins * 2;
  const own = method === "conv" || method === "none" ? undefined : baseRows(session, segment, res, method, unscreened);
  const extra = Object.entries(familyOf(method)?.rows ?? {}).map(([r, kind]) => [r, kind, baseRows(session, segment, res, `${method}_${r}`, unscreened)] as const);
  // built once per block: every grid rebuild asks for every pair again
  const made = `${row}|${method}|${Boolean(own)}|${extra.map(([, , rows]) => Boolean(rows)).join("|")}`;
  const have = t.made.get(made);
  if (have) return have;
  const trace: Trace = {
    lags, ccg: Array.from(rows.subarray(start, start + bins)),
    baseline: own ? Array.from(own.subarray(row * bins, (row + 1) * bins)) : method === "conv" ? Array.from(rows.subarray(start + bins, start + 2 * bins)) : lags.map(() => NaN),
    ...(extra.some(([, kind, rows]) => kind === "bins" && rows) && { overlays: Object.fromEntries(extra.flatMap(([r, kind, rows]) => (kind === "bins" && rows ? [[r, Array.from(rows.subarray(row * bins, (row + 1) * bins))]] : []))) }),
    ...(extra.some(([, kind, rows]) => kind === "one" && rows) && { marks: Object.fromEntries(extra.flatMap(([r, kind, rows]) => (kind === "one" && rows ? [[r, rows[row]!]] : []))) }),
    p: Array.from(p.subarray(row * bins, (row + 1) * bins)), pc: Array.from(pc.subarray(row * bins, (row + 1) * bins)),
    acgs: { ref: acgOf(session, segment, ref, res), tgt: acgOf(session, segment, tgt, res) },
  };
  t.made.set(made, trace);
  return trace;
}

/** A pair's CCG over *segments* summed, counts and hours alike, under *norms*: undefined while any is loading, null when none holds it. */
export function pairTrace(d: SessionData | undefined, segments: string[], ref: number, tgt: number, res: Res, norms: string[], method: BaselineMethod = "conv"): Trace | null | undefined {
  const p = pairNormed(d, segments, ref, tgt, res, norms, method);
  return p && p.trace;
}

/** A segment's trace as thinned: null where its draw has none, undefined while it loads. */
export type Thinning = (segment: string, t: Trace) => Trace | null | undefined;

/** pairTrace with the factor its fit curve is divided by; *thin* swaps each segment's trace for its thinned draw. */
export function pairNormed(d: SessionData | undefined, segments: string[], ref: number, tgt: number, res: Res, norms: string[], method: BaselineMethod = "conv", thin?: Thinning): ReturnType<typeof normalize> | null | undefined {
  if (!d || !segments.every((seg) => tracesHeld(d.session, seg, res, method))) return undefined;
  const got = segments.map((seg) => {
    const t = traceOf(d.session, seg, ref, tgt, res, method);
    return t && thin ? thin(seg, t) : t;
  });
  if (got.includes(undefined)) return undefined;
  const parts = segments.flatMap((seg, i) => (got[i] ? [{ t: got[i]!, h: segmentHours(d, seg) }] : []));
  if (!parts.length) return null;
  const sum = (f: (t: Trace) => number[] | null | undefined) => parts[0]!.t.lags.map((_, i) => parts.reduce((a, x) => a + (f(x.t)?.[i] ?? 0), 0));
  // p-values of one segment stand; summed segments have none
  const raw: Trace = parts.length === 1 ? parts[0]!.t : { lags: parts[0]!.t.lags, ccg: sum((t) => t.ccg), baseline: sum((t) => t.baseline),
    ...(parts[0]!.t.overlays && { overlays: Object.fromEntries(Object.keys(parts[0]!.t.overlays).map((k) => [k, sum((t) => t.overlays?.[k])])) }), acgs: { ref: sum((t) => t.acgs?.ref), tgt: sum((t) => t.acgs?.tgt) } };
  const [a, b] = [d.neurons[ref], d.neurons[tgt]];
  return normalize(raw, norms, { refRate: a?.rate ?? 1, tgtRate: b?.rate ?? 1, hours: parts.reduce((x, p) => x + p.h, 0) });
}

/** One neuron's ACG in the segment, on the same lag axis as its CCGs. */
export function acgOf(session: string, segment: string, neuron: number, res: Res): number[] | null {
  const t = held.get(tracesKey(session, segment, res));
  if (!t) return null;
  const { acg, bins } = t;
  const have = t.acgs.get(neuron) ?? Array.from(acg.subarray(neuron * bins, (neuron + 1) * bins));
  t.acgs.set(neuron, have);
  return have;
}

const blockOf = (session: string, segment: string) => fitBlocks.get(`${session}:${segment}`, () => api.fitBlock(session, segment));

/** The pair's stored peak fit in a segment; a block not stored is listed as missing. */
export function fitOf(session: string, segment: string, ref: number, tgt: number): Promise<PairDetail["fit"] | undefined> {
  const key = `${session}:${segment}:${ref}-${tgt}`;
  return fits.get(key, () => blockOf(session, segment).then((b) => {
    if (!b) return noteMissing(session, segment), undefined;
    // a pair the screen didn't pass has no place in its block: it is asked for alone
    return b[`${ref}-${tgt}`] ?? api.fit(session, ref, tgt, segment);
  }).then((f) => (f && fitsHeld.set(key, f), landed(), f)));
}

/** One pair's fit for its own panel: the stored one, else fitted alone now. */
export const pairFitOf = (session: string, segment: string, ref: number, tgt: number): Promise<PairDetail["fit"]> =>
  blockOf(session, segment).then((b) => b?.[`${ref}-${tgt}`] ?? api.fit(session, ref, tgt, segment));

/** A block the queue just stored: its pairs are asked for again. */
export function forgetBlock(session: string, segment: string): void {
  traceVersion++;
  const mine = (k: string) => k.startsWith(`${session}:${segment}:`);
  fits.forget(mine);
  fitBlocks.forget((k) => k === `${session}:${segment}`);
  for (const k of [...fitsHeld.keys()]) if (mine(k)) fitsHeld.delete(k);
  landed();
}

/** The pair's fit if landed, divided by *scale*; asks for it otherwise. */
export function heldFit(session: string, segment: string, ref: number, tgt: number, scale: number): PairDetail["fit"] | undefined {
  void fitOf(session, segment, ref, tgt);
  const f = fitsHeld.get(`${session}:${segment}:${ref}-${tgt}`);
  const label = f?.hand_label;
  return f && { ...f, curve: f.curve?.map((v) => v / scale), hand_label: label && { ...label, curve: label.curve && label.curve.map((v) => v / scale) } };
}

export function forgetFits(session: string, ref: number, tgt: number): void {
  traceVersion++;
  const drop = (k: string) => k.startsWith(`${session}:`) && k.endsWith(`:${ref}-${tgt}`);
  fits.forget(drop);
  fitBlocks.forget((k) => k.startsWith(`${session}:`));
  for (const k of [...fitsHeld.keys()]) if (drop(k)) fitsHeld.delete(k);
}

/** A pair's fit the server just rewrote: every segment's copy dropped, the whole session's replaced, and every view redrawn. */
export function putFit(session: string, ref: number, tgt: number, fit: PairDetail["fit"]): void {
  forgetFits(session, ref, tgt);
  setFit(session, "all", ref, tgt, fit);
  landed();
}

export function setFit(session: string, segment: string, ref: number, tgt: number, fit: PairDetail["fit"]): void {
  traceVersion++;
  fits.put(`${session}:${segment}:${ref}-${tgt}`, fit);
  fitsHeld.set(`${session}:${segment}:${ref}-${tgt}`, fit);
}

const waveforms = requests<{ t_ms: number[] | null; amp: number[] | null }>(true);

/** A neuron's peak-channel waveform, fetched once per session and neuron. */
export function waveformOf(session: string, idx: number): Promise<{ t_ms: number[] | null; amp: number[] | null }> {
  const key = `${session}:${idx}`;
  return waveforms.get(key, () => api.waveform(session, idx));
}

type ExtendTraces = { index: Map<string, number>; lags: number[]; rows: Float32Array; acgs: Float32Array };
const extended = new Map<string, ExtendTraces>();
const extPending = requests<void>(false);

/** "name|window|bin|segment", as a CCG panel's extend option names a stored unit. */
export const parseExtend = (v: string): ExtendUnit => {
  const [name, w, b, segment] = v.split("|") as [string, string, string, string];
  return { name, window_ms: Number(w), bin_ms: Number(b), segment, n_computed: 0 };
};

/** Every computed pair and ACG of a stored extend unit in *session*, fetched once in bulk. */
export function loadExtend(session: string, extend: string): Promise<void> {
  const key = `${session}:${extend}`;
  if (extended.has(key)) return Promise.resolve();
  return extPending.get(key, () => api.extendTraces(session, parseExtend(extend)).then(([meta, data]) => {
    const split = meta.pairs.length * meta.lags.length * 2;
    extended.set(key, { index: new Map(meta.pairs.map(([r, t], i) => [`${r}-${t}`, i])), lags: meta.lags, rows: data.subarray(0, split), acgs: data.subarray(split) });
    landed();
  }));
}

/** The pair in an extend unit with its ACGs: undefined while loading, null when the unit never computed it. */
export function extendTraceOf(session: string, extend: string, ref: number, tgt: number): Trace | null | undefined {
  const t = extended.get(`${session}:${extend}`);
  if (!t) return undefined;
  const row = t.index.get(`${ref}-${tgt}`);
  if (row === undefined) return null;
  const bins = t.lags.length;
  const start = row * bins * 2;
  const acg = (n: number) => (t.acgs.length ? Array.from(t.acgs.subarray(n * bins, (n + 1) * bins)) : null);
  return { lags: t.lags, ccg: Array.from(t.rows.subarray(start, start + bins)), baseline: Array.from(t.rows.subarray(start + bins, start + 2 * bins)), acgs: { ref: acg(ref), tgt: acg(tgt) } };
}
