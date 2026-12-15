// The panel kinds as one table, modules' added: each one's title, body, where it first sits, its cable port and its Add entry.
import type { ComponentType } from "react";
import { hooks } from "./ext";
import { CcgBody } from "./ui/panel/CcgPanel";
import { CcgConfig } from "./ui/panel/CcgConfig";
import { DetailBody } from "./ui/panel/DetailPanel";
import { LegendBody } from "./ui/panel/Legend";
import { MetadataBody } from "./ui/panel/Metadata";
import { NetworkPanel } from "./ui/panel/NetworkPanel";
import { PairList } from "./ui/panel/PairList";
import { PixelBoard } from "./ui/panel/PixelBoard";
import { StatsPanel } from "./ui/stats/StatsPanel";

export type PanelKind = {
  title: string;
  Body: ComponentType;
  spot: "left" | "below" | "above";   // where an unplaced one goes around the network's box
  ported?: boolean;   // has a cable port
  pairs?: boolean;   // a pair filter cabled in is its pair source
  menu?: string;   // its Add-menu entry
  size?: [number, number];   // a module's: every Add makes another this size
};

// the CCG panel in 3D is the extended view of a card: the plot with its controls
function CcgExtended() {
  return (<><CcgConfig /><CcgBody /></>);
}

const CORE: Record<string, PanelKind> = {
  ccg: { title: "CCG Config", Body: CcgExtended, spot: "left", ported: true, menu: "CCG plot & config" },
  pairs: { title: "Pairs", Body: PairList, spot: "left", ported: true, menu: "pair list" },
  details: { title: "Selection & details", Body: DetailBody, spot: "left", menu: "selection & details" },
  legend: { title: "Legend", Body: LegendBody, spot: "below", ported: true, menu: "legend" },
  metadata: { title: "Metadata", Body: MetadataBody, spot: "left", menu: "metadata" },
  board: { title: "Pixel board", Body: PixelBoard, spot: "left", ported: true, pairs: true, menu: "pixel board" },
  network: { title: "Network config", Body: NetworkPanel, spot: "below", ported: true },
  stats: { title: "Stats tests", Body: StatsPanel, spot: "above", ported: true },
};

/** Every panel kind by name, the core ones first. */
export const panelKinds = (): Record<string, PanelKind> => Object.assign({}, CORE, ...hooks("panels"));

/** *kind*'s entry; undefined for a module's kind not installed. */
export const panelKind = (kind: string): PanelKind | undefined => CORE[kind] ?? panelKinds()[kind];
