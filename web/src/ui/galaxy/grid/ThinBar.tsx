// A thinning node's panel: which side thins, burst units, draws, and the draw shown.
import type { ThinMode, ThinNode } from "../../../core/grid";
import { patchThin } from "../../../gridActions";
import { useStore } from "../../useStore";
import { FloatBar } from "../stats/BoardOverlay";
import { THIN_NAMES, thinnedGrids } from "./ThinNodeObject";
import { NumField } from "../../NumField";

export function ThinBar({ node }: { node: ThinNode }) {
  const s = useStore();
  const n = thinnedGrids(s, node).length;
  const set = (patch: Partial<ThinNode>) => patchThin(node.id, patch);
  return (
    <FloatBar id={`thin:${node.id}`} panel>
      <details open>
        <summary>Thinning</summary>
        <div className="row">
          <span className="muted">thin</span>
          <select value={node.mode} onChange={(e) => set({ mode: e.target.value as ThinMode })}>
            {(Object.keys(THIN_NAMES) as ThinMode[]).map((k) => <option key={k} value={k}>{THIN_NAMES[k]}</option>)}
          </select>
          <span className="muted">to its lowest rate where the pair is on, over the segments its grid draws</span>
        </div>
        <div className="row">
          <span className="muted" title="spikes closer than this are kept or dropped together; 0 thins spikes one by one">bursts</span>
          <NumField min={0} max={50} step={1} style={{ width: 48 }} value={node.burstMs} onCommit={(v) => v !== null && set({ burstMs: v })} />
          <span className="muted">ms</span>
          <span className="sep" />
          <span className="muted" title="draws a fit averages over; the cards show one">draws</span>
          <NumField min={1} max={100} step={1} style={{ width: 48 }} value={node.draws} onCommit={(v) => v !== null && set({ draws: v })} />
          <span className="sep" />
          <span className="muted">draw</span>
          <NumField min={0} step={1} style={{ width: 48 }} value={node.seed} onCommit={(v) => v !== null && set({ seed: v })} />
          <button title="another random draw" onClick={() => set({ seed: node.seed + 1 })}>⟳ redraw</button>
        </div>
        <div className="muted note">{n ? `thins ${n} grid${n > 1 ? "s" : ""}: their cards show this draw` : "cable it to a grid: its cards show one thinned draw"}</div>
      </details>
    </FloatBar>
  );
}
