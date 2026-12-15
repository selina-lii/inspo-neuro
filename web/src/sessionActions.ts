// Sessions load on demand: the first network, grid or panel to show one fetches it.
import { fail } from "./actions";
import type { SessionData } from "./core/session";
import { store } from "./core/store";
import type { Link } from "./core/types";
import { linkKey } from "./core/types";
import { api, type FitRow } from "./io/api";
import { requests } from "./io/requests";

const pending = requests<void>(false);
const segPending = requests<void>(false);
const embedding = requests<void>(false);


/** Links carry their position in the session list: per-segment arrays are in that order. */
export const indexed = (links: Link[]): Link[] => links.map((l, i) => ({ ...l, i }));

export function patchSession(session: string, patch: Partial<SessionData>): void {
  const d = store.get().data[session];
  if (d) store.set({ data: { ...store.get().data, [session]: { ...d, ...patch } } });
}

/** The session's neurons, links, shanks and segments; what is slow or seldom needed follows on its own. */
export function loadSession(session: string): Promise<void> {
  if (store.get().data[session]) return Promise.resolve();
  return pending.get(session, async () => {
    const [{ neurons, links, shanks }, { segments, bounds }] = await Promise.all([api.session(session), api.segments(session)]);
    store.set({ data: { ...store.get().data, [session]: {
      session, neurons, links: indexed(links), shanks, segments, bounds, segLinks: {}, themes: {}, extendUnits: [], neuronValues: null, embedding3: null,
    } } });
    api.neuronValues(session).then((v) => patchSession(session, { neuronValues: v }), fail);
    api.themes(session).then((t) => patchSession(session, { themes: t }), fail);
    api.extends(session).then((e) => patchSession(session, { extendUnits: e.units }), fail);
  }).catch(fail);
}

/** Load a segment's link values under the CCG panel's norms; an answer for norms since changed is dropped. */
export function ensureSegLinks(session: string, segment: string): void {
  const norms = store.get().ccg.norms.join();
  const ask = `${session}:${segment}:${norms}`;
  if (store.get().data[session]?.segLinks[segment]?.norms === norms) return;
  segPending.get(ask, () => api.segmentLinks(session, segment, store.get().ccg.norms).then((v) => {
    const d = store.get().data[session];
    if (d && store.get().ccg.norms.join() === norms) patchSession(session, { segLinks: { ...d.segLinks, [segment]: { ...v, norms } } });
  })).catch(fail);
}

/** New norms re-measure every loaded segment's CS; the old values draw until the new arrive. */
export function remeasure(): void {
  for (const d of Object.values(store.get().data)) for (const seg of Object.keys(d.segLinks)) ensureSegLinks(d.session, seg);
}

/** The session's 3D t-SNE, for a network laid out that way. */
export function loadEmbedding3(session: string): Promise<void> {
  if (store.get().data[session]?.embedding3) return Promise.resolve();
  return embedding.get(session, () => api.embedding3(session).then(({ xy }) => patchSession(session, { embedding3: xy.map(([x, y, z]) => ({ x, y, z })) }))).catch(fail);
}

/** A session's stored whole-session fits join its links. */
export function mergeFits(session: string, rows: FitRow[]): void {
  const d = store.get().data[session];
  if (!d) return;
  const byKey = new Map(rows.map((f) => [linkKey(f.ref, f.tgt), f]));
  patchSession(session, { links: d.links.map((l) => (byKey.has(linkKey(l.ref, l.tgt)) ? { ...l, fit: byKey.get(linkKey(l.ref, l.tgt))! } : l)) });
}

/** A project switch starts empty. */
export function forgetSessions(): void {
  store.set({ data: {} });
}
