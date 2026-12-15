// An option chip: a click toggles it, right-click or ⌘-click picks its colour or puts the default back.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export function ColorChip({ label, on, color, toggle, recolor }: { label: string; on: boolean; color?: string; toggle(): void; recolor(c: string | undefined): void }) {
  const [at, setAt] = useState<DOMRect | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!at) return;
    input.current!.showPicker();
    const close = (e: PointerEvent) => !(e.target as HTMLElement).closest(".color-pop") && setAt(null);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [at]);
  const pick = (e: React.MouseEvent) => (e.preventDefault(), e.stopPropagation(), setAt(e.currentTarget.getBoundingClientRect()));
  return (
    <>
      <button className={`chip plain${on ? " on" : ""}`} title="right-click or ⌘-click: its colour" style={color ? { boxShadow: `inset 0 -3px 0 ${color}` } : undefined}
        onClick={(e) => (e.metaKey ? pick(e) : toggle())} onContextMenu={pick}>{label}</button>
      {at && createPortal(
        <div className="picker-float color-pop" style={{ left: at.left, top: at.bottom + 4 }}>
          <div className="picker-pop row">
            <input ref={input} type="color" value={color ?? "#4a7fc1"} onChange={(e) => recolor(e.target.value)} />
            <button disabled={!color} onClick={() => (recolor(undefined), setAt(null))}>default colour</button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
