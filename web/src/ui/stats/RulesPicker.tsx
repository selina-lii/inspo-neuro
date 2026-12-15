// A row's pair rules: a pair joins the row when every rule holds. The same cascade as the Qt rule row: kind, name, side, values.
import type { Rule, StatsOptions } from "../../core/stats";
import { float, PopHead, useListClick, usePopover } from "./ListPicker";
import { NumField } from "../NumField";

const DISTANCE = "pair distance";
const LOCATION = "pair location";

// a location holds or not: "yes" its one value, "not" the other way; a rule saved with "no" reads as "not … yes"
const located = (r: Rule): Rule => (r.kind === LOCATION && r.values.join() === "no" ? { ...r, values: ["yes"], negate: !r.negate } : r);

export const describe = (r: Rule, display: (v: string) => string = String) => {
  if (r.kind === LOCATION) return `pair ${located(r).negate ? "not " : ""}on the ${r.name}`;
  if (r.kind === DISTANCE) return `pair distance ${r.negate ? "is not" : "is"} ${r.values[0]}~${r.values[1]} µm`;
  const subject = r.kind.startsWith("pair") ? "pair" : `${r.side} neuron`;
  return `${subject} ${r.name || r.kind.split(" ").slice(1).join(" ")} ${r.negate ? "is not" : "is"} ${r.values.map((v) => display(String(v))).join(" or ") || "…"}`;
};

export function RulesPicker({ rules: saved, onChange, options, locked = false, sticky = false }: { rules: Rule[]; onChange(next: Rule[]): void; options: StatsOptions; locked?: boolean; sticky?: boolean }) {
  const { open, setOpen, ref, pop } = usePopover(sticky);
  const rules = saved.map(located);
  const display = (v: string) => options.display[v] ?? v;
  const label = rules.length === 0 ? "all pairs" : rules.length === 1 ? describe(rules[0]!, display) : `${rules.length} rules`;
  const set = (i: number, patch: Partial<Rule>) => onChange(rules.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  // distance shows as a pair location name, though it stays its own kind
  const kinds = Object.keys(options.rules).filter((k) => k !== DISTANCE);
  const fresh = (kind: string): Rule => ({ kind, name: Object.keys(options.rules[kind]!)[0] ?? "", values: kind === DISTANCE ? [0, 50] : kind === LOCATION ? ["yes"] : [], side: "either" });

  return (
    <div className={`picker${locked ? " locked" : ""}`} ref={ref}>
      <button className={rules.length ? "on" : ""} disabled={locked} title={rules.map((r) => describe(r, display)).join("\nand ")} onClick={() => setOpen(!open)}>
        {locked ? "↑ " : ""}{label} ▾
      </button>
      {open && float(ref.current, (
        <div className={`picker-pop rules-pop${sticky ? " sticky" : ""}`} ref={pop}>
          {sticky && <PopHead title="pair rules" close={() => setOpen(false)} />}
          <div className="muted">A pair joins when every rule holds.</div>
          {rules.map((r, i) => {
            const kind = r.kind === DISTANCE ? LOCATION : r.kind;
            const names = [...Object.keys(options.rules[kind] ?? {}), ...(kind === LOCATION ? ["distance"] : [])];
            const values = options.rules[r.kind]?.[r.name] ?? [];
            return (
              <div className="rule" key={i}>
                <div className="row">
                  <select value={kind} onChange={(e) => onChange(rules.map((x, k) => (k === i ? fresh(e.target.value) : x)))}>
                    {kinds.map((k) => <option key={k}>{k}</option>)}
                  </select>
                  {names.length > 1 || names[0] ? (
                    <select value={r.kind === DISTANCE ? "distance" : r.name} onChange={(e) => onChange(rules.map((x, k) => (k !== i ? x : e.target.value === "distance" ? fresh(DISTANCE) : { ...fresh(kind), name: e.target.value })))}>
                      {names.map((n) => <option key={n}>{n}</option>)}
                    </select>
                  ) : null}
                  {r.kind.startsWith("neuron") && (
                    <select value={r.side} onChange={(e) => set(i, { side: e.target.value })}>
                      {options.sides.map((s) => <option key={s}>{s}</option>)}
                    </select>
                  )}
                  <button className={r.negate ? "on" : ""} title="keep the pairs the rule does not hold for" onClick={() => set(i, { negate: !r.negate })}>not</button>
                  <button className="linkish" onClick={() => onChange(rules.filter((_, k) => k !== i))}>remove</button>
                </div>
                {r.kind === DISTANCE ? (
                  <div className="row">
                    {[0, 1].map((k) => (
                      <NumField key={k} min={0} step={10} value={Number(r.values[k])} onCommit={(n) => n !== null && set(i, { values: r.values.map((v, j) => (j === k ? n : v)) })} />
                    ))}
                    µm
                  </div>
                ) : r.kind === LOCATION ? null : (
                  <RuleValues values={values} picked={r.values as string[]} display={display} onChange={(next) => set(i, { values: next })} />
                )}
              </div>
            );
          })}
          <button onClick={() => onChange([...rules, fresh(kinds[0]!)])}>+ rule</button>
        </div>
      ))}
    </div>
  );
}

function RuleValues({ values, picked, display, onChange }: { values: string[]; picked: string[]; display(v: string): string; onChange(next: string[]): void }) {
  const click = useListClick(values, picked, onChange);
  return (
    <div className="rule-values">
      {values.map((v) => (
        <label key={v} onClick={(e) => click(v, e)}>
          <input type="checkbox" checked={picked.includes(v)} readOnly />
          {display(v)}
        </label>
      ))}
    </div>
  );
}
