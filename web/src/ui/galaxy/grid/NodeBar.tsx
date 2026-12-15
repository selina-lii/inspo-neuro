// A pair node's panel: which pairs it keeps (sessions, conn types, on segments, rules, states, value ranges) and the segments its grids draw.
import { useEffect, useRef, useState } from "react";
import type { PairNode, PairRange } from "../../../core/grid";
import { patchNode } from "../../../gridActions";
import { ListPicker } from "../../stats/ListPicker";
import { RulesPicker } from "../../stats/RulesPicker";
import { useStore } from "../../useStore";
import { knownSegments } from "../../../core/session";
import { familyItems } from "../../../core/stats";
import { FloatBar } from "../stats/BoardOverlay";
import { NumField } from "../../NumField";

const STATES: [string, string][] = [["sel", "selected"], ["unsel", "available"], ["del", "deleted"], ["unscr", "unscreened"]];
const FIELDS: [PairRange["field"], string][] = [["strength", "strength"], ["cs", "CS"], ["rate", "firing rate"]];

export function NodeBar({ node: saved }: { node: PairNode }) {
  const s = useStore();
  // edits apply once a burst of them settles, or at once when the pointer goes down outside the bar and its popovers
  const [edit, setEdit] = useState<Partial<PairNode>>({});
  const draft = useRef(edit);
  draft.current = edit;
  const bar = `node:${saved.id}`;
  useEffect(() => {
    const commit = () => Object.keys(draft.current).length && (patchNode(saved.id, draft.current), setEdit({}));
    const away = (e: PointerEvent) => !(e.target as HTMLElement).closest?.(`[data-bar="${bar}"], .picker-float, .panel-select`) && commit();
    window.addEventListener("pointerdown", away, true);
    return () => (window.removeEventListener("pointerdown", away, true), void commit());
  }, [saved.id]);
  useEffect(() => {
    if (!Object.keys(edit).length) return;
    const t = setTimeout(() => (patchNode(saved.id, draft.current), setEdit({})), 300);
    return () => clearTimeout(t);
  }, [edit]);
  const options = s.stats.options;
  if (!options) return null;
  const node = { ...saved, ...edit };
  const set = (patch: Partial<PairNode>) => setEdit({ ...edit, ...patch });
  const segments = [...new Set(["all", ...knownSegments(s.data)])];
  const drawable = [...new Set(["all", ...options.pickers.seg.items])];
  // a family stands for its members, each its own curve
  const pickDraw = (next: string[]) => {
    const draw = [...new Set(next.flatMap((x) => (x.startsWith(options.family_prefix) ? options.families[x.slice(options.family_prefix.length)] : undefined) ?? [x]))];
    set({ draw });
  };
  const setRange = (i: number, patch: Partial<PairRange>) => set({ ranges: node.ranges.map((r, k) => (k === i ? { ...r, ...patch } : r)) });
  const bound = (i: number, k: "lo" | "hi") => (
    <NumField style={{ width: 54 }} placeholder={k === "lo" ? "min" : "max"} value={node.ranges[i]![k] ?? null} onCommit={(v) => setRange(i, { [k]: v })} />
  );
  return (
    <FloatBar id={bar} panel>
      <details open>
        <summary>Pairs</summary>
        <div className="row"><span className="muted">sessions</span>
          <ListPicker sticky plural="sessions" items={options.pickers.sess.items} selected={node.sessions} empty="every session" onChange={(sessions) => set({ sessions })} /></div>
        <div className="row"><span className="muted">types</span>
          <ListPicker sticky plural="types" items={options.pickers.ct.items} selected={node.conn_types} empty="every type" onChange={(conn_types) => set({ conn_types })} /></div>
        <div className="row"><span className="muted">on in</span>
          <ListPicker sticky plural="segments" items={segments} selected={node.segments} empty="on in any segment" display={(x) => `on in ${x}`} onChange={(segs) => set({ segments: segs })} /></div>
        <div className="row"><span className="muted">rules</span>
          <RulesPicker sticky rules={node.rules} options={options} onChange={(rules) => set({ rules })} /></div>
        <div className="row wrap"><span className="muted">state</span>
          {STATES.map(([k, label]) => (
            <button key={k} className={`chip plain${node.states.includes(k) ? " on" : ""}`} title={`keep ${label} pairs; none on keeps every state`}
              onClick={() => set({ states: node.states.includes(k) ? node.states.filter((x) => x !== k) : [...node.states, k] })}>{label}</button>
          ))}
        </div>
        {node.added.length > 0 && (
          <div className="row">
            <span className="muted">+{node.added.length} by hand</span>
            <button title="drop the pairs added by hand" onClick={() => set({ added: [] })}>clear</button>
          </div>
        )}
      </details>
      <details open>
        <summary>Value ranges</summary>
        {node.ranges.map((r, i) => (
          <div key={i} className="row">
            <select value={r.field} onChange={(e) => setRange(i, { field: e.target.value as PairRange["field"] })}>
              {FIELDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
            {r.field !== "strength" && (
              <select value={r.segment} title="the segment the value is measured in" onChange={(e) => setRange(i, { segment: e.target.value })}>
                {segments.map((x) => <option key={x}>{x}</option>)}
              </select>
            )}
            {r.field === "rate" && (
              <select value={r.side} title="which neuron's rate" onChange={(e) => setRange(i, { side: e.target.value })}>
                {options.sides.map((x) => <option key={x}>{x}</option>)}
              </select>
            )}
            {bound(i, "lo")}…{bound(i, "hi")}
            <button className="linkish" onClick={() => set({ ranges: node.ranges.filter((_, k) => k !== i) })}>×</button>
          </div>
        ))}
        <button title="keep pairs whose value lies in a range" onClick={() => set({ ranges: [...node.ranges, { field: "strength", segment: "all", side: "either", lo: null, hi: null }] })}>+ range</button>
      </details>
      <details open>
        <summary>Grid</summary>
        <div className="row"><span className="muted">grid segments</span>
          <ListPicker sticky plural="segments" items={drawable} selected={node.draw} empty="—" onChange={pickDraw} families={familyItems(options)} title="the segments a grid fed by this filter draws, on in them or not; a family draws each member" /></div>
      </details>
    </FloatBar>
  );
}
