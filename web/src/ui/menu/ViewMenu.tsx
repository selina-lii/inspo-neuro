// How the space shows: minesweeper focus and the cables; each network's own look is in its config panel.
import { store } from "../../core/store";
import { useStore } from "../useStore";
import { MenuSection } from "./Menu";

export function ViewMenu() {
  const s = useStore();
  return (
    <>
      <MenuSection title="focus">
        <label title="click a neuron to show it with its first-degree neighbours; click a neighbour to open its own too, and so on (click again to close one, Esc clears)">
          <input type="checkbox" checked={s.sweep.on} onChange={(e) => store.set({ sweep: { on: e.target.checked, open: new Set() } })} />minesweeper mode
        </label>
        {s.sweep.on && s.sweep.open.size > 0 && (
          <button onClick={() => store.set({ sweep: { ...s.sweep, open: new Set() } })}>close all {s.sweep.open.size}</button>
        )}
      </MenuSection>
      <MenuSection title="3D">
        <label title="the cables between objects; their ports stay, so you can still connect">
          <input type="checkbox" checked={s.cables} onChange={(e) => store.set({ cables: e.target.checked })} />cables
        </label>
      </MenuSection>
    </>
  );
}
