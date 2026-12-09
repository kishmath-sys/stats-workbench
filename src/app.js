// SPDX-License-Identifier: GPL-3.0-or-later
/* Stats Workbench app: sheet, method forms, R runner (webR), results notebook. */
(function () {
  "use strict";
  var WEBR_VERSION = "0.6.1";
  var WEBR_CDN = "https://webr.r-wasm.org/v" + WEBR_VERSION + "/";
  var KEYS = { data: "statsWorkbench.v3.data", settings: "statsWorkbench.v3.settings", forms: "statsWorkbench.v3.forms", split: "statsWorkbench.v3.split2" };
  var Mx = Methods, rname = Mx.rname, rstr = Mx.rstr;

  // ------------------------------------------------------------------ helpers
  function $(s, r) { return (r || document).querySelector(s); }
  function $all(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return String(s === null || s === undefined ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function load(k, d) { try { var s = localStorage.getItem(k); return s ? JSON.parse(s) : d; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
  function announce(msg) { var r = $("#announcer"); r.textContent = ""; setTimeout(function () { r.textContent = msg; }, 40); }
  function colLetter(i) { var s = ""; i++; while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  function isNumText(t) { return /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(t); }
  function isFormula(s) { return /^\s*=/.test(String(s)); }
  var settings = Object.assign({ digits: 8, p: "4", code: false }, load(KEYS.settings, {}));
  var formMemory = load(KEYS.forms, {});

  // ===================================================================== data
  function blank(nc, nr) { var c = []; for (var i = 0; i < nc; i++) c.push({ name: "", cells: new Array(nr).fill("") }); return { cols: c, nrows: nr }; }
  var data = load(KEYS.data, null);
  if (!data || !Array.isArray(data.cols) || !data.cols.length) data = blank(10, 40);
  normalize();
  var dataVersion = 1, saveTimer = null;
  function normalize() {
    data.nrows = Math.max(40, data.nrows || 0, Math.max.apply(null, data.cols.map(function (c) { return c.cells.length; })) + 5);
    data.cols.forEach(function (c) { c.name = c.name || ""; while (c.cells.length < data.nrows) c.cells.push(""); });
    while (data.cols.length < 8) data.cols.push({ name: "", cells: new Array(data.nrows).fill("") });
  }
  function nameOf(i) { return String(data.cols[i].name || "").trim() || colLetter(i); }
  function lastFilled(col) { for (var i = col.cells.length - 1; i >= 0; i--) { var s = String(col.cells[i]).trim(); if (s !== "" && !isFormula(s)) return i; } return -1; }
  function usedIdx() { var out = []; data.cols.forEach(function (c, i) { if (lastFilled(c) >= 0) out.push(i); }); return out; }
  function usedNames() { return usedIdx().map(nameOf); }
  function idxOf(name) { for (var i = 0; i < data.cols.length; i++) if (nameOf(i) === name) return i; return -1; }
  function uniqueName(base, except) { var n = base, k = 2; while (data.cols.some(function (c, i) { return i !== except && nameOf(i) === n; })) n = base + " " + (k++); return n; }
  function touched(skipForms) {
    dataVersion++; clearTimeout(saveTimer); saveTimer = setTimeout(function () { save(KEYS.data, data); }, 400);
    scheduleRefresh(); updateFoot(); if (!skipForms) refreshFormColumns();
  }
  // undo and redo keep whole-sheet snapshots
  var past = [], future = [], lastSnap = null;
  function snapshot() { return JSON.stringify(data); }
  function checkpoint() { var s = snapshot(); if (s === lastSnap) return; past.push(s); if (past.length > 60) past.shift(); future = []; lastSnap = s; undoButtons(); }
  function restore(s) { data = JSON.parse(s); normalize(); lastSnap = s; renderGrid(); touched(); }
  function undo() { if (!past.length) return; var cur = snapshot(); var prev = past.pop(); if (prev === cur && past.length) prev = past.pop(); future.push(cur); restore(prev); undoButtons(); announce("Undone."); }
  function redo() { if (!future.length) return; past.push(snapshot()); restore(future.pop()); undoButtons(); announce("Redone."); }
  function undoButtons() { $("#btn-undo").disabled = !past.length; $("#btn-redo").disabled = !future.length; }

  // R code that recreates every used column as a variable and as a column of the data frame `data`
  function bindingCode() {
    var idx = usedIdx(), lines = ["rm(list = intersect(ls(), .bound_names))"], names = [], rows = 0;
    idx.forEach(function (i) { rows = Math.max(rows, lastFilled(data.cols[i]) + 1); });
    idx.forEach(function (i) {
      var c = data.cols[i], vals = [], numeric = true;
      for (var r = 0; r < rows; r++) { var t = String(c.cells[r] === undefined ? "" : c.cells[r]).trim(); if (isFormula(t)) t = ""; vals.push(t); if (t !== "" && !isNumText(t)) numeric = false; }
      lines.push(rname(nameOf(i)) + " <- c(" + vals.map(function (t) { return t === "" ? "NA" : (numeric ? String(Number(t)) : rstr(t)); }).join(", ") + ")");
      names.push(nameOf(i));
    });
    // a variable keeps only its filled values; the data frame keeps rows lined up
    lines.push("data <- data.frame(" + names.map(function (n) { return rstr(n) + " = " + rname(n); }).join(", ") + (names.length ? ", " : "") + "check.names = FALSE, stringsAsFactors = FALSE)");
    names.forEach(function (n) { lines.push(rname(n) + " <- " + rname(n) + "[!is.na(" + rname(n) + ")]"); });
    lines.push(".bound_names <- c(" + names.map(rstr).join(", ") + ")");
    return lines.join("\n");
  }

  // ======================================================================== R
  var R = { webR: null, shelter: null, ready: false, failed: false, queue: Promise.resolve(), synced: 0, version: "" };
  function setStatus(kind, text) { var el = $("#r-status"); el.dataset.kind = kind; el.textContent = text; }
  async function startR() {
    setStatus("busy", "Starting R (the first time can take a minute)");
    var bases = [];
    if (/^https?:$/.test(location.protocol)) bases.push({ base: new URL("./webr/", location.href).href, file: "webr.js" });
    bases.push({ base: WEBR_CDN, file: "webr.mjs" });
    var mod = null, chosen = null;
    for (var i = 0; i < bases.length && !mod; i++) { try { mod = await import(bases[i].base + bases[i].file); chosen = bases[i].base; } catch (e) { mod = null; } }
    if (!mod) return failR("R could not be loaded. Opened from a file, this page needs an internet connection to download R the first time.");
    try {
      R.webR = new mod.WebR({ baseUrl: chosen });
      await Promise.race([R.webR.init(), new Promise(function (_, rej) { setTimeout(function () { rej(new Error("it took longer than 2 minutes")); }, 120000); })]);
      R.shelter = await new R.webR.Shelter();
      await R.webR.evalRVoid("options(width = 90)\n.bound_names <- character(0)\n" + $("#r-helpers").textContent);
      R.version = await R.webR.evalRString("paste(R.version$major, R.version$minor, sep = '.')");
      R.ready = true;
      setStatus("ready", "R " + R.version + " ready");
      $all("[data-needs-r]").forEach(function (b) { b.disabled = false; });
      announce("R is ready.");
      scheduleRefresh();
    } catch (e) { failR("R could not start: " + e.message); }
  }
  function failR(msg) { R.failed = true; setStatus("error", "R not available"); var b = $("#r-banner"); b.hidden = false; b.textContent = msg; }
  function enqueue(fn) { var p = R.queue.then(fn, fn); R.queue = p.catch(function () { }); return p; }
  async function syncData() { if (R.synced === dataVersion) return; var v = dataVersion; await R.webR.evalRVoid(bindingCode()); R.synced = v; }
  // run code; returns streams, graphics and the JSON result when asked for
  function runR(code, opt) {
    if (!R.ready) return Promise.reject(new Error(R.failed ? "R is not available." : "R is still starting. Try again in a moment."));
    return enqueue(async function () {
      await syncData();
      var out = { lines: [], images: [], json: null };
      var res = await R.shelter.captureR(code, {
        withAutoprint: !!opt.autoprint, captureStreams: true, captureConditions: false,
        captureGraphics: opt.plot ? { width: opt.w || 640, height: opt.h || 390, pointsize: 14, bg: "white" } : false
      });
      res.output.forEach(function (o) { out.lines.push({ type: o.type, text: String(o.data) }); });
      out.images = res.images || [];
      if (opt.json) { try { out.json = JSON.parse(await R.webR.evalRString(opt.json)); } catch (e) { out.json = { error: "The result could not be read: " + e.message }; } }
      try { await R.shelter.purge(); } catch (e2) { }
      R.synced = 0;
      return out;
    });
  }
  async function evalStrings(code) { var obj = await R.shelter.evalR(code); try { return await obj.toArray(); } finally { try { await R.shelter.purge(); } catch (e) { } } }

  // formula cells, recomputed after data changes
  var formulaResults = {}, refreshTimer = null;
  function scheduleRefresh() { clearTimeout(refreshTimer); refreshTimer = setTimeout(refreshFormulas, 300); }
  function refreshFormulas() {
    if (!R.ready) return;
    var cells = [];
    data.cols.forEach(function (c, ci) { c.cells.forEach(function (s, ri) { if (isFormula(s)) cells.push({ ci: ci, ri: ri, expr: String(s).replace(/^\s*=/, "") }); }); });
    if (!cells.length) { formulaResults = {}; return; }
    enqueue(async function () {
      await syncData();
      var code = "vapply(c(" + cells.map(function (c) { return rstr(c.expr); }).join(", ") + "), function(e) tryCatch({ v <- eval(parse(text = e), envir = globalenv()); paste(format(v, digits = " + settings.digits + "), collapse = \" \") }, error = function(err) paste(\"#ERROR:\", conditionMessage(err))), character(1), USE.NAMES = FALSE)";
      try { var res = await evalStrings(code); formulaResults = {}; cells.forEach(function (c, i) { formulaResults[c.ci + ":" + c.ri] = res[i]; }); } catch (e) { }
      paintFormulas(); markCurrent();
    });
  }
  function paintFormulas() {
    Object.keys(formulaResults).forEach(function (k) {
      var p = k.split(":"), el = cellEl(+p[1], +p[0]);
      if (el && document.activeElement !== el) { el.value = formulaResults[k]; el.classList.toggle("err", /^#ERROR/.test(formulaResults[k])); el.classList.add("formula"); }
    });
  }

  // ===================================================================== grid
  var current = { r: 0, c: 0 };
  function renderGrid() {
    var h1 = '<tr><th scope="col" class="corner"><span class="visually-hidden">Row</span></th>' + data.cols.map(function (c, i) { return '<th scope="col" data-c="' + i + '">' + colLetter(i) + "</th>"; }).join("") + "</tr>";
    var h2 = '<tr><th scope="row" class="rowhead namehead">Name</th>' + data.cols.map(function (c, i) {
      return '<th><input class="colname" data-c="' + i + '" value="' + esc(c.name) + '" placeholder="' + colLetter(i) + '" aria-label="Name of column ' + colLetter(i) + '" spellcheck="false" autocomplete="off"></th>';
    }).join("") + "</tr>";
    var body = ""; for (var r = 0; r < data.nrows; r++) body += rowHtml(r);
    $("#grid").innerHTML = "<thead>" + h1 + h2 + "</thead><tbody>" + body + "</tbody>";
    paintFormulas(); markCurrent(); updateFoot();
  }
  function rowHtml(r) {
    var s = '<tr><th scope="row" class="rowhead">' + (r + 1) + "</th>";
    data.cols.forEach(function (c, i) {
      var raw = c.cells[r], shown = isFormula(raw) ? (formulaResults[i + ":" + r] || "…") : raw;
      s += '<td><input class="cell' + (isFormula(raw) ? " formula" : "") + '" data-r="' + r + '" data-c="' + i + '" value="' + esc(shown) + '" aria-label="' + esc(nameOf(i)) + ", row " + (r + 1) + '" autocomplete="off" spellcheck="false"></td>';
    });
    return s + "</tr>";
  }
  function cellEl(r, c) { return $('.cell[data-r="' + r + '"][data-c="' + c + '"]'); }
  function addRows(k) { var tb = $("#grid tbody"), h = ""; for (var i = 0; i < k; i++) { data.cols.forEach(function (c) { c.cells.push(""); }); h += rowHtml(data.nrows); data.nrows++; } tb.insertAdjacentHTML("beforeend", h); }
  function focusCell(r, c) { if (r < 0) r = 0; if (c < 0) c = 0; if (c >= data.cols.length) c = data.cols.length - 1; while (r >= data.nrows) addRows(10); var el = cellEl(r, c); if (el) { el.focus(); el.select(); } }
  function markCurrent() {
    $all("#grid thead tr:first-child th[data-c]").forEach(function (th) { th.classList.toggle("on", +th.dataset.c === current.c); });
    $("#cell-ref").textContent = colLetter(current.c) + (current.r + 1);
    var raw = data.cols[current.c] ? data.cols[current.c].cells[current.r] : "";
    var fb = $("#formula-input"); if (document.activeElement !== fb) fb.value = raw || "";
    var res = formulaResults[current.c + ":" + current.r];
    $("#formula-result").textContent = isFormula(raw) && res !== undefined ? "= " + res : "";
  }
  function updateFoot() {
    var c = data.cols[current.c]; if (!c) return;
    var n = c.cells.filter(function (s) { s = String(s).trim(); return s !== "" && !isFormula(s); }).length;
    var text = c.cells.some(function (s) { s = String(s).trim(); return s !== "" && !isFormula(s) && !isNumText(s); });
    $("#sheet-foot").textContent = "Column " + colLetter(current.c) + (c.name ? " (" + c.name + ")" : "") + ": " + (n ? n + (n === 1 ? " value" : " values") + (text ? ", text" : ", numbers") : "empty");
  }
  var editStarted = false;
  function setCell(r, c, value) { if (!editStarted) { checkpoint(); editStarted = true; } data.cols[c].cells[r] = value; if (r >= data.nrows - 2) addRows(10); touched(true); clearTimeout(formsTimer); formsTimer = setTimeout(refreshFormColumns, 700); }
  var formsTimer = null;
  function splitPasted(text) {
    var lines = text.replace(/\r/g, "").split("\n");
    while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
    if (!lines.length) return [];
    if (lines.length === 1) {
      if (lines[0].indexOf("\t") >= 0) return [lines[0].split("\t")];
      return lines[0].split(/[,;]\s*|\s+/).filter(function (s) { return s !== ""; }).map(function (p) { return [p]; });
    }
    var tabs = lines.some(function (l) { return l.indexOf("\t") >= 0; });
    var commas = !tabs && lines.every(function (l) { return l.indexOf(",") >= 0; });
    return lines.map(function (l) { return tabs ? l.split("\t") : commas ? csvLine(l) : [l]; });
  }
  function csvLine(line) {
    var out = [], cur = "", q = false;
    for (var i = 0; i < line.length; i++) { var ch = line[i]; if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; } else if (ch === '"') q = true; else if (ch === "," || ch === "\t") { out.push(cur); cur = ""; } else cur += ch; }
    out.push(cur); return out.map(function (s) { return s.trim(); });
  }
  function parseCsv(text) { return text.replace(/^﻿/, "").split(/\r?\n/).filter(function (l) { return l.trim() !== ""; }).map(csvLine); }
  function fillBlock(r0, c0, rows) {
    checkpoint();
    var need = c0 + Math.max.apply(null, rows.map(function (r) { return r.length; }));
    while (data.cols.length < need) data.cols.push({ name: "", cells: new Array(data.nrows).fill("") });
    while (data.nrows < r0 + rows.length + 5) { data.nrows++; data.cols.forEach(function (c) { c.cells.push(""); }); }
    rows.forEach(function (row, i) { row.forEach(function (v, j) { data.cols[c0 + j].cells[r0 + i] = String(v).trim(); }); });
    renderGrid(); touched();
  }
  function looksLikeHeader(rows) { return rows.length > 1 && rows[0].some(function (v) { return String(v).trim() !== "" && !isNumText(String(v).trim()); }) && rows.slice(1).some(function (r) { return r.some(function (v) { return isNumText(String(v).trim()); }); }); }
  function loadTable(rows, header, mode) {
    if (!rows.length) throw new Error("No data found.");
    checkpoint();
    var width = Math.max.apply(null, rows.map(function (r) { return r.length; }));
    var names = header ? rows[0] : null, body = header ? rows.slice(1) : rows;
    if (mode === "replace") data = blank(0, Math.max(40, body.length + 5));
    else while (data.cols.length && lastFilled(data.cols[data.cols.length - 1]) < 0 && !data.cols[data.cols.length - 1].name) data.cols.pop();
    while (data.nrows < body.length + 5) data.nrows++;
    data.cols.forEach(function (c) { while (c.cells.length < data.nrows) c.cells.push(""); });
    for (var j = 0; j < width; j++) {
      data.cols.push({ name: "", cells: new Array(data.nrows).fill("") });
      var ci = data.cols.length - 1, col = data.cols[ci];
      if (names && String(names[j] || "").trim()) col.name = uniqueName(String(names[j]).trim(), ci);
      body.forEach(function (r, i) { col.cells[i] = r[j] === undefined ? "" : String(r[j]).trim(); });
    }
    normalize(); renderGrid(); touched();
  }
  function addColumn(name, values, replaceSameName) {
    var ci = replaceSameName ? idxOf(name) : -1;
    if (ci < 0) {
      ci = data.cols.findIndex(function (c) { return lastFilled(c) < 0 && !c.name && !c.cells.some(isFormula); });
      if (ci < 0) { data.cols.push({ name: "", cells: new Array(data.nrows).fill("") }); ci = data.cols.length - 1; }
      data.cols[ci].name = uniqueName(String(name).slice(0, 40) || "Result", ci);
    }
    while (data.nrows < values.length + 3) { data.nrows++; data.cols.forEach(function (c) { c.cells.push(""); }); }
    data.cols[ci].cells = data.cols[ci].cells.map(function (_, i) { var x = values[i]; return i < values.length && x !== null && x !== undefined && x !== "NA" ? fmtCell(x) : ""; });
    return nameOf(ci);
  }
  function fmtCell(x) { if (typeof x === "number") return Number.isInteger(x) ? String(x) : String(Number(x.toPrecision(12))); return String(x); }
  function toCsv() {
    var idx = usedIdx(); if (!idx.length) throw new Error("There is no data to save.");
    var n = Math.max.apply(null, idx.map(function (i) { return lastFilled(data.cols[i]); })) + 1;
    var q = function (s) { s = String(s); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    var lines = [idx.map(function (i) { return q(nameOf(i)); }).join(",")];
    for (var r = 0; r < n; r++) lines.push(idx.map(function (i) { var s = data.cols[i].cells[r] || ""; return q(isFormula(s) ? "" : s); }).join(","));
    return lines.join("\r\n") + "\r\n";
  }
  function download(name, blob) { var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500); }

  function wireGrid() {
    var g = $("#grid");
    g.addEventListener("focusin", function (e) {
      var t = e.target; editStarted = false;
      if (t.classList.contains("cell")) {
        current = { r: +t.dataset.r, c: +t.dataset.c };
        var raw = data.cols[current.c].cells[current.r];
        if (isFormula(raw)) t.value = raw;
        markCurrent(); updateFoot();
      } else if (t.classList.contains("colname")) { current = { r: current.r, c: +t.dataset.c }; markCurrent(); updateFoot(); }
    });
    g.addEventListener("focusout", function (e) {
      var t = e.target;
      if (t.classList.contains("cell") && isFormula(t.value)) { t.value = formulaResults[t.dataset.c + ":" + t.dataset.r] || "…"; t.classList.add("formula"); }
    });
    g.addEventListener("input", function (e) {
      var t = e.target;
      if (t.classList.contains("cell")) { setCell(+t.dataset.r, +t.dataset.c, t.value); t.classList.toggle("formula", isFormula(t.value)); $("#formula-input").value = t.value; }
    });
    g.addEventListener("change", function (e) {
      var t = e.target;
      if (t.classList.contains("colname")) {
        checkpoint();
        var c = +t.dataset.c, nm = t.value.trim();
        if (nm && data.cols.some(function (col, i) { return i !== c && nameOf(i) === nm; })) nm = uniqueName(nm, c);
        data.cols[c].name = nm; t.value = nm;
        $all('.cell[data-c="' + c + '"]').forEach(function (el) { el.setAttribute("aria-label", nameOf(c) + ", row " + (+el.dataset.r + 1)); });
        touched();
      }
    });
    g.addEventListener("keydown", function (e) {
      var t = e.target;
      if (t.classList.contains("colname") && (e.key === "Enter" || e.key === "ArrowDown")) { e.preventDefault(); t.blur(); focusCell(0, +t.dataset.c); return; }
      if (!t.classList.contains("cell")) return;
      var r = +t.dataset.r, c = +t.dataset.c;
      if (e.key === "Enter") { e.preventDefault(); focusCell(e.shiftKey ? r - 1 : r + 1, c); }
      else if (e.key === "ArrowDown") { e.preventDefault(); focusCell(r + 1, c); }
      else if (e.key === "ArrowUp") { e.preventDefault(); if (r === 0) $('.colname[data-c="' + c + '"]').focus(); else focusCell(r - 1, c); }
      else if (e.key === "ArrowRight" && t.selectionStart === t.value.length) { e.preventDefault(); focusCell(r, c + 1); }
      else if (e.key === "ArrowLeft" && t.selectionStart === 0 && t.selectionEnd === 0) { e.preventDefault(); focusCell(r, c - 1); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
    });
    g.addEventListener("paste", function (e) {
      var t = e.target; if (!t.classList.contains("cell")) return;
      var text = (e.clipboardData || window.clipboardData).getData("text");
      if (!/[\t\n,;]|\S\s+\S/.test(text.trim())) return;
      e.preventDefault();
      var rows = splitPasted(text);
      if (rows.length) { fillBlock(+t.dataset.r, +t.dataset.c, rows); announce("Pasted " + rows.length + " rows."); focusCell(+t.dataset.r, +t.dataset.c); }
    });
    var fb = $("#formula-input");
    fb.addEventListener("focus", function () { editStarted = false; });
    fb.addEventListener("input", function () { var el = cellEl(current.r, current.c); setCell(current.r, current.c, fb.value); if (el) { el.value = fb.value; el.classList.toggle("formula", isFormula(fb.value)); } });
    fb.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); focusCell(current.r + 1, current.c); } });
  }

  // ============================================================ sample data (invented)
  var SAMPLES = {
    backpacks: { label: "Backpack weights (pounds)", cols: { "Backpack (lbs)": [12.4, 18.9, 9.7, 22.1, 15.3, 18.9, 11.6, 25.8, 14.2, 9.7, 16.5] } },
    commute: { label: "Commute times and travel mode", cols: { Minutes: [12, 25, 18, 40, 22, 15, 35, 28, 19, 45, 21, 16, 30, 24, 52, 14], Mode: ["Car", "Bus", "Car", "Bus", "Car", "Bike", "Bus", "Car", "Car", "Bus", "Bike", "Car", "Bus", "Car", "Bus", "Bike"] } },
    quiz: { label: "Quiz scores in three sections", cols: { "Section 1": [72, 85, 90, 68, 77, 81, 94, 70], "Section 2": [88, 79, 92, 85, 90, 76, 83, 95], "Section 3": [65, 74, 70, 82, 69, 77, 73, 80] } },
    study: { label: "Study hours and exam scores", cols: { Hours: [2, 5, 1, 8, 4, 6, 3, 7, 9, 5, 2, 6], Score: [61, 74, 55, 89, 70, 80, 66, 84, 93, 76, 60, 79] } },
    pairs: { label: "Resting pulse before and after a program", cols: { Before: [78, 82, 71, 90, 66, 85, 74, 88], After: [72, 80, 70, 84, 65, 79, 75, 81] } },
    survey: { label: "Survey: phone brand and year", cols: { Brand: ["A", "B", "A", "C", "B", "A", "A", "C", "B", "A", "C", "A", "B", "B", "A", "C", "A", "B", "A", "A"], Year: ["First", "Second", "First", "First", "Second", "Second", "First", "Second", "First", "First", "Second", "Second", "First", "Second", "First", "First", "Second", "First", "Second", "First"] } }
  };
  function loadSample(key) {
    var s = SAMPLES[key]; if (!s) return;
    var names = Object.keys(s.cols), n = Math.max.apply(null, names.map(function (k) { return s.cols[k].length; }));
    var rows = [names]; for (var i = 0; i < n; i++) rows.push(names.map(function (k) { return s.cols[k][i] === undefined ? "" : String(s.cols[k][i]); }));
    loadTable(rows, true, "replace"); announce("Loaded " + s.label + ".");
  }

  // ============================================================ method library
  function renderLibrary(q) {
    q = String(q || "").trim().toLowerCase();
    var html = "", any = false;
    Mx.groups.forEach(function (g) {
      var items = Mx.list.filter(function (m) { return m.group === g[0] && (!q || (m.name + " " + g[1] + " " + (m.find || "")).toLowerCase().indexOf(q) >= 0); });
      if (!items.length) return; any = true;
      html += '<div class="lib-group"><h3 id="lg-' + g[0] + '">' + esc(g[1]) + '</h3><ul aria-labelledby="lg-' + g[0] + '">' + items.map(function (m) { return '<li><button type="button" data-m="' + m.id + '">' + esc(m.name) + "</button></li>"; }).join("") + "</ul></div>";
    });
    $("#lib-list").innerHTML = any ? html : '<p class="lib-empty">No method matches. Try a shorter word.</p>';
  }

  // ============================================================ method forms
  var cur = null, whenList = [], valFields = [], colFields = [];
  function fieldDefaults(fields, v) {
    fields.forEach(function (f) {
      if (f.t === "when" || f.t === "box") return fieldDefaults(f.fields, v);
      if (f.t === "chks") { f.opts.forEach(function (o) { if (v[o[0]] === undefined) v[o[0]] = !!o[2]; }); return; }
      if (f.t === "hyp") { if (v.h0 === undefined || f.fixed) v.h0 = f.def; if (v.alt === undefined) v.alt = ""; return; }
      if (f.t === "prob") { ["op", "a", "b", "qp"].forEach(function (k) { if (v[k] === undefined) v[k] = ""; }); if (v.qside === undefined) v.qside = ""; return; }
      if (f.id && v[f.id] === undefined) v[f.id] = f.t === "chk" ? !!f.def : f.t === "cols" ? [] : (f.def === undefined ? "" : f.def);
    });
    return v;
  }
  function colOptions(selected, optional) {
    var names = usedNames(), html = '<option value="">' + (optional ? "None" : "Choose a column") + "</option>";
    names.forEach(function (n) { html += '<option' + (n === selected ? " selected" : "") + ' value="' + esc(n) + '">' + esc(n) + "</option>"; });
    if (selected && names.indexOf(selected) < 0) html += '<option selected value="' + esc(selected) + '">' + esc(selected) + " (not in the sheet)</option>";
    return html;
  }
  function distinctValues(name) {
    var i = idxOf(name); if (i < 0) return [];
    var seen = {}, out = [];
    data.cols[i].cells.forEach(function (s) { s = String(s).trim(); if (s !== "" && !isFormula(s) && !seen[s]) { seen[s] = 1; out.push(s); } });
    return out.sort(function (a, b) { return isNumText(a) && isNumText(b) ? a - b : a.localeCompare(b); }).slice(0, 200);
  }
  function hintHtml(f, id) { return f.hint ? '<p class="hint" id="' + id + '-hint">' + esc(f.hint) + "</p>" : ""; }
  function fieldHtml(f, v) {
    var id = "f-" + f.id, dby = f.hint ? ' aria-describedby="' + id + '-hint"' : "";
    switch (f.t) {
      case "col": colFields.push(f); return '<div class="fld"><label for="' + id + '">' + esc(f.label) + '</label><select id="' + id + '" data-fid="' + f.id + '" data-kind="col"' + (f.optional ? ' data-optional="1"' : "") + dby + ">" + colOptions(v[f.id], f.optional) + "</select>" + hintHtml(f, id) + "</div>";
      case "cols": colFields.push(f); return '<fieldset class="fld"><legend>' + esc(f.label) + '</legend><div class="colset" id="' + id + '" data-fid="' + f.id + '" data-kind="cols">' + colsetHtml(f, v[f.id] || []) + "</div></fieldset>";
      case "num": case "text":
        if (f.area) return '<div class="fld"><label for="' + id + '">' + esc(f.label) + '</label><textarea id="' + id + '" data-fid="' + f.id + '" data-kind="text" spellcheck="false"' + (f.code ? ' class="code"' : "") + dby + ">" + esc(v[f.id]) + "</textarea>" + hintHtml(f, id) + "</div>";
        return '<div class="fld"><label for="' + id + '">' + esc(f.label) + '</label><input type="text" id="' + id + '" data-fid="' + f.id + '" data-kind="text" value="' + esc(v[f.id]) + '" autocomplete="off" spellcheck="false"' + (f.t === "num" ? ' inputmode="decimal"' : "") + dby + ">" + hintHtml(f, id) + "</div>";
      case "sel": return '<div class="fld"><label for="' + id + '">' + esc(f.label) + '</label><select id="' + id + '" data-fid="' + f.id + '" data-kind="sel"' + dby + ">" + f.opts.map(function (o) { return '<option value="' + o[0] + '"' + (String(v[f.id]) === o[0] ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("") + "</select>" + hintHtml(f, id) + "</div>";
      case "seg": return '<fieldset class="fld"><legend>' + esc(f.label) + '</legend><div class="seg" data-fid="' + f.id + '" data-kind="seg">' + f.opts.map(function (o) { return '<label><input type="radio" name="' + id + '" value="' + o[0] + '"' + (v[f.id] === o[0] ? " checked" : "") + ">" + esc(o[1]) + "</label>"; }).join("") + "</div></fieldset>";
      case "chk": return '<div class="fld"><label class="choice"><input type="checkbox" id="' + id + '" data-fid="' + f.id + '" data-kind="chk"' + (v[f.id] ? " checked" : "") + "> " + esc(f.label) + "</label></div>";
      case "chks": return '<fieldset class="fld"><legend>' + esc(f.label) + '</legend><div class="statset">' + f.opts.map(function (o) { return '<label class="choice"><input type="checkbox" id="f-' + o[0] + '" data-fid="' + o[0] + '" data-kind="chk"' + (v[o[0]] ? " checked" : "") + "> " + esc(o[1]) + "</label>"; }).join("") + "</div></fieldset>";
      case "val": valFields.push(f); return '<div class="fld"><label for="' + id + '">' + esc(f.label) + '</label><select id="' + id + '" data-fid="' + f.id + '" data-kind="sel" data-of="' + f.of + '">' + valOptions(v[f.of], v[f.id]) + "</select></div>";
      case "note": return '<p class="fld-note">' + f.html + "</p>";
      case "box": return '<fieldset class="box"><legend>' + esc(f.label) + "</legend>" + f.fields.map(function (g) { return fieldHtml(prefixed(g, f), v); }).join("") + "</fieldset>";
      case "when": whenList.push(f); return '<div data-w="' + (whenList.length - 1) + '">' + f.fields.map(function (g) { return fieldHtml(g, v); }).join("") + "</div>";
      case "hyp":
        var opts = [["", "Choose"], ["ne", "≠"], ["lt", "<"], ["gt", ">"]], fixed = !!f.fixed;
        return '<fieldset class="hyp"><legend>' + esc(f.legend || "Hypotheses") + '</legend>' +
          '<div class="line"><span class="h" aria-hidden="true">H<sub>0</sub>:</span><span class="sym" aria-hidden="true">' + esc(f.param) + ' =</span><label class="visually-hidden" for="f-h0">H0, ' + esc(f.param) + ' equals</label>' +
          '<input type="text" id="f-h0" data-fid="h0" data-kind="text" value="' + esc(fixed ? f.def : v.h0) + '" inputmode="decimal" autocomplete="off"' + (fixed ? ' readonly class="locked"' : "") + "></div>" +
          '<div class="line"><span class="h" aria-hidden="true">H<sub>A</sub>:</span><span class="sym" aria-hidden="true">' + esc(f.param) + '</span><label class="visually-hidden" for="f-alt">HA, symbol between ' + esc(f.param) + ' and the H0 value</label><select id="f-alt" data-fid="alt" data-kind="sel">' +
          opts.map(function (o) { return '<option value="' + o[0] + '"' + (v.alt === o[0] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") +
          '</select><output class="echo" id="f-h0-echo" for="f-h0" aria-label="H0 value">' + esc(fixed ? f.def : v.h0) + "</output></div></fieldset>";
      case "prob":
        var ops = [["", "Choose"]].concat(f.cont ? [] : [["eq", "X = x"]]).concat([["le", "X ≤ x"], ["lt", "X < x"], ["ge", "X ≥ x"], ["gt", "X > x"], ["between", "a ≤ X ≤ b"]]);
        return '<div data-find="p"><fieldset class="fld"><legend>Probability statement</legend><div class="probst"><span aria-hidden="true">P(</span><label class="visually-hidden" for="f-op">Form of the probability statement</label><select id="f-op" data-fid="op" data-kind="sel">' +
          ops.map(function (o) { return '<option value="' + o[0] + '"' + (v.op === o[0] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + '</select><span aria-hidden="true">)</span></div>' +
          '<div class="probvals"><div class="pv"><label for="f-a" id="f-a-lab">' + (v.op === "between" ? "a" : "x") + '</label><input type="text" id="f-a" data-fid="a" data-kind="text" value="' + esc(v.a) + '" inputmode="decimal" autocomplete="off"></div>' +
          '<div class="pv" data-between hidden><label for="f-b">b</label><input type="text" id="f-b" data-fid="b" data-kind="text" value="' + esc(v.b) + '" inputmode="decimal" autocomplete="off"></div></div>' +
          '<p class="stmt" id="prob-stmt" aria-hidden="true"></p></fieldset></div>' +
          (f.cont ? '<div data-find="x"><fieldset class="fld"><legend>Probability statement</legend><div class="probst"><span aria-hidden="true">P(</span><label class="visually-hidden" for="f-qside">Form of the probability statement</label><select id="f-qside" data-fid="qside" data-kind="sel">' + [["", "Choose"], ["le", "X ≤ x"], ["ge", "X ≥ x"]].map(function (o) { return '<option value="' + o[0] + '"' + (v.qside === o[0] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + '</select><span aria-hidden="true">) =</span><label class="visually-hidden" for="f-qp">Probability</label><input type="text" id="f-qp" data-fid="qp" data-kind="text" value="' + esc(v.qp) + '" inputmode="decimal" autocomplete="off"></div><p class="hint">R finds the cutoff x.</p></fieldset></div>' : "");
      case "filter":
        return '<details class="more" id="more-filter"' + (v.wcol ? " open" : "") + '><summary>Use only some rows</summary><div class="row3">' +
          '<div class="fld"><label for="f-wcol">Column</label><select id="f-wcol" data-fid="wcol" data-kind="col" data-optional="1">' + colOptions(v.wcol, true) + "</select></div>" +
          '<div class="fld"><label for="f-wop">Is</label><select id="f-wop" data-fid="wop" data-kind="sel">' + [["eq", "="], ["ne", "≠"], ["lt", "<"], ["le", "≤"], ["gt", ">"], ["ge", "≥"]].map(function (o) { return '<option value="' + o[0] + '"' + ((v.wop || "eq") === o[0] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + "</select></div>" +
          '<div class="fld"><label for="f-wval">Value</label><input type="text" id="f-wval" data-fid="wval" data-kind="text" value="' + esc(v.wval) + '" autocomplete="off"></div></div></details>';
      case "split": colFields.push({ id: "by", optional: true });
        return '<div class="fld"><label for="f-by">Separate results by</label><select id="f-by" data-fid="by" data-kind="col" data-optional="1" aria-describedby="f-by-hint">' + colOptions(v.by, true) + '</select><p class="hint" id="f-by-hint">Optional. One result for each value in this column.</p></div>';
    }
    return "";
  }
  function prefixed(g) { return g; }
  function colsetHtml(f, chosen) {
    var names = usedNames();
    if (!names.length) return '<p class="hint">The sheet has no data yet.</p>';
    return names.map(function (n, i) { return '<label class="choice"><input type="checkbox" data-colset="1" value="' + esc(n) + '"' + (chosen.indexOf(n) >= 0 ? " checked" : "") + "> " + esc(n) + "</label>"; }).join("");
  }
  function valOptions(colName, selected) {
    var vals = colName ? distinctValues(colName) : [];
    var html = '<option value="">' + (colName ? "Choose a value" : "Choose the column first") + "</option>";
    vals.forEach(function (x) { html += '<option value="' + esc(x) + '"' + (x === selected ? " selected" : "") + ">" + esc(x) + "</option>"; });
    return html;
  }
  function readValues() {
    var v = {};
    $all("[data-fid]", $("#mform")).forEach(function (el) {
      var id = el.dataset.fid, k = el.dataset.kind;
      if (k === "cols") v[id] = $all("input[data-colset]:checked", el).map(function (i) { return i.value; });
      else if (k === "seg") { var c = $("input:checked", el); v[id] = c ? c.value : ""; }
      else if (k === "chk") v[id] = el.checked;
      else v[id] = el.value;
    });
    return v;
  }
  function updateVisibility() {
    var v = readValues();
    $all("[data-w]", $("#mform")).forEach(function (el) { el.hidden = !whenList[+el.dataset.w].show(v); });
    var findX = v.find === "x";
    $all("[data-find]", $("#mform")).forEach(function (el) { el.hidden = (el.dataset.find === "x") !== findX; });
    var between = v.op === "between";
    $all("[data-between]", $("#mform")).forEach(function (el) { el.hidden = !between; });
    var al = $("#f-a-lab"); if (al) al.textContent = between ? "a" : "x";
    var st = $("#prob-stmt");
    if (st) {
      var sym = { eq: "=", le: "≤", lt: "<", ge: "≥", gt: ">" }[v.op], a = String(v.a || "").trim() || "x", bb = String(v.b || "").trim() || "b";
      st.textContent = !v.op ? "" : between ? "P(" + (String(v.a || "").trim() || "a") + " ≤ X ≤ " + bb + ")" : "P(X " + sym + " " + a + ")";
    }
    var e = $("#f-h0-echo"); if (e) e.textContent = v.h0 || "";
  }
  function openMethod(id, values, focus) {
    var m = Mx.byId[id]; if (!m) return;
    if (m.alias) { values = Object.assign({}, m.preset, values || {}); m = Mx.byId[m.alias]; }
    cur = m; whenList = []; valFields = []; colFields = [];
    var v = fieldDefaults(m.fields, Object.assign({}, values || formMemory[m.id] || {}));
    $("#method-h").textContent = m.name;
    $("#mfields").innerHTML = m.fields.map(function (f) { return fieldHtml(f, v); }).join("");
    $("#ferr").hidden = true;
    $("#library").hidden = true; $("#method").hidden = false;
    updateVisibility(); updateCodePreview();
    setArea("methods");
    if (focus !== false) $("#method-h").focus();
  }
  function closeMethod() { cur = null; $("#method").hidden = true; $("#library").hidden = false; var q = $("#lib-q"); q.focus(); }
  function refreshFormColumns() {
    if (!cur) return;
    var v = readValues();
    $all('[data-kind="col"]', $("#mform")).forEach(function (s) { s.innerHTML = colOptions(v[s.dataset.fid], !!s.dataset.optional); });
    $all('[data-kind="cols"]', $("#mform")).forEach(function (d) { d.innerHTML = colsetHtml(null, v[d.dataset.fid] || []); });
    $all("[data-of]", $("#mform")).forEach(function (s) { s.innerHTML = valOptions(v[s.dataset.of], v[s.dataset.fid]); });
  }
  var previewTimer = null;
  function updateCodePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(function () {
      if (!cur) return;
      var pre = $("#code-text");
      try { var g = cur.gen(readValues()); pre.textContent = shownCode(g); }
      catch (e) { pre.textContent = "# " + (e.userFacing ? e.message : "Fill in the form to see the R code."); }
    }, 150);
  }
  function shownCode(g) { return g.pre.slice(g.hidePre || 0).filter(function (l) { return !/^\.wb_par\(/.test(l); }).join("\n"); }

  // ============================================================ running and results
  var cards = [], cardSeq = 0;
  function fmtNum(x) {
    if (x === null || x === undefined) return "";
    if (typeof x === "string") return x;
    if (typeof x === "boolean") return x ? "Yes" : "No";
    if (typeof x === "object" && "p" in x) return fmtP(x.p);
    if (!isFinite(x)) return String(x);
    if (Number.isInteger(x) && Math.abs(x) < 1e15) return String(x);
    var s = String(Number(x.toPrecision(settings.digits)));
    return s.replace(/e\+?/, "E");
  }
  function fmtP(p) {
    if (p === null || p === undefined || typeof p !== "number") return "";
    if (settings.p === "full") return String(Number(p.toPrecision(settings.digits))).replace(/e\+?/, "E");
    if (p < 0.0001) return "<0.0001";
    return String(Number(p.toFixed(4)));
  }
  // a summary table arrives with statistics as rows; reshape it to use the width of the results area
  function reshape(t) {
    if (t.kv || !t.head || t.head[0] !== "Statistic") return t;
    if (t.head.length === 2) return { caption: t.caption + ", " + t.head[1], kv: true, rows: t.rows, note: t.note };
    var names = t.head.slice(1);
    return { caption: t.caption, note: t.note, head: ["Column"].concat(t.rows.map(function (r) { return r[0]; })),
      rows: names.map(function (nm, j) { return [nm].concat(t.rows.map(function (r) { return r[j + 1]; })); }) };
  }
  function tableHtml(t, k) {
    t = reshape(t);
    var label = "Result " + k.n + ", " + (t.caption || "table") + (k.i ? " " + (k.i + 1) : "");
    if (t.kv) {
      var item = function (r) { return "<div><dt>" + esc(r[0]) + "</dt><dd>" + esc(fmtNum(r[1])) + "</dd></div>"; };
      var long = function (r) { return typeof r[1] === "string" && r[1].length > 22; };
      var wide = t.rows.filter(long), rest = t.rows.filter(function (r) { return !long(r); });
      return '<div class="kvbox">' + (t.caption ? '<h4 class="cap">' + esc(t.caption) + "</h4>" : "") +
        (wide.length ? '<dl class="kvwide" aria-label="' + esc(label) + '">' + wide.map(item).join("") + "</dl>" : "") +
        (rest.length ? '<dl class="kvgrid" aria-label="' + esc(label) + (wide.length ? ", details" : "") + '">' + rest.map(item).join("") + "</dl>" : "") + (t.note ? '<p class="tnote">' + esc(t.note) + "</p>" : "") + "</div>";
    }
    var html = '<table class="out-table"><caption>' + esc(t.caption || "") + "</caption><thead><tr>" + t.head.map(function (h) { return '<th scope="col">' + esc(h) + "</th>"; }).join("") + "</tr></thead><tbody>" +
      t.rows.map(function (r) { return "<tr>" + r.map(function (c, j) { return j === 0 ? '<th scope="row">' + esc(fmtNum(c)) + "</th>" : "<td>" + esc(fmtNum(c)) + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table>";
    return '<div class="tblock"><div class="tscroll" role="region" tabindex="0" aria-label="' + esc(label) + '">' + html + "</div>" + (t.note ? '<p class="tnote">' + esc(t.note) + "</p>" : "") + "</div>";
  }
  function tablesText(card) {
    var j = card.json || {}, out = [card.title + (card.sub ? " (" + card.sub + ")" : "")];
    if (j.claim) out.push(j.claim.h0, j.claim.ha);
    (j.tables || []).forEach(function (t) {
      out.push(""); if (t.caption) out.push(t.caption);
      if (!t.kv) out.push(t.head.join("\t"));
      t.rows.forEach(function (r) { out.push(r.map(fmtNum).join("\t")); });
    });
    if (j.pre) out.push("", j.pre);
    return out.join("\n");
  }
  function renderCard(card) {
    var el = card.el, j = card.json || {}, k = { n: card.n }, body = "";
    if (card.running) body = '<p class="empty">R is working…</p>';
    else if (card.error) body = '<p class="rerr">' + esc(card.error) + "</p>";
    else {
      var text = "", fig = "";
      if (j.claim) text += '<p class="claim"><span>' + esc(j.claim.h0) + "</span><span>" + esc(j.claim.ha) + "</span></p>";
      (j.tables || []).forEach(function (t, i) { text += tableHtml(t, { n: card.n, i: (j.tables.length > 1 ? i : 0) }); });
      if (j.pre) text += "<pre>" + esc(j.pre) + "</pre>";
      if (card.consoleLines && card.consoleLines.length) text += '<pre class="rout">' + esc(card.consoleLines.map(function (l) { return l.text; }).join("\n")) + "</pre>";
      card.images.forEach(function (src, i) { fig += '<img class="rplot" src="' + src + '" alt="' + esc((j.alt || "Graph") + (card.images.length > 1 ? " Graph " + (i + 1) + " of " + card.images.length + "." : "")) + '">'; });
      if (j.gdata) fig += '<details><summary>Graph data</summary>' + tableHtml(j.gdata, { n: card.n, i: 99 }) + "</details>";
      body += (text ? '<div class="rtext">' + text + "</div>" : "") + (fig ? '<div class="rfig' + (text ? "" : " alone") + '">' + fig + "</div>" : "");
      if (card.added && card.added.length) body += '<p class="tnote">Added to the sheet: ' + esc(card.added.join(", ")) + ". Undo puts the sheet back.</p>";
      if (card.replaced && card.replaced.length) body += '<p class="tnote">Changed in the sheet: ' + esc(card.replaced.join(", ")) + ". Undo puts the sheet back.</p>";
      if (card.warnings && card.warnings.length) body += '<p class="tnote">R said: ' + esc(card.warnings.join(" ")) + "</p>";
    }
    el.setAttribute("aria-busy", card.running ? "true" : "false");
    el.innerHTML = '<header><h3 id="rc-' + card.id + '" tabindex="-1">' + esc(card.title) + "</h3>" + (card.sub ? '<span class="sub">' + esc(card.sub) + "</span>" : "") + '<span class="when">' + esc(card.time) + "</span></header>" +
      '<div class="rbody">' + body + "</div>" +
      '<details class="rcode"' + (settings.code ? " open" : "") + '><summary>Show R code</summary><pre tabindex="0">' + esc(card.code) + "</pre></details>" +
      '<div class="ractions">' + (card.methodId !== "console" || true ? '<button type="button" class="btn small" data-act="edit">Edit</button>' : "") +
      '<button type="button" class="btn small" data-act="copy">Copy</button>' + (card.images.length ? '<button type="button" class="btn small" data-act="img">Save graph</button>' : "") +
      '<button type="button" class="btn small quiet" data-act="remove" aria-label="Remove result: ' + esc(card.title) + '">Remove</button></div>';
  }
  function addCard(m, v, g) {
    var card = { id: ++cardSeq, n: cardSeq, methodId: m.id, title: m.group === "dist" && m.id !== "discrete" ? m.name + " distribution" : m.name, sub: g.sub || "", values: v, code: shownCode(g), running: true, images: [], time: new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) };
    var el = document.createElement("article"); el.className = "rcard"; el.setAttribute("aria-labelledby", "rc-" + card.id); card.el = el;
    var list = $("#results"); list.insertBefore(el, list.firstChild === $("#results-empty") ? $("#results-empty").nextSibling : list.firstChild);
    $("#results-empty").hidden = true;
    cards.unshift(card); renderCard(card); updateResultsMeta();
    el.addEventListener("click", function (e) {
      var b = e.target.closest("[data-act]"); if (!b) return;
      var act = b.dataset.act;
      if (act === "edit") openMethod(card.methodId, card.values);
      else if (act === "remove") { el.remove(); cards = cards.filter(function (c) { return c !== card; }); updateResultsMeta(); $("#results-h").focus(); }
      else if (act === "copy") copyText(tablesText(card) + "\n\nR code:\n" + card.code, b);
      else if (act === "img") card.images.forEach(function (src, i) { fetch(src).then(function (r) { return r.blob(); }).then(function (bl) { download(card.title.replace(/[^\w\- ]+/g, "") + (card.images.length > 1 ? " " + (i + 1) : "") + ".png", bl); }); });
    });
    return card;
  }
  function updateResultsMeta() { $("#btn-clear-results").disabled = !cards.length; $("#results-empty").hidden = !!cards.length; $("#tab-count").textContent = cards.length ? "(" + cards.length + ")" : ""; }
  function copyText(text, btn) {
    var done = function () { var t = btn.textContent; btn.textContent = "Copied"; announce("Copied to the clipboard."); setTimeout(function () { btn.textContent = t; }, 1400); };
    try { navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); }); } catch (e) { fallbackCopy(text); done(); }
  }
  function fallbackCopy(text) { var ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); } catch (e) { } ta.remove(); }
  function imagesToUrls(images) {
    return images.map(function (img) { var cv = document.createElement("canvas"); cv.width = img.width; cv.height = img.height; cv.getContext("2d").drawImage(img, 0, 0); return cv.toDataURL("image/png"); });
  }
  async function run() {
    if (!cur) return;
    var m = cur, v = readValues(), g;
    var errEl = $("#ferr"); errEl.hidden = true;
    var showErr = function (msg) { errEl.textContent = msg; errEl.hidden = false; errEl.setAttribute("tabindex", "-1"); errEl.focus(); };
    var visible = function (id) { var el = $("#" + id); return el && !el.closest("[hidden]"); };
    if (visible("f-alt") && !v.alt) return showErr("Choose the symbol for HA.");
    if (visible("f-op") && !v.op) return showErr("Choose the symbol in the probability statement.");
    if (visible("f-qside") && !v.qside) return showErr("Choose the symbol in the probability statement.");
    try { g = m.gen(v); } catch (e) { return showErr(e.userFacing ? e.message : "Something in the form could not be used: " + e.message); }
    formMemory[m.id] = v; save(KEYS.forms, formMemory);
    var card = addCard(m, v, g), btn = $("#btn-run");
    btn.disabled = true; btn.textContent = "Running…";
    var body = Mx.prelude(v).concat(g.check, g.pre, g.res).join("\n");
    var code, opt = { plot: !!g.plot, h: g.tall ? 300 * Math.max(1, Math.min(6, distinctValues(v.by).length)) : 390 };
    if (g.console) { code = v.code; opt.autoprint = true; opt.plot = true; opt.json = ".wb_json(list(add = if (!is.null(.sheet_out)) list(.sheet_out) else NULL))"; }
    else { code = ".res <- NULL\n.wb_last <- tryCatch({\n" + body + "\n.wb_json(.res)\n}, error = function(e) .wb_json(list(error = conditionMessage(e))))"; opt.json = ".wb_last"; }
    try {
      var out = await runR(code, opt);
      card.running = false;
      card.json = out.json || {};
      if (g.console) { card.consoleLines = out.lines; await R.webR.evalRVoid(".sheet_out <- NULL"); }
      else card.warnings = out.lines.filter(function (l) { return l.type === "stderr" && !/^\s*$/.test(l.text); }).map(function (l) { return l.text.replace(/^Warning message:?\s*/i, ""); }).slice(0, 3);
      if (card.json.error) card.error = card.json.error;
      card.images = imagesToUrls(out.images || []);
      if (!card.error) applySheetChanges(card);
    } catch (e) { card.running = false; card.error = e.message; }
    renderCard(card);
    btn.disabled = !R.ready; btn.textContent = "Run";
    announce(card.error ? "R reported a problem: " + card.error : card.title + " results are ready.");
    setArea("results", true);
    var h = $("#rc-" + card.id); if (h && !isNarrow()) h.focus({ preventScroll: true });
    card.el.scrollIntoView({ block: "nearest" });
  }
  function applySheetChanges(card) {
    var j = card.json; if (!j.add && !j.replace) return;
    checkpoint();
    if (j.replace) { card.replaced = j.replace.map(function (c) { return addColumn(c.name, c.values, true); }); }
    if (j.add) { card.added = (Array.isArray(j.add) ? j.add : [j.add]).filter(Boolean).map(function (c) { return addColumn(c.name, Array.isArray(c.values) ? c.values : [c.values], false); }); }
    renderGrid(); touched();
  }

  // ============================================================ areas (narrow screens) and splitter
  function isNarrow() { return window.matchMedia("(max-width: 999px)").matches; }
  function setArea(a, fromRun) {
    if (!isNarrow()) return;
    if (fromRun && a !== "results") return;
    $("#desk").dataset.area = a;
    $all("#area-tabs button").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.area === a ? "true" : "false"); });
  }
  function wireSplitter() {
    var sp = $("#splitter"), left = $(".left"), sheet = $(".sheet-area");
    var setPct = function (p) { p = Math.max(20, Math.min(80, p)); sheet.style.flexBasis = p + "%"; sp.setAttribute("aria-valuenow", Math.round(p)); save(KEYS.split, p); };
    setPct(load(KEYS.split, 45));
    var drag = false;
    sp.addEventListener("pointerdown", function (e) { drag = true; sp.setPointerCapture(e.pointerId); });
    sp.addEventListener("pointermove", function (e) { if (!drag) return; var r = left.getBoundingClientRect(); setPct(100 * (e.clientY - r.top) / r.height); });
    sp.addEventListener("pointerup", function () { drag = false; });
    sp.addEventListener("keydown", function (e) { var now = +sp.getAttribute("aria-valuenow"); if (e.key === "ArrowUp") { e.preventDefault(); setPct(now - 5); } if (e.key === "ArrowDown") { e.preventDefault(); setPct(now + 5); } });
    // buttons give a way to resize without dragging
    $("#btn-taller-sheet").addEventListener("click", function () { setPct(+sp.getAttribute("aria-valuenow") + 10); announce("Sheet height " + sp.getAttribute("aria-valuenow") + " percent."); });
    $("#btn-taller-results").addEventListener("click", function () { setPct(+sp.getAttribute("aria-valuenow") - 10); announce("Sheet height " + sp.getAttribute("aria-valuenow") + " percent."); });
  }

  // ============================================================ import by link (another page can open this one with data loaded)
  var undoImport = null;
  function importFromHash() {
    var h = location.hash.replace(/^#/, "");
    if (!/(^|&)(data|method|tool)=/.test(h)) return;
    var p = new URLSearchParams(h);
    var cols = p.getAll("data").map(function (spec, k) {
      var i = spec.indexOf(":"), name = i > 0 ? spec.slice(0, i).trim() : "";
      return { name: name, vals: (i > 0 ? spec.slice(i + 1) : spec).split(",").map(function (s) { return s.trim(); }).filter(function (s) { return s !== ""; }) };
    }).filter(function (c) { return c.vals.length; });
    if (cols.length) {
      undoImport = snapshot();
      var n = Math.max.apply(null, cols.map(function (c) { return c.vals.length; })), rows = [cols.map(function (c) { return c.name; })];
      for (var r = 0; r < n; r++) rows.push(cols.map(function (c) { return c.vals[r] === undefined ? "" : c.vals[r]; }));
      loadTable(rows, true, "replace");
      $("#import-text").textContent = "Data loaded from " + (p.get("title") || "a linked page") + ": " + cols.map(function (c) { return (c.name || "a column") + " (" + c.vals.length + " values)"; }).join(", ") + ". Any data that was here before was replaced.";
      $("#import-note").hidden = false;
    }
    var mid = p.get("method") || ({ summary: "summary", freq: "freq", hist: "hist", box: "box", calc: "compute", tmean: "t1" })[p.get("tool")] || p.get("tool");
    if (mid && Mx.byId[mid]) {
      var vals = {}, sels = p.getAll("select");
      var m = Mx.byId[mid].alias ? Mx.byId[Mx.byId[mid].alias] : Mx.byId[mid];
      var firstCol = null, firstCols = null;
      (function walk(fs) { fs.forEach(function (f) { if (f.fields) walk(f.fields); if (f.t === "col" && !firstCol) firstCol = f.id; if (f.t === "cols" && !firstCols) firstCols = f.id; }); })(m.fields);
      if (sels.length) { if (firstCols) vals[firstCols] = sels; else if (firstCol) vals[firstCol] = sels[0]; }
      p.getAll("set").forEach(function (s) { var i = s.indexOf(":"); if (i > 0) { var k = s.slice(0, i), x = s.slice(i + 1); vals[k] = x === "true" ? true : x === "false" ? false : x; } });
      if (mid === "summary" && p.getAll("stats").length) p.getAll("stats").forEach(function (s) { vals["st_" + s] = true; });
      if (p.get("calc")) vals.expr = p.get("calc");
      openMethod(mid, Object.assign(fieldDefaults(m.fields, {}), vals), true);
    }
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { }
  }

  // ============================================================ wiring
  function wire() {
    wireGrid(); wireSplitter();
    $("#lib-q").addEventListener("input", function (e) { renderLibrary(e.target.value); });
    $("#lib-list").addEventListener("click", function (e) { var b = e.target.closest("[data-m]"); if (b) openMethod(b.dataset.m); });
    $("#btn-back").addEventListener("click", closeMethod);
    $("#mform").addEventListener("input", function (e) { updateVisibility(); updateCodePreview(); });
    $("#mform").addEventListener("change", function (e) {
      var t = e.target;
      if (t.dataset && t.dataset.kind === "col") $all('[data-of="' + t.dataset.fid + '"]', $("#mform")).forEach(function (s) { s.innerHTML = valOptions(t.value, ""); });
      updateVisibility(); updateCodePreview();
    });
    $("#mform").addEventListener("submit", function (e) { e.preventDefault(); run(); });
    $("#mform").addEventListener("keydown", function (e) { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); run(); } });
    $("#btn-reset").addEventListener("click", function () { if (!cur) return; delete formMemory[cur.id]; save(KEYS.forms, formMemory); openMethod(cur.id, {}); announce("Form reset."); });
    $("#btn-undo").addEventListener("click", undo); $("#btn-redo").addEventListener("click", redo);
    $("#btn-addcol").addEventListener("click", function () { checkpoint(); data.cols.push({ name: "", cells: new Array(data.nrows).fill("") }); renderGrid(); touched(); $('.colname[data-c="' + (data.cols.length - 1) + '"]').focus(); });
    $("#btn-clear").addEventListener("click", function () { checkpoint(); data = blank(10, 40); renderGrid(); touched(); announce("Sheet cleared. Undo brings it back."); });
    $("#btn-save").addEventListener("click", function () { try { download("data.csv", new Blob([toCsv()], { type: "text/csv" })); } catch (e) { announce(e.message); } });
    $("#file-open").addEventListener("change", function (e) {
      var f = e.target.files[0]; if (!f) return;
      var rd = new FileReader();
      rd.onload = function () { try { var rows = parseCsv(String(rd.result)); loadTable(rows, looksLikeHeader(rows), "replace"); announce("Opened " + f.name + "."); } catch (err) { announce(err.message); } e.target.value = ""; };
      rd.readAsText(f);
    });
    var sd = $("#sample-data");
    Object.keys(SAMPLES).forEach(function (k) { sd.insertAdjacentHTML("beforeend", '<option value="' + k + '">' + esc(SAMPLES[k].label) + "</option>"); });
    $("#btn-sample").addEventListener("click", function () { if (sd.value) { loadSample(sd.value); sd.value = ""; } else { sd.focus(); announce("Choose a data set first."); } });
    $("#btn-clear-results").addEventListener("click", function () { cards.forEach(function (c) { c.el.remove(); }); cards = []; updateResultsMeta(); announce("Results cleared."); });
    $all("#area-tabs button").forEach(function (b) { b.addEventListener("click", function () { setArea(b.dataset.area); }); });
    $("#import-undo").addEventListener("click", function () { if (undoImport) { restore(undoImport); undoImport = null; } $("#import-note").hidden = true; announce("Your earlier data is back."); });
    $("#import-dismiss").addEventListener("click", function () { $("#import-note").hidden = true; });
    window.addEventListener("hashchange", importFromHash);
    $("#btn-help").addEventListener("click", function () { $("#dlg-help").showModal(); });
    var ds = $("#dlg-settings");
    $("#btn-settings").addEventListener("click", function () {
      $("#set-digits").value = String(settings.digits); $all('input[name="set-p"]').forEach(function (r) { r.checked = r.value === settings.p; }); $("#set-code").checked = !!settings.code; ds.showModal();
    });
    ds.addEventListener("close", function () {
      settings.digits = +$("#set-digits").value; var pr = $('input[name="set-p"]:checked'); settings.p = pr ? pr.value : "4"; settings.code = $("#set-code").checked;
      save(KEYS.settings, settings); cards.forEach(renderCard); scheduleRefresh();
    });
    document.addEventListener("keydown", function (e) { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); undo(); } });
    window.addEventListener("pagehide", function () { clearTimeout(saveTimer); save(KEYS.data, data); });
  }

  document.addEventListener("DOMContentLoaded", function () {
    renderGrid(); renderLibrary(""); wire(); lastSnap = snapshot(); undoButtons(); setArea("sheet");
    importFromHash();
    startR();
  });

  window.StatsWorkbench = {
    loadTable: loadTable, openMethod: openMethod, run: run, methods: Mx, data: function () { return data; },
    forget: function () { formMemory = {}; save(KEYS.forms, formMemory); }, ready: function () { return R.ready; }
  };
})();
