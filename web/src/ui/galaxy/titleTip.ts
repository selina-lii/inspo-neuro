// A 3D object's title bar, or a panel row: hovered, its full title in large type at the cursor; double-clicked, renamed.
import type { CcgGrid } from "../../core/grid";
import { isNode, NODE_KINDS, nodesOf, type NodeKind } from "../../nodeKinds";
import type { Board } from "../../core/stats";
import { store, type Network } from "../../core/store";

let tip: HTMLDivElement | null = null;
const tipEl = () => (tip ??= document.body.appendChild(Object.assign(document.createElement("div"), { className: "title-tip" })));

type At = { clientX: number; clientY: number };

const show = (text: string, e: At) => {
  const el = tipEl();
  el.textContent = text;
  el.style.display = "block";
  el.style.left = `${e.clientX + 14}px`;
  el.style.top = `${e.clientY + 18}px`;
};
const hide = () => void (tip && (tip.style.display = "none"));

/** Hover handlers for a title bar or a panel row. */
export const titleTip = (text: string) => ({
  onPointerOver: (e: At) => show(text, e),
  onPointerMove: (e: At) => show(text, e),
  onPointerOut: hide,
});

type Named = { kind: "board" | "grid" | "network" | NodeKind; id: string };

/** Ask for an object's name; an empty answer goes back to its default. */
export function rename({ kind, id }: Named): void {
  hide();
  const s = store.get();
  const list: { id: string; label?: string }[] = isNode(kind) ? nodesOf(s, kind) : { board: s.stats.boards, grid: s.grids, network: s.networks }[kind];
  const answer = window.prompt("name", list.find((x) => x.id === id)?.label ?? "");
  if (answer === null) return;
  const label = answer.trim() || undefined;
  const named = <T extends { id: string; label?: string }>(xs: T[]) => xs.map((x) => (x.id === id ? { ...x, label } : x));
  if (kind === "board") store.setStats({ boards: named(s.stats.boards as (Board & { label?: string })[]) });
  else if (kind === "grid") store.set({ grids: named(s.grids as CcgGrid[]) });
  else if (kind === "network") store.set({ networks: named(s.networks as Network[]) });
  else NODE_KINDS[kind].patch(id, { label });
}
