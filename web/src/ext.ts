// What modules installed beside neuromap add (web/plugins/*/index.ts, loaded by plugins.ts); core reads these, never a module's names.
import type { ComponentType, ReactNode } from "react";
import type { CcgGrid, GridItem } from "./core/grid";
import type { CcgOptions, State } from "./core/store";
import type { PairDetail } from "./core/types";
import type { PanelKind } from "./panelKinds";
import type { Card, Look } from "./ui/galaxy/grid/gridCards";
import type { Curve } from "./ui/panel/CcgPlot";

/** Baseline methods a module serves from its own stored fits. */
export type MethodFamily = {
  ids: string[];   // listed in the method picker, after the core ones
  owns(m: string): boolean;   // any method it serves, as stores on disk add more
  label(m: string): string;
  note(m: string): string;
  rows: Record<string, "bins" | "one">;   // per-pair rows fetched beside its baseline as `${m}_${row}`: a value per bin, or one per pair
  alone: boolean;   // its own fit drawn alone: no peak fit, jitter or strength metric
  fitChip: string;   // the plot's "fit" chip under it
  unfitted: string;   // what the plot says of a curve it has nothing for
};

/** What an overlay draws with: the plot's axes and options. */
export type PlotCtx = {
  options: CcgOptions; curves: Curve[]; lags: number[]; bin: number; sx(v: number): number; sy(v: number): number;
  top: number; bottom: number; right: number; card: boolean; stroke: number; held: PairDetail["fit"] | null | undefined;
  paint(part: string, k?: number, fallback?: string): string | undefined;
};

/** A module's marks on the CCG plot: under the ACGs (base) or over the fit curves (fit). */
export type CcgOverlay = { layer: "base" | "fit"; based?(c: Curve, o: CcgOptions): boolean; ys?(c: Curve, o: CcgOptions): number[]; draw(p: PlotCtx): ReactNode };

/** A Label chip: while on, a click on a pair's plot or card at a lag is its. */
export type LagTool = { label: string; title: string; on(o: CcgOptions): boolean; set(o: CcgOptions, on: boolean): Partial<CcgOptions>; click(session: string, ref: number, tgt: number, lag: number): void };

/** A hand-set mark, the fit detail's *field*: the focused pair's Label row lists it and its clear drops it; it draws under any method. */
export type HandMark = { field: string; text(fit: PairDetail["fit"]): string | null; clear(session: string, ref: number, tgt: number): Promise<void> };

export type SlotProps = {
  o: CcgOptions; set(patch: Partial<CcgOptions>): void; method: string; stored: boolean; focused: { session: string; ref: number; tgt: number } | null;
  flag(on: boolean, label: string, toggle: () => void, title?: string): ReactNode;
};
/** Controls in the CCG config: after the fit chip, among the plot flags, or under the Label row. */
export type ConfigSlot = { at: "fit" | "flags" | "label"; render(p: SlotProps): ReactNode };

/** What a grid's cards plot besides CCGs and stats; *live*: redrawn as data lands. */
export type GridView = { id: string; label: string; title: string; live?: boolean; cards(s: State, grid: CcgGrid, item: GridItem, look: Look): Card[] };

/** A sorter's order by one value per card, the largest first; *decorate* restyles the sorted cards. */
export type SortKey = { id: string; name: string; rank(s: State, x: GridItem, o: CcgOptions): number; decorate?(s: State, sorted: GridItem[], ranked: Map<string, number>, o: CcgOptions): GridItem[] };

export type CardMarkProps = { grid: CcgGrid; item: GridItem; o: CcgOptions; at: [number, number]; w: number; h: number; cursor: boolean };

export type Plugin = {
  id: string;
  methods?: MethodFamily[];
  overlays?: CcgOverlay[];
  lagTools?: LagTool[];
  marks?: HandMark[];
  slots?: ConfigSlot[];
  views?: GridView[];
  sorts?: SortKey[];
  panels?: Record<string, PanelKind>;   // panel kinds by name
  gridFront?(grid: CcgGrid): string[];   // pairs a grid's cards lead with
  gridTitle?(grid: CcgGrid): string;   // appended to its title
  GridEffect?: ComponentType<{ grid: CcgGrid }>;
  GridAction?: ComponentType<{ grid: CcgGrid }>;
  CardMark?: ComponentType<CardMarkProps>;
  cardClick?(grid: CcgGrid, key: string): void;
  key?(e: KeyboardEvent, s: State): boolean;   // true: it took the key
  forget?(session: string, method: string): void;   // the server rewrote the method's fits
  reload?(session: string): void;
  launch?: { label: string; Screen: ComponentType };   // a tool of its own, offered on the start screen beside the projects
  migrate?: { ccg?(o: Record<string, unknown>): void; grid?(g: Record<string, unknown>): void };   // an old workspace's fields into its ext
};

export const PLUGINS: Plugin[] = [];

export const register = (p: Plugin): void => void PLUGINS.push(p);

/** Every module's contribution to *k*. */
export const hooks = <K extends keyof Plugin>(k: K): NonNullable<Plugin[K]>[] => PLUGINS.flatMap((p) => (p[k] ? [p[k]!] : []));

export const families = (): MethodFamily[] => hooks("methods").flat();

export const familyOf = (m: string | undefined): MethodFamily | undefined => (m ? families().find((f) => f.owns(m)) : undefined);

export const lagToolOn = (o: CcgOptions): LagTool | undefined => hooks("lagTools").flat().find((t) => t.on(o));

type Extended = { ext?: Record<string, Record<string, unknown>> };

/** A module's own fields on options, a grid or the app state. */
export const extOf = <T>(x: Extended | undefined, id: string): Partial<T> => (x?.ext?.[id] ?? {}) as Partial<T>;

/** The patch that sets a module's fields, the others kept. */
export const withExt = <T>(x: Extended, id: string, patch: Partial<T>): { ext: Record<string, Record<string, unknown>> } => ({ ext: { ...x.ext, [id]: { ...x.ext?.[id], ...patch } } });
