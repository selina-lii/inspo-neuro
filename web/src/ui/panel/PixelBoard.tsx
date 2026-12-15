// A cabled source's pairs in one session as a ref × tgt pixel board, a window of it at a time with a minimap: a click or the arrow keys focus a pair.
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { focusPair, patchPanel } from "../../actions";
import { panelSource, portName } from "../../core/wires";
import { ListPicker } from "../stats/ListPicker";
import { portKeys } from "../../stackActions";
import { groupColor, realGroups, sequential, TYPE_COLORS } from "../../core/colors";
import type { Link } from "../../core/types";
import { useStore } from "../useStore";
import { useSessions } from "../useSessions";
import { useDark } from "../useDark";
import { PanelId } from "./panelCcg";

export type BoardColor = "state" | "type" | "strength" | "group";
const TICK = 5;   // neurons between labelled lines
const COLOR_NAMES: Record<BoardColor, string> = { state: "selection state", type: "connection type", strength: "strength", group: "group" };
const WINDOWS = [25, 50, 100];
// theme variables, read at each draw
const STATE_VARS: Record<Link["state"], string> = { sel: "--accent", unsel: "--cell-off", del: "--cell-del" };
const themed = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

export function PixelBoard() {
  const s = useStore();
  useDark();   // a theme switch redraws
  const id = useContext(PanelId);
  const panel = s.panels.find((p) => p.id === id)!;
  const color = panel.board?.color ?? "state";
  const f = s.focus?.kind === "pair" ? s.focus : null;
  const source = panelSource(s, id);
  const keys = new Set(source ? portKeys(source) ?? [] : []);
  const sessions = [...new Set([...keys].map((k) => k.split("|")[0]!))];
  const own = panel.board?.session ?? f?.session;
  const session = own && sessions.includes(own) ? own : sessions[0] ?? "";
  useSessions([session]);
  const d = s.data[session];
  const n = d?.neurons.length ?? 0;
  const keyStr = [...keys].join(",");
  const cells = useMemo(() => new Map((d?.links ?? []).filter((l) => keys.has(`${session}|${l.ref}|${l.tgt}`)).map((l) => [l.ref * n + l.tgt, l])), [d, n, keyStr, session]);
  const top = useMemo(() => Math.max(1e-9, ...(d?.links ?? []).map((l) => Math.abs(l.strength))), [d]);
  const [cursor, setCursor] = useState<[number, number]>([0, 0]);
  useEffect(() => void (f && f.session === session && setCursor([f.ref, f.tgt])), [f?.session, f?.ref, f?.tgt, session]);
  const win = panel.board?.win ?? 50;
  const m = Math.min(n, win);
  const [view, setView] = useState<[number, number]>([0, 0]);
  const clamp = (v: number) => Math.min(Math.max(0, n - m), Math.max(0, Math.round(v)));
  const [r0, c0] = [clamp(view[0]), clamp(view[1])];
  const canvas = useRef<HTMLCanvasElement>(null);
  const mini = useRef<HTMLCanvasElement>(null);
  const PX = 16;
  const LW = 2;
  const G = 3 * PX;   // gutter for the index labels
  const W = win * PX + G;
  const MINI = n > win ? Math.max(1, Math.floor(240 / n)) : 0;
  const set = (patch: Partial<NonNullable<typeof panel.board>>) => patchPanel(id, { board: { color, ...panel.board, ...patch } });

  const fill = (l: Link): string => {
    if (color === "type") return TYPE_COLORS[l.type] ?? "#999";
    if (color === "strength") return sequential(Math.abs(l.strength) / top);
    if (color === "group") {
      const g = realGroups(l.groups)[0];
      return g ? groupColor(s, g) : themed(STATE_VARS.unsel);
    }
    return themed(STATE_VARS[l.state]);
  };

  useEffect(() => {
    const g = canvas.current!.getContext("2d")!;
    g.clearRect(0, 0, W, W);
    g.fillStyle = themed("--muted");
    g.font = `${PX}px sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (let k = 0; k < m; k++) {
      if ((r0 + k) % TICK === 0) (g.textAlign = "right", g.fillText(String(r0 + k), G - PX / 3, G + (k + 0.5) * PX));
      if ((c0 + k) % TICK === 0) (g.textAlign = "center", g.fillText(String(c0 + k), G + (k + 0.5) * PX, G / 2));
    }
    g.save();
    g.translate(G, G);
    g.fillStyle = themed("--map");
    g.fillRect(0, 0, m * PX, m * PX);
    for (const l of cells.values()) {
      const [y, x] = [l.ref - r0, l.tgt - c0];
      if (y < 0 || x < 0 || y >= m || x >= m) continue;
      g.fillStyle = fill(l);
      g.fillRect(x * PX, y * PX, PX, PX);
    }
    for (let k = 0; k <= m; k++) {
      const at = Math.min(k * PX, m * PX - LW);
      g.fillStyle = themed("--line");
      g.fillRect(at, 0, LW, m * PX);
      g.fillRect(0, at, m * PX, LW);
      g.fillStyle = themed("--muted");
      if ((c0 + k) % TICK === 0) g.fillRect(at, 0, LW, m * PX);
      if ((r0 + k) % TICK === 0) g.fillRect(0, at, m * PX, LW);
    }
    g.strokeStyle = "#ff1dce";
    g.lineWidth = PX / 4;
    g.strokeRect((cursor[1] - c0) * PX, (cursor[0] - r0) * PX, PX, PX);
    g.restore();
    if (!MINI) return;
    const h = mini.current!.getContext("2d")!;
    h.fillStyle = themed("--map");
    h.fillRect(0, 0, n * MINI, n * MINI);
    for (const l of cells.values()) {
      h.fillStyle = fill(l);
      h.fillRect(l.tgt * MINI, l.ref * MINI, MINI, MINI);
    }
    h.strokeStyle = "#ff1dce";
    h.lineWidth = Math.max(1, MINI);
    h.strokeRect(c0 * MINI, r0 * MINI, m * MINI, m * MINI);
  });

  const go = (ref: number, tgt: number) => {
    const at: [number, number] = [Math.min(r0 + m - 1, Math.max(r0, ref)), Math.min(c0 + m - 1, Math.max(c0, tgt))];
    setCursor(at);
    if (cells.has(at[0] * n + at[1])) focusPair(session, at[0], at[1]);
  };
  const STEP: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  const under = cells.get(cursor[0] * n + cursor[1]);
  const cellAt = (e: React.PointerEvent | React.MouseEvent, k: number): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [((e.clientY - r.top) / r.height) * k, ((e.clientX - r.left) / r.width) * k];
  };
  // the window centres where the minimap is pressed or dragged
  const pan = (e: React.PointerEvent) => {
    const [y, x] = cellAt(e, n);
    setView([y - m / 2, x - m / 2]);
  };

  return (
    <div className="pixel-board">
      <div className="row wrap">
        {source ? <>
          <span>{portName(s, source)}</span>
          <ListPicker single sticky plural="sessions" items={sessions} selected={session ? [session] : []} empty="no pairs" onChange={([x]) => set({ session: x })} />
        </> : <span>not cabled: cable a pair filter in</span>}
        <span className="muted">colour</span>
        <ListPicker single sticky plural="colours" items={Object.keys(COLOR_NAMES)} selected={[color]} display={(x) => COLOR_NAMES[x as BoardColor]} onChange={([x]) => set({ color: x as BoardColor })} />
        <span className="muted">window</span>
        <ListPicker single sticky plural="windows" items={WINDOWS.map(String)} selected={[String(win)]} display={(x) => `${x}×${x}`} onChange={([x]) => set({ win: Number(x) })} />
      </div>
      <div className="muted keys">rows: ref · columns: tgt · labels: neuron index · click or ← ↑ → ↓ to focus a pair{MINI ? " · drag the map to move" : ""}</div>
      <div className="pixel-board-fit">
        <div className="pixel-board-stage">
          <canvas ref={canvas} width={W} height={W} tabIndex={0}
            onClick={(e) => {
              const [y, x] = cellAt(e, W).map((v) => (v - G) / PX);
              if (y! >= 0 && x! >= 0 && y! < m && x! < m) go(r0 + Math.floor(y!), c0 + Math.floor(x!));
            }}
            onKeyDown={(e) => {
              const step = STEP[e.key];
              if (!step) return;
              e.preventDefault();
              e.stopPropagation();
              go(cursor[0] + step[0], cursor[1] + step[1]);
            }} />
          {MINI > 0 && <canvas ref={mini} className="pixel-board-mini" width={n * MINI} height={n * MINI} style={{ top: `${(100 * G) / W}%`, left: `${(100 * G) / W}%` }}
            onPointerDown={(e) => {
              e.stopPropagation();
              pan(e);
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && pan(e)} />}
        </div>
      </div>
      <div className="muted">
        {d ? `#${d.neurons[cursor[0]]?.id} → #${d.neurons[cursor[1]]?.id}${under ? ` · ${under.type} · ${under.state} · ${under.strength}` : " · no pair"}` : session ? "loading…" : ""}
      </div>
    </div>
  );
}
