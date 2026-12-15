// A 3D panel's title bar: collapse and close; the Add menu brings a closed panel back.
import type { PointerEventHandler } from "react";
import { closePanel, patchPanel } from "../../actions";
import type { SpacePanel } from "../../core/store";
import { panelKind } from "../../panelKinds";

export const panelTitle = (kind: string) => panelKind(kind)?.title ?? kind;

export function PanelHead({ panel, onPointerDown }: { panel: SpacePanel; onPointerDown?: PointerEventHandler }) {
  return (
    <div className="space-panel-head" onPointerDown={onPointerDown}>
      <span>{panelTitle(panel.kind)}</span>
      <span>
        <button className="linkish nodrag" onClick={() => patchPanel(panel.id, { collapsed: !panel.collapsed })} title={panel.collapsed ? "expand" : "collapse"}>
          {panel.collapsed ? "▸" : "▾"}
        </button>
        <button className="linkish nodrag" onClick={() => closePanel(panel.id)} title="close">✕</button>
      </span>
    </div>
  );
}
