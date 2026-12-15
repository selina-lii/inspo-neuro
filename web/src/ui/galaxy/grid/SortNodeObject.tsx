// A sorter node in 3D: the order it gives the grids cabled to it; its bar picks the order.
import type { CcgGrid, CoreSort, SortBy, SortNode } from "../../../core/grid";
import { hooks } from "../../../ext";
import { trendable } from "../../../core/grid";
import type { State } from "../../../core/store";
import { patchSort } from "../../../gridActions";
import { gridKey } from "../../panel/Legend";
import { useStore } from "../../useStore";
import { gridSorter } from "../../../core/wires";
import { Label3D } from "../stats/Label3D";
import { NODE_BAR, NodeShell } from "./NodeShell";
import { BODY_LINE } from "../TitleBar";

const ROW = 0.36;

const CORE_SORTS: Record<CoreSort, string> = {
  strength: "strength", on: "on segments", session: "session", ref: "ref id", peak: "largest bin",
  slope: "direction of change (regression)", net: "net change (last − first)",
  steps: "continued increase/decrease (+/− steps)",
  latency: "peak latency change across curves", width: "peak width change across curves",
  distance: "pair distance (µm)",
};

/** Every order a sorter offers: the core ones, then each module's. */
export const sortNames = (): Record<SortBy, string> => ({ ...CORE_SORTS, ...Object.fromEntries(hooks("sorts").flat().map((k) => [k.id, k.name])) });

/** The grids the node orders. */
export const sortedGrids = (s: State, node: SortNode): CcgGrid[] => s.grids.filter((g) => gridSorter(s, g.id) === node.id);

/** Some grid it orders draws lines: a trend order has something to read. */
export const hasLines = (s: State, node: SortNode) => sortedGrids(s, node).some((g) => trendable(g, gridKey(s, g).length));

export function SortNodeObject({ node, dark }: { node: SortNode; dark: boolean }) {
  const s = useStore();
  const n = sortedGrids(s, node).length;
  const lines = [node.frozen ? "🔒 order frozen" : `by ${sortNames()[node.by]} ${node.reverse ? "↑" : "↓"}`, n ? `orders ${n} grid${n > 1 ? "s" : ""}` : "cable it to a grid"];
  return (
    <NodeShell target={{ kind: "sort", id: node.id }} label={node.label} height={NODE_BAR + lines.length * ROW + 0.1} pose={node}
      place={(patch) => patchSort(node.id, patch)} output={`sort:${node.id}`} dark={dark}>
      {lines.map((text, i) => (
        <Label3D key={i} text={text} position={[0.2, -(i + 0.5) * ROW - 0.05, 0]} height={BODY_LINE} color={dark ? "#d6d9de" : "#333333"} anchor="left" bold={i === 0} />
      ))}
    </NodeShell>
  );
}
