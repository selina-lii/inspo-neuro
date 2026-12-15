// The pair's CCG as bars or a line, with the options the Qt panel has: baseline, ACG overlays, peak fit, test window.
// Clicking a peak's centre line marks it (auto → certain → uncertain → auto).
import { useState } from "react";
import { NORMS } from "../../core/norms";
import type { JitterResult } from "../../io/api";
import type { Compared } from "../../core/grid";
import type { CcgOptions } from "../../core/store";
import { familyOf, hooks, lagToolOn, type PlotCtx } from "../../ext";
import type { Acgs, FitPeak, PairDetail, Trace } from "../../core/types";

export const W = 380;
const BASE_PAD = { l: 40, r: 8, t: 18, b: 32 };
const MONO_WINDOW: [number, number] = [1, 6];

export type Waveform = { t_ms: number[] | null; amp: number[] | null } | null;
/** One curve on the plot; *base* colours its baseline, *faint* dims it beside a bold one; *width* and *alpha* override both. */
export type Curve = { trace: Trace; color: string; name?: string; base?: string; faint?: boolean; bold?: boolean; width?: number; alpha?: number; fit?: PairDetail["fit"]; compare?: Compared[] };

const P_ALPHA = 0.05;

/** About *n* round tick values spanning lo..hi. */
function niceTicks(lo: number, hi: number, n: number): number[] {
  const raw = (hi - lo) / n;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toPrecision(6));
  return out;
}
const PALETTE = ["#000000", "#2f4f4f", "#556b2f", "#a0522d", "#006400", "#708090", "#8b0000", "#808000", "#483d8b", "#3cb371", "#bc8f8f", "#008080", "#b8860b", "#4682b4", "#d2691e", "#9acd32", "#cd5c5c", "#00008b", "#32cd32", "#8fbc8f", "#8b008b", "#b03060", "#9932cc", "#ff4500", "#ff8c00", "#ffd700", "#0000cd", "#deb887", "#00ff00", "#00ff7f", "#dc143c", "#00ffff", "#00bfff", "#f4a460", "#9370db", "#a020f0", "#adff2f", "#ff6347", "#da70d6", "#d8bfd8", "#ff00ff", "#f0e68c", "#ffff54", "#6495ed", "#dda0dd", "#b0e0e6", "#ff1493", "#98fb98", "#7fffd4", "#ff69b4"];
// picked by the text: the same object keeps its colour from draw to draw
const hashColor = (key: string) => PALETTE[[...key].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % PALETTE.length];

const fmt = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : +v.toPrecision(3)).toString();

/** `ylim`: a y range shared with other plots, else the plot's own. */
/** The lag at *fx*, a fraction of the plot's width: where a click on a card's texture landed. */
export const lagAt = (lags: number[], fx: number) => lags[0]! + ((fx * W - BASE_PAD.l) / (W - BASE_PAD.l - BASE_PAD.r)) * (lags[lags.length - 1]! - lags[0]!);

export function CcgPlot({ curves: given, fitScale, rawFit, options, acgs = given[0]!.trace.acgs, wave, jitter, onPeak, onLag, draft, title, stroke = 1, card = false, ylim }: {
  onLag?: (lag: number) => void; draft?: number; stroke?: number; card?: boolean; ylim?: [number, number]; curves: Curve[]; fitScale: number | null; rawFit?: PairDetail["fit"] | null; options: CcgOptions; acgs?: Acgs; wave?: Waveform; jitter?: JitterResult | null; onPeak?: (peak: FitPeak) => void; title: string;
}) {
  const H = W / options.ratio;
  const tw = options.cs?.test_window;
  const win: [number, number] = tw ? [tw[0] * 1000, tw[1] * 1000] : MONO_WINDOW;
  const paint = (part: string, k = 0, fallback?: string) =>
    options.randomColors ? hashColor(`${title}|${k}|${part}`) : options.colors?.[part] ?? fallback;
  // one colour for the CCG only where it would not merge overlaid curves
  const curves = given.map((c, k) => ({ ...c, color: options.randomColors || given.length === 1 ? paint("ccg", k, c.color)! : c.color, base: c.base ?? paint("baseline", k) }));
  // the lag under the pointer, or the one a click pinned
  const [cursor, setCursor] = useState<{ i: number; pinned: boolean } | null>(null);
  const trace = curves[0]!.trace;
  const legend = curves.some((c) => c.name);
  const PAD = { ...BASE_PAD, t: BASE_PAD.t + (legend ? 11 : 0) };
  // a module's method may draw its own fit alone: no other method's peak fit or jitter
  const family = familyOf(options.method);
  const alone = Boolean(family?.alone);
  const overlays = hooks("overlays").flat();
  // the fit is in raw counts: it follows scalar normalizations and hides when the baseline is subtracted
  const shown = !alone && options.res === "highres" && options.fit;
  const fit = shown && rawFit && fitScale !== null ? { ...rawFit, curve: rawFit.curve?.map((v) => v / fitScale) } : shown && curves.length === 1 ? curves[0]!.fit ?? null : null;
  // a hand-set peak draws whatever the fit options: its template is in raw counts, like the fit
  const hand = (rawFit ?? (curves.length === 1 ? curves[0]!.fit : null))?.hand_label;
  const label = hand && (!rawFit ? hand : { ...hand, curve: fitScale !== null && hand.curve ? hand.curve.map((v) => v / fitScale) : null });
  // several curves: each its own fit line, in its colour
  const fits = shown && curves.length > 1 ? curves.flatMap((c) => (c.fit?.lags && c.fit.curve ? [{ lags: c.fit.lags, curve: c.fit.curve, color: c.color }] : [])) : [];
  const lags = trace.lags;
  const x0 = lags[0]!;
  const x1 = lags[lags.length - 1]!;
  // a baseline method with nothing for a curve (a module's unfitted, jitter not run) says so on the plot
  const unbased = options.baseline && options.method !== "conv" && options.method !== "none" ? curves.filter((c) => !c.trace.baseline.some(Number.isFinite)) : [];
  const based = (c: Curve) => options.baseline && overlays.every((v) => v.based?.(c, options) ?? true);
  const ys = curves.flatMap((c) => [...c.trace.ccg, ...(based(c) ? c.trace.baseline : []), ...(c.compare ?? []).flatMap((x) => x.ys), ...overlays.flatMap((v) => v.ys?.(c, options) ?? [])]).filter(Number.isFinite);
  const [ymin, ymax] = ylim ?? [Math.min(0, ...ys) * 1.08, Math.max(...ys, ...(fit?.curve ?? []), ...fits.flatMap((f) => f.curve)) * 1.08 || 1];
  // jitter traces are raw counts on this resolution's bins: they follow scalar normalizations like the fit
  const jit = !alone && options.jitter && jitter && fitScale !== null && jitter.j_avg.length === lags.length
    ? { avg: jitter.j_avg.map((v) => v / fitScale), lo: (jitter.bands?.["2.5"] ?? jitter.j_lo).map((v) => v / fitScale), hi: (jitter.bands?.["97.5"] ?? jitter.j_hi).map((v) => v / fitScale) }
    : null;
  const sx = (v: number) => PAD.l + ((v - x0) / (x1 - x0)) * (W - PAD.l - PAD.r);
  const sy = (v: number) => H - PAD.b - ((v - ymin) / (ymax - ymin)) * (H - PAD.t - PAD.b);
  // p-values on their own right-hand scale, as −log10 p
  const logp = (ps?: number[]) => ps?.map((v) => -Math.log10(Math.max(v, 1e-12)));
  const pLines = [options.p ? logp(trace.p) : undefined, options.pc ? logp(trace.pc) : undefined];
  const pTop = Math.max(3, ...pLines.flatMap((l) => l ?? []));
  const sp = (v: number) => H - PAD.b - (v / pTop) * (H - PAD.t - PAD.b);
  const bin = (x1 - x0) / (lags.length - 1);
  // a gap where the curve has no value: a per-pair fit covers only its own lags
  // each bin's top edge across its full width, joined by risers: the bars' outline
  const steps = (xs: number[], ys: number[]) => xs.map((x, i) => (Number.isFinite(ys[i]) ? `${i && Number.isFinite(ys[i - 1]) ? "L" : "M"}${sx(x - bin / 2).toFixed(1)},${sy(ys[i]!).toFixed(1)}H${sx(x + bin / 2).toFixed(1)}` : "")).join("");
  const path = (xs: number[], ys: number[]) => xs.map((x, i) => (Number.isFinite(ys[i]) ? `${i && Number.isFinite(ys[i - 1]) ? "L" : "M"}${sx(x).toFixed(1)},${sy(ys[i]!).toFixed(1)}` : "")).join("");
  // a fit spans the full lag range; a windowed card keeps its part
  const fitPath = (xs: number[], ys: number[]) => { const i = xs.flatMap((x, k) => (x >= x0 && x <= x1 ? [k] : [])); return path(i.map((k) => xs[k]!), i.map((k) => ys[k]!)); };
  // ACGs share the lag axis but not the counts: each is scaled to the CCG's peak so its shape reads beside it
  const scaled = (acg: number[] | null) => {
    if (!acg) return null;
    const peak = Math.max(...acg.filter((_, i) => Math.abs(lags[i]!) > bin / 2), 1e-9);
    const top = Math.max(...trace.ccg);
    return acg.map((v, i) => (Math.abs(lags[i]!) <= bin / 2 ? NaN : (v / peak) * top));
  };
  const acgRef = options.acgRef && acgs ? scaled(acgs.ref) : null;
  const acgTgt = options.acgTgt && acgs ? scaled(acgs.tgt) : null;
  const line = (ys: number[]) => lags.map((x, i) => (Number.isFinite(ys[i]!) ? `${i && Number.isFinite(ys[i - 1]!) ? "L" : "M"}${sx(x).toFixed(1)},${sy(ys[i]!).toFixed(1)}` : "")).join("");
  const ticks = [x0, x0 / 2, 0, x1 / 2, x1];
  const yTicks = niceTicks(ymin, ymax, 5);
  const binAt = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const lag = x0 + ((x - PAD.l) / (W - PAD.l - PAD.r)) * (x1 - x0);
    return Math.min(lags.length - 1, Math.max(0, Math.round((lag - x0) / bin)));
  };
  const c = cursor && cursor.i < lags.length ? cursor.i : null;
  const readout = c === null ? [] : [
    `${lags[c]!.toFixed(2)} ms`, `ccg ${fmt(trace.ccg[c]!)}`,
    ...(options.baseline ? [`baseline ${fmt(trace.baseline[c]!)}`] : []),
    ...(options.p && trace.p ? [`p ${trace.p[c]!.toPrecision(2)}`] : []),
    ...(options.pc && trace.pc ? [`p corr. ${trace.pc[c]!.toPrecision(2)}`] : []),
  ];
  const boxX = c !== null && sx(lags[c]!) > W / 2 ? sx(lags[c]!) - 96 : sx(lags[c ?? 0]!) + 4;
  const ctx: PlotCtx = { options, curves, lags, bin, sx, sy, top: PAD.t, bottom: H - PAD.b, right: W - PAD.r, card, stroke, paint, held: rawFit ?? (curves.length === 1 ? curves[0]!.fit : null) };

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="ccg"
      onMouseMove={(e) => !cursor?.pinned && setCursor({ i: binAt(e), pinned: false })}
      onMouseLeave={() => !cursor?.pinned && setCursor(null)}
      onClick={(e) => {
        if ((e.target as Element).closest(".peakgroup")) return;
        if ((options.labelPeak || lagToolOn(options)) && onLag) {
          const r = e.currentTarget.getBoundingClientRect();
          return onLag(lagAt(lags, (e.clientX - r.left) / r.width));
        }
        setCursor(cursor?.pinned ? null : { i: binAt(e), pinned: true });
      }}>
      <text x={W / 2} y={11} className="tick title">{title}</text>
      {unbased.length > 0 && <text x={W / 2} y={PAD.t + 10} className="tick muted">{`no ${family ? family.unfitted : `${options.method} baseline`}${curves.length > 1 ? `: ${unbased.map((c) => c.name).join(", ")}` : ""}`}</text>}
      {legend && <text x={W / 2} y={23} className="tick">{curves.map((c, k) => <tspan key={k} fill={c.color} dx={k ? 8 : 0}>{c.name}</tspan>)}</text>}
      {yTicks.map((t) => (
        <g key={t}>
          <line x1={PAD.l} x2={W - PAD.r} y1={sy(t)} y2={sy(t)} className="grid" />
          <text x={PAD.l - 3} y={sy(t) + 3} className="tick end">{fmt(t)}</text>
        </g>
      ))}
      <line x1={PAD.l} x2={PAD.l} y1={PAD.t} y2={H - PAD.b} className="axis" />
      {!card && <text transform={`translate(9 ${(PAD.t + H - PAD.b) / 2}) rotate(-90)`} className="tick">{options.norms.length ? `count ${NORMS.filter(([k]) => options.norms.includes(k)).map(([, l]) => l).join(" ")}` : "count"}</text>}
      {options.window && <rect x={sx(win[0])} width={sx(win[1]) - sx(win[0])} y={PAD.t} height={H - PAD.t - PAD.b} className="testwin" style={{ fill: paint("window") }} />}
      {!options.hideZero && <line x1={sx(0)} x2={sx(0)} y1={PAD.t} y2={H - PAD.b} className="axis zero" style={{ stroke: paint("zero") }} />}
      {options.ccg && (options.line ? curves.map((c, k) => (
        <path key={k} d={steps(lags, c.trace.ccg)} fill="none" stroke={c.color} strokeWidth={(c.width ?? (c.bold ? 2.4 : 1.4)) * stroke} opacity={c.alpha ?? (c.faint ? 0.35 : 1)} />
      )) : curves.map((c, k) => c.trace.ccg.map((v, i) => (
        // overlaid bars stay see-through so the later curves don't hide the earlier ones
        <rect key={`${k}:${i}`} x={sx(lags[i]! - bin / 2)} width={Math.max(sx(bin) - sx(0) - (sx(bin) - sx(0) > 3 ? 0.3 : 0), 1)} y={Math.min(sy(v), sy(0))} height={Math.abs(sy(0) - sy(v))}
          fill={c.color} opacity={c.alpha ?? (c.faint ? 0.35 : curves.length > 1 ? 0.5 : 0.9)} />
      ))))}
      {jit && (
        <>
          <path d={`${path(lags, jit.hi)}${lags.slice().reverse().map((x, i) => `L${sx(x).toFixed(1)},${sy(jit.lo[lags.length - 1 - i]!).toFixed(1)}`).join("")}Z`} className="jband" style={{ fill: paint("jitter") }} />
          <path d={path(lags, jit.avg)} className="jline" style={{ stroke: paint("jitter") }} />
        </>
      )}
      {curves.map((c, k) => based(c) && <path key={k} d={steps(lags, c.trace.baseline)} className="baseline" style={{ stroke: c.base, strokeWidth: 1.3 * stroke }} opacity={c.alpha ?? (c.faint ? 0.35 : 1)} />)}
      {curves.flatMap((c, k) => (c.compare ?? []).map((x, j) => (
        <path key={`cmp${k}:${j}`} d={steps(lags, x.ys)} className="baseline" style={{ stroke: paint(x.part, 0), strokeWidth: 1.3 * stroke, strokeDasharray: x.dash }} />
      )))}
      {curves.some((c) => c.compare) && <text x={PAD.l + 4} y={PAD.t + 10} className="tick">{curves.find((c) => c.compare)!.compare!.map((x, j) => <tspan key={j} style={{ fill: paint(x.part, 0) }}>{`${j ? "  " : ""}${x.label} ${x.dash ? "┄" : "─"}`}</tspan>)}</text>}
      {overlays.filter((v) => v.layer === "base").map((v, k) => <g key={`ov${k}`}>{v.draw(ctx)}</g>)}
      {acgRef && <path d={line(acgRef)} className="acg ref" style={{ stroke: paint("acgRef") }} />}
      {acgTgt && <path d={line(acgTgt)} className="acg tgt" style={{ stroke: paint("acgTgt") }} />}
      {fit?.lags && fit.curve && <path d={fitPath(fit.lags, fit.curve)} className="fitcurve" style={{ stroke: paint("fit") }} />}
      {fits.map((f, k) => <path key={k} d={fitPath(f.lags, f.curve)} className="fitcurve" style={{ stroke: f.color }} />)}
      {overlays.filter((v) => v.layer === "fit").map((v, k) => <g key={`ov${k}`}>{v.draw(ctx)}</g>)}
      {label && (() => {
        const half = Math.abs(label.edge - label.center), color = paint("label", 0, "#3cb371");
        return (
          <g className="handlabel">
            <line x1={sx(label.center)} x2={sx(label.center)} y1={PAD.t} y2={H - PAD.b} style={{ stroke: color, strokeWidth: 2 * stroke }} />
            {[label.center - half, label.center + half].map((x) => <line key={x} x1={sx(x)} x2={sx(x)} y1={PAD.t} y2={H - PAD.b} style={{ stroke: color, strokeDasharray: "4 3", strokeWidth: stroke }} />)}
            {label.lags && label.curve && <path d={fitPath(label.lags, label.curve)} className="fitcurve" style={{ stroke: color }} />}
            {!card && <text x={W - PAD.r - 2} y={PAD.t + 20} className="tick end" style={{ fill: color }}>{`label ${label.center.toFixed(2)} ms ±${half.toFixed(2)}${label.fwhm === null ? "" : `  template FWHM ${label.fwhm.toFixed(2)} ms`}`}</text>}
          </g>
        );
      })()}
      {draft !== undefined && <line x1={sx(draft)} x2={sx(draft)} y1={PAD.t} y2={H - PAD.b} style={{ stroke: paint("label", 0, "#3cb371"), strokeDasharray: "2 2", strokeWidth: 2 }} />}
      {options.wf && wave?.t_ms && wave.amp && (() => {
        // the ref's spike on the lag axis, scaled into the upper half of the plot
        const span = Math.max(...wave.amp.map(Math.abs), 1e-9);
        const mid = ymin + (ymax - ymin) * 0.7;
        const amp = (ymax - ymin) * 0.25;
        return <path d={wave.t_ms.map((t, i) => `${i ? "L" : "M"}${sx(t).toFixed(1)},${sy(mid + (wave.amp![i]! / span) * amp).toFixed(1)}`).join("")} className="wave" style={{ stroke: paint("wf") }} />;
      })()}
      {pLines.map((l, k) => l && <path key={k} d={lags.map((x, i) => `${i ? "L" : "M"}${sx(x).toFixed(1)},${sp(l[i]!).toFixed(1)}`).join("")} className={`pline${k ? " corrected" : ""}`} style={{ stroke: paint(k ? "pc" : "p") }} />)}
      {(options.p || options.pc) && (
        <>
          <line x1={PAD.l} x2={W - PAD.r} y1={sp(-Math.log10(P_ALPHA))} y2={sp(-Math.log10(P_ALPHA))} className="palpha" />
          <text x={W - PAD.r - 2} y={sp(-Math.log10(P_ALPHA)) - 2} className="tick end">p {P_ALPHA}</text>
          <text x={W - PAD.r - 2} y={PAD.t + 8} className="tick end">−log₁₀p {pTop.toFixed(0)}</text>
        </>
      )}
      {fit?.peaks?.map((p, i) => (
        <g key={i} className="peakgroup" onClick={() => onPeak?.(p)}>
          {p.mono && <rect x={sx(p.edges[0])} width={sx(p.edges[1]) - sx(p.edges[0])} y={PAD.t} height={H - PAD.t - PAD.b} className="fwhm" />}
          <line x1={sx(p.center)} x2={sx(p.center)} y1={PAD.t} y2={H - PAD.b} className={`peak${p.confident ? " ok" : " unsure"}${p.called ? " hand" : ""}`} />
          <rect x={sx(p.center) - 5} width={10} y={PAD.t} height={H - PAD.t - PAD.b} className="peakhit">
            <title>{`${p.center.toFixed(2)} ms · ${p.confident ? "certain" : "uncertain"}${p.called ? " (hand)" : ""} · click: auto → certain → uncertain → auto`}</title>
          </rect>
        </g>
      ))}
      <line x1={PAD.l} x2={W - PAD.r} y1={sy(0)} y2={sy(0)} className="axis" />
      {ticks.map((t) => (
        <text key={t} x={sx(t)} y={H - PAD.b + 11} className="tick">{Math.round(t * 10) / 10}</text>
      ))}
      {!card && <text x={(PAD.l + W - PAD.r) / 2} y={H - 4} className="tick">lag (ms)</text>}
      {c !== null && (
        <g className={`cursor${cursor!.pinned ? " pinned" : ""}`}>
          <line x1={sx(lags[c]!)} x2={sx(lags[c]!)} y1={PAD.t} y2={H - PAD.b} />
          <rect x={boxX} y={PAD.t + 2} width={92} height={readout.length * 11 + 4} rx={3} />
          {readout.map((t, k) => <text key={k} x={boxX + 4} y={PAD.t + 12 + k * 11}>{t}</text>)}
        </g>
      )}
    </svg>
  );
}
