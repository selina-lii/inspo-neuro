// "Add an object": the things that can be put in the space. A stats test opens existing ones or a new one in the editor;
// a panel opens in front of the camera; a network comes empty, with its config panel, until something is cabled into it.
import { Fragment, useState } from "react";
import { addCcgPanel, addNetwork, addPanel, openPanel } from "../../actions";
import { panelKinds } from "../../panelKinds";
import { newTest, openSaved } from "../../statsActions";
import { store } from "../../core/store";
import { byFamily } from "../../core/stats";
import { addGrid, addNode, addSort, addStyle, addThin } from "../../gridActions";
import { useStore } from "../useStore";

export function AddMenu({ onDone }: { onDone(): void }) {
  const [stats, setStats] = useState(false);
  const { panels } = useStore();
  const done = (f: () => void) => () => (f(), onDone());
  return (
    <div className="add-menu">
      <button onClick={() => setStats(!stats)}>stats test {stats ? "▾" : "▸"}</button>
      {stats && <TestSource label="open" onNew={() => newTest()} onSaved={(names, tied) => names.forEach((x) => openSaved(x, tied))} onDone={onDone} />}
      {/* the first CCG panel opens; once it is out, each add is another with a copy of its options */}
      {Object.entries(panelKinds()).filter(([, k]) => k.menu).map(([id, k]) => (
        <button key={id} onClick={done(() => (k.size ? addPanel(id) : id === "ccg" && !panels.find((p) => p.id === "ccg")!.closed ? addCcgPanel() : openPanel(id)))}>{k.menu}</button>))}
      <button title="draws the pairs cabled into it (a grid, a pair filter or a stats board), a layer per session; its config panel sets the rest" onClick={done(() => void addNetwork(undefined, true))}>neuron network</button>
      <button title="small CCGs of many pairs as one object: cable a network, a pair filter or a stats board into it" onClick={done(addGrid)}>CCG grid</button>
      <button title="picks pairs by session, rule, state and value range: cable its port into grids and networks" onClick={done(addNode)}>pair filter node</button>
      <button title="colour, thickness, transparency and layer order of each segment's curves: cable its port into grids" onClick={done(addStyle)}>curve style node</button>
      <button title="orders the cards of the grids cabled to it: by strength, peak, session…, or a stats line's direction of change" onClick={done(addSort)}>sorter node</button>
      <button title="thins each neuron's spikes to its lowest rate over a segment family where the pair is on: cable its port into grids to see one thinned draw" onClick={done(addThin)}>thinning node</button>
    </div>
  );
}

/** Where a test comes from: a saved one (several at once unless `single`) or a new one in the editor. */
export function TestSource({ label, single = false, onNew, onSaved, onDone }: { label: string; single?: boolean; onNew(): void; onSaved(names: string[], tied: boolean): void; onDone(): void }) {
  const [existing, setExisting] = useState(false);
  const { tieOnAdd } = useStore();
  if (existing) return <ExistingTests label={label} single={single} onOpen={(names) => (onSaved(names, tieOnAdd), onDone())} onDone={onDone} />;
  return (
    <div className="add-sub">
      <button onClick={() => setExisting(true)}>existing…</button>
      <button onClick={() => (onNew(), openPanel("stats"), onDone())}>new</button>
      <label title="a network of its own, fed by the test's board: every session the test spans as a layer, the board on its side wall">
        <input type="checkbox" checked={tieOnAdd} onChange={(e) => store.set({ tieOnAdd: e.target.checked })} /> bring in its networks
      </label>
    </div>
  );
}

function ExistingTests({ label, single, onOpen, onDone }: { label: string; single: boolean; onOpen(names: string[]): void; onDone(): void }) {
  const { stats: s } = useStore();
  const open = new Set(s.tests.map((t) => t.name));
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const flip = (name: string) => setPicked((p) => {
    const next = new Set(p);
    if (!next.delete(name)) (single && next.clear(), next.add(name));
    return next;
  });
  return (
    <div className="add-dialog" onKeyDown={(e) => e.key === "Enter" && picked.size && (e.preventDefault(), onOpen([...picked]))}>
      <div className="menu-sec-title">{label} saved stats {single ? "test" : "tests"}</div>
      <div className="add-list">
        {byFamily(s.saved).map(([fam, xs]) => (
          <Fragment key={fam}>
            {fam && <div className="menu-sec-title">📁 {fam}</div>}
            {xs.map((x) => (
              <label key={x.name} style={fam ? { paddingLeft: 12 } : undefined}>
                <input type={single ? "radio" : "checkbox"} checked={picked.has(x.name)} onChange={() => flip(x.name)} />
                {fam ? x.name.slice(fam.length + 1) : x.name}{open.has(x.name) ? " (open: adds a copy)" : ""}
              </label>
            ))}
          </Fragment>
        ))}
      </div>
      <div className="row">
        <button className="primary" disabled={!picked.size} onClick={() => onOpen([...picked])}>{label} {single ? "" : picked.size || ""}</button>
        <button onClick={onDone}>cancel</button>
      </div>
    </div>
  );
}
