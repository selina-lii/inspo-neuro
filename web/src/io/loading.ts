// What the server is still sending: requests open longer than a beat, named for the bottom-of-screen notice.
import { useSyncExternalStore } from "react";
import { store } from "../core/store";

const SLOW_MS = 400;
let open: string[] = [];
let reads = new AbortController();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());

/** "/traces/day1/lowres.bin?…" reads "traces · day1". */
const nameOf = (path: string) => path.split("?")[0]!.split("/").filter(Boolean).slice(0, 2).map((p) => decodeURIComponent(p).replace(/\.bin$/, "")).join(" · ");

/** Cancel every read still open, so what comes next is not queued behind them; writes and *keep* reads go on. */
export function abandonLoads(): void {
  reads.abort();
  reads = new AbortController();
}

// reads go one session at a time, in the order first asked: the server holds one session's CCGs, so interleaved sessions reload them
let active: string | null = null;
const inLane = new Map<string, number>();
let waiting: { lane: string; go: () => void }[] = [];

function enter(lane: string): Promise<void> {
  inLane.set(lane, (inLane.get(lane) ?? 0) + 1);
  active ??= lane;
  return lane === active ? Promise.resolve() : new Promise((go) => waiting.push({ lane, go }));
}

function leave(lane: string): void {
  const n = inLane.get(lane)! - 1;
  if (n) return void inLane.set(lane, n);
  inLane.delete(lane);
  if (lane !== active) return;
  active = waiting[0]?.lane ?? null;
  for (const w of waiting) if (w.lane === active) w.go();
  waiting = waiting.filter((w) => w.lane !== active);
}

/** fetch under /api, listed as loading once it outlasts a beat. */
export async function fetchApi(path: string, init?: RequestInit, keep = false): Promise<Response> {
  const name = nameOf(path);
  const token = decodeURIComponent(path.split("?")[0]!.split("/")[2] ?? "");
  const lane = !init?.method && store.get().sessions.includes(token) ? token : null;
  let shown = false;
  // only slow requests show, waiting their session's turn included: quick ones (polls, saves) would blink the notice
  const timer = window.setTimeout(() => ((shown = true), (open = [...open, name]), emit()), SLOW_MS);
  try {
    if (lane) await enter(lane);
    // a read the server dropped while it restarts (gateway down, project not reopened yet) goes again once it is back
    for (let tries = 0; ; tries++) {
      const response = await fetch(`/api${path}`, keep || init?.method ? init : { ...init, signal: reads.signal });
      if (init?.method || tries === 60 || ![409, 502, 503, 504].includes(response.status)) return response;
      await new Promise((r) => window.setTimeout(r, 1000));
    }
  } finally {
    window.clearTimeout(timer);
    if (lane) leave(lane);
    if (shown) (open = open.filter((n, i) => i !== open.indexOf(name))), emit();
  }
}

export const useLoading = (): string[] => useSyncExternalStore((f) => (listeners.add(f), () => listeners.delete(f)), () => open);
