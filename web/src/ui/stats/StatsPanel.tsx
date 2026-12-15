// The stats editor: the one test it is linked to (its link dot, or a board's ⚙ edit), a new or saved test to open. Results draw as boards in 3D.
import { closeTest, fileTest, newTest, openSaved } from "../../statsActions";
import { byFamily } from "../../core/stats";
import { useStore } from "../useStore";
import { StatsEditor } from "./StatsEditor";

export function StatsPanel() {
  const s = useStore();
  const { options, tests, active, saved } = s.stats;
  if (!options) return <div className="loading">loading stats options…</div>;
  const test = tests.find((t) => t.id === active);

  return (
    <div className="stats-panel">
      <div className="row tabs">
        {test && (
          <span className="tab on">
            <b>{test.name || "unsaved test"}</b>{test.status === "running" ? " …" : ""}
            {saved.some((x) => x.name === test.name) && (
              <button className="linkish" title="file this saved test in a family (a folder); empty takes it out"
                onClick={() => { const f = window.prompt("family (folder) for this test; empty = none", test.name.includes("/") ? test.name.slice(0, test.name.lastIndexOf("/")) : ""); if (f !== null) void fileTest(test.id, f.trim()); }}>📁</button>
            )}
            <button className="linkish" title="close this test" onClick={() => closeTest(test.id)}>✕</button>
          </span>
        )}
        <button onClick={() => newTest()}>+ new test</button>
        <select value="" onChange={(e) => e.target.value && openSaved(e.target.value)}>
          <option value="">open saved…</option>
          {byFamily(saved).map(([fam, xs]) => (fam
            ? <optgroup key={fam} label={`📁 ${fam}`}>{xs.map((x) => <option key={x.name} value={x.name}>{x.name.slice(fam.length + 1)}</option>)}</optgroup>
            : xs.map((x) => <option key={x.name} value={x.name}>{x.name}</option>)))}
        </select>
      </div>
      {test ? <StatsEditor key={test.id} test={test} options={options} /> : <div className="empty">Open a saved test or start a new one.</div>}
    </div>
  );
}
