// One pair's stats over time as a card: a point per curve in order, joined by a line, each point in its curve's colour; one curve, its value large.
import { CanvasTexture } from "three";
import { PICK_COLOR } from "../../../core/colors";
import { srgb } from "../ccgTexture";
import { fitLine } from "../../../core/grid";

const [W, H] = [480, 280];
const PAD = { l: 44, r: 12, t: 30, b: 34 };

/** A card with nothing to plot: its title, and why. */
export function drawNote(title: string, note: string, picked: boolean): CanvasTexture {
  const root = getComputedStyle(document.documentElement);
  const c = document.createElement("canvas");
  [c.width, c.height] = [W, H];
  const g = c.getContext("2d")!;
  g.fillStyle = root.getPropertyValue("--map");
  g.fillRect(0, 0, W, H);
  g.font = "600 15px system-ui, sans-serif";
  g.fillStyle = root.getPropertyValue("--fg");
  g.textAlign = "center";
  g.fillText(title, W / 2, 19);
  g.font = "20px system-ui, sans-serif";
  g.fillStyle = root.getPropertyValue("--muted");
  g.fillText(note, W / 2, H / 2 + 7);
  g.strokeStyle = picked ? PICK_COLOR : root.getPropertyValue("--line");
  g.lineWidth = picked ? 10 : 3;
  g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, W - g.lineWidth, H - g.lineWidth);
  return srgb(new CanvasTexture(c));
}

/** `ylim`: a range shared across the grid, else the card's own from 0 to its values. */
export function drawSeries(title: string, points: { label: string; color: string; value: number | null }[], metric: string, picked: boolean, ylim?: [number, number], fit = false): CanvasTexture {
  if (points.length === 1 && points[0]!.value === null) return drawNote(title, `no ${metric} for ${points[0]!.label}`, picked);
  if (points.every((p) => p.value === null)) return drawNote(title, `no ${metric} in any curve`, picked);
  const root = getComputedStyle(document.documentElement);
  const c = document.createElement("canvas");
  [c.width, c.height] = [W, H];
  const g = c.getContext("2d")!;
  g.fillStyle = root.getPropertyValue("--map");
  g.fillRect(0, 0, W, H);
  const fg = root.getPropertyValue("--fg"), muted = root.getPropertyValue("--muted");
  g.font = "600 15px system-ui, sans-serif";
  g.fillStyle = fg;
  g.textAlign = "center";
  g.fillText(title, W / 2, 19);
  if (points.length === 1) {
    const [{ label, color, value }] = points as [typeof points[0]];
    g.font = "700 96px system-ui, sans-serif";
    g.fillStyle = value === null ? muted : color;
    g.fillText(value === null ? "—" : value.toFixed(2), W / 2, H / 2 + 34);
    g.font = "22px system-ui, sans-serif";
    g.fillStyle = muted;
    g.fillText(`${metric} · ${label}`, W / 2, H - 22);
  } else {
    const ys = points.flatMap((p) => (p.value === null ? [] : [p.value]));
    const [lo, hi] = ylim ?? (ys.length ? [Math.min(0, ...ys), Math.max(0, ...ys)] : [0, 1]);
    const span = hi - lo || 1;
    const sx = (i: number) => PAD.l + ((i + 0.5) * (W - PAD.l - PAD.r)) / Math.max(points.length, 1);
    const sy = (v: number) => H - PAD.b - ((v - lo) / span) * (H - PAD.t - PAD.b);
    g.strokeStyle = muted;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(PAD.l, PAD.t);
    g.lineTo(PAD.l, H - PAD.b);
    g.moveTo(PAD.l, sy(0));
    g.lineTo(W - PAD.r, sy(0));
    g.stroke();
    g.font = "12px system-ui, sans-serif";
    g.fillStyle = muted;
    g.textAlign = "right";
    for (const v of [lo, hi]) g.fillText(String(+v.toPrecision(3)), PAD.l - 4, sy(v) + 4);
    g.save();
    g.translate(12, (PAD.t + H - PAD.b) / 2);
    g.rotate(-Math.PI / 2);
    g.textAlign = "center";
    g.fillText(metric, 0, 0);
    g.restore();
    g.strokeStyle = fg;
    g.lineWidth = 2;
    g.beginPath();
    let pen = false;
    points.forEach((p, i) => {
      if (p.value === null) return void (pen = false);
      pen ? g.lineTo(sx(i), sy(p.value)) : g.moveTo(sx(i), sy(p.value));
      pen = true;
    });
    g.stroke();
    const line = fit ? fitLine(points.map((p) => p.value)) : null;
    if (line) {
      const ends = points.flatMap((p, i) => (p.value === null ? [] : [i]));
      const [a, b] = [ends[0]!, ends.at(-1)!];
      g.save();
      g.setLineDash([8, 6]);
      g.strokeStyle = muted;
      g.beginPath();
      g.moveTo(sx(a), sy(line.at0 + line.slope * a));
      g.lineTo(sx(b), sy(line.at0 + line.slope * b));
      g.stroke();
      g.restore();
  }
  g.textAlign = "center";
  points.forEach((p, i) => {
    g.fillStyle = p.color;
    if (p.value !== null) {
      g.beginPath();
      g.arc(sx(i), sy(p.value), 5, 0, 2 * Math.PI);
      g.fill();
    }
    g.fillText(p.value === null ? `${p.label} (none)` : p.label, sx(i), H - PAD.b + 16);
  });
  }
  g.strokeStyle = picked ? PICK_COLOR : root.getPropertyValue("--line");
  g.lineWidth = picked ? 10 : 3;
  g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, W - g.lineWidth, H - g.lineWidth);
  return srgb(new CanvasTexture(c));
}
