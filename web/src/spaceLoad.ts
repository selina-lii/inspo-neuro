// The one workspace load under way: a later open replaces it, and work for an older one checks before it writes.
export type SpaceLoad = { readonly name: string };

let now: SpaceLoad | null = null;
let laying = false;

export function beginLoad(name: string): SpaceLoad {
  laying = true;
  return (now = { name });
}

export const isCurrent = (load: SpaceLoad): boolean => load === now;

/** The file is laid out: what changes from here is an edit, though the load's data may still be arriving. */
export function endLoad(load: SpaceLoad): void {
  if (load === now) laying = false;
}

/** A space is being laid out from a file: what changes now is the file's, not an edit. */
export const loadingSpace = (): boolean => laying;
