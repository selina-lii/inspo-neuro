// What the colours, dashes and widths mean.
import { useContext } from "react";
import { inputColor, linkLegend, neuronColors, segCurveColor, type Legend as LegendSpec } from "../../core/colors";
import { gridSegments, styledCurve } from "../../core/grid";
import type { State } from "../../core/store";
import { stackOf } from "../../stackActions";
import { useStore } from "../useStore";
import { PanelId } from "./panelCcg";
import { gridLegend, gridSource, netInputs, panelNet, portName } from "../../core/wires";
import { netList, netSessions } from "../../actions";

/** What a grid's curves stand for, in their style node's colours: its segments, or the test's rows off a board. */
export function gridKey(s: State, grid: State["grids"][number]): [string, string][] {
  const [kind, id] = (gridSource(s, grid.id) ?? ":").split(":");
  const st = kind === "board" ? stackOf(id!) : undefined;
  const raw: [string, string][] = st ? st.rows.map((r) => [r.name, r.color]) : gridSegments(s, grid).map((seg, _, all) => [seg, segCurveColor(all, seg)]);
  return raw.map(([label, color]) => [label, styledCurve(s, grid, { label, color }).color]);
}

function LegendBlock({ spec }: { spec: LegendSpec }) {
  if (spec.kind === "categories") {
    return (
      <div className="legend-block">
        <strong>{spec.title}</strong>
        {spec.entries.map(([name, color]) => (
          <span key={name}>
            <i style={{ background: color }} />
            {name}
          </span>
        ))}
      </div>
    );
  }
  const stops = spec.diverging ? "#2166ac, #67a9cf, #e8e8e8, #ef8a62, #b2182b" : "#440154, #3b528b, #21918c, #5ec962, #fde725";
  return (
    <div className="legend-block">
      <strong>{spec.title}</strong>
      <span className="muted">{spec.min}</span>
      <i className="ramp" style={{ background: `linear-gradient(90deg, ${stops})` }} />
      <span className="muted">{spec.max}</span>
    </div>
  );
}

export function LegendBody() {
  const s = useStore();
  const id = useContext(PanelId);
  const grid = s.grids.find((g) => gridLegend(s, g.id) === id);
  if (grid) return <div className="legend"><LegendBlock spec={{ kind: "categories", title: "curves", entries: gridKey(s, grid) }} /></div>;
  // a legend cabled from a network keys it; else the first network
  const net = s.networks.find((n) => n.id === panelNet(s, id)) ?? s.networks[0];
  const d = net ? s.data[netSessions(net.id)[0] ?? ""] : undefined;
  if (!net || !d) return <div className="empty">Cable a network or a grid into this legend.</div>;
  const cfg = net.config;
  const links = linkLegend(s, cfg, netList(net.id).map((x) => x.link), netInputs(s, net.id).map((p) => [portName(s, p), inputColor(cfg, p)]));
  const neurons = neuronColors(cfg.neuronColor, d).legend;
  const dash = { uncertain: "uncertain fit", off: "off in segment", unselected: "unselected", none: "" }[cfg.encoding.dash];
  return (
    <div className="legend">
      <LegendBlock spec={{ ...links, title: `links · ${links.title}` }} />
      <div className="legend-block muted">
        {dash && <span>- - - {dash}</span>}
        <span>{cfg.encoding.width === "strength" ? "width = strength" : "equal width"} · faint = not fitted</span>
      </div>
      <LegendBlock spec={{ ...neurons, title: `neurons · ${neurons.title}` }} />
      <div className="legend-block muted">▲ pyr · ● int</div>
    </div>
  );
}
