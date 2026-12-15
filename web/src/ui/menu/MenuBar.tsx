// The menu bar: what is open on the left, every other control folded into a menu, the save state on the right.
import { labelProject, openProject, openSnapshot, resetPanels, saveEdits } from "../../actions";
import { useEffect, useState } from "react";
import { api } from "../../io/api";
import { store } from "../../core/store";
import { deleteWorkspace, duplicateWorkspace, newWorkspace, openWorkspace, refreshWorkspaces, renameWorkspace } from "../../workspaceActions";
import { useStore } from "../useStore";
import { AddMenu } from "./AddMenu";
import { Menu, MenuSection } from "./Menu";
import { SettingsMenu } from "./SettingsMenu";
import { ViewMenu } from "./ViewMenu";

export function MenuBar() {
  const s = useStore();
  return (
    <header className="menubar">
      <strong className="brand">neuromap</strong>
      <Menu label="File">
        {(close) => (
          <>
            <WorkspaceList close={close} />
            <div className="menu-items">
              <MenuSection title="new workspace">
                <button onClick={() => (newWorkspace(), close())}>default</button>
                <button onClick={() => (newWorkspace(true), close())}>empty</button>
              </MenuSection>
              <button disabled={!s.workspace} onClick={() => {
                const to = window.prompt("rename workspace", s.workspace ?? "")?.trim();
                if (to && to !== s.workspace) renameWorkspace(to);
                close();
              }}>rename workspace…</button>
              <button disabled={!s.workspace} onClick={() => (window.confirm(`delete workspace ${s.workspace}?`) && deleteWorkspace(s.workspace!), close())}>delete workspace</button>
              <button disabled={!s.workspace} onClick={() => (void duplicateWorkspace(), close())}>duplicate workspace</button>
              <button onClick={() => (store.set({ picker: true }), close())}>switch project…</button>
              <button disabled={!s.project} onClick={() => {
                const to = window.prompt("project display name (empty: the folder name)", s.projectLabels[s.project!] ?? s.project!);
                if (to !== null) void labelProject(s.project!, to);
                close();
              }}>rename project…</button>
              <button disabled={!s.unsaved} onClick={() => (saveEdits(), close())}>save edits <kbd>⌘S</kbd></button>
              <button title="read tags, pair states and peak calls from disk again, as another program (the Qt GUI) left them" disabled={!s.project}
                onClick={() => (openProject(s.project!, true), close())}>reload from disk</button>
              <Versions close={close} />
              <button onClick={() => (resetPanels(), close())}>reset panels</button>
            </div>
          </>
        )}
      </Menu>
      <Menu label="View">{() => <ViewMenu />}</Menu>
      <Menu label="Add">{(close) => <AddMenu onDone={close} />}</Menu>
      <Menu label="Settings">{() => <SettingsMenu />}</Menu>
      <Menu label="Help" wide>
        {() => (
          <div className="menu-help">
            <p><b>3D:</b> drag pans · ⌘-drag rotates about the point under the cursor · wheel or pinch zooms · click selects · shift- or ⌘-click adds · G shows the move/turn gizmo · right-click adds or moves objects · in a CCG grid, ⌘-click picks a card and shift-click a run of cards · hover a probe to fan its neurons out by height, click it to keep them out</p>
            <p><b>keys:</b> ↑↓ or j k step pairs · shift S / U / D sets selected / unselected / deleted · group hotkeys tag · ⌘S saves · Esc clears</p>
          </div>
        )}
      </Menu>
      <span className="grow" />
      <button className={s.unsaved ? "on" : ""} disabled={!s.unsaved} onClick={saveEdits} title="write tags, pair states and peak calls to disk (⌘S); nothing is written until then">
        {s.unsaved ? `save ${s.unsaved} edit${s.unsaved > 1 ? "s" : ""}` : "saved"}
      </button>
    </header>
  );
}

function WorkspaceList({ close }: { close(): void }) {
  const s = useStore();
  useEffect(() => void refreshWorkspaces(), []);
  return (
    <>
      <MenuSection title="project">
        {s.projects.map((p) => (
          <button key={p} title={p} className={`chip plain${p === s.project ? " on" : ""}`} onClick={() => (p !== s.project && void openProject(p), close())}>{s.projectLabels[p] ?? p}</button>
        ))}
      </MenuSection>
      <MenuSection title="workspaces">
        {s.workspaces.map((w) => (
          <button key={w} className={`chip plain${w === s.workspace ? " on" : ""}`} onClick={() => (openWorkspace(w), close())}>{w}</button>
        ))}
      </MenuSection>
    </>
  );
}

/** Named snapshots saved from here or the Qt GUI; opening one replaces latest in memory only. */
function Versions({ close }: { close(): void }) {
  const [snapshots, setSnapshots] = useState<{ name: string; sessions: string[] }[] | null>(null);
  useEffect(() => void api.snapshots().then((r) => setSnapshots(r.snapshots), () => setSnapshots([])), []);
  return (
    <MenuSection title="open version">
      <button title="the latest files on disk, as the Qt GUI left them" onClick={() => (void openProject(store.get().project!, true), close())}>latest</button>
      {snapshots === null ? <span className="muted">loading…</span> : snapshots.map((v) => (
          <button key={v.name} title={`${v.sessions.length} session(s): ${v.sessions.join(", ")}`} onClick={() => (void openSnapshot(v.name), close())}>{v.name}</button>
        ))}
    </MenuSection>
  );
}
