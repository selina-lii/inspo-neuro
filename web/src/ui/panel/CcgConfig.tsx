// A CCG panel's options in four blocks: how strength is measured, which CCG, what the plot draws, the neurons' own traces.
import { Fragment, useContext } from "react";
import { NORMS } from "../../core/norms";
import { splitPair } from "../../core/session";
import { baselineMethods, store, type BaselineMethod, type CcgOptions, type CsSettings } from "../../core/store";
import { useStore } from "../useStore";
import { heldFit } from "../../io/traces";
import { saveLabel } from "../../labelActions";
import { familyOf, hooks, type ConfigSlot, type SlotProps } from "../../ext";
import { PanelId, usePanelCcg } from "./panelCcg";
import { NumField } from "../NumField";
import { ColorChip } from "./ColorChip";
import { CsAvailable, methodLabel } from "./CsAvailable";


const METHOD_NOTES: Record<string, string> = {
  conv: "baseline: the CCG convolved with a hollow window, as the project's CCG config sets it",
  tailed: "baseline: the CCG's flanks, from the native window or a wider extend set",
  global: "baseline: one level over the whole CCG",
  jitter: "baseline: the pair's stored jitter mean",
  none: "no strength: nothing loads for it, and the CCG draws without a baseline",
};

const noteOf = (m: BaselineMethod) => METHOD_NOTES[m] ?? familyOf(m)?.note(m) ?? "";

/** NeuroPy's DisplayConfig defaults, which an unset field keeps. */
const CS_DEFAULT = { cs_metric: "STG", test_window: [1e-3, 3e-3] } as const;

export function CcgConfig() {
  const [o, set] = usePanelCcg();
  const s = useStore();
  // a grid card open in this panel is the pair its clicks label
  const id = useContext(PanelId);
  const card = s.panels.find((p) => p.id === id)?.pair;
  const focused = card ? (([session, ref, tgt]) => ({ session, ref, tgt }))(splitPair(card)) : s.focus?.kind === "pair" ? s.focus : null;
  const recolor = (k: string) => (c: string | undefined) => {
    const { [k]: _, ...rest } = o.colors ?? {};
    set({ colors: c ? { ...rest, [k]: c } : rest });
  };
  const colored = (k: string, label: string, on: boolean, toggle: () => void) => <ColorChip key={k} label={label} on={on} color={o.colors?.[k]} toggle={toggle} recolor={recolor(k)} />;
  const chip = (k: keyof CcgOptions, label: string) => colored(k, label, Boolean(o[k]), () => set({ [k]: !o[k] } as Partial<CcgOptions>));
  const flag = (on: boolean, label: string, toggle: () => void, title?: string) => (
    <button className={`chip plain${on ? " on" : ""}`} title={title} onClick={toggle}>{label}</button>
  );
  const cs = o.cs ?? {};
  const setCs = (patch: CsSettings) => set({ cs: { ...cs, ...patch } });
  const method = o.method ?? "conv";
  const win = cs.test_window ?? CS_DEFAULT.test_window;
  // the stored extends of every session in view: units of one name and window are one choice
  const units = [...new Map(Object.values(s.data).flatMap((d) => d.extendUnits).map((u) => [`${u.name}|${u.window_ms}|${u.bin_ms}|${u.segment}`, u])).values()];
  const stored = !o.extend;   // an extend window has no p-values, peak fit or jitter
  const subtract = o.norms.includes("BASELINE");
  const family = familyOf(method);
  const props: SlotProps = { o, set, method, stored, focused, flag };
  const slots = (at: ConfigSlot["at"]) => hooks("slots").flat().filter((x) => x.at === at).map((x, k) => <Fragment key={k}>{x.render(props)}</Fragment>);
  const tools = hooks("lagTools").flat();
  const marks = hooks("marks").flat();
  return (
    <div className="ccgconfig">
      <details open>
        <summary>Connection strength</summary>
        <div className="row wrap">
          <select value={method} onChange={(e) => set({ method: e.target.value as BaselineMethod })} title="how strength and the drawn baseline are measured">
            {[...new Set<BaselineMethod>([...baselineMethods(), method])].map((m) => <option key={m} value={m}>{methodLabel(m)}</option>)}
          </select>
          <CsAvailable method={method} onPick={(m) => set({ method: m })} />
          {!family?.alone && method !== "none" && (
            <>
              <select value={cs.cs_metric ?? CS_DEFAULT.cs_metric} onChange={(e) => setCs({ cs_metric: e.target.value as CsSettings["cs_metric"] })} title="STG: excess over the baseline; JBSI: jitter-based synchrony index">
                <option value="STG">CS</option>
                <option value="JBSI">JBSI</option>
              </select>
            </>
          )}
          <span className="muted">window</span>
          {([0, 1] as const).map((i) => (
            <NumField key={i} step={0.5} value={win[i] * 1000} style={{ width: 46 }} title="test window, ms"
              onCommit={(v) => v !== null && setCs({ test_window: (i ? [win[0], v / 1000] : [v / 1000, win[1]]) as [number, number] })} />
          ))}
          <span className="muted">ms</span>
          {flag(Boolean(cs.cs_nonneg), "≥ 0", () => setCs({ cs_nonneg: !cs.cs_nonneg }), "negative strengths count as 0")}
          {flag(Boolean(cs.cs_offzero), "off → 0", () => setCs({ cs_offzero: !cs.cs_offzero }), "pairs that are off count as 0")}
        </div>
        {method === "tailed" && units.length > 0 && (
          <div className="row wrap">
            <span className="muted">tails from</span>
            <select value={cs.cs_tail_extend ?? ""} onChange={(e) => setCs({ cs_tail_extend: e.target.value })} title="the extend set whose wider window the tailed baseline reads">
              <option value="">native window</option>
              {[...new Set(units.map((u) => u.name))].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
        )}
        <div className="muted note">{noteOf(method)}</div>
      </details>
      <details open>
        <summary>CCG</summary>
        <div className="row wrap">
          <div className="seg small">
            {(["lowres", "highres"] as const).map((r) => (
              <button key={r} className={o.res === r ? "on" : ""} onClick={() => set({ res: r })}>{r === "lowres" ? "lo-res" : "hi-res"}</button>
            ))}
          </div>
          {units.length > 0 && (
            <select value={o.extend} onChange={(e) => set({ extend: e.target.value })} title="a stored extend unit: a wider window saved from the Qt panel">
              <option value="">stored CCG</option>
              {units.map((u) => {
                const v = `${u.name}|${u.window_ms}|${u.bin_ms}|${u.segment}`;
                return <option key={v} value={v}>{u.window_ms} ms @ {u.bin_ms} ms ({u.segment})</option>;
              })}
            </select>
          )}
          <NormPicker norms={o.norms} onChange={(norms) => set({ norms })} />
          {flag(subtract, "− baseline", () => set({ norms: subtract ? o.norms.filter((n) => n !== "BASELINE") : [...o.norms, "BASELINE"] }), "draw and measure the CCG with its baseline subtracted")}
        </div>
      </details>
      <details open>
        <summary>Plot</summary>
        <div className="row wrap">
          {chip("ccg", "CCG")}
          {chip("baseline", "baseline")}
          {chip("window", "test window")}
          {stored && chip("fit", family?.fitChip ?? "peak fit")}
          {slots("fit")}
          {stored && chip("p", "p")}
          {stored && chip("pc", "p corr.")}
          {stored && !family?.alone && chip("jitter", "jitter")}
          {slots("flags")}
          {colored("zero", "0 ms", !o.hideZero, () => set({ hideZero: !o.hideZero }))}
        </div>
        <div className="row wrap">
          <div className="seg small">
            <button className={o.line ? "" : "on"} onClick={() => set({ line: false })}>bars</button>
            <button className={o.line ? "on" : ""} onClick={() => set({ line: true })}>line</button>
          </div>
          {flag(Boolean(o.randomColors), "random colours", () => set({ randomColors: !o.randomColors }), "every CCG, baseline and part a colour of its own")}
          {Object.keys(o.colors ?? {}).length > 0 && <button className="linkish" onClick={() => set({ colors: {} })}>default colours</button>}
          <span className="muted">lag</span>
          {([0, 1] as const).map((i) => (
            <NumField key={i} step={1} value={o.xlim?.[i] ?? null} placeholder={i ? "max" : "min"} style={{ width: 46 }}
              title="lag window (ms): the plot and its grids' cards show only these lags and scale to them; both empty shows them all"
              onCommit={(v) => {
                const next = [...(o.xlim ?? [null, null])] as NonNullable<CcgOptions["xlim"]>;
                next[i] = v;
                set({ xlim: next.every((x) => x === null) ? undefined : next });
              }} />
          ))}
          <span className="muted">ratio</span>
          <NumField min={0.5} max={4} step={0.1} value={Number(o.ratio.toFixed(2))} title="plot width over height, for this panel and its grid's cards" style={{ width: 46 }}
            onCommit={(v) => v !== null && v > 0 && set({ ratio: v })} />
          {flag(o.trendLine, "fit line", () => set({ trendLine: !o.trendLine }), "a stats grid's line cards: their least-squares line, dashed")}
        </div>
      </details>
      <details open>
        <summary>Label</summary>
        <div className="row wrap">
          {flag(Boolean(o.labelPeak), "label peak", () => (set({ labelPeak: !o.labelPeak, ...offTools(o) }), store.set({ labelDraft: null })), "click a pair's plot or card at its peak's centre, then at its edge: a one-peak template is fitted to the marks, saved with the pair's tags at the next save")}
          {tools.map((t) => <Fragment key={t.label}>{flag(t.on(o), t.label, () => (set({ ...t.set({ ...o, ...offTools(o) }, !t.on(o)), labelPeak: false }), store.set({ labelDraft: null })), t.title)}</Fragment>)}
          {o.labelPeak && <span className="muted">{s.labelDraft ? `centre ${s.labelDraft.center.toFixed(2)} ms: now click its edge` : "click the peak's centre"}</span>}
        </div>
        {slots("label")}
        {focused && (() => {
          const held = heldFit(focused.session, "all", focused.ref, focused.tgt, 1);
          const label = held?.hand_label;
          const others = held ? marks.map((m) => [m, m.text(held)] as const).filter(([, t]) => t !== null) : [];
          return (label || others.length > 0) && (
            <div className="row wrap">
              {label && <span className="muted">{`${label.center.toFixed(2)} ms ±${Math.abs(label.edge - label.center).toFixed(2)}${label.fwhm === null ? " · no template fit" : ` · template FWHM ${label.fwhm.toFixed(2)} ms`}`}</span>}
              {others.map(([, t]) => <span key={t} className="muted">{t}</span>)}
              <button className="linkish" title="drop this pair's hand-set marks"
                onClick={async () => {
                  if (label) await saveLabel(focused.session, focused.ref, focused.tgt, null);
                  for (const [m] of others) await m.clear(focused.session, focused.ref, focused.tgt);
                }}>clear</button>
            </div>
          );
        })()}
      </details>
      <details open>
        <summary>Neurons</summary>
        <div className="row wrap">
          {chip("acgRef", "ACG ref")}
          {chip("acgTgt", "ACG tgt")}
          {chip("wf", "ref waveform")}
        </div>
      </details>
    </div>
  );
}

/** Every Label tool off: one click tool at a time. */
const offTools = (o: CcgOptions): Partial<CcgOptions> => hooks("lagTools").flat().reduce((p, t) => ({ ...p, ...t.set({ ...o, ...p }, false) }), {});

/** The divisor norms as one dropdown of checkboxes, its face naming those on. */
function NormPicker({ norms, onChange }: { norms: string[]; onChange: (norms: string[]) => void }) {
  const divisors = NORMS.filter(([k]) => k !== "BASELINE");
  const on = divisors.filter(([k]) => norms.includes(k)).map(([, label]) => label);
  return (
    <details className="dropdown">
      <summary title="normalize the CCG and its strength">{on.length ? on.join(", ") : "not normalized"}</summary>
      <div className="menu">
        {divisors.map(([k, label]) => (
          <label key={k}>
            <input type="checkbox" checked={norms.includes(k)} onChange={() => onChange(norms.includes(k) ? norms.filter((n) => n !== k) : [...norms, k])} /> {label}
          </label>
        ))}
      </div>
    </details>
  );
}
