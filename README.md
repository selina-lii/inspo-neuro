# inspo-neuro

![3D view: a network of neurons on four probe shanks, a grid of cross-correlograms, and a stats test drawn as bars](docs/3d.png)

<sub>Surrogate data (`docs/demo_screenshot.mjs`).</sub>

A 3D workspace for exploring neuron pairs and their cross-correlograms (CCGs). Neurons sit where they were recorded,
pairs are drawn as links, and stats tests, CCG grids and panels are objects you arrange around them.
It uses NeuroPy as its backend for data structures, analysis and saved selections.
Part of a series with inspoboard.

## Suite
1. **spikesort_helper** (`../NeuroPy/neuropy/spikesort_helper`): before sorting, recordings as Inspoboard boards, fragments joined, bad windows marked.
   Its probe geometry branch is **probemaker** (`../probemaker`, its own repo), also a web page on its own.
2. **ccg_gui** (NeuroPy, `neuropy/ui`): the Qt CCG viewer.
3. **insponeuro** (this repo): the 3D workspace for pairs and CCGs.

## Run

```sh
pip install -r requirements.txt        # into a Python 3.11 env; then pip install -e ../NeuroPy
python run_server.py                   # backend on :8765
cd web && npm install && npm run dev   # http://localhost:5174
```

`run_server.py [--neuropy DIR] [--python EXE]` (or `NEUROPY_ROOT` / `NEUROMAP_PYTHON`) defaults to NeuroPy beside this
folder and the `NeuroPy2` environment in `~/miniforge3`, else the Python running it. `NeuroPy/scripts/run_inspo_gui.py` starts both
servers and takes the same arguments plus `--neuromap DIR` and `--probemaker DIR`. `plugins.json` lists the modules
linked in from other repos, each beside this folder unless `<REPO>_ROOT` (e.g. `PROBEMAKER_ROOT`) says otherwise. Works on macOS and Linux (RHEL 8 included); written for Windows too, not yet tried there. The web side needs
Node ≥ 20.19 (Vite 8; e.g. `dnf module install nodejs:22` or nvm). On a server without a screen, run both there and
browse from your own machine through `ssh -L 5174:localhost:5174 host`; "choose…" file dialogs then say to type the
path (they use Finder on macOS, the Windows folder dialog, zenity on a Linux desktop).

## What it shows

- Neurons as dots (cards where they fit) in physical, embedding, axes or manual layouts; pairs as curved arrows.
- Several maps side by side, each for its own recording segment; the active map drives the CCG plot.
- Colour neurons by region, firing rate, rate ratio, tag or place cell; colour links by connection type, strength,
  strength change between two segments, or whether the connection is present in each.
- A CCG plot with low and high resolution, baseline, autocorrelograms of both neurons, waveform, peak fit
  (click a peak to call it), test window, p-values, normalizations and jitter.
- 3D: probes per shank (hover to fan a shank's neurons out, click to keep them out), an axis gizmo, and camera views.
- Stats tests as boards: one dot per value, bars with error bars or violins, significance brackets. Click a dot to open
  its CCG, double-click for the same pair in every group. A board can bring in its other sessions as layers behind the network.
- CCG grids fed by a network, a stats board or a pair filter. ⌘-click cards to pick pairs from any session (shift-click
  picks a run), then tag them with a group hotkey or move them with Shift S / U / D.
- Objects move, turn and snap as in a 3D modelling app: drag a title bar, press G for the gizmo, snap to an axis.
  A board and the network it is tied to move together.
- ⌘Z / ⇧⌘Z undo and redo both arrangement and edits.
- Named workspaces per project (File menu); a reload reopens the last one.

## Settings

`NEUROMAP_API_PORT` (8765) and `NEUROMAP_WEB_PORT` (5174) move the two servers; `NEUROMAP_STATE` moves this app's own
files (layouts, areas, workspaces, backups), which default to `state/` and are never committed.

## Writes

Tags, pair moves and peak calls are refused while NeuroPy's desktop GUI is open, since both would write the same
selection files. The first write of each server run backs those files up under `state/<project>/backups/`.
