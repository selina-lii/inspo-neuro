"""Run SpyKING CIRCUS 2 through SpikeInterface on one binary recording: python sort.py [config.json]"""
import json
import sys
import tempfile
from pathlib import Path

import numpy as np
import probeinterface
import spikeinterface.core as si
import spikeinterface.sorters as ss
from probeinterface.utils import combine_probes

CONFIG = None


def recording(config):
    """The recording's channels that the probe wires, in probe geometry, without the invalid ones."""
    rec = si.read_binary(config["data"], config["rate"], config["dtype"], num_channels=config["channels"])
    with tempfile.TemporaryDirectory() as d:
        prb = Path(d) / "probe.prb"
        prb.write_text(config["probe"])
        groups = probeinterface.read_prb(prb).probes
    # one probe, a shank per group: the sorter takes a single probe, and combining drops the wiring
    probe = combine_probes(groups)
    probe.set_device_channel_indices(np.concatenate([g.device_channel_indices for g in groups]))
    whole = probeinterface.ProbeGroup()
    whole.add_probe(probe)
    rec = rec.select_channels_with_probegroup(whole)
    return rec.remove_channels(config["invalid"]) if config["invalid"] else rec


def params(config):
    """The sorter's defaults with the changed values filled in: run_sorter replaces whole groups."""
    def fill(default, changed):
        return {**default, **{k: fill(default[k], v) if isinstance(v, dict) and isinstance(default.get(k), dict) else v
                              for k, v in changed.items()}}
    return fill(ss.get_default_sorter_params("spykingcircus2"), config["params"])


def main(config):
    sorting = ss.run_sorter("spykingcircus2", recording(config), folder=config["results"], verbose=True, **params(config))
    print(f"{len(sorting.unit_ids)} units, {sorting.count_total_num_spikes()} spikes, saved in {config['results']}")


if __name__ == "__main__":
    main(CONFIG or json.loads(Path(sys.argv[1]).read_text()))
