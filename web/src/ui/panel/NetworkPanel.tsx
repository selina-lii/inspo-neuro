// A network's config, cabled to it: what feeds it, the segment it shows, its layout and height, how neurons and links
// are coloured and drawn, and which pairs carry CCG cards.
import { useContext } from "react";
import { Color } from "three";
import { inputColor } from "../../core/colors";
import { netSessions, setNetConfig } from "../../actions";
import { METRICS } from "../../core/derive";
import { store, type LinkEncoding, type NetConfig, type NetLayout } from "../../core/store";
import { netInputs, panelNet, portName } from "../../core/wires";
import { useStore } from "../useStore";
import { useSessions } from "../useSessions";
import { PanelId } from "./panelCcg";
import { StripTimeline } from "./StripTimeline";

const LAYOUTS: NetLayout[] = ["physical", "embedding", "axes"];
const MAIN = /^(all|pre|maze\d*|post|remaze\d*|sd\d*|rs\d*|nsd\d*)$/i;
const CARDS = { focused: "the focused pair", selected: "the focused pair and the selection", shown: "every pair" };

export function NetworkPanel() {
  const s = useStore();
  const id = panelNet(s, useContext(PanelId));
  const net = s.networks.find((n) => n.id === id);
  const sessions = net ? netSessions(net.id) : [];
  useSessions(sessions.slice(0, 1));
  if (!net) return <div className="empty">Cable this panel to a network to set it up.</div>;
  const cfg = net.config;
  const set = (patch: Partial<NetConfig>) => setNetConfig(net.id, patch);
  const inputs = netInputs(s, net.id);
  const d = s.data[sessions[0] ?? ""];
  const metric = (value: string, onChange: (v: string) => void) => (
    <select value={value} onChange={(e) => onChange(e.target.value)}>{METRICS.map((m) => <option key={m}>{m}</option>)}</select>
  );
  return (
    <div className="netconfig">
      <div className="row wrap">
        <span className="muted">name</span>
        <input value={net.label ?? ""} placeholder="network" onChange={(e) => store.set({ networks: s.networks.map((n) => (n.id === net.id ? { ...n, label: e.target.value || undefined } : n)) })} />
      </div>
      <div className="row wrap">
        <span className="muted">inputs</span>
        {inputs.length ? <span>{inputs.length} · {sessions.length} session{sessions.length === 1 ? "" : "s"}</span> : <span className="muted">none: cable grids, pair filters or a stats board into the network</span>}
      </div>
      {inputs.map((port) => (
        <div key={port} className="row wrap">
          <input type="color" title="this input's link colour" value={`#${new Color(inputColor(cfg, port)).getHexString()}`} onChange={(e) => set({ inputColors: { ...cfg.inputColors, [port]: e.target.value } })} />
          <span>{portName(s, port)}</span>
        </div>
      ))}
      <h3>segment</h3>
      {d ? <StripTimeline d={d} current={cfg.segment} onPick={(segment) => set({ segment })} onChange={(a, b) => set({ linkColor: { kind: "change", a, b } })} /> : <div className="muted">{sessions.length ? "loading…" : "no session yet"}</div>}
      <h3>layout</h3>
      <div className="row wrap">
        <div className="seg">
          {LAYOUTS.map((k) => <button key={k} className={cfg.layout === k ? "on" : ""} onClick={() => set({ layout: k })}>{k}</button>)}
        </div>
        {cfg.layout === "axes" && (
          <>
            {metric(cfg.axes.x, (x) => set({ axes: { ...cfg.axes, x } }))}
            <span className="muted">vs</span>
            {metric(cfg.axes.y, (y) => set({ axes: { ...cfg.axes, y } }))}
          </>
        )}
      </div>
      {cfg.layout !== "embedding" && <div className="row wrap"><span className="muted">height</span>{metric(cfg.zMetric, (zMetric) => set({ zMetric }))}</div>}
      <div className="row wrap">
        <span className="muted">spread</span>
        <input type="range" min={0.5} max={4} step={0.25} value={cfg.spacing} onChange={(e) => set({ spacing: Number(e.target.value) })} />
        <span className="num">{cfg.spacing.toFixed(2)}×</span>
      </div>
      <h3>colour</h3>
      <NeuronColour cfg={cfg} set={set} rateSegs={d?.neuronValues ? Object.keys(d.neuronValues.rates).filter((x) => MAIN.test(x)) : []}
        specs={d?.neuronValues?.specs.map((x) => x.name) ?? []} place={Object.keys(d?.neuronValues?.place ?? {})} />
      <LinkColour cfg={cfg} set={set} segments={["all", ...(d?.segments.map((x) => x.name) ?? [])]} />
      <h3>links</h3>
      <LinkLook cfg={cfg} set={set} />
      <div className="row wrap">
        <button className={`chip plain${cfg.onOnly ? " on" : ""}`} title="hide links that are off in the network's segment" onClick={() => set({ onOnly: !cfg.onOnly })}>on in segment only</button>
      </div>
      <div className="row wrap">
        <span className="muted">CCG cards for</span>
        <select value={cfg.cards} onChange={(e) => set({ cards: e.target.value as NetConfig["cards"] })}>
          {Object.entries(CARDS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </div>
    </div>
  );
}

type Edit = { cfg: NetConfig; set(patch: Partial<NetConfig>): void };

function NeuronColour({ cfg, set, rateSegs, specs, place }: Edit & { rateSegs: string[]; specs: string[]; place: string[] }) {
  const [kind, arg = ""] = cfg.neuronColor.split(/:(.*)/s) as [string, string?];
  const [ra = "maze", rb = "pre"] = kind === "ratio" ? arg.split("/") : ["maze", "pre"];
  const to = (neuronColor: string) => set({ neuronColor });
  const pick = (value: string, items: string[], onChange: (v: string) => void) => (
    <select value={value} onChange={(e) => onChange(e.target.value)}>{items.map((x) => <option key={x}>{x}</option>)}</select>
  );
  return (
    <div className="row wrap">
      <span className="muted">neurons by</span>
      <select value={kind} onChange={(e) => {
        const k = e.target.value;
        to(k === "type" || k === "area" || k === "random" ? k : k === "rate" ? `rate:${rateSegs.includes("maze") ? "maze" : rateSegs[0] ?? "all"}` : k === "ratio" ? `ratio:${ra}/${rb}` : k === "place" ? `place:${place[0] ?? "maze"}` : `${k}:${specs[0] ?? ""}`);
      }}>
        <option value="type">type (pyr red, int blue)</option>
        <option value="random">one colour each (pyr warm, int cold)</option>
        <option value="area">region</option>
        <option value="rate">firing rate in…</option>
        <option value="ratio">rate ratio between…</option>
        <option value="spec">tag label</option>
        <option value="specv">tag value</option>
        <option value="place">place cell in…</option>
      </select>
      {kind === "rate" && pick(arg, rateSegs, (x) => to(`rate:${x}`))}
      {kind === "ratio" && <>{pick(ra, rateSegs, (x) => to(`ratio:${x}/${rb}`))}<span className="muted">÷</span>{pick(rb, rateSegs, (x) => to(`ratio:${ra}/${x}`))}</>}
      {(kind === "spec" || kind === "specv") && pick(arg, specs, (x) => to(`${kind}:${x}`))}
      {kind === "place" && pick(arg, place, (x) => to(`place:${x}`))}
    </div>
  );
}

function LinkColour({ cfg, set, segments }: Edit & { segments: string[] }) {
  const c = cfg.linkColor;
  const seg = (value: string, onChange: (v: string) => void, title: string) => (
    <select value={value} onChange={(e) => onChange(e.target.value)} title={title}>{segments.map((x) => <option key={x}>{x}</option>)}</select>
  );
  return (
    <div className="row wrap">
      <span className="muted">links by</span>
      <select value={c.kind} onChange={(e) => set({ linkColor: { ...c, kind: e.target.value as typeof c.kind } })}>
        <option value="type">connection type</option>
        <option value="strength">strength in the network's segment</option>
        <option value="change">strength change between…</option>
        <option value="onoff">on/off between…</option>
        <option value="group">pair group</option>
        <option value="ends">gradient between its two neurons' colours</option>
        <option value="input">input (split when in several)</option>
      </select>
      {(c.kind === "change" || c.kind === "onoff") && (
        <>
          {seg(c.a, (a) => set({ linkColor: { ...c, a } }), "from segment")}
          <span className="muted">→</span>
          {seg(c.b, (b) => set({ linkColor: { ...c, b } }), "to segment")}
        </>
      )}
    </div>
  );
}

function LinkLook({ cfg, set }: Edit) {
  const enc = (patch: Partial<LinkEncoding>) => set({ encoding: { ...cfg.encoding, ...patch } });
  return (
    <>
      <div className="row wrap">
        <span className="muted">dash means</span>
        <select value={cfg.encoding.dash} onChange={(e) => enc({ dash: e.target.value as LinkEncoding["dash"] })}>
          <option value="uncertain">uncertain peak fit</option>
          <option value="off">off in the segment</option>
          <option value="unselected">not selected</option>
          <option value="none">nothing (all solid)</option>
        </select>
      </div>
      <div className="row wrap" title="excess: counts over baseline in 1–6 ms, in Poisson SDs · CS: the Qt GUI's connection strength (STG, lo-res test window, no normalization)">
        <span className="muted">strength =</span>
        <select value={cfg.encoding.measure} onChange={(e) => enc({ measure: e.target.value as LinkEncoding["measure"] })}>
          <option value="excess">excess over baseline (SDs)</option>
          <option value="cs">CS as in the Qt GUI (STG)</option>
        </select>
        <span className="muted">width means</span>
        <select value={cfg.encoding.width} onChange={(e) => enc({ width: e.target.value as LinkEncoding["width"] })}>
          <option value="strength">strength</option>
          <option value="constant">nothing (all equal)</option>
        </select>
      </div>
      <div className="row wrap">
        <span className="muted">opacity</span>
        <input type="range" min={0.05} max={1} step={0.05} value={cfg.linkAlpha} onChange={(e) => set({ linkAlpha: Number(e.target.value) })} />
        <span className="num">{Math.round(cfg.linkAlpha * 100)}%</span>
      </div>
    </>
  );
}
