// The node kinds as one table: each one's store list, title, and how it moves, renames and goes.
import type { Quat, Vec3 } from "./core/stats";
import { store, type State } from "./core/store";
import { patchNode, patchSort, patchStyle, patchThin, removeNode, removeSort, removeStyle, removeThin } from "./gridActions";

type Posed = { id: string; p: Vec3; q: Quat; s?: number; summon?: boolean; label?: string };
type Kind = { title: string; field: "pairNodes" | "styleNodes" | "sortNodes" | "thinNodes"; patch(id: string, patch: Partial<Posed>): void; remove(id: string): void };

export const NODE_KINDS = {
  // calls, not references: this module loads inside the actions' import cycle
  node: { title: "pair filter", field: "pairNodes", patch: (id, x) => patchNode(id, x), remove: (id) => removeNode(id) },
  style: { title: "curve style", field: "styleNodes", patch: (id, x) => patchStyle(id, x), remove: (id) => removeStyle(id) },
  sort: { title: "sorter", field: "sortNodes", patch: (id, x) => patchSort(id, x), remove: (id) => removeSort(id) },
  thin: { title: "thinning", field: "thinNodes", patch: (id, x) => patchThin(id, x), remove: (id) => removeThin(id) },
} satisfies Record<string, Kind>;

export type NodeKind = keyof typeof NODE_KINDS;

export const isNode = (kind: string): kind is NodeKind => kind in NODE_KINDS;

export const nodesOf = (s: State, kind: NodeKind): Posed[] => s[NODE_KINDS[kind].field];

/** Every node in the space, as kind and id. */
export const allNodes = (s: State) => (Object.keys(NODE_KINDS) as NodeKind[]).flatMap((kind) => nodesOf(s, kind).map((n) => ({ kind, id: n.id })));

export const nodeOf = (kind: NodeKind, id: string) => nodesOf(store.get(), kind).find((n) => n.id === id);
