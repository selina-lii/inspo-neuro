// A stats-row picker: a button showing the choice, a popover list to change it. As in the Qt picker, nothing picked snaps to every item
// unless `empty` names what nothing means.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { foldFamilies } from "../../core/stats";

/** Open state that closes when the pointer goes down outside `ref`. */
/** *sticky*: stays open until its × closes it. */
export function usePopover(sticky = false) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open || sticky) return;
    // a 3D panel's select opens its list outside the popover
    const inside = (n: Node) => ref.current?.contains(n) || pop.current?.contains(n) || (n as HTMLElement).closest?.(".panel-select");
    const close = (e: PointerEvent) => ref.current && !inside(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);
  return { open, setOpen, ref, pop };
}

/** A list click as a checkbox takes it: a click adds or drops its item, Alt picks it alone, Shift adds the run from the last click. */
export function useListClick(items: string[], selected: string[], onChange: (next: string[]) => void) {
  const anchor = useRef<string | null>(null);
  return (item: string, e: React.MouseEvent) => {
    const box = (e.target as HTMLElement).tagName === "INPUT";
    // the row's text must not reach the checkbox; the checkbox keeps its own toggle, or the browser undoes the redraw
    if (!box) e.preventDefault();
    const [a, b] = [items.indexOf(anchor.current ?? item), items.indexOf(item)];
    if (e.shiftKey && a >= 0) return onChange([...new Set([...selected, ...items.slice(Math.min(a, b), Math.max(a, b) + 1)])]);
    anchor.current = item;
    onChange(e.altKey ? [item] : selected.includes(item) ? selected.filter((x) => x !== item) : [...selected, item]);
  };
}

type Props = {
  plural: string;
  items: string[];
  selected: string[];
  onChange(next: string[]): void;
  single?: boolean;
  disabled?: string[];
  display?: (item: string) => string;
  locked?: boolean;   // the cell follows the row above: shown, not edited
  empty?: string;   // what an empty pick means; unset = it becomes every item
  extra?: ReactNode;
  sticky?: boolean;   // a larger panel, open until closed
  title?: string;
  families?: Record<string, string[]>;   // by family item: its members fold under its row
};

export function ListPicker({ plural, items, selected, onChange: set, single = false, disabled = [], display = (x) => x, locked = false, empty, extra, sticky = false, title, families = {} }: Props) {
  const { open, setOpen, ref, pop } = usePopover(sticky);
  const [query, setQuery] = useState("");
  const [unfolded, setUnfolded] = useState<string[]>([]);
  const fams = Object.fromEntries(Object.entries(families).filter(([f]) => items.includes(f)).map(([f, m]) => [f, m.filter((x) => items.includes(x))]));
  const member = new Map(Object.entries(fams).flatMap(([f, m]) => m.map((x) => [x, f] as const)));
  const onChange = (next: string[]) => set(next.length || single || empty ? next : items.filter((i) => !disabled.includes(i)));
  // a family is on when all its members are; counts and "all" are over the members, never the family rows
  const leaves = items.filter((i) => !fams[i] && !disabled.includes(i));
  const on = (i: string) => selected.includes(i) || Boolean(fams[i]?.length && fams[i]!.every((m) => selected.includes(m)));
  const all = !single && leaves.length > 0 && leaves.every((i) => selected.includes(i));
  const count = new Set(selected.flatMap((x) => fams[x] ?? [x])).size;
  const folded = foldFamilies(selected, families).map((x) => (selected.includes(x) ? display(x) : `${display(x)} ×${families[x]!.length}`));
  const label = selected.length === 0 ? (empty ?? "—") : all ? `all ${plural}` : folded.length <= 2 ? folded.join(", ") : `${count} ${plural}`;
  // a family's members sit under its row, shown once it is unfolded; a filter lists everything that matches
  const grouped = query ? items : items.filter((i) => !member.has(i)).flatMap((i) => [i, ...(fams[i] ?? [])]);
  const shown = grouped.filter((i) => display(i).toLowerCase().includes(query.toLowerCase()) && (query || !member.has(i) || unfolded.includes(member.get(i)!)));
  const listClick = useListClick(shown.filter((i) => !disabled.includes(i)), selected, onChange);
  // an on family's click drops its members; an off one's adds the family, which its owner deals out
  const click = (item: string, e: React.MouseEvent) =>
    fams[item] && on(item) && !e.altKey && !e.shiftKey ? (e.preventDefault(), onChange(selected.filter((x) => x !== item && !fams[item]!.includes(x)))) : listClick(item, e);

  return (
    <div className={`picker${locked ? " locked" : ""}`} ref={ref}>
      <button className={selected.length ? "on" : ""} disabled={locked} title={title ?? selected.map(display).join("\n")} onClick={() => setOpen(!open)}>
        {locked ? "↑ " : ""}{label} ▾
      </button>
      {open && float(ref.current, (
        <div className={`picker-pop${sticky ? " sticky" : ""}`} ref={pop}>
          {sticky && <PopHead title={plural} close={() => setOpen(false)} />}
          <div className="row">
            <input autoFocus placeholder={`filter ${plural}`} value={query} onChange={(e) => setQuery(e.target.value)} />
            {!single && !all && <button className="linkish" onClick={() => set(leaves)}>all</button>}
            {!single && empty && selected.length > 0 && <button className="linkish" onClick={() => set([])}>{empty === "—" ? "none" : empty}</button>}
            {extra}
          </div>
          <div className="picker-list">
            {shown.map((item) => (
              <label key={item} className={`${disabled.includes(item) ? "muted" : ""}${member.has(item) && !query ? " member" : ""}`}
                onClick={(e) => !disabled.includes(item) && (single ? (onChange([item]), setOpen(false)) : click(item, e))}>
                <input type={single ? "radio" : "checkbox"} disabled={disabled.includes(item)} checked={on(item)} readOnly />
                {display(item)}
                {fams[item] && !query && (
                  <button className="linkish fold" title={unfolded.includes(item) ? "hide its segments" : "show its segments"}
                    onClick={(e) => (e.preventDefault(), e.stopPropagation(), setUnfolded(unfolded.includes(item) ? unfolded.filter((x) => x !== item) : [...unfolded, item]))}>
                    {fams[item]!.length} {unfolded.includes(item) ? "▾" : "▸"}
                  </button>
                )}
              </label>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** A sticky panel's title and its close button. */
export const PopHead = ({ title, close }: { title: string; close(): void }) => (
  <div className="row pop-head"><b>{title}</b><button className="linkish" title="close" onClick={close}>×</button></div>
);

/** On a 3D object's bar the list leaves the bar's plane for the screen, opening upward over the object instead of behind the canvas. */
export function float(anchor: HTMLElement | null, pop: ReactNode): ReactNode {
  if (!anchor?.closest(".board-tools")) return pop;
  const box = anchor.getBoundingClientRect();
  const [w, h] = [window.innerWidth, window.innerHeight];
  const clamp = (v: number, hi: number) => Math.min(Math.max(v, 8), hi);
  // opens on the roomier side, kept on screen: the bar may sit anywhere in 3D
  const up = box.top > h - box.bottom;
  const room = Math.max(200, (up ? box.top : h - box.bottom) - 12);
  const place = up ? { bottom: clamp(h - box.top + 4, h - 208) } : { top: clamp(box.bottom + 4, h - 208) };
  return createPortal(<div className="picker-float" style={{ left: clamp(box.left, w - 408), maxHeight: Math.min(room, h - 16), ...place }}>{pop}</div>, document.body);
}
