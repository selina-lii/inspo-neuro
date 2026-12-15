# circus

A plain window for [SpyKING CIRCUS 2](https://spikeinterface.readthedocs.io), in the manner of Kilosort's: settings,
probe, traces, run and log. It only wraps SpikeInterface's `run_sorter("spykingcircus2", …)`; the sorter, its defaults
and its output folder are unchanged.

## On your machine

```sh
python serve.py          # in an environment with SpikeInterface and the sorter (pip install "spikeinterface[spykingcircus2]")
```

Only this computer can open the page, through the link it prints. Ctrl-C closes it and stops a running sort; closing the
browser tab doesn't.

- **Data file:** a flat binary file, channels interleaved. It is only read.
- **Probe:** a `.prb`. Channels of the file that the probe doesn't list are left out.
- **Click** a contact to hide its trace. **Right-click** or shift-click to mark it invalid: left out of the sort.
- **Views** are the sorter's own steps with the current settings. Motion correction isn't shown. Traces are centred for
  display only.
- **Results** go to a new folder, never over an old one. Open the spikes with
  `spikeinterface.sorters.read_sorter_folder(folder)`.
- `matching.method_kwargs` does nothing in SpikeInterface 0.106: the sorter reads `matching_kwargs` instead.

## On the web

<https://selina-lii.github.io/inspo-neuro/circus/> is the same page without a sorter behind it. It shows raw traces of a
file you open (nothing is uploaded), and **Download script** gives a `sort.py` with your settings in it.

## Generated files

```sh
python serve.py --write-params                                                          # params.json: the defaults the web page shows
../web/node_modules/.bin/rolldown ../../probemaker/src/prb.ts --format esm --file prb.js   # prb.js: probemaker's .prb reader
```
