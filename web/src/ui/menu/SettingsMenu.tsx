// The size of what sits in the space.
import { store } from "../../core/store";
import { useStore } from "../useStore";
import { MenuSection } from "./Menu";

export function SettingsMenu() {
  const s = useStore();
  return (
    <>
      <MenuSection title="object size in 3D (stats boards and CCG cards together)">
        <input type="range" min={0.2} max={2} step={0.05} value={s.objectScale} onChange={(e) => store.set({ objectScale: Number(e.target.value) })} />
        <span className="num">{s.objectScale.toFixed(2)}×</span>
      </MenuSection>
    </>
  );
}
