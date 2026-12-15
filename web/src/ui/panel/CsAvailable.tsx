// Which strength methods the pairs and segments this panel's grids show have, all of them or some: pick one.
import { useContext, useEffect, useState } from "react";
import { fail } from "../../actions";
import type { BaselineMethod } from "../../core/store";
import { familyOf } from "../../ext";
import { gridConfig } from "../../core/wires";
import { gridCurves } from "../../feedActions";
import { api } from "../../io/api";
import { gridPairs } from "../../stackActions";
import { float, PopHead, usePopover } from "../stats/ListPicker";
import { useStore } from "../useStore";
import { PanelId } from "./panelCcg";

export const METHOD_LABELS: Record<string, string> = { conv: "conv", tailed: "tailed", global: "global", jitter: "jitter", none: "none" };

export const methodLabel = (m: BaselineMethod) => METHOD_LABELS[m] ?? familyOf(m)?.label(m) ?? m.replaceAll("_", " ");

type Row = { method: string; have: number; total: number };

export function CsAvailable({ method, onPick }: { method: BaselineMethod; onPick(m: BaselineMethod): void }) {
  const s = useStore();
  const id = useContext(PanelId);
  const { open, setOpen, ref, pop } = usePopover(true);
  const [rows, setRows] = useState<Row[] | null>(null);
  const grids = s.grids.filter((g) => gridConfig(s, g.id) === id);
  const pairs = [...new Set(grids.flatMap((g) => gridPairs(g) ?? []))];
  const segments = [...new Set(grids.flatMap((g) => gridCurves(g).flatMap((c) => c.segments)))];
  const want = `${pairs.join()}#${segments.join()}`;
  useEffect(() => {
    if (!open || !pairs.length || !segments.length) return setRows(null);
    let live = true;
    api.csAvailable(pairs, segments).then((r) => live && setRows(r), fail);
    return () => void (live = false);
  }, [open, want]);
  const block = (title: string, list: Row[]) => list.length > 0 && (
    <>
      <div className="muted">{title}</div>
      <table className="metadata">
        <tbody>{list.map((r) => (
          <tr key={r.method}>
            <td><button className={`chip plain${r.method === method ? " on" : ""}`} onClick={() => onPick(r.method as BaselineMethod)}>{methodLabel(r.method as BaselineMethod)}</button></td>
            <td className="muted">{r.have}/{r.total}</td>
          </tr>
        ))}</tbody>
      </table>
    </>
  );
  return (
    <div className="picker" ref={ref}>
      <button title="which methods the pairs and segments of this panel's grids have" onClick={() => setOpen(!open)}>available ▾</button>
      {open && float(ref.current, (
        <div className="picker-pop sticky" ref={pop}>
          <PopHead title="connection strength available" close={() => setOpen(false)} />
          <div className="muted">{pairs.length} pairs × {segments.length} segments{segments.length ? `: ${segments.join(", ")}` : ""}</div>
          {!pairs.length ? <div className="muted">no grid takes its options from this panel</div> : !rows ? <div className="muted">counting…</div> : (
            <>
              {block("every pair and segment", rows.filter((r) => r.have === r.total))}
              {block("some pairs or segments", rows.filter((r) => r.have > 0 && r.have < r.total))}
            </>
          )}
        </div>
      ))}
    </div>
  );
}
