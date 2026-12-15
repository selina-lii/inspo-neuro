// The start screen: pick a project, which opens on a workspace at its first session, or a module's own tool.
import { openProject, resumable, resume } from "../actions";
import { store } from "../core/store";
import { PLUGINS } from "../ext";
import { useStore } from "./useStore";

export function ProjectPicker() {
  const s = useStore();
  const tools = PLUGINS.filter((p) => p.launch);
  return (
    <div className="splash">
      <div className="picker">
        <div className="menu-sec-title">open a project</div>
        {s.projects.map((p) => <button key={p} className="chip plain" onClick={() => (store.set({ picker: false }), p === resumable ? resume(p) : openProject(p))}>{s.projectLabels[p] ?? p}</button>)}
        {tools.length > 0 && <div className="menu-sec-title">tools</div>}
        {tools.map((p) => <button key={p.id} className="chip plain" onClick={() => store.set({ picker: false, tool: p.id })}>{p.launch!.label}</button>)}
        {s.project && <button onClick={() => store.set({ picker: false })}>cancel</button>}
      </div>
    </div>
  );
}
