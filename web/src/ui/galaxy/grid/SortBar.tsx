// A sorter node's panel: the order, and which way it runs; a trend order needs a grid of line cards.
import { TRENDS, type SortBy, type SortNode } from "../../../core/grid";
import { patchSort } from "../../../gridActions";
import { useStore } from "../../useStore";
import { FloatBar } from "../stats/BoardOverlay";
import { hasLines, sortNames, sortedGrids } from "./SortNodeObject";
import { shownOrder } from "./gridItems";

export function SortBar({ node }: { node: SortNode }) {
  const s = useStore();
  const lines = hasLines(s, node);
  const n = sortedGrids(s, node).length;
  return (
    <FloatBar id={`sort:${node.id}`} panel>
      <details open>
        <summary>Order</summary>
        <div className="row">
          <span className="muted">by</span>
          <select value={node.by} onChange={(e) => patchSort(node.id, { by: e.target.value as SortBy })}>
            {Object.keys(sortNames()).map((k) => (
              <option key={k} value={k} disabled={TRENDS.includes(k) && !lines} title={TRENDS.includes(k) ? "reads a stats grid's line cards: two curves or more" : undefined}>{sortNames()[k]}</option>
            ))}
          </select>
          <button className={`chip plain${node.reverse ? " on" : ""}`} title="reverse the order" onClick={() => patchSort(node.id, { reverse: !node.reverse })}>{node.reverse ? "↑ reversed" : "↓ largest first"}</button>
          <button className={`chip plain${node.frozen ? " on" : ""}`} title="keep the current order while the measurement changes, until unlocked"
            onClick={() => patchSort(node.id, { frozen: node.frozen ? undefined : Object.fromEntries(sortedGrids(s, node).map((g) => [g.id, shownOrder.get(g.id) ?? []])) })}>{node.frozen ? "🔒 frozen" : "🔓 freeze sort"}</button>
        </div>
        <div className="muted note">{n ? `orders ${n} grid${n > 1 ? "s" : ""}` : "cable it to a grid to order it"}</div>
      </details>
    </FloatBar>
  );
}
