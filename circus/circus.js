import { readPy } from "./prb.js";

const $ = (id) => document.getElementById(id);
const TOKEN = new URLSearchParams(location.search).get("t");
const LOCAL = TOKEN !== null;
const LABELS = 44;
const MIN_WINDOW = 0.01, MAX_WINDOW = 5;
const PALETTE = ["#1f5fbf", "#c23b22", "#2e8540", "#8e44ad", "#b8730a", "#0d8a8a", "#c2387e", "#5a5a5a"];
const ARRAYS = { int16: Int16Array, uint16: Uint16Array, int32: Int32Array, float32: Float32Array };
const MAIN = [
  ["filtering.freq_min", "filter low (Hz)"], ["filtering.freq_max", "filter high (Hz)"],
  ["detection.method_kwargs.detect_threshold", "detection threshold"], ["detection.method_kwargs.peak_sign", "peak sign"],
  ["general.radius_um", "radius (µm)"], ["general.ms_before", "ms before"], ["general.ms_after", "ms after"],
  ["apply_motion_correction", "motion correction"], ["apply_whitening", "whitening"],
  ["min_firing_rate", "min firing rate (Hz)"], ["job_kwargs.n_jobs", "parallel jobs"],
];

const saved = JSON.parse(localStorage.getItem("circus") ?? "{}");
const form = { data: "", results: "", probe: "", probeText: "", channels: 32, rate: 30000, dtype: "int16", changed: {}, invalid: [], ...saved };
const save = () => localStorage.setItem("circus", JSON.stringify(form));

let schema, file = null, contacts = [], samples = 0, views = [];
let off = new Set(), ownColour = {};
let start = 0, span = 1, spacing = null;
let shown = null, baseScale = {}, wanted = null, busy = false;

const fail = (e) => { $("error").textContent = e.message; };
const attempt = (f) => async (...a) => { $("error").textContent = ""; try { await f(...a); } catch (e) { fail(e); } };

async function api(path, body) {
  const r = await fetch(`/api/${path}`, { method: body ? "POST" : "GET", headers: { "X-Token": TOKEN }, body: body && JSON.stringify(body) });
  if (!r.ok) throw new Error((await r.json()).error);
  return r;
}
const getJson = async (path, body) => (await api(path, body)).json();

function config() {
  const params = {};
  for (const [path, v] of Object.entries(form.changed)) {
    const keys = path.split("."), last = keys.pop();
    keys.reduce((o, k) => (o[k] ??= {}), params)[last] = v;
  }
  return { data: form.data, results: form.results, probe: form.probeText, channels: form.channels, rate: form.rate, dtype: form.dtype, invalid: form.invalid, params };
}

/** A number box is free while typed in, and applies on Enter or on leaving it. */
function numberBox(el, get, set) {
  el.value = get();
  el.onchange = () => {
    const v = Number(el.value);
    if (el.value.trim() !== "" && Number.isFinite(v)) set(v);
    el.value = get();
  };
  el.onkeydown = (e) => { if (e.key === "Enter") el.blur(); };
}

const defaultOf = (path) => path.split(".").reduce((o, k) => o[k], schema.defaults);
const valueOf = (path) => (path in form.changed ? form.changed[path] : defaultOf(path));

function setParam(path, v) {
  if (JSON.stringify(v) === JSON.stringify(defaultOf(path))) delete form.changed[path];
  else form.changed[path] = v;
  save();
  for (const row of document.querySelectorAll("[data-path]")) if (row.dataset.path === path) row.show();
  reload();
}

function paramRow(path, label) {
  const row = document.createElement("div"), name = document.createElement("label"), d = defaultOf(path);
  row.className = "row";
  row.dataset.path = path;
  name.textContent = label;
  name.title = `${schema.descriptions[path.split(".")[0]] ?? ""}\ndefault: ${JSON.stringify(d)}`;
  const choices = schema.choices[path];
  const el = document.createElement(choices ? "select" : "input");
  el.id = name.htmlFor = `${label === path.split(".").pop() ? "all" : "main"}:${path}`;
  if (choices) {
    el.append(...choices.map((c) => new Option(c || "(none)", c)));
    el.onchange = () => setParam(path, el.value);
    row.show = () => { el.value = valueOf(path); };
  } else if (typeof d === "boolean") {
    el.type = "checkbox";
    el.onchange = () => setParam(path, el.checked);
    row.show = () => { el.checked = valueOf(path); };
  } else if (typeof d === "number") {
    numberBox(el, () => valueOf(path), (v) => setParam(path, v));
    row.show = () => { el.value = valueOf(path); };
  } else if (typeof d === "string") {
    el.onchange = () => setParam(path, el.value);
    row.show = () => { el.value = valueOf(path); };
  } else {
    el.title = "JSON";
    el.onchange = attempt(() => {
      try { setParam(path, JSON.parse(el.value)); } catch { throw new Error(`${path}: not valid JSON, so it was not applied.`); } finally { row.show(); }
    });
    row.show = () => { el.value = JSON.stringify(valueOf(path)); };
  }
  const show = row.show;
  row.show = () => { show(); row.classList.toggle("changed", path in form.changed); };
  row.append(name, el);
  row.show();
  return row;
}

function drawParams() {
  $("main_params").replaceChildren(...MAIN.map(([path, label]) => paramRow(path, label === "parallel jobs" && schema.cores ? `${label} (${schema.cores} cores)` : label)));
  const main = new Set(MAIN.map(([p]) => p));
  const leaves = (o, at) => Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" && Object.keys(v).length ? leaves(v, [...at, k]) : [[...at, k]]));
  const rows = [];
  let group = null;
  for (const keys of leaves(schema.defaults, [])) {
    if (main.has(keys.join("."))) continue;
    const head = keys.slice(0, -1).join(" › ");
    if (head !== group) rows.push(Object.assign(document.createElement("h2"), { textContent: (group = head) || "general switches" }));
    rows.push(paramRow(keys.join("."), keys.at(-1)));
  }
  $("all_params").replaceChildren(...rows);
}

const dirOf = (path) => path.slice(0, Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);

function choose(from, folderOnly) {
  return new Promise((done) => {
    const go = attempt(async (path) => {
      const at = await getJson(`list?path=${encodeURIComponent(path)}`);
      const join = (n) => `${at.path === "/" ? "" : at.path}/${n}`;
      const button = (text, act) => Object.assign(document.createElement("button"), { textContent: text, onclick: act });
      $("chooser_path").textContent = at.path;
      $("chooser_list").replaceChildren(button("../", () => go(at.parent)), ...at.dirs.map((n) => button(`${n}/`, () => go(join(n)))),
        ...(folderOnly ? [] : at.files.map((n) => button(n, () => finish(join(n))))));
      $("chooser_here_btn").onclick = () => finish(at.path);
    });
    const finish = (path) => { $("chooser").close(); done(path); };
    $("chooser_here_btn").hidden = !folderOnly;
    $("chooser_cancel_btn").onclick = () => $("chooser").close();
    $("chooser").showModal();
    go(from);
  });
}

const pickFile = () => new Promise((done) => {
  $("file").value = "";
  $("file").onchange = () => done($("file").files[0]);
  $("file").click();
});

function setField(name, value) {
  form[name] = $(name).value = value;
  save();
}

function setData(path) {
  setField("data", path);
  if (!form.results && dirOf(path)) setField("results", `${dirOf(path)}spykingcircus2_output`);
  unload();
}

function setProbe(name, text) {
  const next = readProbe(text);
  setField("probe", name);
  form.probeText = text;
  form.invalid = [];
  save();
  contacts = next;
  off = new Set();
  ownColour = {};
  unload();
}

function readProbe(text) {
  const groups = readPy(text).get("channel_groups");
  if (!groups) throw new Error("No channel_groups in this probe file.");
  return [...groups.values()].flatMap((g, shank) => g.get("channels").map((ch) => {
    const [x, y] = g.get("geometry").get(ch);
    return { ch, x, y, shank };
  })).sort((a, b) => a.shank - b.shank || b.y - a.y || a.x - b.x);
}

const colourOf = (c) => ownColour[c.ch] ?? { shank: PALETTE[c.shank % PALETTE.length], channel: `hsl(${(contacts.indexOf(c) * 137.5) % 360} 70% 38%)`, single: "#222" }[$("colour").value];
const visible = () => contacts.filter((c) => !off.has(c.ch));

function drawProbe() {
  const svg = $("probe_svg"), invalid = new Set(form.invalid);
  $("counts").textContent = contacts.length ? `${contacts.length} contacts: ${contacts.length - off.size} on, ${off.size} off, ${invalid.size} invalid` : "no probe loaded";
  if (!contacts.length) return svg.replaceChildren();
  const xs = contacts.map((c) => c.x), ys = contacts.map((c) => c.y);
  const rows = [...new Set(ys)].sort((a, b) => a - b);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), rows[0], rows.at(-1)];
  const gap = Math.min(...rows.slice(1).map((y, i) => y - rows[i]), y1 - y0 || 1);
  const r = 9, width = $("probe_scroll").clientWidth - 18;
  const height = Math.max($("probe_scroll").clientHeight - 4, Math.min(8000, ((y1 - y0) / gap) * 2 * r + 4 * r));
  svg.setAttribute("width", width);
  svg.setAttribute("height", height);
  const px = (x) => (x1 === x0 ? width / 2 : 1.5 * r + ((x - x0) / (x1 - x0)) * (width - 3 * r));
  const py = (y) => (y1 === y0 ? height / 2 : height - 1.5 * r - ((y - y0) / (y1 - y0)) * (height - 3 * r));
  const el = (tag, attrs, ...kids) => {
    const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    e.append(...kids);
    return e;
  };
  svg.replaceChildren(...contacts.map((c) => {
    const x = px(c.x), y = py(c.y), bad = invalid.has(c.ch), hidden = off.has(c.ch), colour = bad ? "#999" : colourOf(c);
    const g = el("g", { "data-ch": c.ch }, el("title", {}, `channel ${c.ch}, shank ${c.shank}, x ${c.x}, y ${c.y} µm`),
      el("circle", { cx: x, cy: y, r, stroke: colour, "stroke-width": 1.5, fill: hidden || bad ? "#fff" : colour }));
    if (bad) g.append(el("path", { d: `M${x - r} ${y - r}L${x + r} ${y + r}M${x - r} ${y + r}L${x + r} ${y - r}`, stroke: "#999", "stroke-width": 1.5 }));
    g.append(el("text", { x, y, fill: bad ? "#333" : hidden ? colour : "#fff" }, String(c.ch)));
    g.onclick = (e) => (e.shiftKey ? toggleInvalid(c.ch) : toggleOff(c.ch));
    g.oncontextmenu = (e) => { e.preventDefault(); toggleInvalid(c.ch); };
    return g;
  }));
}

function toggleOff(ch) {
  if (!off.delete(ch)) off.add(ch);
  redraw();
}

function toggleInvalid(ch) {
  form.invalid = form.invalid.includes(ch) ? form.invalid.filter((c) => c !== ch) : [...form.invalid, ch];
  save();
  drawProbe();
  reload();
}

function unload() {
  samples = 0;
  shown = null;
  views = [];
  $("loaded").textContent = $("skipped").textContent = "";
  $("view").replaceChildren();
  redraw();
}

async function loadInfo() {
  if (LOCAL) return getJson("load", config());
  const frame = form.channels * ARRAYS[form.dtype].BYTES_PER_ELEMENT;
  return { samples: Math.floor(file.size / frame), spare: file.size % frame, views: ["raw"] };
}

async function refresh() {
  const info = await loadInfo();
  samples = info.samples;
  views = info.views;
  const view = views.includes($("view").value) ? $("view").value : "raw";
  $("view").replaceChildren(...views.map((v) => new Option(v)));
  $("view").value = view;
  baseScale = {};
  $("skipped").textContent = views.includes("filtered") && !views.includes("common reference") ? "no common reference: the sorter skips it below 32 channels" : "";
  $("loaded").textContent = `${(samples / form.rate).toFixed(1)} s${info.spare ? "; the file size doesn't fit this channel count and data type" : ""}`;
  move(start, span);
}

async function load() {
  if (!form.probeText) throw new Error("Choose a probe file.");
  if (!LOCAL && !file) throw new Error("Choose the data file with … to look at it.");
  if (LOCAL && !form.data) throw new Error("Choose a data file.");
  await refresh();
}

const reload = () => samples && attempt(refresh)();

function move(to, width) {
  const total = samples / form.rate;
  span = Math.min(Math.max(width, MIN_WINDOW), MAX_WINDOW, total || MAX_WINDOW);
  start = Math.min(Math.max(to, 0), Math.max(total - span, 0));
  $("position").max = Math.max(total - span, 0);
  $("position").value = start;
  $("time").value = +start.toFixed(4);
  $("window").value = +(span * 1000).toFixed(2);
  redraw();
  fetchTraces();
}

/** One request at a time, always for the newest window asked for. */
async function fetchTraces() {
  if (!samples) return;
  const from = Math.floor(start * form.rate);
  wanted = { view: $("view").value, start: from, stop: Math.min(from + Math.ceil(span * form.rate) + 1, samples) };
  if (busy) return;
  busy = true;
  try {
    while (wanted) {
      const ask = wanted;
      wanted = null;
      const got = await readTraces(ask);
      if (samples) shown = { ...ask, ...got };
      redraw();
    }
  } catch (e) {
    shown = null;
    redraw();
    fail(e);
  } finally {
    busy = false;
  }
}

async function readTraces(ask) {
  if (LOCAL) {
    const r = await api("traces", { config: config(), ...ask });
    return { ids: JSON.parse(r.headers.get("X-Channels")), x: new Float32Array(await r.arrayBuffer()) };
  }
  const Type = ARRAYS[form.dtype], frame = form.channels * Type.BYTES_PER_ELEMENT;
  return { ids: Array.from({ length: form.channels }, (_, i) => i), x: new Type(await file.slice(ask.start * frame, ask.stop * frame).arrayBuffer()) };
}

function sized(canvas, width, height) {
  const ratio = window.devicePixelRatio;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const g = canvas.getContext("2d");
  g.scale(ratio, ratio);
  g.font = "11px system-ui, sans-serif";
  return g;
}

function median(values) {
  const s = Float32Array.from(values).sort();
  return s[s.length >> 1] ?? 0;
}

/** Units per channel spacing at amplitude 0: 12 typical deviations, held while the view stays the same. */
function unitsPerSpacing() {
  if (!baseScale[shown.view]) {
    const n = shown.ids.length, rows = shown.x.length / n, step = Math.max(1, Math.floor(rows / 2000)), spread = [];
    for (let c = 0; c < n; c++) {
      const v = [];
      for (let i = 0; i < rows; i += step) v.push(shown.x[i * n + c]);
      const m = median(v);
      spread.push(median(v.map((a) => Math.abs(a - m))) * 1.4826);
    }
    baseScale[shown.view] = 12 * (median(spread.filter((s) => s > 0)) || 1);
  }
  return baseScale[shown.view] / 2 ** Number($("amplitude").value);
}

function rowHeight() {
  return spacing ?? Math.max(4, ($("trace_scroll").clientHeight - 2) / Math.max(visible().length, 1));
}

function drawTraces() {
  const box = $("trace_scroll"), width = box.clientWidth, rows = visible(), row = rowHeight();
  const g = sized($("traces"), width, Math.max(box.clientHeight, rows.length * row)), plot = width - LABELS;
  $("scale").textContent = "";
  const invalid = new Set(form.invalid), every = Math.ceil(11 / row);
  g.textBaseline = "middle";
  rows.forEach((c, i) => {
    g.fillStyle = invalid.has(c.ch) ? "#999" : colourOf(c);
    if (i % every === 0) g.fillText(invalid.has(c.ch) ? `${c.ch} ×` : c.ch, 4, (i + 0.5) * row);
  });
  if (!shown) return;
  const units = unitsPerSpacing(), n = shown.ids.length, frames = shown.x.length / n;
  $("scale").textContent = `1 spacing = ${units.toPrecision(3)} ${["raw", "filtered", "common reference"].includes(shown.view) ? "file units" : "whitened units"}`;
  const column = new Map(shown.ids.map((id, i) => [id, i])), perPx = (span * form.rate) / plot;
  const at = (f) => LABELS + (shown.start + f - start * form.rate) / perPx;
  const first = Math.max(0, Math.floor(start * form.rate - shown.start)), last = Math.min(frames, Math.ceil((start + span) * form.rate - shown.start) + 1);
  g.save();
  g.beginPath();
  g.rect(LABELS, 0, plot, $("traces").clientHeight);
  g.clip();
  rows.forEach((c, i) => {
    const k = column.get(c.ch);
    if (k === undefined) return;
    const sample = [];
    for (let f = 0; f < frames; f += Math.max(1, Math.floor(frames / 500))) sample.push(shown.x[f * n + k]);
    const centre = median(sample), y = (v) => (i + 0.5) * row - ((v - centre) / units) * row;
    g.strokeStyle = invalid.has(c.ch) ? "#999" : colourOf(c);
    g.beginPath();
    if (perPx < 3) for (let f = first; f < last; f++) g.lineTo(at(f), y(shown.x[f * n + k]));
    else for (let f = first; f < last;) {
      // each pixel column spans its lowest and highest sample
      const px = Math.floor(at(f));
      let lo = Infinity, hi = -Infinity;
      for (; f < last && at(f) < px + 1; f++) {
        const v = shown.x[f * n + k];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      g.lineTo(px + 0.5, y(lo));
      g.lineTo(px + 0.5, y(hi));
    }
    g.stroke();
  });
  g.restore();
}

function drawAxis() {
  const width = $("trace_scroll").clientWidth, plot = width - LABELS, g = sized($("axis"), width, 22);
  if (!samples) return;
  const rough = span / (plot / 90), power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough), digits = Math.max(0, -Math.floor(Math.log10(step)));
  g.fillStyle = g.strokeStyle = "#444";
  g.beginPath();
  for (let i = Math.ceil(start / step); i * step <= start + span; i++) {
    const x = LABELS + ((i * step - start) / span) * plot;
    g.moveTo(x, 0);
    g.lineTo(x, 5);
    const text = (i * step).toFixed(digits);
    g.fillText(text, Math.min(x + 2, width - g.measureText(text).width - 2), 16);
  }
  g.stroke();
  $("span").textContent = `${start.toFixed(3)}–${(start + span).toFixed(3)} of ${(samples / form.rate).toFixed(1)} s`;
}

let frameAsked = false;
function redraw() {
  if (frameAsked) return;
  frameAsked = true;
  requestAnimationFrame(() => {
    frameAsked = false;
    $("spacing").value = rowHeight();
    drawProbe();
    drawTraces();
    drawAxis();
  });
}

function wireTraces() {
  const c = $("traces"), where = (e) => Math.min(Math.max((e.offsetX - LABELS) / (c.clientWidth - LABELS), 0), 1);
  c.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (!samples) return;
    const f = where(e), t = start + f * span;
    const next = Math.min(Math.max(span * Math.exp(Math.sign(e.deltaY) * 0.2), MIN_WINDOW), MAX_WINDOW);
    move(t - f * next, next);
  }, { passive: false });
  let from = null;
  c.onpointerdown = (e) => {
    if (e.offsetX < LABELS) {
      const hit = visible()[Math.floor(e.offsetY / rowHeight())];
      if (hit) pickColour(hit, e);
    } else if (samples) {
      from = { x: e.clientX, start };
      c.setPointerCapture(e.pointerId);
    }
  };
  c.onpointermove = (e) => from && move(from.start - ((e.clientX - from.x) / (c.clientWidth - LABELS)) * span, span);
  c.onpointerup = c.onpointercancel = () => { from = null; };
}

function pickColour(contact, e) {
  const pick = $("pick_colour");
  pick.style.left = `${e.clientX}px`;
  pick.style.top = `${e.clientY}px`;
  pick.value = ownColour[contact.ch] ?? "#1f5fbf";
  pick.oninput = () => { ownColour[contact.ch] = pick.value; redraw(); };
  pick.click();
}

async function poll() {
  const { state, log } = await getJson("job");
  $("state").textContent = state === "idle" ? "" : `(${state})`;
  $("run_btn").disabled = state === "running";
  $("stop_btn").disabled = state !== "running";
  const el = $("log"), atEnd = el.scrollTop + el.clientHeight > el.scrollHeight - 20;
  if (el.textContent !== log) {
    el.textContent = log;
    if (atEnd) el.scrollTop = el.scrollHeight;
  }
  if (state === "running") setTimeout(() => poll().catch(fail), 1000);
}

async function downloadScript() {
  if (!form.probeText) throw new Error("Choose a probe file.");
  if (!form.data || !form.results) throw new Error("Type the paths of the data file and the results folder, as they are on the machine that will run the script.");
  const text = await (await fetch("sort.py")).text();
  // a JSON string is also a valid Python string
  const script = text.replace("\nCONFIG = None\n", () => `\nCONFIG = json.loads(${JSON.stringify(JSON.stringify(config()))})\n`);
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([script], { type: "text/x-python" })), download: "sort.py" });
  a.click();
  URL.revokeObjectURL(a.href);
}

function wire() {
  for (const name of ["data", "results", "probe", "dtype"]) $(name).value = form[name];
  $("data").onchange = () => setData($("data").value.trim());
  $("results").onchange = () => setField("results", $("results").value.trim());
  $("dtype").onchange = () => { setField("dtype", $("dtype").value); unload(); };
  numberBox($("channels"), () => form.channels, (v) => { form.channels = Math.max(1, Math.round(v)); save(); unload(); });
  numberBox($("rate"), () => form.rate, (v) => { if (v > 0) form.rate = v; save(); unload(); });
  numberBox($("time"), () => +start.toFixed(4), (v) => move(v, span));
  numberBox($("window"), () => +(span * 1000).toFixed(2), (v) => move(start, v / 1000));
  const probeFrom = async (path) => setProbe(path, (await getJson(`text?path=${encodeURIComponent(path)}`)).text);
  $("data_btn").onclick = attempt(async () => {
    if (LOCAL) return setData(await choose(form.data, false));
    file = await pickFile();
    setData(dirOf(form.data) + file.name);
  });
  $("results_btn").onclick = attempt(async () => setField("results", `${(await choose(form.results || dirOf(form.data), true)).replace(/\/$/, "")}/spykingcircus2_output`));
  $("probe_btn").onclick = attempt(async () => {
    if (LOCAL) return probeFrom(await choose(form.probe || dirOf(form.data), false));
    const f = await pickFile();
    setProbe(f.name, await f.text());
  });
  $("probe").onchange = attempt(() => probeFrom($("probe").value.trim()));
  $("load_btn").onclick = attempt(load);
  $("defaults_btn").onclick = () => { form.changed = {}; save(); drawParams(); reload(); };
  $("all_on_btn").onclick = () => { off = new Set(); redraw(); };
  $("all_off_btn").onclick = () => { off = new Set(contacts.map((c) => c.ch)); redraw(); };
  $("clear_invalid_btn").onclick = () => { form.invalid = []; save(); redraw(); reload(); };
  $("view").onchange = () => fetchTraces();
  $("colour").onchange = () => { ownColour = {}; redraw(); };
  $("spacing").oninput = () => { spacing = Number($("spacing").value); redraw(); };
  $("fit_btn").onclick = () => { spacing = null; redraw(); };
  $("amplitude").oninput = redraw;
  $("position").oninput = () => move(Number($("position").value), span);
  $("script_btn").onclick = attempt(downloadScript);
  $("run_btn").onclick = attempt(async () => {
    if (!form.data || !form.probeText) throw new Error("Choose a data file and a probe file.");
    await getJson("run", config());
    await poll();
  });
  $("stop_btn").onclick = attempt(async () => { await getJson("stop", {}); await poll(); });
  window.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step || !samples || e.target.closest("input, select, dialog")) return;
    e.preventDefault();
    move(start + step * span, span);
  });
  new ResizeObserver(redraw).observe($("trace_scroll"));
  new ResizeObserver(redraw).observe($("probe_scroll"));
  wireTraces();
}

async function begin() {
  schema = LOCAL ? await getJson("schema") : await (await fetch("params.json")).json();
  if (form.probeText) contacts = readProbe(form.probeText);
  wire();
  drawParams();
  redraw();
  if (LOCAL) await poll();
  else for (const id of ["run_btn", "stop_btn", "log_panel", "results_btn"]) $(id).hidden = true;
  $("public").hidden = LOCAL;
  $("probe").readOnly = !LOCAL;
}

begin().catch(fail);
