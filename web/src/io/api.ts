// The only module that knows the API's URLs.
import type { WorkspaceDoc } from "../workspaceActions";
import type { ExtendUnit, FitJobs, GroupMeta, Link, Neuron, NeuronValues, PairDetail, SegLinks, Segment, Shank } from "../core/types";
import { fetchApi } from "./loading";

export async function call<T>(path: string, init?: RequestInit, keep = false): Promise<T> {
  const response = await fetchApi(path, { headers: { "Content-Type": "application/json" }, ...init }, keep);
  if (!response.ok) {
    const body = await response.json().catch(() => ({ detail: response.statusText }));
    throw new Error(body.detail ?? response.statusText);
  }
  return response.json() as Promise<T>;
}

export type JitterResult = { j_avg: number[]; j_lo: number[]; j_hi: number[]; bands: Record<string, number[]> | null; j_pval: number | null };
export type JitterStatus = { status: "none" | "running" | "done" | "error"; result?: JitterResult; error?: string };

export type FitRow = { ref: number; tgt: number } & NonNullable<Link["fit"]>;
/** A peak-fit block not stored: its pairs, and the seconds fitting them would take. */
export type MissingFit = { session: string; segment: string; pairs: number; seconds: number };

export const api = {
  pick: (query: object) => call<{ pairs: string[] }>("/pick", { method: "POST", body: JSON.stringify(query) }),
  projects: () => call<{ projects: string[]; labels: Record<string, string>; open: string | null }>("/projects"),
  labelProject: (name: string, label: string) => call<{ label: string }>(`/projects/${encodeURIComponent(name)}/label`, { method: "POST", body: JSON.stringify({ label }) }),
  open: (name: string, discard = false) => call<{ name: string }>(`/open/${encodeURIComponent(name)}?discard=${discard}`, { method: "POST" }),
  workspaces: () => call<{ names: string[] }>("/workspaces"),
  workspace: (name: string) => call<WorkspaceDoc>(`/workspaces/${encodeURIComponent(name)}`),
  saveWorkspace: (name: string, doc: WorkspaceDoc) => call<{ ok: boolean }>(`/workspaces/${encodeURIComponent(name)}`, { method: "PUT", body: JSON.stringify(doc) }),
  renameWorkspace: (name: string, to: string) => call<{ ok: boolean }>(`/workspaces/${encodeURIComponent(name)}/rename`, { method: "POST", body: JSON.stringify({ to }) }),
  deleteWorkspace: (name: string) => call<{ ok: boolean }>(`/workspaces/${encodeURIComponent(name)}`, { method: "DELETE" }),
  unsaved: () => call<{ unsaved: number }>("/unsaved"),
  save: (name: string) => call<{ unsaved: number }>("/save", { method: "POST", body: JSON.stringify({ name }) }),
  sessions: () => call<{ name: string; sessions: string[]; pair_groups: string[]; neuron_groups: string[]; group_meta: Record<string, GroupMeta> }>("/sessions"),
  session: (s: string) => call<{ neurons: Neuron[]; links: Link[]; shanks: Shank[] }>(`/session/${encodeURIComponent(s)}`),
  embedding3: (s: string, seed = 0) => call<{ xy: [number, number, number][] }>(`/layout/${encodeURIComponent(s)}/embedding?seed=${seed}&dims=3`),
  traces: (s: string, seg: string, unscreened = false) =>
    call<{ pairs: [number, number][]; lowres_lags: number[]; highres_lags: number[]; n_neurons: number }>(`/traces/${encodeURIComponent(s)}?segment=${encodeURIComponent(seg)}&unscreened=${unscreened}`),
  tracesBin: async (s: string, res: string, seg: string, unscreened = false): Promise<Float32Array> => {
    const response = await fetchApi(`/traces/${encodeURIComponent(s)}/${res}.bin?segment=${encodeURIComponent(seg)}&unscreened=${unscreened}`);
    if (!response.ok) throw new Error(response.statusText);
    return new Float32Array(await response.arrayBuffer());
  },
  thinCcgs: async (req: { session: string; segment: string; res: string; pairs: [number, number][]; mode: string; among: string[]; burst_ms: number; seed: number }): Promise<Float32Array> => {
    const response = await fetchApi("/thin_ccgs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req) });
    if (!response.ok) throw new Error(response.statusText);
    return new Float32Array(await response.arrayBuffer());
  },
  baselinesBin: async (s: string, method: string, res: string, seg: string, unscreened = false): Promise<Float32Array> => {
    const response = await fetchApi(`/baselines/${encodeURIComponent(s)}/${method}/${res}.bin?segment=${encodeURIComponent(seg)}&unscreened=${unscreened}`);
    if (!response.ok) throw new Error(response.statusText);
    return new Float32Array(await response.arrayBuffer());
  },
  fitBlock: (s: string, seg: string) => call<Record<string, PairDetail["fit"]> | null>(`/fit_block/${encodeURIComponent(s)}?segment=${encodeURIComponent(seg)}`),
  fit: (s: string, ref: number, tgt: number, seg: string) =>
    call<PairDetail["fit"]>(`/fit/${encodeURIComponent(s)}/${ref}/${tgt}?segment=${encodeURIComponent(seg)}`),
  snapshots: () => call<{ snapshots: { name: string; sessions: string[] }[] }>("/snapshots"),
  openSnapshot: (name: string, discard = false) => call<{ unsaved: number }>(`/snapshots/${encodeURIComponent(name)}/open?discard=${discard}`, { method: "POST" }),
  extends: (s: string) => call<{ units: ExtendUnit[] }>(`/extends/${encodeURIComponent(s)}`),
  extendTraces: async (s: string, u: ExtendUnit): Promise<[{ pairs: [number, number][]; lags: number[]; neurons: number }, Float32Array]> => {
    const q = `name=${encodeURIComponent(u.name)}&window_ms=${u.window_ms}&bin_ms=${u.bin_ms}&segment=${encodeURIComponent(u.segment)}`;
    const response = await fetchApi(`/extend_rows/${encodeURIComponent(s)}?${q}`);
    if (!response.ok) throw new Error(response.statusText);
    return [await call(`/extend_traces/${encodeURIComponent(s)}?${q}`), new Float32Array(await response.arrayBuffer())];
  },
  themes: (s: string) => call<Record<string, [number, number, string][]>>(`/themes/${encodeURIComponent(s)}`),
  segments: (s: string) => call<{ segments: Segment[]; bounds: [number, number] }>(`/segments/${encodeURIComponent(s)}`),
  segmentLinks: (s: string, seg: string, norms: string[]) => call<SegLinks>(`/segment_links/${encodeURIComponent(s)}/${encodeURIComponent(seg)}?norms=${norms.join(",")}`),
  neuronValues: (s: string) => call<NeuronValues>(`/neuron_values/${encodeURIComponent(s)}`),
  placefield: (s: string, nid: number) => call<{ curves: { block: string; direction: string; rate: (number | null)[] }[] }>(`/placefield/${encodeURIComponent(s)}/${nid}`),
  waveform: (s: string, idx: number) => call<{ t_ms: number[] | null; amp: number[] | null }>(`/waveform/${encodeURIComponent(s)}/${idx}`),
  jitterStart: (s: string, ref: number, tgt: number, res: string) => call<JitterStatus>(`/jitter/${encodeURIComponent(s)}/${ref}/${tgt}?res=${res}`, { method: "POST" }),
  jitterStatus: (s: string, ref: number, tgt: number, res: string) => call<JitterStatus>(`/jitter/${encodeURIComponent(s)}/${ref}/${tgt}?res=${res}`, undefined, true),
  admit: (s: string, pairs: number[][]) =>
    call<{ neurons: Neuron[]; links: Link[] }>("/admit", { method: "POST", body: JSON.stringify({ session: s, pairs }) }),
  pairState: (s: string, pairs: number[][], state: string) =>
    call<{ neurons: Neuron[]; links: Link[] }>("/pair_state", { method: "POST", body: JSON.stringify({ session: s, pairs, state }) }),
  peakLabel: (session: string, ref: number, tgt: number, mark: [number, number] | null) =>
    call<PairDetail["fit"]>("/peak_label", { method: "POST", body: JSON.stringify({ session, ref, tgt, mark }) }),
  peakCalls: (s: string, ref: number, tgt: number, calls: [number, boolean][]) =>
    call<PairDetail["fit"]>("/peak_calls", { method: "POST", body: JSON.stringify({ session: s, ref, tgt, calls }) }),
  fits: (s: string) => call<FitRow[]>(`/fits/${encodeURIComponent(s)}`, undefined, true),
  missingFits: (blocks: [string, string][]) => call<MissingFit[]>("/fits/missing", { method: "POST", body: JSON.stringify({ blocks }) }),
  computeFits: (blocks: [string, string][]) => call<FitJobs>("/fits/compute", { method: "POST", body: JSON.stringify({ blocks }) }),
  csAvailable: (pairs: string[], segments: string[]) => call<{ method: string; have: number; total: number }[]>("/cs_available", { method: "POST", body: JSON.stringify({ pairs, segments }) }),
  fitJobs: () => call<FitJobs>("/fits/jobs", undefined, true),
  saveImages: (images: Record<string, string>) => call<{ folder: string }>("/images", { method: "POST", body: JSON.stringify({ images }) }),
  tags: (edit: { kind: "pair" | "neuron"; group: string; op: "add" | "remove"; members: Record<string, (number | number[])[]> }) =>
    call<Record<string, { neurons: Neuron[]; links: Link[] }>>("/tags", { method: "POST", body: JSON.stringify(edit) }),
};

