// The open project, its unsaved edits, and every object the workspace holds.
import { netSessions, openPanel, patchPanel } from "../../actions";
import { nodePairs } from "../../core/grid";
import type { Picked3 } from "../../core/store";
import { patchGrid, patchNode, patchSort, patchStyle, patchThin, removeNode, removeSort, removeStyle, removeThin } from "../../gridActions";
import { pick3, remove3 } from "../../stackActions";
import { panelTitle } from "../galaxy/PanelHead";
import { useStore } from "../useStore";
import { gridSource } from "../../core/wires";

export function MetadataBody() {
  const s = useStore();
  const rows: [string, string][] = [
    ["project", s.project ?? "–"],
    ["unsaved edits", String(s.unsaved)],
  ];
  return (
    <>
      <table className="metadata">
        <tbody>{rows.map(([k, v]) => <tr key={k}><td className="muted">{k}</td><td>{v}</td></tr>)}</tbody>
      </table>
      <Objects />
    </>
  );
}

/** Everything the workspace holds, shown or not: find a stray, bring it back, or remove it. */
function Objects() {
  const s = useStore();
  const testName = (id: string) => s.stats.tests.find((t) => t.id === id)?.name || "unsaved test";
  const row = (key: string, label: string, state: string, actions: [string, () => void][]) => (
    <tr key={key}><td>{label}</td><td className="muted">{state}</td><td>{actions.map(([name, f]) => <button key={name} className="chip plain" onClick={f}>{name}</button>)}</td></tr>
  );
  // in front of the camera, wherever it had gone
  const here = (f: () => void): [string, () => void] => ["bring here", f];
  const objects = (p: Picked3): [string, () => void][] => [["select", () => pick3(p.kind, p.id)], ["remove", () => remove3(p)]];
  return (
    <table className="metadata">
      <thead><tr><th colSpan={3} className="muted">in this workspace</th></tr></thead>
      <tbody>
        {s.networks.map((n) => row(`net:${n.id}`, n.label || `network · ${n.config.segment}`, netSessions(n.id).join(", ") || "no input", objects({ kind: "network", id: n.id })))}
        {s.stats.boards.map((b) => row(`board:${b.id}`, `stats · ${testName(b.id)}`, s.ties.some((t) => t.board === b.id) ? "tied" : "", objects({ kind: "board", id: b.id })))}
        {s.grids.map((g) => row(`grid:${g.id}`, `${g.label || "CCG grid"} · ${gridSource(s, g.id) ?? "not cabled"}`, g.collapsed ? "collapsed" : "open", [here(() => patchGrid(g.id, { summon: true })), [g.collapsed ? "expand" : "collapse", () => patchGrid(g.id, { collapsed: !g.collapsed })], ...objects({ kind: "grid", id: g.id })]))}
        {s.pairNodes.map((n) => row(`node:${n.id}`, "pair filter", `${nodePairs(s, n).length} pairs`, [here(() => patchNode(n.id, { summon: true })), ["remove", () => removeNode(n.id)]]))}
        {s.styleNodes.map((n) => row(`style:${n.id}`, "curve style", `${n.curves.length} styled`, [here(() => patchStyle(n.id, { summon: true })), ["remove", () => removeStyle(n.id)]]))}
        {s.sortNodes.map((n) => row(`sort:${n.id}`, "sorter", `by ${n.by}`, [here(() => patchSort(n.id, { summon: true })), ["remove", () => removeSort(n.id)]]))}
        {s.thinNodes.map((n) => row(`thin:${n.id}`, "thinning", `${n.mode} · seed ${n.seed}`, [here(() => patchThin(n.id, { summon: true })), ["remove", () => removeThin(n.id)]]))}
        {s.panels.filter((p) => !p.closed).map((p) => row(`panel:${p.id}`, panelTitle(p.kind), p.collapsed ? "collapsed" : "open",
          [here(() => patchPanel(p.id, { summon: true })), ...objects({ kind: "panel", id: p.id }).map(([n, f]): [string, () => void] => [n === "remove" ? "close" : n, f])]))}
      </tbody>
      <thead><tr><th colSpan={3} className="muted">closed panels</th></tr></thead>
      <tbody>
        {s.panels.filter((p) => p.closed).map((p) => row(`panel:${p.id}`, panelTitle(p.kind), "closed", [["open", () => openPanel(p.id)]]))}
      </tbody>
    </table>
  );
}
