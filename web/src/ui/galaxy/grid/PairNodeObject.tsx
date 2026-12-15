// A pair source in 3D: what it picks, a line each, and its one output port; its bar edits the pick, which reruns on each change.
import { useEffect, useRef } from "react";
import { nodePairs, pickQuery, type PairNode, type PairRange } from "../../../core/grid";
import { patchNode, runPick } from "../../../gridActions";
import { useStore } from "../../useStore";
import { Label3D } from "../stats/Label3D";
import { NODE_BAR, NodeShell } from "./NodeShell";
import { BODY_LINE } from "../TitleBar";
import { describe } from "../../stats/RulesPicker";

const ROW = 0.36;

const rangeText = (r: PairRange) => `${r.field === "rate" ? `${r.side} rate` : r.field} in ${r.segment} ${r.lo ?? "−∞"} … ${r.hi ?? "∞"}`;

export function PairNodeObject({ node, dark }: { node: PairNode; dark: boolean }) {
  const s = useStore();
  const query = JSON.stringify(pickQuery(node));
  // a reopened workspace clears every pick: the node picks again though its query is the same
  const missing = !(node.id in s.picks);
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!missing && query === asked.current) return;
    asked.current = query;
    void runPick(node.id);
  }, [query, missing]);
  const lines = [
    node.sessions.length > 3 ? `${node.sessions.length} sessions` : node.sessions.length ? `sessions: ${node.sessions.join(", ")}` : "every session",
    `segments: ${node.draw.join(", ")}`,
    ...(node.conn_types.length ? [`types: ${node.conn_types.join(", ")}`] : []),
    ...(node.segments.length ? [`on in: ${node.segments.join(", ")}`] : []),
    ...(node.rules.length ? node.rules.map((r) => describe(r)) : ["all pairs"]),
    ...(node.states.length ? [`state: ${node.states.join(", ")}`] : []),
    ...node.ranges.map(rangeText),
    ...(node.added.length ? [`+ ${node.added.length} added by hand`] : []),
    `${nodePairs(s, node).length} pairs`,
  ];
  return (
    <NodeShell target={{ kind: "node", id: node.id }} label={node.label} height={NODE_BAR + lines.length * ROW + 0.1} pose={node}
      place={(patch) => patchNode(node.id, patch)} output={`node:${node.id}`} dark={dark}>
      {lines.map((text, i) => (
        <Label3D key={i} text={text} position={[0.2, -(i + 0.5) * ROW - 0.05, 0]} height={BODY_LINE} color={dark ? "#d6d9de" : "#333333"} anchor="left" bold={i === lines.length - 1} />
      ))}
    </NodeShell>
  );
}
