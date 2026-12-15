// A thinning node in 3D: how it thins the grids cabled to it; its bar edits the settings and redraws.
import type { CcgGrid, ThinNode } from "../../../core/grid";
import type { State } from "../../../core/store";
import { patchThin } from "../../../gridActions";
import { useStore } from "../../useStore";
import { gridThin } from "../../../core/wires";
import { Label3D } from "../stats/Label3D";
import { NODE_BAR, NodeShell } from "./NodeShell";
import { BODY_LINE } from "../TitleBar";

const ROW = 0.36;

export const THIN_NAMES = { pre: "pre", post: "post", both: "both" } as const;

/** The grids the node thins. */
export const thinnedGrids = (s: State, node: ThinNode): CcgGrid[] => s.grids.filter((g) => gridThin(s, g.id) === node.id);

export function ThinNodeObject({ node, dark }: { node: ThinNode; dark: boolean }) {
  const s = useStore();
  const n = thinnedGrids(s, node).length;
  const lines = [`${THIN_NAMES[node.mode]} → lowest on rate`, n ? `thins ${n} grid${n > 1 ? "s" : ""}` : "cable it to a grid"];
  return (
    <NodeShell target={{ kind: "thin", id: node.id }} label={node.label} height={NODE_BAR + lines.length * ROW + 0.1} pose={node}
      place={(patch) => patchThin(node.id, patch)} output={`thin:${node.id}`} dark={dark}>
      {lines.map((text, i) => (
        <Label3D key={i} text={text} position={[0.2, -(i + 0.5) * ROW - 0.05, 0]} height={BODY_LINE} color={dark ? "#d6d9de" : "#333333"} anchor="left" bold={i === 0} />
      ))}
    </NodeShell>
  );
}
