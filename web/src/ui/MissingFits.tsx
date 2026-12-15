// What the views asked for that isn't stored: how long fitting it would take, and the viewer's choice.
import { useEffect, useState } from "react";
import { fail, setCcgOptions } from "../actions";
import { computeMissing, skipMissing } from "../fitActions";
import { api, type MissingFit } from "../io/api";
import { useStore } from "./useStore";

const minutes = (s: number) => (s < 60 ? `${Math.max(1, Math.round(s))} s` : `${Math.round(s / 60)} min`);

export function MissingFits() {
  const s = useStore();
  const [rows, setRows] = useState<MissingFit[]>([]);
  const want = s.missingFits.join();
  useEffect(() => {
    if (!s.missingFits.length) return setRows([]);
    let live = true;
    // a burst of views asks at once: one estimate for all of them
    const t = window.setTimeout(() => api.missingFits(s.missingFits.map((k) => k.split("|") as [string, string])).then((r) => live && setRows(r), fail), 400);
    return () => (live = false, window.clearTimeout(t));
  }, [want]);
  const jobs = s.fitJobs;
  if (!rows.length && !jobs) return null;
  const total = rows.reduce((a, r) => a + r.seconds, 0);
  return (
    <div className="notice">
      {rows.length > 0 && (
        <>
          <div>Peak fits not stored for {rows.length} block{rows.length > 1 ? "s" : ""}: fitting takes about {minutes(total)}.</div>
          <table className="metadata">
            <tbody>{rows.map((r) => <tr key={`${r.session}|${r.segment}`}><td>{r.session}</td><td>{r.segment}</td><td className="muted">{r.pairs} pairs</td><td className="muted">~{minutes(r.seconds)}</td></tr>)}</tbody>
          </table>
          <div className="row">
            <button onClick={computeMissing} title="fit them once on the server and keep them on disk; plots fill in as each block lands">fit and save</button>
            <button onClick={skipMissing} title="draw without peak fits; not asked again on this page">skip</button>
            <button onClick={() => (setCcgOptions({ fit: false }), skipMissing())} title="turn the peak-fit chip off in CCG config">turn off peak fit</button>
          </div>
        </>
      )}
      {jobs && jobs.queued[0] && (
        <div className="muted">fitting {jobs.queued[0].join(" · ")}{jobs.progress ? `: ${jobs.progress[0]}/${jobs.progress[1]} pairs` : ""}{jobs.queued.length > 1 ? `, ${jobs.queued.length - 1} more queued` : ""}</div>
      )}
    </div>
  );
}
