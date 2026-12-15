// The focused pair's CCG on its own, whatever its session: the plot, its peak fit and its jitter; or a grid card enlarged.
import { useContext, useEffect, useState } from "react";
import { countUnsaved } from "../../actions";
import { TYPE_COLORS } from "../../core/colors";
import { normalize, type NormInputs } from "../../core/norms";
import { linkOf, segmentHours } from "../../core/session";
import { focusSegment, store, type CcgOptions } from "../../core/store";
import type { FitPeak, PairDetail } from "../../core/types";
import { api, type JitterStatus } from "../../io/api";
import { extendTraceOf, forgetFits, pairFitOf, pairTrace, setFit, waveformOf } from "../../io/traces";
import { useStore } from "../useStore";
import { useSessions } from "../useSessions";
import { CcgPlot, type Waveform } from "./CcgPlot";
import { PanelId, usePanelCcg } from "./panelCcg";
import { gridConfig } from "../../core/wires";
import type { CcgGrid } from "../../core/grid";
import { useGridItems } from "../galaxy/grid/gridItems";
import { optionsOf, windowed } from "../../core/grid";
import { labelClick } from "../../labelActions";

const draftOf = (s: ReturnType<typeof useStore>, key: string) => (s.labelDraft?.key === key ? s.labelDraft.center : undefined);

const plotOf = (detail: PairDetail, options: CcgOptions, color: string, norm: NormInputs) => {
  const { trace, fitScale } = normalize(detail[options.res], options.norms, norm);
  return { curves: [{ trace: options.xlim ? windowed(trace, options.xlim) : trace, color }], fitScale, rawFit: detail.fit };
};

export function CcgBody() {
  const s = useStore();
  const id = useContext(PanelId);
  const pair = s.panels.find((p) => p.id === id)?.pair;
  const grid = s.grids.find((g) => gridConfig(s, g.id) === id);
  // a card clicked in its grid opens as the grid draws it: its segments or rows, any session
  if (pair && grid) return <GridPairCcg grid={grid} pair={pair} />;
  return <FocusCcg inGrid={Boolean(grid)} />;
}

function FocusCcg({ inGrid }: { inGrid: boolean }) {
  const s = useStore();
  if (s.focus?.kind !== "pair") return <div className="empty">{inGrid ? "Click a card in its grid, or a link, to see its CCG here." : "Click a link to see its CCG here."}</div>;
  return <PairCcg session={s.focus.session} ref_={s.focus.ref} tgt={s.focus.tgt} />;
}

/** A grid's card, enlarged: the grid already holds its curves. */
function GridPairCcg({ grid, pair }: { grid: CcgGrid; pair: string }) {
  const [ccg] = usePanelCcg();
  const s = useStore();
  const item = useGridItems(grid).find((i) => i.key === pair);
  const extend = optionsOf(s, grid).extend;
  if (item && extend && extendTraceOf(item.session, extend, item.ref, item.tgt) === null) return <div className="empty">this pair is not in the extend unit</div>;
  // a card the grid no longer holds falls back to the focused link
  if (!item) return <FocusCcg inGrid />;
  if (!item.curves.length) return <div className="empty">Loading {pair.split("|")[0]}…</div>;
  const named = item.curves.length > 1;
  return <CcgPlot curves={item.curves.map((c) => ({ trace: c.trace, color: c.color, name: named ? c.label : undefined, fit: c.fit, compare: c.compare }))} fitScale={null} options={ccg} title={item.title}
    onLag={(lag) => labelClick(ccg, item.session, item.ref, item.tgt, lag)} draft={draftOf(s, item.key)} />;
}

function PairCcg({ session, ref_, tgt }: { session: string; ref_: number; tgt: number }) {
  const s = useStore();
  const [ccg] = usePanelCcg();
  const segment = focusSegment(s);
  const [fit, setFitState] = useState<{ key: string; fit: PairDetail["fit"] } | null>(null);
  const [wave, setWave] = useState<{ ref: number; wave: Waveform } | null>(null);
  const [jitter, setJitter] = useState<{ key: string; status: JitterStatus } | null>(null);
  useSessions([session], [segment], { traces: ["lowres", "highres"], extend: ccg.extend || undefined });
  const d = s.data[session];
  const link = linkOf(d, ref_, tgt);
  const a = d?.neurons[ref_];
  const b = d?.neurons[tgt];
  const key = `${session}:${segment}:${ref_}-${tgt}`;

  useEffect(() => {
    if (!link) return;
    let live = true;
    pairFitOf(session, segment, ref_, tgt).then((f) => live && setFitState({ key, fit: f }), () => live && setFitState({ key, fit: { fitted: false, confident: false } }));
    return () => {
      live = false;
    };
  }, [key, Boolean(link), s.tracesLoaded]);   // a label or call written elsewhere replaces the held fit

  useEffect(() => {
    if (!ccg.wf) return;
    let live = true;
    waveformOf(session, ref_).then((w) => live && setWave({ ref: ref_, wave: w }));
    return () => {
      live = false;
    };
  }, [session, ref_, ccg.wf]);

  // jitter runs on the server in its own process; poll until it lands
  const jitterKey = `${session}:${ref_}-${tgt}:${ccg.res}`;
  useEffect(() => {
    if (!ccg.jitter) return;
    let live = true;
    let timer = 0;
    const poll = (st: JitterStatus) => {
      if (!live) return;
      setJitter({ key: jitterKey, status: st });
      if (st.status === "running") timer = window.setTimeout(() => api.jitterStatus(session, ref_, tgt, ccg.res).then(poll), 1500);
    };
    api.jitterStart(session, ref_, tgt, ccg.res).then(poll, (e: Error) => poll({ status: "error", error: e.message }));
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [jitterKey, ccg.jitter]);

  if (!d) return <div className="loading">loading {session}…</div>;
  if (!link || !a || !b) return null;
  const jit = jitter?.key === jitterKey ? jitter.status : null;
  const lowres = pairTrace(d, [segment], ref_, tgt, "lowres", [], ccg.method);
  const highres = pairTrace(d, [segment], ref_, tgt, "highres", [], ccg.method);
  const pairFit = fit?.key === key ? fit.fit : null;
  // an extend window replaces both resolutions; it has no stored fit, p-values or jitter
  const extTrace = ccg.extend ? extendTraceOf(session, ccg.extend, ref_, tgt) : undefined;
  const detail: PairDetail | null = ccg.extend
    ? extTrace ? { type: link.type, lowres: extTrace, highres: extTrace, fit: { fitted: false, confident: false } } : null
    : lowres && highres ? { type: link.type, lowres, highres, fit: pairFit ?? { fitted: false, confident: false } } : null;

  // a peak's hand call cycles auto → certain → uncertain → auto; calls on other peaks stay
  const cyclePeak = async (peak: FitPeak) => {
    const peaks = pairFit?.peaks ?? [];
    const near = (c: number) => peaks.find((p) => p.edges[0] <= c && c <= p.edges[1]);
    const calls: [number, boolean][] = peaks.filter((p) => p.called && near(p.center) !== peak).map((p) => [p.center, p.confident]);
    if (!peak.called) calls.push([peak.center, true]);
    else if (peak.confident) calls.push([peak.center, false]);
    try {
      const updated = await api.peakCalls(session, ref_, tgt, calls);
      countUnsaved();
      forgetFits(session, ref_, tgt);
      setFit(session, "all", ref_, tgt, updated);
      if (segment === "all") setFitState({ key, fit: updated });
      else pairFitOf(session, segment, ref_, tgt).then((f) => setFitState({ key, fit: f }));
    } catch (error) {
      store.set({ error: error instanceof Error ? error.message : String(error) });
    }
  };

  return (
    <section className="ccgpanel">
      {detail ? (
        <CcgPlot {...plotOf(detail, ccg, TYPE_COLORS[link.type] ?? "#888", { refRate: a.rate, tgtRate: b.rate, hours: segmentHours(d, segment) })} options={ccg} title={`${session} · ${segment} · #${a.id} → #${b.id} · ${a.type} → ${b.type} · ${ccg.res}`} onPeak={cyclePeak}
          onLag={(lag) => labelClick(ccg, session, ref_, tgt, lag)} draft={draftOf(s, `${session}|${ref_}|${tgt}`)}
          wave={wave?.ref === ref_ ? wave.wave : null} jitter={jit?.status === "done" ? jit.result : null}
          acgs={(extTrace ?? detail[ccg.res]).acgs} />
      ) : (
        <div className="loading">{ccg.extend ? (extTrace === null ? "this pair is not in the extend unit" : "loading the extend window…") : `loading ${segment} CCGs…`}</div>
      )}
      {pairFit && <div className="fit">{pairFit.fitted ? pairFit.label : "no peak fits here"}</div>}
      {d.segLinks[segment] && <div className="fit">{(ccg.method ?? "conv") === "conv" ? "CS" : "conv CS"} {d.segLinks[segment].cs[link.i]?.toFixed(2) ?? "–"} in {segment}{ccg.norms.length ? " (normalized)" : ""}</div>}
      {ccg.jitter && (
        <div className="fit">
          {!jit || jit.status === "running" ? `jitter running on the whole session (${ccg.res === "lowres" ? "lo" : "hi"}-res, about a minute)…`
            : jit.status === "error" ? `jitter failed: ${jit.error}` : `jitter p = ${jit.result?.j_pval ?? "–"} (whole session)`}
        </div>
      )}
    </section>
  );
}
