// A hand-set peak, as the Qt 'label peak' chip sets it: a click on the pair's plot marks its centre, the next its edge.
import { countUnsaved } from "./actions";
import { store, type CcgOptions } from "./core/store";
import { lagToolOn } from "./ext";
import { api } from "./io/api";
import { putFit } from "./io/traces";

/** A click at *lag* on a pair's plot or card: a module's Label tool takes it when on, else it marks the peak. */
export function labelClick(o: CcgOptions, session: string, ref: number, tgt: number, lag: number): void {
  const tool = lagToolOn(o);
  if (tool) return tool.click(session, ref, tgt, lag);
  const key = `${session}|${ref}|${tgt}`;
  const draft = store.get().labelDraft;
  if (draft?.key !== key) return store.set({ labelDraft: { key, center: lag } });
  store.set({ labelDraft: null });
  void saveLabel(session, ref, tgt, [draft.center, lag]);
}

/** *mark* [centre, edge] in ms, or null to clear it; saved with the pair's tags at the next save. */
export async function saveLabel(session: string, ref: number, tgt: number, mark: [number, number] | null): Promise<void> {
  try {
    putFit(session, ref, tgt, await api.peakLabel(session, ref, tgt, mark));
    countUnsaved();
  } catch (error) {
    store.set({ error: error instanceof Error ? error.message : String(error) });
  }
}
