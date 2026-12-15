"""The SpyKING CIRCUS 2 window on this machine: python serve.py [--port 8766] [--no-browser]"""
import argparse
import json
import os
import re
import secrets
import signal
import subprocess
import sys
import tempfile
import threading
import time
import webbrowser
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import numpy as np
import spikeinterface
import spikeinterface.core as si
import spikeinterface.sorters as ss
from spikeinterface.preprocessing import bandpass_filter, common_reference, whiten
from spikeinterface.preprocessing.motion import motion_options_preset

import sort

HERE = Path(__file__).resolve().parent
STATIC = {"/": ("index.html", "text/html"), "/circus.js": ("circus.js", "text/javascript"), "/prb.js": ("prb.js", "text/javascript"),
          "/circus.css": ("circus.css", "text/css"), "/sort.py": ("sort.py", "text/plain")}
VIEW_PARAMS = ("filtering", "whitening", "apply_preprocessing", "apply_whitening", "seed")
LOG_TAIL = 200_000


def schema():
    defaults = ss.get_default_sorter_params("spykingcircus2")
    job = si.get_global_job_kwargs()
    defaults["job_kwargs"] = {k: job[k] for k in ("n_jobs", "chunk_duration", "max_threads_per_worker")}
    return {"version": spikeinterface.__version__,
            "defaults": defaults,
            "descriptions": {k: " ".join(v.split()) for k, v in ss.get_sorter_params_description("spykingcircus2").items()},
            "choices": {"motion_correction.preset": sorted(motion_options_preset), "detection.method_kwargs.peak_sign": ["neg", "pos", "both"]}}


def view_names(config):
    """The stages that the sorter itself goes through with these settings, as in Spykingcircus2Sorter._run_from_folder."""
    p = sort.params(config)
    names = ["raw"]
    if p["apply_preprocessing"]:
        names.append("filtered")
        if sort.recording(config).get_num_channels() >= 32:
            names.append("common reference")
    return names + ["whitened"] * p["apply_whitening"]


@lru_cache(8)
def stage(key, view):
    config = json.loads(key)
    if view == "raw":
        return sort.recording({**config, "invalid": []})
    p = sort.params(config)
    if view == "filtered":
        return bandpass_filter(sort.recording(config), **p["filtering"], dtype="float32")
    names = view_names(config)
    before = names[names.index(view) - 1]
    rec = stage(key, before) if before != "raw" else sort.recording(config).astype("float32")
    if view == "common reference":
        return common_reference(rec)
    kwargs = {"regularize": False, **p["whitening"], "dtype": "float32", "seed": p["seed"]}
    if rec.get_num_channels() == 1:
        kwargs["regularize"] = False
    if kwargs["regularize"]:
        kwargs.update(regularize_kwargs={"method": "LedoitWolf"}, apply_mean=True)
    return whiten(rec, **kwargs)


class App:
    def __init__(self):
        self.view_lock = threading.Lock()
        self.job_lock = threading.Lock()
        self.process = None
        self.stopped = False
        self.log = None

    def load(self, config):
        rec = sort.recording(config)
        frame = config["channels"] * np.dtype(config["dtype"]).itemsize
        return {"samples": rec.get_num_samples(), "views": view_names(config), "spare": Path(config["data"]).stat().st_size % frame}

    def traces(self, body):
        config = body["config"]
        key = json.dumps({**config, "results": None, "params": {k: v for k, v in config["params"].items() if k in VIEW_PARAMS}}, sort_keys=True)
        with self.view_lock:
            rec = stage(key, body["view"])
            x = rec.get_traces(start_frame=body["start"], end_frame=min(body["stop"], rec.get_num_samples()))
        return x.astype("float32").tobytes(), [int(c) for c in rec.channel_ids]

    def listing(self, path):
        at = Path(path or Path.home()).expanduser().resolve()
        while not at.is_dir():
            at = at.parent
        entries = sorted((e for e in at.iterdir() if not e.name.startswith(".")), key=lambda e: e.name.lower())
        return {"path": str(at), "parent": str(at.parent), "dirs": [e.name for e in entries if e.is_dir()],
                "files": [e.name for e in entries if e.is_file()]}

    def running(self):
        return self.process is not None and self.process.poll() is None

    def run(self, config):
        with self.job_lock:
            if self.running():
                raise ValueError("A sort is already running.")
            if not config["results"]:
                raise ValueError("Choose a results folder.")
            if Path(config["results"]).exists():
                raise ValueError(f"{config['results']} already exists. Choose a new folder name.")
            work = Path(tempfile.mkdtemp(prefix="circus_"))
            (work / "config.json").write_text(json.dumps(config))
            self.log, self.stopped = work / "log.txt", False
            with self.log.open("wb") as out:
                self.process = subprocess.Popen([sys.executable, "-u", str(HERE / "sort.py"), str(work / "config.json")],
                                                stdout=out, stderr=subprocess.STDOUT, start_new_session=True)

    def stop(self):
        """Ends the sort's own process group; TERM first, so Python's tracker can free its shared memory."""
        with self.job_lock:
            if not self.running():
                return
            self.stopped = True
            group = self.process.pid
            os.killpg(group, signal.SIGTERM)
            self.process.wait(10)
            for _ in range(50):
                try:
                    os.killpg(group, 0)
                except ProcessLookupError:
                    return
                time.sleep(0.1)
            os.killpg(group, signal.SIGKILL)

    def job(self):
        if self.process is None:
            return {"state": "idle", "log": ""}
        with self.log.open("rb") as f:
            f.seek(max(0, self.log.stat().st_size - LOG_TAIL))
            text = f.read().decode(errors="replace")
        code = self.process.poll()
        state = "running" if code is None else "stopped" if self.stopped else "failed" if code else "finished"
        # a progress bar rewrites its line with \r: keep the last state
        return {"state": state, "log": re.sub(r"[^\n]*\r(?!\n)", "", text)}


def handler(app, token, port):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def reply(self, code, body, kind="application/json", **headers):
            data = body if isinstance(body, bytes) else json.dumps(body).encode()
            self.send_response(code)
            for k, v in {"Content-Type": kind, "Content-Length": len(data), "Cache-Control": "no-store", **headers}.items():
                self.send_header(k, str(v))
            self.end_headers()
            self.wfile.write(data)

        def answer(self, body):
            url = urlparse(self.path)
            if self.headers.get("Host") not in (f"127.0.0.1:{port}", f"localhost:{port}"):
                return self.reply(403, {"error": "Wrong host."})
            if body is None and url.path in STATIC:
                name, kind = STATIC[url.path]
                return self.reply(200, (HERE / name).read_bytes(), f"{kind}; charset=utf-8")
            if not secrets.compare_digest(self.headers.get("X-Token", ""), token):
                return self.reply(403, {"error": "Wrong token. Open the link that serve.py printed."})
            path = parse_qs(url.query).get("path", [""])[0]
            routes = {"/api/schema": lambda: {**schema(), "cores": os.cpu_count()}, "/api/list": lambda: app.listing(path),
                      "/api/text": lambda: {"text": Path(path).expanduser().read_text()}, "/api/job": app.job} if body is None else {
                      "/api/load": lambda: app.load(body), "/api/run": lambda: app.run(body), "/api/stop": app.stop}
            try:
                if body is not None and url.path == "/api/traces":
                    data, ids = app.traces(body)
                    return self.reply(200, data, "application/octet-stream", **{"X-Channels": json.dumps(ids)})
                if url.path not in routes:
                    return self.reply(404, {"error": "Not found."})
                return self.reply(200, routes[url.path]())
            except Exception as e:
                return self.reply(400, {"error": str(e) or type(e).__name__})

        def do_GET(self):
            self.answer(None)

        def do_POST(self):
            self.answer(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))

    return Handler


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--port", type=int, default=8766)
    ap.add_argument("--no-browser", action="store_true")
    ap.add_argument("--write-params", action="store_true", help="write params.json, the defaults shown on the public page, and exit")
    args = ap.parse_args()
    if args.write_params:
        (HERE / "params.json").write_text(json.dumps(schema(), indent=1) + "\n")
        sys.exit()
    app, token = App(), secrets.token_urlsafe(16)
    server = ThreadingHTTPServer(("127.0.0.1", args.port), handler(app, token, args.port))
    url = f"http://127.0.0.1:{args.port}/?t={token}"
    print(f"{url}\nCtrl-C closes this window's server and stops a running sort.", flush=True)
    if not args.no_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        app.stop()
