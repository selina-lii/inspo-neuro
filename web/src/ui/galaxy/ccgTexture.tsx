// A CCG card in 3D: the CCG panel's own plot, rasterised into a texture.
import { useEffect, useRef, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CanvasTexture, LinearFilter, SRGBColorSpace } from "three";
import { PICK_COLOR } from "../../core/colors";
import { CcgPlot, W } from "../panel/CcgPlot";
import css from "../styles.css?raw";
import { vivid } from "./vivid";

// the plot's own rules; an SVG drawn as an image sees no page stylesheet
const RULES = css.split("\n").filter((l) => l.startsWith(".ccg .")).join("\n");
const VARS = ["--map", "--panel", "--fg", "--muted", "--line", "--accent"];
// a card far away is drawn thick and deep so its curves survive shrinking; up close, as the CCG panel draws it
const FAR = { scale: 3, stroke: 2.6 };

/** A canvas drawn in sRGB, so its whites stay white under the renderer's colour management. */
export function srgb(t: CanvasTexture): CanvasTexture {
  t.colorSpace = SRGBColorSpace;
  return t;
}

export type Plot = Parameters<typeof CcgPlot>[0];

/** The plot on a canvas of its own, its image still loading. */
function canvasOf(plot: Plot, near: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D; img: HTMLImageElement } {
  const { scale, stroke } = near ? { scale: near, stroke: 1 } : FAR;
  const curves = near ? plot.curves : plot.curves.map((c) => ({ ...c, color: vivid(c.color), base: c.base && vivid(c.base) }));
  const root = getComputedStyle(document.documentElement);
  const vars = VARS.map((v) => `${v}:${root.getPropertyValue(v)}`).join(";");
  const H = W / plot.options.ratio;
  const svg = renderToStaticMarkup(<CcgPlot {...plot} curves={curves} stroke={stroke} card={!near} />).replace(/^<svg([^>]*)>/, (_, attrs: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W * scale}" height="${H * scale}" style="${vars};font-family:system-ui,sans-serif"${attrs}><style>${RULES}</style>`);
  const c = document.createElement("canvas");
  [c.width, c.height] = [W * scale, H * scale];
  const g = c.getContext("2d")!;
  g.fillStyle = root.getPropertyValue("--map");
  g.fillRect(0, 0, c.width, c.height);
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  return { c, g, img };
}

// onload, not decode(): Chrome's decode() rejects some large SVGs that load and draw fine
const loaded = (img: HTMLImageElement): Promise<void> => new Promise((done, fail) => ((img.onload = () => done()), (img.onerror = fail)));

/** The plot as a PNG, drawn as the CCG panel draws it at *scale*. */
export function plotPng(plot: Plot, scale = 4): Promise<string> {
  const { c, g, img } = canvasOf(plot, scale);
  return loaded(img).then(() => (g.drawImage(img, 0, 0), c.toDataURL("image/png")));
}

/** `near`: 0 for a small card, else the texture scale that matches its pixels on screen. */
export function ccgTexture(plot: Plot, picked: boolean, near = 0): CanvasTexture {
  const { c, g, img } = canvasOf(plot, near);
  const root = getComputedStyle(document.documentElement);
  const t = srgb(new CanvasTexture(c));
  t.anisotropy = 8;
  // up close the texture is drawn at screen resolution: mipmaps would only blur its detail
  if (near) [t.generateMipmaps, t.minFilter] = [false, LinearFilter];
  t.userData.drawn = loaded(img).then(() => {
    g.drawImage(img, 0, 0);
    g.strokeStyle = picked ? PICK_COLOR : root.getPropertyValue("--line");
    g.lineWidth = picked ? 10 : 3;
    g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, c.width - g.lineWidth, c.height - g.lineWidth);
    t.needsUpdate = true;
  });
  return t;
}

// a page of cards is many plots: they are made a few per frame, so a click answers at once and the cards fill in after
const BUDGET_MS = 10;
const queue: (() => void)[] = [];
const slice = () => {
  const end = performance.now() + BUDGET_MS;
  while (queue.length && performance.now() < end) queue.shift()!();
  if (queue.length) requestAnimationFrame(slice);
};
const later = (f: () => void) => queue.push(f) === 1 && requestAnimationFrame(slice);

/** The textures *make* draws, made in turn with every other card's when *deps* change; new ones take over only once drawn, so a redraw never blanks a card. */
export function useDrawn(make: () => CanvasTexture[], deps: unknown[]): CanvasTexture[] {
  const [shown, setShown] = useState<CanvasTexture[]>([]);
  const now = useRef(shown);
  useEffect(() => {
    let live = true;
    let fresh: CanvasTexture[] = [];
    later(() => {
      if (!live) return;
      fresh = make();
      // settled, not all: one card that fails to draw holds back none of the others
      void Promise.allSettled(fresh.map((t) => t.userData.drawn)).then(() => live && setShown((now.current = fresh)));
    });
    return () => {
      live = false;
      if (now.current !== fresh) fresh.forEach((t) => t.dispose());
    };
  }, deps);
  useEffect(() => () => shown.forEach((t) => t.dispose()), [shown]);
  return shown;
}
