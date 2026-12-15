// A CCG grid's float bar: CCG or stats cards, which pairs, pages, picks, and rows × cols overlaid or in series (along x or y).
import { admitPairs, movePairs, tagTargets, targetPairs } from "../../../actions";
import { colsOf, type CcgGrid } from "../../../core/grid";
import { store } from "../../../core/store";
import { patchGrid, reloadGrid } from "../../../gridActions";
import { hooks } from "../../../ext";
import { useGridItems } from "./gridItems";
import { readable } from "./gridSeries";
import { useStore } from "../../useStore";
import { gridSource } from "../../../core/wires";
import { FloatBar } from "../stats/BoardOverlay";
import { TagSelect } from "./TagSelect";
import { NumField } from "../../NumField";

export function GridBar({ grid }: { grid: CcgGrid }) {
  const s = useStore();
  const set = (patch: Partial<CcgGrid>) => patchGrid(grid.id, patch);
  const source = gridSource(s, grid.id);
  const onNetwork = source?.startsWith("net:");
  const options = s.stats.options;
  const views = hooks("views").flat();
  const pages = Math.max(1, Math.ceil(useGridItems(grid).length / (colsOf(grid) * grid.rows)));
  const goTo = (typed: string) => {
    const t = typed.trim().toLowerCase();
    const n = t === "end" ? pages : Number(t);
    if (t && Number.isFinite(n)) set({ page: Math.min(pages - 1, Math.max(0, Math.round(n) - 1)) });
  };
  const count = (k: "cols" | "rows") => (
    <NumField min={1} value={grid[k]} title={k === "cols" ? "columns" : "rows"} style={{ width: 38 }}
      onCommit={(v) => v !== null && set({ [k]: Math.max(1, Math.round(v)), page: 0 })} />
  );
  return (
    <FloatBar id={`grid:${grid.id}`}>
      <div className="bar-lines"><div className="row">
      <button className={grid.collapsed ? "on" : ""} title="fold to its title bar: a folded grid loads nothing" onClick={() => set({ collapsed: !grid.collapsed })}>{grid.collapsed ? "expand" : "collapse"}</button>
      <select value={grid.view ?? "ccg"} title={`what each card plots: the pair's CCGs; its value per curve, as its linked test measures it${views.map((v) => `; ${v.title}`).join("")}`}
        onChange={(e) => set({ view: e.target.value })}>
        <option value="ccg">CCG</option>
        <option value="stats">stats</option>
        {views.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
      </select>
      {/* a linked test's result already names its metric */}
      {grid.view === "stats" && options && !readable(s, grid).length && (
        <select value={grid.metric ?? "Conn Strength"} title="the metric each card plots" onChange={(e) => set({ metric: e.target.value })}>
          {options.pickers.data.items.map((m) => <option key={m} disabled={options.disabled_metrics.includes(m)}>{m}</option>)}
        </select>
      )}
      {onNetwork && (
        <>
          <span className="sep" />
          <select value={grid.pairs} onChange={(e) => set({ pairs: e.target.value as CcgGrid["pairs"], page: 0 })}>
            <option value="shown">shown pairs</option>
            <option value="selected">selected pairs</option>
          </select>
        </>
      )}
      <span className="sep" />
      {/* the grid's own layout: folds away, never removed */}
      <button className={grid.layoutOpen ? "on" : ""} title="layout: rows × cols, list, overlay or series, one scale" onClick={() => set({ layoutOpen: !grid.layoutOpen })}>⚙ {grid.layoutOpen ? "◂" : "▸"}</button>
      {grid.layoutOpen && (
        <>
          {count("rows")}{!grid.list && <>×{count("cols")}</>}
          <button className={grid.list ? "on" : ""} title="one column, an info line beside each pair" onClick={() => set({ list: !grid.list, page: 0 })}>list</button>
          <span className="sep" />
          <button className={grid.segMode === "overlay" ? "on" : ""} title="one image per pair, a curve per segment or row" onClick={() => set({ segMode: "overlay" })}>overlay</button>
          <button className={grid.segMode === "series" ? "on" : ""} title="one image per segment or row, side by side" onClick={() => set({ segMode: "series" })}>series</button>
          {grid.segMode === "series" && (["x", "y"] as const).map((a) => (
            <button key={a} className={grid.axis === a ? "on" : ""} title={`series along ${a}`} onClick={() => set({ axis: a })}>{a}</button>
          ))}
          <span className="sep" />
          <button className={grid.sameScale ? "on" : ""} title="every card on one y range: the whole grid's, across its pages" onClick={() => set({ sameScale: !grid.sameScale })}>same scale</button>
        </>
      )}
      </div><div className="row">
      <button title="previous page" disabled={grid.page === 0} onClick={() => set({ page: grid.page - 1 })}>◀</button>
      {/* keyed by page so a jump elsewhere resets what was typed */}
      <input key={grid.page} defaultValue={Math.min(grid.page, pages - 1) + 1} title='go to page: a number, 0 for the first, "end" for the last' style={{ width: 38 }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} onBlur={(e) => (goTo(e.currentTarget.value), (e.currentTarget.value = String(Math.min(grid.page, pages - 1) + 1)))} />
      <span className="muted">/ {pages}</span>
      <button title="next page" disabled={grid.page >= pages - 1} onClick={() => set({ page: grid.page + 1 })}>▶</button>
      <button title="reload: its pairs, CCGs, baselines and fits asked of the server again, as a stored fit or a changed pick lands" onClick={() => reloadGrid(grid.id)}>reload</button>
      {hooks("GridAction").map((Action, k) => <Action key={k} grid={grid} />)}
      <span className="sep" />
      <button className={grid.picking ? "on" : ""} title="click cards to pick them, drag across cards to pick a run" onClick={() => set({ picking: !grid.picking })}>select</button>
      <Picked grid={grid} />
      </div></div>
    </FloatBar>
  );
}

/** While cards are picked: how many, pick a page or all or none, tag them, move them. */
function Picked({ grid }: { grid: CcgGrid }) {
  const s = useStore();
  const keys = useGridItems(grid).map((x) => x.key);
  if (!keys.some((k) => s.cells.has(k)) && !grid.picking) return null;
  const per = colsOf(grid) * grid.rows;
  const add = (more: string[]) => store.set({ cells: new Set([...s.cells, ...more]) });
  const states = [["S", "sel", "selected"], ["U", "unsel", "unselected"], ["D", "del", "deleted"]] as const;
  return (
    <>
      <span className="muted">{s.cells.size} picked</span>
      <button title="pick every card on this page" onClick={() => add(keys.slice(grid.page * per, (grid.page + 1) * per))}>page</button>
      <button title="pick every card in the grid" onClick={() => add(keys)}>all</button>
      <button title="pick none" disabled={!s.cells.size} onClick={() => store.set({ cells: new Set() })}>none</button>
      <span className="sep" />
      <TagSelect label="tag…" title="tag every picked pair; those already tagged keep it" disabled={!s.cells.size} onTag={(g) => void tagTargets(g)} />
      <TagSelect label="untag…" title="remove the tag from every picked pair" disabled={!s.cells.size} onTag={(g) => void tagTargets(g, "remove")} />
      {states.map(([k, st, label]) => (
        <button key={k} disabled={!s.cells.size} title={`move the picked pairs to ${label} (Shift ${k})`} onClick={() => movePairs(targetPairs(), st)}>{k}</button>
      ))}
      <button disabled={!s.cells.size} title="admit the picked pairs the screen didn't pass: they join the available pairs" onClick={() => void admitPairs(targetPairs())}>admit</button>
    </>
  );
}
