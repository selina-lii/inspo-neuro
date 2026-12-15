// A grid's trays in its right-click menu: move or copy the picked cards to another tray, merge this one into another, tag every pair in it.
import { Fragment } from "react";
import { keyedPairs, tagTargets } from "../../../actions";
import { traysOf, type CcgGrid } from "../../../core/grid";
import { clearTray, mergeTray, sendToTray } from "../../../gridActions";
import { testFromGrid, testsFedBy, unfeedTest } from "../../../feedActions";
import { useStore } from "../../useStore";
import { useGridItems } from "./gridItems";
import { exportCards } from "./gridCards";
import { TagSelect } from "./TagSelect";

export function TrayMenu({ grid, act }: { grid: CcgGrid; act: (f: () => void) => () => void }) {
  const s = useStore();
  const keys = useGridItems(grid).map((x) => x.key);
  const picked = keys.filter((k) => s.cells.has(k));
  const trays = traysOf(s, grid);
  // a copied tray inherits its source's label, so only a label no sibling shares names it
  const nameOf = (t: CcgGrid, i: number) => (t.label && trays.filter((x) => x.label === t.label).length === 1 ? `"${t.label}"` : `tray ${i + 1}`);
  return (
    <>
      {picked.length > 0 && (
        <>
          <button onClick={act(() => void exportCards(grid, picked))}>export {picked.length} picked to images</button>
          {(["move", "copy"] as const).map((how) => (
            <Fragment key={how}>
              <button onClick={act(() => sendToTray(grid.id, picked, null, how === "copy"))}>{how} {picked.length} picked to a new tray</button>
              {trays.map((t, i) => t.id !== grid.id && <button key={t.id} onClick={act(() => sendToTray(grid.id, picked, t.id, how === "copy"))}>{how} {picked.length} picked to {nameOf(t, i)}</button>)}
            </Fragment>
          ))}
        </>
      )}
      {trays.map((t, i) => t.id !== grid.id && <button key={`m${t.id}`} onClick={act(() => mergeTray(grid.id, t.id))}>merge this tray into {nameOf(t, i)}</button>)}
      {keys.length > 0 && <button onClick={act(() => testFromGrid(grid, keys))}>new stats test from this grid</button>}
      {keys.length > 0 && <button title={trays[0]!.id === grid.id ? "hide every pair this grid shows" : "send every pair in this tray back to the set's first tray"}
        onClick={act(() => clearTray(grid.id, keys))}>clear this tray ({keys.length})</button>}
      {testsFedBy(grid.id).map((t) => <button key={`f${t.id}`} onClick={act(() => unfeedTest(grid.id, t.id))}>stop feeding {t.name || "unsaved test"}</button>)}
      {keys.length > 0 && (
        <>
          <TagSelect label={`tag all ${keys.length} in this tray…`} title="tag every pair in this tray; those already tagged keep it" onTag={(g) => act(() => void tagTargets(g, "add", keyedPairs(keys)))()} />
          <TagSelect label={`untag all ${keys.length} in this tray…`} title="remove the tag from every pair in this tray" onTag={(g) => act(() => void tagTargets(g, "remove", keyedPairs(keys)))()} />
        </>
      )}
    </>
  );
}
