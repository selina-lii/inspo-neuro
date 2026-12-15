// Peak fits are stored data: a block a view asks for that isn't stored is listed, and fitted only once the viewer says so.
import { fail } from "./actions";
import { store } from "./core/store";
import { api } from "./io/api";
import { forgetBlock } from "./io/traces";
import { mergeFits } from "./sessionActions";

const skipped = new Set<string>();   // answered "skip" on this page: not asked again
let timer = 0;

const blocksOf = (keys: string[]): [string, string][] => keys.map((k) => k.split("|") as [string, string]);

export function noteMissing(session: string, segment: string): void {
  const key = `${session}|${segment}`;
  const { missingFits, fitJobs } = store.get();
  if (skipped.has(key) || missingFits.includes(key) || fitJobs?.queued.some(([s, g]) => s === session && g === segment)) return;
  store.set({ missingFits: [...missingFits, key] });
}

export function skipMissing(): void {
  for (const k of store.get().missingFits) skipped.add(k);
  store.set({ missingFits: [] });
}

/** Fit the listed blocks once, on the server, and keep them on disk. */
export function computeMissing(): void {
  const blocks = blocksOf(store.get().missingFits);
  store.set({ missingFits: [] });
  api.computeFits(blocks).then((jobs) => (store.set({ fitJobs: jobs }), poll()), fail);
}

function poll(): void {
  window.clearTimeout(timer);
  timer = window.setTimeout(async () => {
    const before = store.get().fitJobs?.queued ?? [];
    const now = await api.fitJobs().catch(fail);
    if (!now) return;
    for (const [session, segment] of before) {
      if (now.queued.some(([s, g]) => s === session && g === segment)) continue;
      forgetBlock(session, segment);
      if (segment === "all") api.fits(session).then((rows) => mergeFits(session, rows), fail);
    }
    store.set({ fitJobs: now.queued.length ? now : null });
    if (now.queued.length) poll();
  }, 3000);
}
