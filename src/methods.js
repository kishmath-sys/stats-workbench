// SPDX-License-Identifier: GPL-3.0-or-later
/* Stats Workbench methods. Each method: form fields in, R code out.
   R's base packages only. Shown code is plain R a student could run; checks and result collection are hidden. */
var Methods = (function () {
  "use strict";

  // ------------------------------------------------------------------ R text helpers
  var RESERVED = ["if", "else", "repeat", "while", "function", "for", "next", "break", "TRUE", "FALSE", "NULL", "Inf", "NaN", "NA", "NA_integer_", "NA_real_", "NA_character_", "in", "T", "F"];
  function rname(name) {
    var ok = /^((([A-Za-z]|[.][._A-Za-z])[._A-Za-z0-9]*)|[.])$/.test(name) && RESERVED.indexOf(name) < 0;
    return ok ? name : "`" + String(name).replace(/\\/g, "\\\\").replace(/`/g, "\\`") + "`";
  }
  function rstr(s) { return JSON.stringify(String(s)); }
  function ue(msg) { var e = new Error(msg); e.userFacing = true; return e; }
  function blankv(x) { return x === undefined || x === null || String(x).trim() === ""; }
  function rnum(text, label) {
    var t = String(text === undefined ? "" : text).trim().replace(/[−–]/g, "-").replace(/×/g, "*");
    if (t === "") throw ue("Enter " + label + ".");
    if (!/^[0-9.eE+\-*/^()\s]*(?:(?:sqrt|pi|exp|log|abs)[0-9.eE+\-*/^()\s]*)*$/.test(t)) throw ue(cap(label) + " must be a number. You can use + - * / ^ and parentheses.");
    return /^[-+]?[0-9.]+([eE][-+]?\d+)?$/.test(t) ? t : "(" + t + ")";
  }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function needCol(v, id, label) { if (!v[id]) throw ue("Choose " + label + "."); return v[id]; }
  function C(name) { return "d$" + rname(name); }
  function q(name) { return rstr(name); }
  var ALT = { ne: "two.sided", lt: "less", gt: "greater" }, SYM = { ne: "≠", lt: "<", gt: ">" };
  function lit(val) { var t = String(val).trim(); return /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(t) ? t : rstr(t); }

  // P-value line for a statistic
  function pval(dist, stat, alt, a, b) {
    var args = dist === "norm" ? "" : dist === "f" ? ", " + a + ", " + b : ", " + a, fn = { norm: "pnorm", t: "pt", chisq: "pchisq", f: "pf" }[dist];
    if (alt === "lt") return fn + "(" + stat + args + ")";
    if (alt === "gt") return fn + "(" + stat + args + ", lower.tail = FALSE)";
    if (dist === "norm" || dist === "t") return "2 * " + fn + "(-abs(" + stat + ")" + args + ")";
    return "2 * min(" + fn + "(" + stat + args + "), " + fn + "(" + stat + args + ", lower.tail = FALSE))";
  }
  function crit(dist, level, a) { return dist === "norm" ? "qnorm(1 - (1 - " + level + ") / 2)" : "qt(1 - (1 - " + level + ") / 2, " + a + ")"; }

  // ------------------------------------------------------------------ field builders
  function col(id, label, o) { return Object.assign({ t: "col", id: id, label: label }, o || {}); }
  function cols(id, label, o) { return Object.assign({ t: "cols", id: id, label: label }, o || {}); }
  function num(id, label, def, o) { return Object.assign({ t: "num", id: id, label: label, def: def === undefined ? "" : def }, o || {}); }
  function text(id, label, def, o) { return Object.assign({ t: "text", id: id, label: label, def: def || "" }, o || {}); }
  function sel(id, label, opts, def, o) { return Object.assign({ t: "sel", id: id, label: label, opts: opts, def: def }, o || {}); }
  function seg(id, label, opts, def, o) { return Object.assign({ t: "seg", id: id, label: label, opts: opts, def: def }, o || {}); }
  function chk(id, label, def, o) { return Object.assign({ t: "chk", id: id, label: label, def: !!def }, o || {}); }
  function chks(label, opts) { return { t: "chks", label: label, opts: opts }; }
  function when(show, fields) { return { t: "when", show: show, fields: fields }; }
  function box(label, fields) { return { t: "box", label: label, fields: fields }; }
  function val(id, label, of) { return { t: "val", id: id, label: label, of: of }; }
  function hyp(param, def, o) { return Object.assign({ t: "hyp", param: param, def: def === undefined ? "" : def }, o || {}); }
  function note(html) { return { t: "note", html: html }; }
  var FILTER = { t: "filter" }, SPLIT = { t: "split" };
  var isData = function (v) { return v.src === "data"; }, isSum = function (v) { return v.src === "sum"; };
  var isTest = function (v) { return v.perform === "test"; }, isCI = function (v) { return v.perform === "ci"; };
  var SRC = seg("src", "Data", [["data", "Columns in the sheet"], ["sum", "Summary statistics"]], "data");
  var PERFORM = seg("perform", "Perform", [["test", "Hypothesis test"], ["ci", "Confidence interval"]], "test");
  var LEVEL = num("level", "Confidence level", "0.95");
  var PSHADE = chk("pshade", "Show the P-value region on a curve", false);
  function inference(param, def) { return [PERFORM, when(isTest, [hyp(param, def), PSHADE]), when(isCI, [LEVEL])]; }
  var LABELS = [text("xlab", "X-axis label", "", { hint: "Optional" }), text("main", "Graph title", "", { hint: "Optional" })];

  // ------------------------------------------------------------------ shared code pieces
  function pre(v) {
    var L = ["d <- data"];
    if (v.wcol && !blankv(v.wval)) {
      var op = { eq: "==", ne: "!=", lt: "<", le: "<=", gt: ">", ge: ">=" }[v.wop || "eq"];
      L.push("d <- subset(d, " + rname(v.wcol) + " " + op + " " + lit(v.wval) + ")");
    }
    return L;
  }
  function numCheck(name, as) { return ".num(" + C(name) + ", " + q(name) + ")"; }
  function title(v, fallback) { return rstr(blankv(v.main) ? fallback : v.main); }
  function xlab(v, fallback) { return rstr(blankv(v.xlab) ? fallback : v.xlab); }
  function claimR(param, v) { return "claim = list(h0 = " + rstr("H0: " + param + " = " + String(v.h0).trim()) + ", ha = " + rstr("HA: " + param + " " + SYM[v.alt || "ne"] + " " + String(v.h0).trim()) + ")"; }
  function pshadeR(v, dist, pars, stat) { return v.perform === "test" && v.pshade ? [".wb_pshade(" + rstr(dist) + ", " + pars + ", " + stat + ", " + rstr(ALT[v.alt || "ne"]) + ", main = \"P-value region\")"] : []; }
  function hasShade(v) { return v.perform === "test" && !!v.pshade; }
  // two-sample data: two columns, or one column of values with one of group labels
  var TWO_SRC = seg("src", "Data", [["data", "Two columns"], ["grp", "Values and groups"], ["sum", "Summary statistics"]], "data");
  var isTwoCols = function (v) { return v.src === "data"; }, isGrp = function (v) { return v.src === "grp"; };
  var TWO_DATA = [when(isTwoCols, [col("c1", "Sample 1"), col("c2", "Sample 2")]),
    when(isGrp, [col("vals", "Values"), col("grp", "Groups", { any: true }), val("g1", "Sample 1 is group", "grp"), val("g2", "Sample 2 is group", "grp")])];
  function twoSamples(v, L, K, numeric) {
    if (v.src === "grp") {
      needCol(v, "vals", "the values column"); needCol(v, "grp", "the groups column");
      if (blankv(v.g1) || blankv(v.g2)) throw ue("Choose which groups are sample 1 and sample 2.");
      L.push("x1 <- " + C(v.vals) + "[" + C(v.grp) + " == " + lit(v.g1) + "]");
      L.push("x2 <- " + C(v.vals) + "[" + C(v.grp) + " == " + lit(v.g2) + "]");
      if (numeric !== false) K.push(numCheck(v.vals));
      return [v.vals + " (" + v.g1 + ")", v.vals + " (" + v.g2 + ")"];
    }
    needCol(v, "c1", "sample 1"); needCol(v, "c2", "sample 2");
    L.push("x1 <- " + C(v.c1)); L.push("x2 <- " + C(v.c2));
    if (numeric !== false) { K.push(numCheck(v.c1)); K.push(numCheck(v.c2)); }
    return [v.c1, v.c2];
  }
  // several groups: columns side by side, or values and groups
  var MANY_SRC = seg("src", "Data", [["data", "One column per group"], ["grp", "Values and groups"]], "data");
  var MANY_DATA = [when(isData, [cols("cs", "Columns", { min: 2 })]), when(isGrp, [col("vals", "Values"), col("grp", "Groups", { any: true })])];
  function manySamples(v, L, K) {
    if (v.src === "grp") {
      needCol(v, "vals", "the values column"); needCol(v, "grp", "the groups column");
      L.push("values <- " + C(v.vals)); L.push("group <- factor(" + C(v.grp) + ")");
      L.push("keep <- !is.na(values) & !is.na(group)"); L.push("values <- values[keep]; group <- droplevels(group[keep])");
      K.push(numCheck(v.vals));
      return v.vals + " by " + v.grp;
    }
    if (!v.cs || v.cs.length < 2) throw ue("Choose at least two columns.");
    L.push("s <- stack(d[c(" + v.cs.map(q).join(", ") + ")])");
    L.push("s <- s[!is.na(s$values), ]");
    L.push("values <- s$values; group <- factor(s$ind, levels = c(" + v.cs.map(q).join(", ") + "))");
    v.cs.forEach(function (c) { K.push(numCheck(c)); });
    return v.cs.join(", ");
  }
  function testRows(v, extra, statLabel, stat, pv) { return extra.concat(["`" + statLabel + "` = " + stat, "`P-value` = .p(" + pv + ")"]); }

  // ------------------------------------------------------------------ the library
  var GROUPS = [
    ["data", "Data tools"], ["describe", "Describe data"], ["graphs", "Graphs"], ["dist", "Distributions"],
    ["means", "Means"], ["props", "Proportions"], ["vars", "Variances"], ["nonpar", "Nonparametric (medians)"],
    ["regr", "Regression and correlation"], ["anova", "ANOVA"], ["chisq", "Chi-square tests"], ["ss", "Sample size"], ["r", "R"]
  ];
  var LIST = [];
  function def(m) { LIST.push(m); return m; }

  // ============================================================ describe
  var STATS = [["n", "n", 1], ["mean", "Mean", 1], ["variance", "Variance", 1], ["sd", "Std. dev.", 1], ["se", "Std. error", 1],
    ["median", "Median", 1], ["range", "Range", 1], ["min", "Min", 1], ["max", "Max", 1], ["q1", "Q1", 1], ["q3", "Q3", 1],
    ["iqr", "IQR", 0], ["mode", "Mode", 1], ["sum", "Sum", 0], ["sumsq", "Sum of squares", 0], ["cv", "Coef. of variation", 0]];
  var STAT_R = { n: "length(x)", mean: "mean(x)", variance: "var(x)", sd: "sd(x)", se: "sd(x) / sqrt(length(x))", median: "median(x)",
    range: "max(x) - min(x)", min: "min(x)", max: "max(x)", q1: "quantile(x, 0.25, type = 2)", q3: "quantile(x, 0.75, type = 2)",
    iqr: "quantile(x, 0.75, type = 2) - quantile(x, 0.25, type = 2)", mode: "names(which(table(x) == max(table(x))))", sum: "sum(x)", sumsq: "sum(x^2)", cv: "100 * sd(x) / mean(x)" };
  def({ id: "summary", group: "describe", name: "Summary statistics", find: "mean median mode standard deviation variance quartiles five number",
    fields: [cols("cs", "Columns"), chks("Statistics", STATS.map(function (s) { return ["st_" + s[0], s[1], s[2]]; })),
      text("pcts", "Percentiles", "", { hint: "Optional, for example 10, 90" }), col("counts", "Counts column", { optional: true, hint: "Only when each value is listed once with how many times it occurs" }), FILTER, SPLIT],
    gen: function (v) {
      if (!v.cs || !v.cs.length) throw ue("Choose at least one column.");
      var stats = STATS.filter(function (s) { return v["st_" + s[0]]; }).map(function (s) { return s[0]; });
      if (!stats.length) throw ue("Choose at least one statistic.");
      var pcts = blankv(v.pcts) ? [] : String(v.pcts).split(/[,\s]+/).filter(Boolean).map(function (p) { if (!(Number(p) >= 0 && Number(p) <= 100)) throw ue("Percentiles must be numbers from 0 to 100."); return Number(p); });
      if (v.counts && v.cs.length > 1) throw ue("A counts column works with one column of values at a time.");
      var L = pre(v), K = [], R = [], pv = "c(" + pcts.join(", ") + ")", st = "c(" + stats.map(rstr).join(", ") + ")";
      v.cs.forEach(function (c) { K.push(numCheck(c)); });
      if (v.counts) K.push(numCheck(v.counts));
      var body = function (expr) {
        var b = ["x <- " + expr, "x <- x[!is.na(x)]"];
        stats.forEach(function (s) { b.push(STAT_R[s]); });
        if (pcts.length) b.push("quantile(x, " + pv + " / 100, type = 2)");
        return b;
      };
      if (v.by) {
        var c0 = v.cs[0];
        L.push("for (g in sort(unique(" + C(v.by) + "))) {");
        L.push("  x <- " + C(c0) + "[" + C(v.by) + " == g]  # " + c0 + " for one group");
        body("x").slice(1).forEach(function (l) { L.push("  " + l); });
        L.push("}");
        R.push(".out <- list()");
        v.cs.forEach(function (c) {
          R.push("for (g in sort(unique(" + C(v.by) + "))) { .x <- .num(" + C(c) + "[" + C(v.by) + " == g], " + q(c) + "); .out[[paste0(" + q(c) + ", \" (\", " + rstr(v.by) + ", \" = \", g, \")\")]] <- .describe(.x, " + st + ", " + pv + ") }");
        });
      } else if (v.counts) {
        L.push("x <- rep(" + C(v.cs[0]) + ", " + C(v.counts) + ")  # each value repeated by its count");
        body("x").slice(1).forEach(function (l) { L.push(l); });
        R.push(".out <- list(); .out[[" + q(v.cs[0]) + "]] <- .describe(rep(" + C(v.cs[0]) + ", " + C(v.counts) + ")[!is.na(rep(" + C(v.cs[0]) + ", " + C(v.counts) + "))], " + st + ", " + pv + ")");
      } else {
        v.cs.forEach(function (c, i) { if (i) L.push(""); L.push("# " + c); body(C(c)).forEach(function (l) { L.push(l); }); });
        R.push(".out <- list()");
        v.cs.forEach(function (c) { R.push(".out[[" + q(c) + "]] <- .describe(.num(" + C(c) + ", " + q(c) + "), " + st + ", " + pv + ")"); });
      }
      R.push(".lab <- names(.out[[1]])");
      R.push(".df <- data.frame(Statistic = .lab, check.names = FALSE, stringsAsFactors = FALSE)");
      R.push("for (k in names(.out)) .df[[k]] <- I(unname(.out[[k]]))");
      R.push(".res <- list(tables = list(.tab(.df, \"Summary statistics\")))");
      return { pre: L, check: K, res: R, sub: v.cs.join(", ") + (v.by ? " by " + v.by : "") };
    } });

  var FREQ = [["count", "Frequency", 1], ["rel", "Relative frequency", 1], ["pct", "Percent", 0], ["cum", "Cumulative frequency", 0], ["cumrel", "Cumulative relative frequency", 0]];
  def({ id: "freq", group: "describe", name: "Frequency table", find: "count classes relative cumulative categories",
    fields: [col("c", "Column", { any: true }), chks("Show", FREQ.map(function (s) { return ["fs_" + s[0], s[1], s[2]]; })),
      chk("bin", "Group numbers into classes", false), when(function (v) { return v.bin; }, [num("start", "Lower limit of the first class"), num("width", "Class width")]), FILTER],
    gen: function (v) {
      needCol(v, "c", "a column");
      var show = FREQ.filter(function (s) { return v["fs_" + s[0]]; }).map(function (s) { return s[0]; });
      if (!show.length) throw ue("Choose at least one thing to show.");
      var L = pre(v), K = [], R = [];
      L.push("x <- " + C(v.c)); L.push("x <- x[!is.na(x) & x != \"\"]");
      if (v.bin) {
        K.push(numCheck(v.c));
        var s0 = rnum(v.start, "the lower limit"), w = rnum(v.width, "the class width");
        K.push("if (" + w + " <= 0) stop(\"The class width must be more than 0.\")");
        K.push("if (any(.num(" + C(v.c) + ") < " + s0 + ")) stop(\"Some values are below the lower limit of the first class.\")");
        L.push("breaks <- seq(" + s0 + ", by = " + w + ", length.out = floor((max(x) - " + s0 + ") / " + w + ") + 2)");
        L.push("classes <- cut(x, breaks, right = FALSE)  # each class includes its lower limit");
        L.push("tab <- table(classes)");
      } else L.push("tab <- table(x)");
      var lines = { count: "tab", rel: "prop.table(tab)", pct: "100 * prop.table(tab)", cum: "cumsum(tab)", cumrel: "cumsum(prop.table(tab))" };
      show.forEach(function (s) { L.push(lines[s]); });
      R.push(".df <- data.frame(" + rstr(v.bin ? "Class" : v.c) + " = names(tab), check.names = FALSE, stringsAsFactors = FALSE)");
      var labels = { count: "Frequency", rel: "Relative frequency", pct: "Percent", cum: "Cumulative frequency", cumrel: "Cumulative relative frequency" };
      show.forEach(function (s) { R.push(".df[[" + rstr(labels[s]) + "]] <- as.numeric(" + lines[s] + ")"); });
      R.push(".res <- list(tables = list(.tab(.df, \"Frequency table\")))");
      return { pre: L, check: K, res: R, sub: v.c };
    } });

  def({ id: "twoway", group: "describe", name: "Two-way table", find: "contingency cross tab row column percent",
    fields: [seg("src", "Data", [["data", "Two columns"], ["sum", "Counts I have"]], "data"),
      when(isData, [col("rv", "Row variable", { any: true }), col("cv", "Column variable", { any: true })]),
      when(isSum, [text("counts", "Counts", "", { area: true, hint: "One row of the table per line, counts separated by spaces or commas" }),
        text("rlabs", "Row labels", "", { hint: "Optional, separated by commas" }), text("clabs", "Column labels", "", { hint: "Optional, separated by commas" })]),
      chks("Show", [["tw_rowp", "Row percents", 0], ["tw_colp", "Column percents", 0], ["tw_totp", "Percents of total", 0], ["tw_exp", "Expected counts", 0]]),
      chk("test", "Chi-square test for independence", false), when(isData, [FILTER])],
    gen: function (v) {
      var L = v.src === "sum" ? [] : pre(v), K = [], R = [], sub;
      if (v.src === "sum") {
        var rows = String(v.counts || "").trim().split(/\n+/).map(function (l) { return l.trim().split(/[\s,;]+/).filter(Boolean); }).filter(function (r) { return r.length; });
        if (rows.length < 2) throw ue("Enter at least two rows of counts.");
        var w = rows[0].length;
        if (w < 2 || rows.some(function (r) { return r.length !== w; })) throw ue("Every row needs the same number of counts, at least two.");
        rows.forEach(function (r) { r.forEach(function (c) { if (!/^\d+(\.\d+)?$/.test(c)) throw ue("Counts must be numbers. Check \"" + c + "\"."); }); });
        var rl = blankv(v.rlabs) ? rows.map(function (_, i) { return "Row " + (i + 1); }) : String(v.rlabs).split(",").map(function (s) { return s.trim(); });
        var cl = blankv(v.clabs) ? rows[0].map(function (_, i) { return "Col " + (i + 1); }) : String(v.clabs).split(",").map(function (s) { return s.trim(); });
        if (rl.length !== rows.length || cl.length !== w) throw ue("The number of labels must match the rows and columns of counts.");
        L.push("tab <- matrix(c(" + rows.map(function (r) { return r.join(", "); }).join(",\n              ") + "), nrow = " + rows.length + ", byrow = TRUE,");
        L.push("              dimnames = list(c(" + rl.map(rstr).join(", ") + "), c(" + cl.map(rstr).join(", ") + ")))");
        L.push("tab <- as.table(tab)");
        sub = "Counts entered";
      } else {
        needCol(v, "rv", "the row variable"); needCol(v, "cv", "the column variable");
        L.push("tab <- table(" + C(v.rv) + ", " + C(v.cv) + ")");
        sub = v.rv + " by " + v.cv;
      }
      L.push("addmargins(tab)");
      R.push(".mt <- function(m, cap) { m <- as.matrix(m); .df <- data.frame(Row = rownames(m), check.names = FALSE, stringsAsFactors = FALSE); for (j in seq_len(ncol(m))) .df[[colnames(m)[j]]] <- as.numeric(m[, j]); .tab(.df, cap) }");
      R.push(".tabs <- list(.mt(addmargins(tab), \"Counts\"))");
      if (v.tw_rowp) { L.push("100 * prop.table(tab, 1)  # row percents"); R.push(".tabs[[length(.tabs) + 1]] <- .mt(addmargins(100 * prop.table(tab, 1), 2), \"Row percents\")"); }
      if (v.tw_colp) { L.push("100 * prop.table(tab, 2)  # column percents"); R.push(".tabs[[length(.tabs) + 1]] <- .mt(addmargins(100 * prop.table(tab, 2), 1), \"Column percents\")"); }
      if (v.tw_totp) { L.push("100 * prop.table(tab)  # percents of total"); R.push(".tabs[[length(.tabs) + 1]] <- .mt(addmargins(100 * prop.table(tab)), \"Percents of total\")"); }
      if (v.tw_exp || v.test) L.push("test <- chisq.test(tab, correct = FALSE)");
      if (v.tw_exp) { L.push("test$expected"); R.push(".tabs[[length(.tabs) + 1]] <- .mt(suppressWarnings(chisq.test(tab, correct = FALSE))$expected, \"Expected counts\")"); }
      if (v.test) { L.push("test"); R.push(".tt <- suppressWarnings(chisq.test(tab, correct = FALSE))"); R.push(".tabs[[length(.tabs) + 1]] <- .kv(\"Chi-square test\", DF = unname(.tt$parameter), `Chi-square` = unname(.tt$statistic), `P-value` = .p(.tt$p.value))"); }
      R.push(".res <- list(tables = .tabs)");
      return { pre: L, check: K, res: R, sub: sub };
    } });

  def({ id: "corr", group: "describe", name: "Correlation matrix", find: "correlation covariance r",
    fields: [cols("cs", "Columns", { min: 2 }), chk("cov", "Also show covariances", false), FILTER],
    gen: function (v) {
      if (!v.cs || v.cs.length < 2) throw ue("Choose at least two columns.");
      var L = pre(v), K = v.cs.map(function (c) { return numCheck(c); }), sel = "d[c(" + v.cs.map(q).join(", ") + ")]";
      L.push("cor(" + sel + ", use = \"pairwise.complete.obs\")");
      if (v.cov) L.push("cov(" + sel + ", use = \"pairwise.complete.obs\")");
      var R = [".m2 <- function(m, cap) { .df <- data.frame(` ` = rownames(m), check.names = FALSE, stringsAsFactors = FALSE); for (j in seq_len(ncol(m))) .df[[colnames(m)[j]]] <- m[, j]; .tab(.df, cap) }",
        ".dd <- as.data.frame(lapply(" + sel + ", function(z) as.numeric(z)), check.names = FALSE)",
        ".res <- list(tables = list(.m2(cor(.dd, use = \"pairwise.complete.obs\"), \"Correlations\")" + (v.cov ? ", .m2(cov(.dd, use = \"pairwise.complete.obs\"), \"Covariances\")" : "") + "))"];
      return { pre: L, check: K, res: R, sub: v.cs.join(", ") };
    } });

  // ============================================================ graphs
  def({ id: "hist", group: "graphs", name: "Histogram", find: "distribution shape bins classes",
    fields: [col("c", "Column"), seg("bins", "Classes", [["auto", "Chosen by R"], ["set", "Set them myself"]], "auto"),
      when(function (v) { return v.bins === "set"; }, [num("start", "Lower limit of the first class"), num("width", "Class width")]),
      seg("type", "Bar heights", [["freq", "Frequency"], ["rel", "Relative frequency"], ["dens", "Density"]], "freq"),
      chk("normal", "Add a normal curve", false)].concat(LABELS, [FILTER, SPLIT]),
    gen: function (v) {
      needCol(v, "c", "a column");
      var L = pre(v), K = [numCheck(v.c)], R = [];
      var yl = { freq: "Frequency", rel: "Relative frequency", dens: "Density" }[v.type || "freq"];
      var one = function (ind, expr, main) {
        var b = [ind + "x <- " + expr, ind + "x <- x[!is.na(x)]"];
        if (v.bins === "set") {
          var s0 = rnum(v.start, "the lower limit"), w = rnum(v.width, "the class width");
          b.push(ind + "breaks <- seq(" + s0 + ", by = " + w + ", length.out = floor((max(x) - " + s0 + ") / " + w + ") + 2)");
          b.push(ind + "h <- hist(x, breaks = breaks, right = FALSE, plot = FALSE)  # each class includes its lower limit");
        } else b.push(ind + "h <- hist(x, right = FALSE, plot = FALSE)");
        if (v.type === "rel") b.push(ind + "h$counts <- h$counts / sum(h$counts)");
        if (v.type === "dens") b.push(ind + "h$counts <- h$density");
        b.push(ind + "plot(h, col = \"#8fc1ad\", border = \"#1f5e4a\", main = " + main + ", xlab = " + xlab(v, v.c) + ", ylab = " + rstr(yl) + ", xaxt = \"n\", ylim = c(0, max(h$counts) * 1.12))");
        b.push(ind + "axis(1, at = h$breaks)");
        if (v.normal) {
          var k = v.type === "freq" ? " * n * diff(h$breaks)[1]" : v.type === "rel" ? " * diff(h$breaks)[1]" : "";
          b.push(ind + "m <- mean(x); s <- sd(x); n <- length(x)");
          b.push(ind + "curve(dnorm(x, m, s)" + k + ", add = TRUE, lwd = 2, col = \"#b5532a\")");
        }
        return b;
      };
      if (v.bins === "set") K.push("if (" + rnum(v.width, "the class width") + " <= 0) stop(\"The class width must be more than 0.\")");
      if (v.bins === "set") K.push("if (any(.num(" + C(v.c) + ") < " + rnum(v.start, "the lower limit") + ")) stop(\"Some values are below the lower limit of the first class.\")");
      if (v.by) {
        L.push("groups <- sort(unique(" + C(v.by) + "))");
        L.push("par(mfrow = c(length(groups), 1))");
        L.push("for (g in groups) {");
        one("  ", C(v.c) + "[" + C(v.by) + " == g]", "paste(" + rstr(v.by + " = ") + ", g)").forEach(function (l) { L.push(l); });
        L.push("}");
        R.push(".res <- list(alt = paste(\"Histograms of " + v.c.replace(/"/g, "") + " for each value of " + v.by.replace(/"/g, "") + ".\"))");
      } else {
        one("", C(v.c), title(v, "Histogram of " + v.c)).forEach(function (l) { L.push(l); });
        R.push(".gd <- data.frame(Class = paste0(\"[\", head(h$breaks, -1), \", \", h$breaks[-1], \")\"), check.names = FALSE)");
        R.push(".gd[[" + rstr(yl) + "]] <- h$counts");
        R.push(".res <- list(alt = paste0(\"Histogram of " + v.c.replace(/"/g, "") + " with \", length(h$counts), \" classes from \", h$breaks[1], \" to \", tail(h$breaks, 1), \".\"), gdata = .tab(.gd, \"Graph data\"))");
      }
      return { pre: [".wb_par()"].concat(L), check: K, res: R, plot: true, tall: !!v.by, sub: v.c + (v.by ? " by " + v.by : ""), hidePre: 1 };
    } });

  def({ id: "dot", group: "graphs", name: "Dotplot", find: "dot plot",
    fields: [col("c", "Column")].concat(LABELS, [FILTER, SPLIT]),
    gen: function (v) {
      needCol(v, "c", "a column");
      var L = pre(v), K = [numCheck(v.c)];
      if (v.by) L.push("stripchart(split(" + C(v.c) + ", " + C(v.by) + "), method = \"stack\", offset = 0.5, pch = 19, col = \"#1f5e4a\", main = " + title(v, "Dotplot of " + v.c) + ", xlab = " + xlab(v, v.c) + ", las = 1)");
      else L.push("stripchart(" + C(v.c) + ", method = \"stack\", offset = 0.5, at = 0.08, pch = 19, col = \"#1f5e4a\", main = " + title(v, "Dotplot of " + v.c) + ", xlab = " + xlab(v, v.c) + ", ylim = c(0, 1.5))");
      var R = [".x <- .num(" + C(v.c) + "); .t <- table(.x)", ".res <- list(alt = paste0(\"Dotplot of " + v.c.replace(/"/g, "") + ", \", length(.x), \" values from \", min(.x), \" to \", max(.x), \".\"), gdata = .tab(data.frame(Value = as.numeric(names(.t)), Count = as.numeric(.t)), \"Graph data\"))"];
      return { pre: [".wb_par()"].concat(L), check: K, res: R, plot: true, sub: v.c + (v.by ? " by " + v.by : ""), hidePre: 1 };
    } });

  def({ id: "stem", group: "graphs", name: "Stem-and-leaf plot", find: "stem leaf",
    fields: [col("c", "Column"), sel("scale", "Stem length", [["1", "R's choice"], ["2", "Split stems (about twice as many lines)"], ["0.5", "Fewer lines"]], "1"), FILTER],
    gen: function (v) {
      needCol(v, "c", "a column");
      var L = pre(v), sc = v.scale && v.scale !== "1" ? ", scale = " + v.scale : "";
      L.push("stem(" + C(v.c) + sc + ")");
      return { pre: L, check: [numCheck(v.c)], res: [".res <- list(pre = paste(capture.output(stem(.num(" + C(v.c) + ")" + sc + ")), collapse = \"\\n\"))"], sub: v.c };
    } });

  def({ id: "box", group: "graphs", name: "Boxplot", find: "box whisker five number outliers",
    fields: [cols("cs", "Columns"), chk("fences", "Use fences to show outliers", false), chk("horiz", "Draw horizontally", false)].concat(LABELS, [FILTER, SPLIT]),
    gen: function (v) {
      if (!v.cs || !v.cs.length) throw ue("Choose at least one column.");
      if (v.by && v.cs.length > 1) throw ue("To split by a group, choose one column.");
      var L = pre(v), K = v.cs.map(function (c) { return numCheck(c); });
      L.push("five <- function(x) { x <- x[!is.na(x)]; q <- quantile(x, c(0.25, 0.75), type = 2)");
      if (v.fences) {
        L.push("  lo <- q[1] - 1.5 * (q[2] - q[1]); hi <- q[2] + 1.5 * (q[2] - q[1])");
        L.push("  list(stats = c(min(x[x >= lo]), q[1], median(x), q[2], max(x[x <= hi])), out = x[x < lo | x > hi]) }");
      } else L.push("  list(stats = c(min(x), q[1], median(x), q[2], max(x)), out = numeric(0)) }");
      if (v.by) L.push("parts <- lapply(split(" + C(v.cs[0]) + ", " + C(v.by) + "), five)");
      else L.push("parts <- list(" + v.cs.map(function (c) { return rstr(c) + " = five(" + C(c) + ")"; }).join(", ") + ")");
      L.push("b <- list(stats = sapply(parts, `[[`, \"stats\"), n = rep(1, length(parts)), names = names(parts),");
      L.push("          out = unlist(lapply(parts, `[[`, \"out\")), group = rep(seq_along(parts), sapply(parts, function(p) length(p$out))))");
      L.push("bxp(b, horizontal = " + (v.horiz ? "TRUE" : "FALSE") + ", boxfill = \"#8fc1ad\", outpch = 8, main = " + title(v, "Boxplot") + ", " + (v.horiz ? "xlab" : "ylab") + " = " + xlab(v, v.by ? v.cs[0] : "") + ")");
      var R = [".fd <- data.frame(` ` = c(\"Min or lower whisker\", \"Q1\", \"Median\", \"Q3\", \"Max or upper whisker\"), check.names = FALSE)",
        "for (k in names(parts)) .fd[[k]] <- parts[[k]]$stats",
        ".res <- list(alt = paste0(\"Boxplot of \", paste(names(parts), collapse = \", \"), \".\"), gdata = .tab(.fd, \"Graph data (quartiles by the textbook rule)\"))"];
      return { pre: [".wb_par()"].concat(L), check: K, res: R, plot: true, sub: v.cs.join(", ") + (v.by ? " by " + v.by : ""), hidePre: 1 };
    } });

  function catSource() {
    return [seg("src", "Data", [["data", "A column of categories"], ["sum", "Categories with counts"]], "data"),
      when(isData, [col("c", "Column", { any: true })]), when(isSum, [col("cat", "Categories", { any: true }), col("cnt", "Counts")])];
  }
  function catTable(v, L, K) {
    if (v.src === "sum") { needCol(v, "cat", "the categories column"); needCol(v, "cnt", "the counts column"); K.push(numCheck(v.cnt)); L.push("tab <- setNames(" + C(v.cnt) + ", " + C(v.cat) + ")"); L.push("tab <- tab[!is.na(tab)]"); return v.cat; }
    needCol(v, "c", "a column"); L.push("tab <- table(" + C(v.c) + "[" + C(v.c) + " != \"\"])"); return v.c;
  }
  def({ id: "bar", group: "graphs", name: "Bar chart", find: "bar plot categories pareto",
    fields: catSource().concat([seg("type", "Bar heights", [["freq", "Frequency"], ["rel", "Relative frequency"]], "freq"), chk("pareto", "Order bars from tallest to shortest", false)], LABELS, [when(isData, [FILTER])]),
    gen: function (v) {
      var L = v.src === "sum" ? [] : pre(v), K = [], name = catTable(v, L, K);
      if (v.pareto) L.push("tab <- sort(tab, decreasing = TRUE)");
      var h = v.type === "rel" ? "prop.table(tab)" : "tab";
      L.push("barplot(" + h + ", col = \"#8fc1ad\", border = \"#1f5e4a\", main = " + title(v, "Bar chart of " + name) + ", xlab = " + xlab(v, name) + ", ylab = " + rstr(v.type === "rel" ? "Relative frequency" : "Frequency") + ")");
      var R = [".res <- list(alt = paste0(\"Bar chart with \", length(tab), \" bars.\"), gdata = .tab(data.frame(Category = names(tab), Height = as.numeric(" + h + "), check.names = FALSE), \"Graph data\"))"];
      return { pre: [".wb_par()"].concat(L), check: K, res: R, plot: true, sub: name, hidePre: 1 };
    } });
  def({ id: "pie", group: "graphs", name: "Pie chart", find: "pie circle categories",
    fields: catSource().concat([chk("pct", "Label slices with percents", true), text("main", "Graph title", "", { hint: "Optional" }), when(isData, [FILTER])]),
    gen: function (v) {
      var L = v.src === "sum" ? [] : pre(v), K = [], name = catTable(v, L, K);
      var lab = v.pct ? "paste0(names(tab), \" (\", round(100 * prop.table(tab), 1), \"%)\")" : "names(tab)";
      L.push("pie(tab, labels = " + lab + ", col = c(\"#8fc1ad\", \"#f2cf4a\", \"#9db4d6\", \"#d9a47f\", \"#c3b1d9\", \"#b9c97a\", \"#e8a3b5\", \"#a7d3e0\"), main = " + title(v, "Pie chart of " + name) + ")");
      var R = [".res <- list(alt = paste0(\"Pie chart with \", length(tab), \" slices.\"), gdata = .tab(data.frame(Category = names(tab), Count = as.numeric(tab), Percent = as.numeric(100 * prop.table(tab)), check.names = FALSE), \"Graph data\"))"];
      return { pre: [".wb_par(mar = c(1, 1, 2.8, 1))"].concat(L), check: K, res: R, plot: true, sub: name, hidePre: 1 };
    } });

  def({ id: "scatter", group: "graphs", name: "Scatterplot", find: "scatter plot xy relationship",
    fields: [col("x", "X variable"), col("y", "Y variable"), chk("line", "Add the least-squares line", false)].concat([text("main", "Graph title", "", { hint: "Optional" }), FILTER]),
    gen: function (v) {
      needCol(v, "x", "the X variable"); needCol(v, "y", "the Y variable");
      var L = pre(v);
      L.push("plot(" + C(v.x) + ", " + C(v.y) + ", pch = 19, col = \"#1f5e4a\", xlab = " + rstr(v.x) + ", ylab = " + rstr(v.y) + ", main = " + title(v, "Scatterplot") + ")");
      if (v.line) L.push("abline(lm(" + rname(v.y) + " ~ " + rname(v.x) + ", data = d), lwd = 2, col = \"#b5532a\")");
      return { pre: [".wb_par()"].concat(L), check: [numCheck(v.x), numCheck(v.y)], res: [".res <- list(alt = \"Scatterplot of " + v.y.replace(/"/g, "") + " against " + v.x.replace(/"/g, "") + ".\", gdata = .tab(data.frame(X = d[[" + q(v.x) + "]], Y = d[[" + q(v.y) + "]]), \"Graph data\"))"], plot: true, sub: v.y + " vs " + v.x, hidePre: 1 };
    } });
  def({ id: "qq", group: "graphs", name: "Normal probability plot", find: "qq quantile normal plot normality",
    fields: [col("c", "Column"), chk("line", "Add a reference line", true), FILTER],
    gen: function (v) {
      needCol(v, "c", "a column");
      var L = pre(v);
      L.push("qqnorm(" + C(v.c) + ", pch = 19, col = \"#1f5e4a\", main = " + rstr("Normal probability plot of " + v.c) + ")");
      if (v.line) L.push("qqline(" + C(v.c) + ", lwd = 2, col = \"#b5532a\")");
      return { pre: [".wb_par()"].concat(L), check: [numCheck(v.c)], res: [".res <- list(alt = \"Normal probability plot of " + v.c.replace(/"/g, "") + ".\")"], plot: true, sub: v.c, hidePre: 1 };
    } });
  def({ id: "timeplot", group: "graphs", name: "Time series plot", find: "time line order",
    fields: [col("c", "Values"), col("tcol", "Time column", { optional: true, any: true, hint: "Optional. Without one, values are plotted in row order." })].concat(LABELS),
    gen: function (v) {
      needCol(v, "c", "the values column");
      var L = pre(v);
      if (v.tcol) L.push("plot(" + C(v.tcol) + ", " + C(v.c) + ", type = \"b\", pch = 19, col = \"#1f5e4a\", xlab = " + xlab(v, v.tcol) + ", ylab = " + rstr(v.c) + ", main = " + title(v, "Time series plot") + ")");
      else L.push("plot(" + C(v.c) + ", type = \"b\", pch = 19, col = \"#1f5e4a\", xlab = " + xlab(v, "Order") + ", ylab = " + rstr(v.c) + ", main = " + title(v, "Time series plot") + ")");
      return { pre: [".wb_par()"].concat(L), check: [numCheck(v.c)], res: [".res <- list(alt = \"Time series plot of " + v.c.replace(/"/g, "") + ".\")"], plot: true, sub: v.c, hidePre: 1 };
    } });

  // ============================================================ distributions
  var DISTS = {
    norm: { name: "Normal", cont: true, pars: [["mean", "Mean", "0"], ["sd", "Standard deviation", "1"]], fn: "norm" },
    t: { name: "t", cont: true, pars: [["df", "Degrees of freedom", ""]], fn: "t" },
    chisq: { name: "Chi-square", cont: true, pars: [["df", "Degrees of freedom", ""]], fn: "chisq" },
    f: { name: "F", cont: true, pars: [["df1", "Numerator degrees of freedom", ""], ["df2", "Denominator degrees of freedom", ""]], fn: "f" },
    unif: { name: "Uniform", cont: true, pars: [["min", "Minimum", "0"], ["max", "Maximum", "1"]], fn: "unif" },
    exp: { name: "Exponential", cont: true, pars: [["rate", "Rate", "1"]], fn: "exp" },
    binom: { name: "Binomial", cont: false, pars: [["size", "Number of trials n", ""], ["prob", "Probability of success p", ""]], fn: "binom" },
    pois: { name: "Poisson", cont: false, pars: [["lambda", "Mean", ""]], fn: "pois" }
  };
  function distDef(key) {
    var D = DISTS[key];
    var fields = D.pars.map(function (p) { return num(p[0], p[1], p[2]); });
    if (D.cont) fields.push(seg("find", "Find", [["p", "A probability"], ["x", "A cutoff value"]], "p"));
    fields.push({ t: "prob", cont: D.cont });
    return def({ id: "d_" + key, group: "dist", name: D.name, find: "probability calculator distribution " + D.name, fields: fields, dist: key,
      gen: function (v) {
        var pv = D.pars.map(function (p) { return rnum(v[p[0]], p[1].toLowerCase()); });
        var args = pv.length ? ", " + pv.join(", ") : "";
        var parsR = "list(" + D.pars.map(function (p, i) { return p[0] + " = " + pv[i]; }).join(", ") + ")";
        var fn = D.fn, L = [], R = [], K = [];
        var parDesc = D.pars.map(function (p, i) { return p[1].replace(/ p$| n$/, "") + " " + String(v[p[0]]).trim(); }).join(", ");
        if (key === "binom") K.push("if (" + pv[1] + " < 0 || " + pv[1] + " > 1) stop(\"p must be between 0 and 1.\")");
        if (key === "norm") K.push("if (" + pv[1] + " <= 0) stop(\"The standard deviation must be more than 0.\")");
        if (v.find === "x") {
          var side = v.qside || "le", pr = rnum(v.qp, "the probability");
          K.push("if (" + pr + " <= 0 || " + pr + " >= 1) stop(\"The probability must be between 0 and 1.\")");
          L.push("q" + fn + "(" + pr + args + (side === "ge" ? ", lower.tail = FALSE" : "") + ")");
          R.push(".x <- q" + fn + "(" + pr + args + (side === "ge" ? ", lower.tail = FALSE" : "") + ")");
          var stmt = "P(X " + (side === "ge" ? "≥" : "≤") + " x) = " + String(v.qp).trim();
          R.push(".wb_curve(" + rstr(fn) + ", " + parsR + ", list(" + (side === "ge" ? "c(.x, Inf)" : "c(-Inf, .x)") + "), marks = .x, main = " + rstr(D.name + " (" + parDesc + ")") + ")");
          R.push(".res <- list(tables = list(.kv(" + rstr(D.name + " distribution, " + parDesc) + ", " + rstr(stmt).replace(/^"/, "`").replace(/"$/, "`") + " = paste(\"x =\", format(signif(.x, 8), digits = 8)))), alt = \"Density curve with the area shaded.\")");
          // label as a statement with the answer
          R[R.length - 1] = ".res <- list(tables = list(list(caption = " + rstr(D.name + " distribution, " + parDesc) + ", head = list(\"\", \"\"), kv = TRUE, rows = list(list(" + rstr(stmt) + ", \"\"), list(\"x\", .x)))), alt = \"Density curve with the area shaded.\")";
          return { pre: L, check: K, res: R, plot: true, sub: parDesc, plotInRes: true };
        }
        var op = v.op || "le", a = rnum(v.a, "a value for X"), b = op === "between" ? rnum(v.b, "the upper value") : null;
        var expr, region, s, A = String(v.a).trim(), B = op === "between" ? String(v.b).trim() : "";
        if (D.cont) {
          if (op === "le" || op === "lt") { expr = "p" + fn + "(" + a + args + ")"; region = "c(-Inf, " + a + ")"; }
          else if (op === "ge" || op === "gt") { expr = "p" + fn + "(" + a + args + ", lower.tail = FALSE)"; region = "c(" + a + ", Inf)"; }
          else if (op === "between") { expr = "p" + fn + "(" + b + args + ") - p" + fn + "(" + a + args + ")"; region = "c(" + a + ", " + b + ")"; }
          else throw ue("For a continuous distribution, P(X = x) is 0. Choose another symbol.");
        } else {
          K.push("if (" + a + " != round(" + a + ")" + (b ? " || " + b + " != round(" + b + ")" : "") + ") stop(\"Use whole numbers for X.\")");
          expr = { eq: "d" + fn + "(" + a + args + ")", le: "p" + fn + "(" + a + args + ")", lt: "p" + fn + "(" + a + " - 1" + args + ")",
            ge: "p" + fn + "(" + a + " - 1" + args + ", lower.tail = FALSE)", gt: "p" + fn + "(" + a + args + ", lower.tail = FALSE)",
            between: "p" + fn + "(" + b + args + ") - p" + fn + "(" + a + " - 1" + args + ")" }[op];
          region = { eq: ".xs == " + a, le: ".xs <= " + a, lt: ".xs < " + a, ge: ".xs >= " + a, gt: ".xs > " + a, between: ".xs >= " + a + " & .xs <= " + b }[op];
        }
        var sym = { eq: "=", le: "≤", lt: "<", ge: "≥", gt: ">" }[op];
        s = op === "between" ? "P(" + A + " ≤ X ≤ " + B + ")" : "P(X " + sym + " " + A + ")";
        L.push(expr);
        R.push(".pr <- " + expr);
        if (D.cont) R.push(".wb_curve(" + rstr(fn) + ", " + parsR + ", list(" + region + "), marks = c(" + a + (b ? ", " + b : "") + "), main = " + rstr(D.name + " (" + parDesc + ")") + ")");
        else {
          var top = key === "binom" ? pv[0] : "max(qpois(0.9995, " + pv[0] + "), " + a + (b ? ", " + b : "") + ")";
          R.push(".xs <- 0:" + (key === "binom" ? top : "(" + top + ")"));
          R.push(".wb_bars(.xs, d" + fn + "(.xs" + args + "), " + region + ", main = " + rstr(D.name + " (" + parDesc + ")") + ")");
        }
        R.push(".res <- list(tables = list(list(caption = " + rstr(D.name + " distribution, " + parDesc) + ", head = list(\"\", \"\"), kv = TRUE, rows = list(list(" + rstr(s) + ", .pr)))), alt = " + rstr((D.cont ? "Density curve" : "Probability bars") + " with " + s + " highlighted.") + ")");
        return { pre: L, check: K, res: R, plot: true, sub: parDesc, plotInRes: true };
      } });
  }
  ["norm", "t", "chisq", "f", "binom", "pois", "unif", "exp"].forEach(distDef);

  def({ id: "discrete", group: "dist", name: "Discrete (your own table)", find: "probability distribution table expected value mean",
    fields: [col("xs", "Values of X"), col("ps", "Probabilities")],
    gen: function (v) {
      needCol(v, "xs", "the values column"); needCol(v, "ps", "the probabilities column");
      var L = ["x <- " + C(v.xs), "p <- " + C(v.ps), "sum(p)", "mu <- sum(x * p)", "mu", "sqrt(sum((x - mu)^2 * p))  # standard deviation"];
      var K = [numCheck(v.xs), numCheck(v.ps), "if (length(.num(" + C(v.xs) + ")) != length(.num(" + C(v.ps) + "))) stop(\"The values and probabilities columns need the same number of entries.\")", "if (any(.num(" + C(v.ps) + ") < 0)) stop(\"Probabilities cannot be negative.\")"];
      var R = [".x <- .num(" + C(v.xs) + "); .pp <- .num(" + C(v.ps) + "); .mu <- sum(.x * .pp)",
        ".res <- list(tables = list(.kv(\"Distribution\", `Sum of probabilities` = sum(.pp), Mean = .mu, Variance = sum((.x - .mu)^2 * .pp), `Std. dev.` = sqrt(sum((.x - .mu)^2 * .pp)))))",
        ".wb_bars(.x, .pp, rep(FALSE, length(.x)), main = \"Probability distribution\")", ".res$alt <- \"Probability bars for each value of X.\""];
      return { pre: ["d <- data"].concat(L), check: K, res: R, plot: true, sub: v.xs + ", " + v.ps, plotInRes: true };
    } });

  // ============================================================ means
  function statsRow(lines) { return lines.join(", "); }
  def({ id: "t1", group: "means", name: "One mean: t", find: "t test interval mu sigma unknown one sample",
    fields: [SRC, when(isData, [col("c", "Column")]), when(isSum, [num("xbar", "Sample mean"), num("s", "Sample standard deviation"), num("n", "Sample size")])].concat(inference("μ", ""), [when(isData, [FILTER])]),
    gen: function (v) {
      var L = v.src === "data" ? pre(v) : [], K = [], R = [], alt = v.alt || "ne", sub;
      if (v.src === "data") {
        needCol(v, "c", "a column"); K.push(numCheck(v.c)); sub = v.c;
        L.push("x <- " + C(v.c)); L.push("x <- x[!is.na(x)]");
        L.push("n <- length(x); xbar <- mean(x); s <- sd(x)");
      } else {
        L.push("xbar <- " + rnum(v.xbar, "the sample mean") + "; s <- " + rnum(v.s, "the sample standard deviation") + "; n <- " + rnum(v.n, "the sample size"));
        sub = "Summary statistics";
      }
      K.push("if (" + (v.src === "data" ? "length(.num(" + C(v.c) + "))" : rnum(v.n, "the sample size")) + " < 2) stop(\"A t procedure needs at least 2 values.\")");
      L.push("se <- s / sqrt(n); df <- n - 1");
      var base = ["`n` = n", "`Sample mean` = xbar", "`Std. dev.` = s", "`Std. error` = se", "DF = df"];
      if (v.perform === "test") {
        var m0 = rnum(v.h0, "the value of μ in H0");
        L.push("t <- (xbar - " + m0 + ") / se"); L.push(pval("t", "t", alt, "df") + "  # P-value");
        if (v.src === "data") L.push("t.test(x, mu = " + m0 + ", alternative = " + rstr(ALT[alt]) + ")  # same test with R's t.test");
        R.push(".res <- list(" + claimR("μ", v) + ", tables = list(.kv(\"Hypothesis test\", " + testRows(v, base, "t", "t", pval("t", "t", alt, "df")).join(", ") + ")))");
        R = R.concat(pshadeR(v, "t", "list(df = df)", "t"));
      } else {
        var lv = rnum(v.level, "the confidence level");
        K.push("if (" + lv + " <= 0 || " + lv + " >= 1) stop(\"The confidence level must be between 0 and 1, such as 0.95.\")");
        L.push("tcrit <- " + crit("t", lv, "df")); L.push("xbar + c(-1, 1) * tcrit * se  # lower and upper limits");
        if (v.src === "data") L.push("t.test(x, conf.level = " + lv + ")$conf.int  # same interval with R's t.test");
        R.push(".ci <- xbar + c(-1, 1) * tcrit * se");
        R.push(".res <- list(tables = list(.kv(" + rstr("Confidence interval") + ", " + base.concat(["Level = " + lv, "`Lower limit` = .ci[1]", "`Upper limit` = .ci[2]"]).join(", ") + ")))");
      }
      return { pre: L, check: K, res: R, plot: hasShade(v), sub: sub };
    } });

  def({ id: "z1", group: "means", name: "One mean: z (σ known)", find: "z test interval sigma known one sample",
    fields: [SRC, when(isData, [col("c", "Column")]), when(isSum, [num("xbar", "Sample mean"), num("n", "Sample size")]), num("sigma", "Population standard deviation σ")].concat(inference("μ", ""), [when(isData, [FILTER])]),
    gen: function (v) {
      var L = v.src === "data" ? pre(v) : [], K = [], R = [], alt = v.alt || "ne", sub;
      var sg = rnum(v.sigma, "σ");
      if (v.src === "data") { needCol(v, "c", "a column"); K.push(numCheck(v.c)); sub = v.c; L.push("x <- " + C(v.c)); L.push("x <- x[!is.na(x)]"); L.push("n <- length(x); xbar <- mean(x)"); }
      else { L.push("xbar <- " + rnum(v.xbar, "the sample mean") + "; n <- " + rnum(v.n, "the sample size")); sub = "Summary statistics"; }
      L.push("sigma <- " + sg + "; se <- sigma / sqrt(n)");
      var base = ["`n` = n", "`Sample mean` = xbar", "`Std. error` = se"];
      if (v.perform === "test") {
        var m0 = rnum(v.h0, "the value of μ in H0");
        L.push("z <- (xbar - " + m0 + ") / se"); L.push(pval("norm", "z", alt) + "  # P-value");
        R.push(".res <- list(" + claimR("μ", v) + ", tables = list(.kv(\"Hypothesis test\", " + testRows(v, base, "z", "z", pval("norm", "z", alt)).join(", ") + ")))");
        R = R.concat(pshadeR(v, "norm", "list(mean = 0, sd = 1)", "z"));
      } else {
        var lv = rnum(v.level, "the confidence level");
        L.push("zcrit <- " + crit("norm", lv)); L.push("xbar + c(-1, 1) * zcrit * se  # lower and upper limits");
        R.push(".ci <- xbar + c(-1, 1) * zcrit * se");
        R.push(".res <- list(tables = list(.kv(\"Confidence interval\", " + base.concat(["Level = " + lv, "`Lower limit` = .ci[1]", "`Upper limit` = .ci[2]"]).join(", ") + ")))");
      }
      return { pre: L, check: K, res: R, plot: hasShade(v), sub: sub };
    } });

  function twoSumFields(withSd) {
    return [box("Sample 1", [num("m1", "Sample mean")].concat(withSd ? [num("s1", "Sample standard deviation")] : []).concat([num("n1", "Sample size")])),
      box("Sample 2", [num("m2", "Sample mean")].concat(withSd ? [num("s2", "Sample standard deviation")] : []).concat([num("n2", "Sample size")]))];
  }
  def({ id: "t2", group: "means", name: "Two means: independent t", find: "two sample t welch pooled difference independent",
    fields: [TWO_SRC].concat(TWO_DATA, [when(isSum, twoSumFields(true)), chk("pool", "Pool variances", false)], inference("μ₁ − μ₂", ""), [when(function (v) { return v.src !== "sum"; }, [FILTER])]),
    gen: function (v) {
      var L = v.src === "sum" ? [] : pre(v), K = [], R = [], alt = v.alt || "ne", names = ["Sample 1", "Sample 2"];
      if (v.src !== "sum") {
        names = twoSamples(v, L, K);
        L.push("x1 <- x1[!is.na(x1)]; x2 <- x2[!is.na(x2)]");
        L.push("n1 <- length(x1); m1 <- mean(x1); s1 <- sd(x1)"); L.push("n2 <- length(x2); m2 <- mean(x2); s2 <- sd(x2)");
      } else L.push("m1 <- " + rnum(v.m1, "sample 1's mean") + "; s1 <- " + rnum(v.s1, "sample 1's standard deviation") + "; n1 <- " + rnum(v.n1, "sample 1's size"),
        "m2 <- " + rnum(v.m2, "sample 2's mean") + "; s2 <- " + rnum(v.s2, "sample 2's standard deviation") + "; n2 <- " + rnum(v.n2, "sample 2's size"));
      if (v.pool) { L.push("sp2 <- ((n1 - 1) * s1^2 + (n2 - 1) * s2^2) / (n1 + n2 - 2)  # pooled variance"); L.push("se <- sqrt(sp2 * (1 / n1 + 1 / n2)); df <- n1 + n2 - 2"); }
      else { L.push("se <- sqrt(s1^2 / n1 + s2^2 / n2)"); L.push("df <- se^4 / ((s1^2 / n1)^2 / (n1 - 1) + (s2^2 / n2)^2 / (n2 - 1))  # Welch degrees of freedom"); }
      var base = ["`n (sample 1)` = n1", "`Mean (sample 1)` = m1", "`Std. dev. (sample 1)` = s1", "`n (sample 2)` = n2", "`Mean (sample 2)` = m2", "`Std. dev. (sample 2)` = s2", "`Difference in means` = m1 - m2", "`Std. error` = se", "DF = df"];
      if (v.pool) base.splice(8, 0, "`Pooled std. dev.` = sqrt(sp2)");
      if (v.perform === "test") {
        var d0 = rnum(v.h0, "the value in H0");
        L.push("t <- (m1 - m2 - " + d0 + ") / se"); L.push(pval("t", "t", alt, "df") + "  # P-value");
        if (v.src !== "sum") L.push("t.test(x1, x2, mu = " + d0 + ", alternative = " + rstr(ALT[alt]) + ", var.equal = " + (v.pool ? "TRUE" : "FALSE") + ")  # same test with R's t.test");
        R.push(".res <- list(" + claimR("μ₁ − μ₂", v) + ", tables = list(.kv(\"Hypothesis test\", " + testRows(v, base, "t", "t", pval("t", "t", alt, "df")).join(", ") + ")))");
        R = R.concat(pshadeR(v, "t", "list(df = df)", "t"));
      } else {
        var lv = rnum(v.level, "the confidence level");
        L.push("tcrit <- " + crit("t", lv, "df")); L.push("(m1 - m2) + c(-1, 1) * tcrit * se  # lower and upper limits");
        R.push(".ci <- (m1 - m2) + c(-1, 1) * tcrit * se");
        R.push(".res <- list(tables = list(.kv(\"Confidence interval for μ₁ − μ₂\", " + base.concat(["Level = " + lv, "`Lower limit` = .ci[1]", "`Upper limit` = .ci[2]"]).join(", ") + ")))");
      }
      return { pre: L, check: K, res: R, plot: hasShade(v), sub: names.join(" and ") };
    } });

  def({ id: "z2", group: "means", name: "Two means: z (σ known)", find: "two sample z sigma known",
    fields: [TWO_SRC].concat(TWO_DATA, [when(isSum, twoSumFields(false)), num("sig1", "Population standard deviation σ₁"), num("sig2", "Population standard deviation σ₂")], inference("μ₁ − μ₂", ""), [when(function (v) { return v.src !== "sum"; }, [FILTER])]),
    gen: function (v) {
      var L = v.src === "sum" ? [] : pre(v), K = [], R = [], alt = v.alt || "ne", names = ["Sample 1", "Sample 2"];
      if (v.src !== "sum") { names = twoSamples(v, L, K); L.push("x1 <- x1[!is.na(x1)]; x2 <- x2[!is.na(x2)]"); L.push("n1 <- length(x1); m1 <- mean(x1); n2 <- length(x2); m2 <- mean(x2)"); }
      else L.push("m1 <- " + rnum(v.m1, "sample 1's mean") + "; n1 <- " + rnum(v.n1, "sample 1's size") + "; m2 <- " + rnum(v.m2, "sample 2's mean") + "; n2 <- " + rnum(v.n2, "sample 2's size"));
      L.push("se <- sqrt(" + rnum(v.sig1, "σ₁") + "^2 / n1 + " + rnum(v.sig2, "σ₂") + "^2 / n2)");
      var base = ["`n (sample 1)` = n1", "`Mean (sample 1)` = m1", "`n (sample 2)` = n2", "`Mean (sample 2)` = m2", "`Difference in means` = m1 - m2", "`Std. error` = se"];
      if (v.perform === "test") {
        var d0 = rnum(v.h0, "the value in H0");
        L.push("z <- (m1 - m2 - " + d0 + ") / se"); L.push(pval("norm", "z", alt) + "  # P-value");
        R.push(".res <- list(" + claimR("μ₁ − μ₂", v) + ", tables = list(.kv(\"Hypothesis test\", " + testRows(v, base, "z", "z", pval("norm", "z", alt)).join(", ") + ")))");
        R = R.concat(pshadeR(v, "norm", "list(mean = 0, sd = 1)", "z"));
      } else {
        var lv = rnum(v.level, "the confidence level");
        L.push("zcrit <- " + crit("norm", lv)); L.push("(m1 - m2) + c(-1, 1) * zcrit * se  # lower and upper limits");
        R.push(".ci <- (m1 - m2) + c(-1, 1) * zcrit * se");
        R.push(".res <- list(tables = list(.kv(\"Confidence interval for μ₁ − μ₂\", " + base.concat(["Level = " + lv, "`Lower limit` = .ci[1]", "`Upper limit` = .ci[2]"]).join(", ") + ")))");
      }
      return { pre: L, check: K, res: R, plot: hasShade(v), sub: names.join(" and ") };
    } });

  def({ id: "paired", group: "means", name: "Paired means: t", find: "paired matched pairs dependent difference before after",
    fields: [col("c1", "First measurement"), col("c2", "Second measurement"), note("Differences are first minus second.")].concat(inference("μd", ""), [FILTER]),
    gen: function (v) {
      needCol(v, "c1", "the first measurement"); needCol(v, "c2", "the second measurement");
      var L = pre(v), K = [numCheck(v.c1), numCheck(v.c2)], R = [], alt = v.alt || "ne";
      L.push("diff <- " + C(v.c1) + " - " + C(v.c2)); L.push("diff <- diff[!is.na(diff)]");
      L.push("n <- length(diff); dbar <- mean(diff); sd_d <- sd(diff); se <- sd_d / sqrt(n); df <- n - 1");
      var base = ["`n (pairs)` = n", "`Mean of differences` = dbar", "`Std. dev. of differences` = sd_d", "`Std. error` = se", "DF = df"];
      if (v.perform === "test") {
        var d0 = rnum(v.h0, "the value in H0");
        L.push("t <- (dbar - " + d0 + ") / se"); L.push(pval("t", "t", alt, "df") + "  # P-value");
        L.push("t.test(" + C(v.c1) + ", " + C(v.c2) + ", paired = TRUE, mu = " + d0 + ", alternative = " + rstr(ALT[alt]) + ")  # same test with R's t.test");
        R.push(".res <- list(" + claimR("μd", v) + ", tables = list(.kv(\"Hypothesis test\", " + testRows(v, base, "t", "t", pval("t", "t", alt, "df")).join(", ") + ")))");
        R = R.concat(pshadeR(v, "t", "list(df = df)", "t"));
      } else {
        var lv = rnum(v.level, "the confidence level");
        L.push("tcrit <- " + crit("t", lv, "df")); L.push("dbar + c(-1, 1) * tcrit * se  # lower and upper limits");
        R.push(".ci <- dbar + c(-1, 1) * tcrit * se");
        R.push(".res <- list(tables = list(.kv(\"Confidence interval for μd\", " + base.concat(["Level = " + lv, "`Lower limit` = .ci[1]", "`Upper limit` = .ci[2]"]).join(", ") + ")))");
      }
      return { pre: L, check: K, res: R, plot: hasShade(v), sub: v.c1 + " minus " + v.c2 };
    } });

  // ============================================================ proportions
  def({ id: "p1", group: "props", name: "One proportion", find: "proportion z test interval p hat",
    fields: [SRC, when(isData, [col("c", "Column", { any: true }), val("succ", "Success is", "c")]), when(isSum, [num("x", "Number of successes"), num("n", "Number of observations")]),
      sel("method", "Method", [["z", "Normal approximation (z)"], ["exact", "Exact binomial"]], "z")].concat(inference("p", ""), [when(isData, [FILTER])]),
    gen: function (v) {
      var L = v.src === "data" ? pre(v) : [], K = [], R = [], alt = v.alt || "ne", sub;
      if (v.src === "data") {
        needCol(v, "c", "a column"); if (blankv(v.succ)) throw ue("Choose which value counts as a success.");
        L.push("obs <- " + C(v.c)); L.push("obs <- obs[!is.na(obs) & obs != \"\"]");
        L.push("x <- sum(obs == " + lit(v.succ) + "); n <- length(obs)"); sub = v.c + " (success: " + v.succ + ")";
      } else { L.push("x <- " + rnum(v.x, "the number of successes") + "; n <- " + rnum(v.n, "the number of observations")); sub = "Summary statistics"; K.push("if (" + rnum(v.x, "x") + " > " + rnum(v.n, "n") + ") stop(\"The number of successes cannot be more than the number of observations.\")"); }
      L.push("phat <- x / n");
      var base = ["`Successes` = x", "`n` = n", "`Sample proportion` = phat"];
      if (v.method === "exact") {
        if (v.perform === "test") {
          var p0e = rnum(v.h0, "the value of p in H0");
          L.push("binom.test(x, n, p = " + p0e + ", alternative = " + rstr(ALT[alt]) + ")");
          R.push(".b <- binom.test(x, n, p = " + p0e + ", alternative = " + rstr(ALT[alt]) + ")");
          R.push(".res <- list(" + claimR("p", v) + ", tables = list(.kv(\"Hypothesis test (exact binomial)\", " + base.concat(["`P-value` = .p(.b$p.value)"]).join(", ") + ")))");
        } else {
          var lve = rnum(v.level, "the confidence level");
          L.push("binom.test(x, n, conf.level = " + lve + ")$conf.int  # Clopper-Pearson interval");
          R.push(".b <- binom.test(x, n, conf.level = " + lve + ")");
          R.push(".res <- list(tables = list(.kv(\"Confidence interval (exact binomial)\", " + base.concat(["Level = " + lve, "`Lower limit` = .b$conf.int[1]", "`Upper limit` = .b$conf.int[2]"]).join(", ") + ")))");
        }
        return { pre: L, check: K, res: R, sub: sub };
      }
      if (v.perform === "test") {
        var p0 = rnum(v.h0, "the value of p in H0");
        K.push("if (" + p0 + " <= 0 || " + p0 + " >= 1) stop(\"The value of p in H0 must be between 0 and 1.\")");
        L.push("se <- sqrt(" + p0 + " * (1 - " + p0 + ") / n)  # uses p from H0");
        L.push("z <- (phat - " + p0 + ") / se"); L.push(pval("norm", "z", alt) + "  # P-value");
        L.push("prop.test(x, n, p = " + p0 + ", alternative = " + rstr(ALT[alt]) + ", correct = FALSE)$p.value  # same P-value with R's prop.test");
        R.push(".res <- list(" + claimR("p", v) + ", tables = list(.kv(\"Hypothesis test\", " + testRows(v, base.concat(["`Std. error` = se"]), "z", "z", pval("norm", "z", alt)).join(", ") + ")))");
        R = R.concat(pshadeR(v, "norm", "list(mean = 0, sd = 1)", "z"));
      } else {
        var lv = rnum(v.level, "the confidence level");
        L.push("se <- sqrt(phat * (1 - phat) / n)"); L.push("zcrit <- " + crit("norm", lv)); L.push("phat + c(-1, 1) * zcrit * se  # lower and upper limits");
        R.push(".ci <- phat + c(-1, 1) * zcrit * se");
        R.push(".res <- list(tables = list(.kv(\"Confidence interval\", " + base.concat(["`Std. error` = se", "Level = " + lv, "`Lower limit` = .ci[1]", "`Upper limit` = .ci[2]"]).join(", ") + ")))");
      }
      return { pre: L, check: K, res: R, plot: hasShade(v), sub: sub };
    } });

  def({ id: "p2", group: "props", name: "Two proportions", find: "two proportions difference pooled z",
    fields: [seg("src", "Data", [["data", "Two columns"], ["sum", "Summary statistics"]], "data"),
      when(isData, [col("c1", "Sample 1", { any: true }), val("s1v", "Success in sample 1 is", "c1"), col("c2", "Sample 2", { any: true }), val("s2v", "Success in sample 2 is", "c2")]),
      when(isSum, [box("Sample 1", [num("x1", "Number of successes"), num("n1", "Number of observations")]), box("Sample 2", [num("x2", "Number of successes"), num("n2", "Number of observations")])])].concat(inference("p₁ − p₂", ""), [when(isData, [FILTER])]),
    gen: function (v) {
      var L = v.src === "data" ? pre(v) : [], K = [], R = [], alt = v.alt || "ne", sub;
      if (v.src === "data") {
        needCol(v, "c1", "sample 1"); needCol(v, "c2", "sample 2"); if (blankv(v.s1v) || blankv(v.s2v)) throw ue("Choose which value counts as a success in each sample.");
        L.push("o1 <- " + C(v.c1) + "; o1 <- o1[!is.na(o1) & o1 != \"\"]"); L.push("o2 <- " + C(v.c2) + "; o2 <- o2[!is.na(o2) & o2 != \"\"]");
        L.push("x1 <- sum(o1 == " + lit(v.s1v) + "); n1 <- length(o1); x2 <- sum(o2 == " + lit(v.s2v) + "); n2 <- length(o2)"); sub = v.c1 + " and " + v.c2;
      } else { L.push("x1 <- " + rnum(v.x1, "sample 1's successes") + "; n1 <- " + rnum(v.n1, "sample 1's observations")); L.push("x2 <- " + rnum(v.x2, "sample 2's successes") + "; n2 <- " + rnum(v.n2, "sample 2's observations")); sub = "Summary statistics"; }
      L.push("p1 <- x1 / n1; p2 <- x2 / n2");
      var base = ["`Successes (sample 1)` = x1", "`n (sample 1)` = n1", "`Proportion (sample 1)` = p1", "`Successes (sample 2)` = x2", "`n (sample 2)` = n2", "`Proportion (sample 2)` = p2", "`Difference in proportions` = p1 - p2"];
      if (v.perform === "test") {
        var d0 = rnum(v.h0, "the value in H0");
        L.push("if (" + d0 + " == 0) {");
        L.push("  pbar <- (x1 + x2) / (n1 + n2)  # pooled proportion");
        L.push("  se <- sqrt(pbar * (1 - pbar) * (1 / n1 + 1 / n2))");
        L.push("} else se <- sqrt(p1 * (1 - p1) / n1 + p2 * (1 - p2) / n2)");
        L.push("z <- (p1 - p2 - " + d0 + ") / se"); L.push(pval("norm", "z", alt) + "  # P-value");
        L.push("prop.test(c(x1, x2), c(n1, n2), alternative = " + rstr(ALT[alt]) + ", correct = FALSE)$p.value  # same P-value when H0 is p1 - p2 = 0");
        R.push(".res <- list(" + claimR("p₁ − p₂", v) + ", tables = list(.kv(\"Hypothesis test\", " + testRows(v, base.concat(["`Std. error` = se"]), "z", "z", pval("norm", "z", alt)).join(", ") + ")))");
        R = R.concat(pshadeR(v, "norm", "list(mean = 0, sd = 1)", "z"));
      } else {
        var lv = rnum(v.level, "the confidence level");
        L.push("se <- sqrt(p1 * (1 - p1) / n1 + p2 * (1 - p2) / n2)"); L.push("zcrit <- " + crit("norm", lv)); L.push("(p1 - p2) + c(-1, 1) * zcrit * se  # lower and upper limits");
        R.push(".ci <- (p1 - p2) + c(-1, 1) * zcrit * se");
        R.push(".res <- list(tables = list(.kv(\"Confidence interval for p₁ − p₂\", " + base.concat(["`Std. error` = se", "Level = " + lv, "`Lower limit` = .ci[1]", "`Upper limit` = .ci[2]"]).join(", ") + ")))");
      }
      return { pre: L, check: K, res: R, plot: hasShade(v), sub: sub };
    } });

  // ============================================================ variances
  def({ id: "v1", group: "vars", name: "One variance: chi-square", find: "variance standard deviation chi-square sigma squared",
    fields: [SRC, when(isData, [col("c", "Column")]), when(isSum, [seg("have", "I have the sample", [["var", "Variance"], ["sd", "Standard deviation"]], "var"), num("s", "Value"), num("n", "Sample size")])].concat(inference("σ²", ""), [when(isData, [FILTER])]),
    gen: function (v) {
      var L = v.src === "data" ? pre(v) : [], K = [], R = [], alt = v.alt || "ne", sub;
      if (v.src === "data") { needCol(v, "c", "a column"); K.push(numCheck(v.c)); sub = v.c; L.push("x <- " + C(v.c)); L.push("x <- x[!is.na(x)]"); L.push("n <- length(x); s2 <- var(x)"); }
      else { var sv = rnum(v.s, "the sample " + (v.have === "sd" ? "standard deviation" : "variance")); L.push("s2 <- " + (v.have === "sd" ? sv + "^2" : sv) + "; n <- " + rnum(v.n, "the sample size")); sub = "Summary statistics"; }
      L.push("df <- n - 1");
      var base = ["`n` = n", "`Sample variance` = s2", "DF = df"];
      if (v.perform === "test") {
        var s0 = rnum(v.h0, "the value of σ² in H0");
        L.push("chi2 <- df * s2 / " + s0); L.push(pval("chisq", "chi2", alt, "df") + "  # P-value");
        R.push(".res <- list(" + claimR("σ²", v) + ", tables = list(.kv(\"Hypothesis test\", " + testRows(v, base, "Chi-square", "chi2", pval("chisq", "chi2", alt, "df")).join(", ") + ")))");
        R = R.concat(pshadeR(v, "chisq", "list(df = df)", "chi2"));
      } else {
        var lv = rnum(v.level, "the confidence level");
        L.push("a <- 1 - " + lv); L.push("c(df * s2 / qchisq(1 - a / 2, df), df * s2 / qchisq(a / 2, df))  # limits for σ²");
        R.push(".ci <- c(df * s2 / qchisq(1 - a / 2, df), df * s2 / qchisq(a / 2, df))");
        R.push(".res <- list(tables = list(.kv(\"Confidence interval for σ²\", " + base.concat(["Level = " + lv, "`Lower limit` = .ci[1]", "`Upper limit` = .ci[2]"]).join(", ") + ")))");
      }
      return { pre: L, check: K, res: R, plot: hasShade(v), sub: sub };
    } });

  def({ id: "v2", group: "vars", name: "Two variances: F", find: "two variances F test ratio standard deviations",
    fields: [TWO_SRC].concat(TWO_DATA, [when(isSum, [seg("have", "I have the sample", [["var", "Variances"], ["sd", "Standard deviations"]], "var"),
      box("Sample 1", [num("s1", "Value"), num("n1", "Sample size")]), box("Sample 2", [num("s2", "Value"), num("n2", "Sample size")])])], inference("σ₁² / σ₂²", ""), [when(function (v) { return v.src !== "sum"; }, [FILTER])]),
    gen: function (v) {
      var L = v.src === "sum" ? [] : pre(v), K = [], R = [], alt = v.alt || "ne", names = ["Sample 1", "Sample 2"];
      if (v.src !== "sum") { names = twoSamples(v, L, K); L.push("x1 <- x1[!is.na(x1)]; x2 <- x2[!is.na(x2)]"); L.push("n1 <- length(x1); v1 <- var(x1); n2 <- length(x2); v2 <- var(x2)"); }
      else { var sq = v.have === "sd" ? "^2" : ""; L.push("v1 <- " + rnum(v.s1, "sample 1's value") + sq + "; n1 <- " + rnum(v.n1, "sample 1's size")); L.push("v2 <- " + rnum(v.s2, "sample 2's value") + sq + "; n2 <- " + rnum(v.n2, "sample 2's size")); }
      L.push("df1 <- n1 - 1; df2 <- n2 - 1");
      var base = ["`n (sample 1)` = n1", "`Variance (sample 1)` = v1", "`n (sample 2)` = n2", "`Variance (sample 2)` = v2", "`Variance ratio` = v1 / v2", "`Numerator DF` = df1", "`Denominator DF` = df2"];
      if (v.perform === "test") {
        var r0 = rnum(v.h0, "the ratio in H0");
        L.push("F <- (v1 / v2) / " + r0); L.push(pval("f", "F", alt, "df1", "df2") + "  # P-value");
        if (v.src !== "sum") L.push("var.test(x1, x2, ratio = " + r0 + ", alternative = " + rstr(ALT[alt]) + ")  # same test with R's var.test");
        R.push(".res <- list(" + claimR("σ₁² / σ₂²", v) + ", tables = list(.kv(\"Hypothesis test\", " + testRows(v, base, "F", "F", pval("f", "F", alt, "df1", "df2")).join(", ") + ")))");
        R = R.concat(pshadeR(v, "f", "list(df1 = df1, df2 = df2)", "F"));
      } else {
        var lv = rnum(v.level, "the confidence level");
        L.push("a <- 1 - " + lv); L.push("(v1 / v2) / c(qf(1 - a / 2, df1, df2), qf(a / 2, df1, df2))  # limits for σ₁² / σ₂²");
        R.push(".ci <- (v1 / v2) / c(qf(1 - a / 2, df1, df2), qf(a / 2, df1, df2))");
        R.push(".res <- list(tables = list(.kv(\"Confidence interval for σ₁² / σ₂²\", " + base.concat(["Level = " + lv, "`Lower limit` = .ci[1]", "`Upper limit` = .ci[2]"]).join(", ") + ")))");
      }
      return { pre: L, check: K, res: R, plot: hasShade(v), sub: names.join(" and ") };
    } });

  // ============================================================ nonparametric
  function npAlt() { return [hyp("median", "")]; }
  def({ id: "sign", group: "nonpar", name: "Sign test", find: "sign test median",
    fields: [col("c", "Column"), hyp("median", ""), FILTER],
    gen: function (v) {
      needCol(v, "c", "a column");
      var alt = v.alt || "ne", m0 = rnum(v.h0, "the median in H0"), L = pre(v);
      L.push("x <- " + C(v.c)); L.push("x <- x[!is.na(x)]");
      L.push("above <- sum(x > " + m0 + "); below <- sum(x < " + m0 + "); ties <- sum(x == " + m0 + ")  # ties are left out");
      L.push("binom.test(above, above + below, p = 0.5, alternative = " + rstr(ALT[alt]) + ")");
      var R = [".b <- binom.test(above, above + below, p = 0.5, alternative = " + rstr(ALT[alt]) + ")",
        ".res <- list(" + claimR("median", v) + ", tables = list(.kv(\"Sign test\", `n` = length(x), `Above` = above, `Below` = below, `Equal (left out)` = ties, `P-value` = .p(.b$p.value))))"];
      return { pre: L, check: [numCheck(v.c)], res: R, sub: v.c };
    } });
  def({ id: "wsr", group: "nonpar", name: "Wilcoxon signed-rank", find: "wilcoxon signed rank median one sample paired",
    fields: [col("c", "Column", { hint: "For paired data, use a column of differences" }), hyp("median", ""), FILTER],
    gen: function (v) {
      needCol(v, "c", "a column");
      var alt = v.alt || "ne", m0 = rnum(v.h0, "the median in H0"), L = pre(v);
      L.push("x <- " + C(v.c)); L.push("x <- x[!is.na(x)]");
      L.push("wilcox.test(x, mu = " + m0 + ", alternative = " + rstr(ALT[alt]) + ")");
      var R = [".w <- suppressWarnings(wilcox.test(x, mu = " + m0 + ", alternative = " + rstr(ALT[alt]) + "))",
        ".res <- list(" + claimR("median", v) + ", tables = list(.kv(\"Wilcoxon signed-rank test\", `n` = length(x), `n not equal to H0 value` = sum(x != " + m0 + "), V = unname(.w$statistic), `P-value` = .p(.w$p.value), Method = .w$method)))"];
      return { pre: L, check: [numCheck(v.c)], res: R, sub: v.c };
    } });
  def({ id: "ranksum", group: "nonpar", name: "Mann-Whitney (rank sum)", find: "mann whitney wilcoxon rank sum two medians",
    fields: [seg("src", "Data", [["data", "Two columns"], ["grp", "Values and groups"]], "data")].concat(TWO_DATA, [hyp("median₁ − median₂", ""), FILTER]),
    gen: function (v) {
      var L = pre(v), K = [], alt = v.alt || "ne", names = twoSamples(v, L, K), d0 = rnum(v.h0, "the value in H0");
      L.push("x1 <- x1[!is.na(x1)]; x2 <- x2[!is.na(x2)]");
      L.push("wilcox.test(x1, x2, mu = " + d0 + ", alternative = " + rstr(ALT[alt]) + ")");
      var R = [".w <- suppressWarnings(wilcox.test(x1, x2, mu = " + d0 + ", alternative = " + rstr(ALT[alt]) + "))",
        ".res <- list(" + claimR("median₁ − median₂", v) + ", tables = list(.kv(\"Mann-Whitney test\", `n (sample 1)` = length(x1), `Median (sample 1)` = median(x1), `n (sample 2)` = length(x2), `Median (sample 2)` = median(x2), W = unname(.w$statistic), `P-value` = .p(.w$p.value), Method = .w$method)))"];
      return { pre: L, check: K, res: R, sub: names.join(" and ") };
    } });
  def({ id: "kw", group: "nonpar", name: "Kruskal-Wallis", find: "kruskal wallis several medians",
    fields: [MANY_SRC].concat(MANY_DATA, [FILTER]),
    gen: function (v) {
      var L = pre(v), K = [], sub = manySamples(v, L, K);
      L.push("kruskal.test(values ~ group)");
      var R = [".k <- kruskal.test(values ~ group)", ".g <- tapply(values, group, function(z) c(length(z), median(z)))",
        ".res <- list(tables = list(.tab(data.frame(Group = names(.g), n = sapply(.g, `[`, 1), Median = sapply(.g, `[`, 2), check.names = FALSE), \"Groups\"), .kv(\"Kruskal-Wallis test\", DF = unname(.k$parameter), `Chi-square` = unname(.k$statistic), `P-value` = .p(.k$p.value))))"];
      return { pre: L, check: K, res: R, sub: sub };
    } });

  // ============================================================ regression and correlation
  def({ id: "reg", group: "regr", name: "Simple linear regression", find: "regression line least squares slope intercept predict residuals",
    fields: [col("x", "X variable (explanatory)"), col("y", "Y variable (response)"), hyp("β₁", "0", { fixed: true, legend: "Hypotheses for the slope" }),
      text("xnew", "Predict Y at X =", "", { hint: "Optional, one or more values separated by commas" }), when(function (v) { return !blankv(v.xnew); }, [num("level", "Level for prediction intervals", "0.95")]),
      chks("Also show", [["r_anova", "ANOVA table", 0], ["r_plot", "Fitted line plot", 0], ["r_resid", "Residual plot", 0]]),
      chks("Add to the sheet", [["r_saveres", "Residuals", 0], ["r_savefit", "Fitted values", 0]]), FILTER],
    gen: function (v) {
      needCol(v, "x", "the X variable"); needCol(v, "y", "the Y variable");
      var L = pre(v), K = [numCheck(v.x), numCheck(v.y)], R = [], alt = v.alt || "ne";
      var f = rname(v.y) + " ~ " + rname(v.x);
      L.push("fit <- lm(" + f + ", data = d)"); L.push("summary(fit)");
      if (v.r_anova) L.push("anova(fit)");
      L.push("cor(" + C(v.x) + ", " + C(v.y) + ", use = \"complete.obs\")  # r");
      var xs = [];
      if (!blankv(v.xnew)) {
        xs = String(v.xnew).split(",").map(function (t) { return rnum(t, "the X value to predict at"); });
        var lv = rnum(v.level, "the level");
        L.push("new <- data.frame(" + rname(v.x) + " = c(" + xs.join(", ") + "))");
        L.push("predict(fit, new, interval = \"confidence\", level = " + lv + ")  # interval for the mean response");
        L.push("predict(fit, new, interval = \"prediction\", level = " + lv + ")  # interval for one new Y");
      }
      R.push(".s <- summary(fit); .cf <- .s$coefficients; .df <- fit$df.residual");
      R.push(".pv <- " + (alt === "ne" ? "2 * pt(-abs(.cf[, 3]), .df)" : alt === "lt" ? "pt(.cf[, 3], .df)" : "pt(.cf[, 3], .df, lower.tail = FALSE)"));
      R.push(".ct <- .tab(data.frame(Term = c(\"Intercept\", \"Slope\"), Estimate = .cf[, 1], `Std. error` = .cf[, 2], t = .cf[, 3], `P-value` = I(lapply(.pv, .p)), check.names = FALSE), \"Coefficients\", note = " + rstr("P-values for " + { ne: "HA: β ≠ 0", lt: "HA: β < 0", gt: "HA: β > 0" }[alt]) + ")");
      R.push(".tabs <- list(.kv(\"Least-squares line\", Equation = paste0(\"ŷ = \", format(signif(.cf[1, 1], 8), digits = 8), if (.cf[2, 1] < 0) \" − \" else \" + \", format(signif(abs(.cf[2, 1]), 8), digits = 8), \" " + v.x.replace(/"/g, "") + "\"), n = length(fit$residuals), r = sign(.cf[2, 1]) * sqrt(.s$r.squared), `R-squared` = .s$r.squared, `Adjusted R-squared` = .s$adj.r.squared, `Std. error of the estimate (s)` = .s$sigma, DF = .df), .ct)");
      if (v.r_anova) R.push(".a <- anova(fit); .tabs[[length(.tabs) + 1]] <- .tab(data.frame(Source = c(\"Model\", \"Error\", \"Total\"), DF = c(.a$Df, sum(.a$Df)), `Sum of squares` = c(.a$`Sum Sq`, sum(.a$`Sum Sq`)), `Mean square` = c(.a$`Mean Sq`, NA), F = c(.a$`F value`[1], NA, NA), `P-value` = I(list(.p(.a$`Pr(>F)`[1]), NA, NA)), check.names = FALSE), \"ANOVA\")");
      if (xs.length) {
        R.push(".pc <- predict(fit, new, interval = \"confidence\", level = " + rnum(v.level, "the level") + ", se.fit = TRUE); .pp <- predict(fit, new, interval = \"prediction\", level = " + rnum(v.level, "the level") + ")");
        R.push(".tabs[[length(.tabs) + 1]] <- .tab(data.frame(X = new[[1]], `Predicted Y` = .pc$fit[, 1], `Std. error (mean)` = .pc$se.fit, `CI lower` = .pc$fit[, 2], `CI upper` = .pc$fit[, 3], `PI lower` = .pp[, 2], `PI upper` = .pp[, 3], check.names = FALSE), \"Predictions\", note = \"CI: interval for the mean response. PI: interval for one new Y.\")");
      }
      R.push(".res <- list(claim = list(h0 = \"H0: β₁ = 0\", ha = " + rstr("HA: β₁ " + SYM[alt] + " 0") + "), tables = .tabs)");
      var plot = !!(v.r_plot || v.r_resid);
      if (plot) R.push(".res$alt <- " + rstr((v.r_plot ? "Scatterplot of " + v.y + " against " + v.x + " with the least-squares line." : "") + (v.r_resid ? " Residuals plotted against fitted values." : "")));
      var adds = [];
      if (v.r_saveres) adds.push("list(name = \"Residuals\", values = as.list(unname(.fill(resid(fit)))))");
      if (v.r_savefit) adds.push("list(name = \"Fitted\", values = as.list(unname(.fill(fitted(fit)))))");
      if (adds.length) { R.push(".fill <- function(z) { out <- rep(NA, nrow(data)); out[as.integer(names(z))] <- z; out }"); R.push(".res$add <- list(" + adds.join(", ") + ")"); }
      if (v.r_plot) { L.push(".wb_par()"); L.push("plot(" + C(v.x) + ", " + C(v.y) + ", pch = 19, col = \"#1f5e4a\", xlab = " + rstr(v.x) + ", ylab = " + rstr(v.y) + ", main = \"Fitted line\")"); L.push("abline(fit, lwd = 2, col = \"#b5532a\")"); }
      if (v.r_resid) { L.push(".wb_par()"); L.push("plot(fitted(fit), resid(fit), pch = 19, col = \"#1f5e4a\", xlab = \"Fitted values\", ylab = \"Residuals\", main = \"Residuals\")"); L.push("abline(h = 0, lty = 2)"); }
      return { pre: L, check: K, res: R, plot: plot, plotInRes: true, sub: v.y + " on " + v.x, keepRows: true };
    } });

  def({ id: "mreg", group: "regr", name: "Multiple regression", find: "multiple regression several predictors",
    fields: [col("y", "Y variable (response)"), cols("xs", "X variables", { min: 1 }), chk("r_anova", "ANOVA table", true), FILTER],
    gen: function (v) {
      needCol(v, "y", "the Y variable"); if (!v.xs || !v.xs.length) throw ue("Choose at least one X variable.");
      var L = pre(v), K = [numCheck(v.y)].concat(v.xs.map(function (c) { return numCheck(c); }));
      var f = rname(v.y) + " ~ " + v.xs.map(rname).join(" + ");
      L.push("fit <- lm(" + f + ", data = d)"); L.push("summary(fit)"); if (v.r_anova) L.push("anova(fit)");
      var R = [".s <- summary(fit); .cf <- .s$coefficients",
        ".tabs <- list(.kv(\"Model\", n = length(fit$residuals), `R-squared` = .s$r.squared, `Adjusted R-squared` = .s$adj.r.squared, `Std. error of the estimate (s)` = .s$sigma, `F` = unname(.s$fstatistic[1]), `P-value (F)` = .p(pf(.s$fstatistic[1], .s$fstatistic[2], .s$fstatistic[3], lower.tail = FALSE))),",
        "  .tab(data.frame(Term = c(\"Intercept\", rownames(.cf)[-1]), Estimate = .cf[, 1], `Std. error` = .cf[, 2], t = .cf[, 3], `P-value` = I(lapply(.cf[, 4], .p)), check.names = FALSE), \"Coefficients\", note = \"P-values for HA: β ≠ 0\"))"];
      if (v.r_anova) R.push(".a <- anova(fit); .tabs[[3]] <- .tab(data.frame(Source = c(\"Model\", \"Error\", \"Total\"), DF = c(sum(head(.a$Df, -1)), tail(.a$Df, 1), sum(.a$Df)), `Sum of squares` = c(sum(head(.a$`Sum Sq`, -1)), tail(.a$`Sum Sq`, 1), sum(.a$`Sum Sq`)), check.names = FALSE), \"ANOVA\")");
      R.push(".res <- list(tables = .tabs)");
      return { pre: L, check: K, res: R, sub: v.y + " on " + v.xs.join(", ") };
    } });

  def({ id: "corrtest", group: "regr", name: "Correlation test", find: "correlation test r rho significance",
    fields: [col("x", "X variable"), col("y", "Y variable"), hyp("ρ", "0", { fixed: true }), FILTER],
    gen: function (v) {
      needCol(v, "x", "the X variable"); needCol(v, "y", "the Y variable");
      var L = pre(v), alt = v.alt || "ne";
      L.push("cor.test(" + C(v.x) + ", " + C(v.y) + ", alternative = " + rstr(ALT[alt]) + ")");
      var R = [".c <- cor.test(" + C(v.x) + ", " + C(v.y) + ", alternative = " + rstr(ALT[alt]) + ")",
        ".res <- list(claim = list(h0 = \"H0: ρ = 0\", ha = " + rstr("HA: ρ " + SYM[alt] + " 0") + "), tables = list(.kv(\"Correlation test\", n = unname(.c$parameter) + 2, r = unname(.c$estimate), DF = unname(.c$parameter), t = unname(.c$statistic), `P-value` = .p(.c$p.value))))"];
      return { pre: L, check: [numCheck(v.x), numCheck(v.y)], res: R, sub: v.x + " and " + v.y };
    } });

  // ============================================================ ANOVA
  def({ id: "anova1", group: "anova", name: "One-way ANOVA", find: "anova analysis of variance several means f",
    fields: [MANY_SRC].concat(MANY_DATA, [chk("tukey", "Tukey pairwise comparisons", false), FILTER]),
    gen: function (v) {
      var L = pre(v), K = [], sub = manySamples(v, L, K);
      L.push("fit <- aov(values ~ group)"); L.push("summary(fit)"); if (v.tukey) L.push("TukeyHSD(fit)");
      var R = [".a <- summary(fit)[[1]]", ".g <- tapply(values, group, function(z) c(length(z), mean(z), sd(z)))",
        ".tabs <- list(.tab(data.frame(Group = names(.g), n = sapply(.g, `[`, 1), Mean = sapply(.g, `[`, 2), `Std. dev.` = sapply(.g, `[`, 3), check.names = FALSE), \"Groups\"),",
        "  .tab(data.frame(Source = c(\"Between groups\", \"Within groups (error)\", \"Total\"), DF = c(.a$Df, sum(.a$Df)), `Sum of squares` = c(.a$`Sum Sq`, sum(.a$`Sum Sq`)), `Mean square` = c(.a$`Mean Sq`, NA), F = c(.a$`F value`[1], NA, NA), `P-value` = I(list(.p(.a$`Pr(>F)`[1]), NA, NA)), check.names = FALSE), \"ANOVA table\"))"];
      if (v.tukey) R.push(".tk <- TukeyHSD(fit)$group; .tabs[[3]] <- .tab(data.frame(Comparison = rownames(.tk), Difference = .tk[, 1], Lower = .tk[, 2], Upper = .tk[, 3], `Adjusted P-value` = I(lapply(.tk[, 4], .p)), check.names = FALSE), \"Tukey comparisons (95%)\")");
      R.push(".res <- list(tables = .tabs)");
      return { pre: L, check: K, res: R, sub: sub };
    } });
  def({ id: "anova2", group: "anova", name: "Two-way ANOVA", find: "two factor anova interaction",
    fields: [col("y", "Response"), col("fa", "Factor A", { any: true }), col("fb", "Factor B", { any: true }), chk("inter", "Include the interaction", true), FILTER],
    gen: function (v) {
      needCol(v, "y", "the response"); needCol(v, "fa", "factor A"); needCol(v, "fb", "factor B");
      var L = pre(v), f = rname(v.y) + " ~ factor(" + rname(v.fa) + ")" + (v.inter ? " * " : " + ") + "factor(" + rname(v.fb) + ")";
      L.push("fit <- aov(" + f + ", data = d)"); L.push("summary(fit)");
      var R = [".a <- summary(fit)[[1]]; .src <- gsub(\"factor\\\\(([^)]*)\\\\)\", \"\\\\1\", trimws(rownames(.a)))",
        ".res <- list(tables = list(.tab(data.frame(Source = c(.src[-length(.src)], \"Error\", \"Total\"), DF = c(.a$Df, sum(.a$Df)), `Sum of squares` = c(.a$`Sum Sq`, sum(.a$`Sum Sq`)), `Mean square` = c(.a$`Mean Sq`, NA), F = c(.a$`F value`, NA), `P-value` = I(c(lapply(head(.a$`Pr(>F)`, -1), .p), list(NA, NA))), check.names = FALSE), \"ANOVA table\")))"];
      return { pre: L, check: [numCheck(v.y)], res: R, sub: v.y + " by " + v.fa + " and " + v.fb };
    } });

  // ============================================================ chi-square
  def({ id: "gof", group: "chisq", name: "Goodness of fit", find: "chi-square goodness of fit expected observed",
    fields: [col("obs", "Observed counts"), col("lab", "Category labels", { optional: true, any: true }),
      seg("expk", "Expected", [["equal", "All categories equally likely"], ["col", "Proportions or counts in a column"]], "equal"), when(function (v) { return v.expk === "col"; }, [col("exp", "Expected column")])],
    gen: function (v) {
      needCol(v, "obs", "the observed counts");
      var L = ["d <- data", "obs <- " + C(v.obs), "obs <- obs[!is.na(obs)]"], K = [numCheck(v.obs)];
      if (v.expk === "col") { needCol(v, "exp", "the expected column"); K.push(numCheck(v.exp)); L.push("e <- " + C(v.exp) + "; e <- e[!is.na(e)]"); L.push("p <- e / sum(e)  # expected proportions"); }
      else L.push("p <- rep(1 / length(obs), length(obs))");
      L.push("expected <- sum(obs) * p"); L.push("chi2 <- sum((obs - expected)^2 / expected)"); L.push("df <- length(obs) - 1");
      L.push("pchisq(chi2, df, lower.tail = FALSE)  # P-value"); L.push("chisq.test(obs, p = p)  # same test with R's chisq.test");
      var labs = v.lab ? "as.character(" + C(v.lab) + ")[seq_along(obs)]" : "paste(\"Category\", seq_along(obs))";
      var R = ["if (length(p) != length(obs)) stop(\"The observed and expected columns need the same number of entries.\")",
        ".res <- list(tables = list(.tab(data.frame(Category = " + labs + ", Observed = obs, Expected = expected, `Contribution` = (obs - expected)^2 / expected, check.names = FALSE), \"Counts\"), .kv(\"Chi-square goodness of fit\", n = sum(obs), DF = df, `Chi-square` = chi2, `P-value` = .p(pchisq(chi2, df, lower.tail = FALSE)))))"];
      return { pre: L, check: K, res: R, sub: v.obs };
    } });
  def({ id: "indep", group: "chisq", name: "Independence (two-way table)", find: "chi-square independence homogeneity contingency", alias: "twoway", preset: { test: true } });

  // ============================================================ sample size
  def({ id: "ssp", group: "ss", name: "Sample size for a proportion", find: "sample size proportion margin of error",
    fields: [num("level", "Confidence level", "0.95"), num("me", "Margin of error"), num("phat", "Estimate of p", "0.5", { hint: "Use 0.5 when there is no estimate" })],
    gen: function (v) {
      var lv = rnum(v.level, "the confidence level"), E = rnum(v.me, "the margin of error"), p = rnum(v.phat, "the estimate of p");
      var L = ["z <- qnorm(1 - (1 - " + lv + ") / 2)", "n <- z^2 * " + p + " * (1 - " + p + ") / " + E + "^2", "ceiling(n)  # always round up"];
      var R = [".res <- list(tables = list(.kv(\"Sample size\", Level = " + lv + ", `Margin of error` = " + E + ", `Estimate of p` = " + p + ", `Required sample size` = ceiling(n))))"];
      return { pre: L, check: [], res: R, sub: "Margin of error " + String(v.me).trim() };
    } });
  def({ id: "ssm", group: "ss", name: "Sample size for a mean", find: "sample size mean sigma margin of error",
    fields: [num("level", "Confidence level", "0.95"), num("me", "Margin of error"), num("sigma", "Population standard deviation σ")],
    gen: function (v) {
      var lv = rnum(v.level, "the confidence level"), E = rnum(v.me, "the margin of error"), s = rnum(v.sigma, "σ");
      var L = ["z <- qnorm(1 - (1 - " + lv + ") / 2)", "n <- (z * " + s + " / " + E + ")^2", "ceiling(n)  # always round up"];
      var R = [".res <- list(tables = list(.kv(\"Sample size\", Level = " + lv + ", `Margin of error` = " + E + ", σ = " + s + ", `Required sample size` = ceiling(n))))"];
      return { pre: L, check: [], res: R, sub: "Margin of error " + String(v.me).trim() };
    } });

  // ============================================================ data tools
  function addCol(name, expr) { return "list(name = " + rstr(name) + ", values = as.list(unname(" + expr + ")))"; }
  def({ id: "compute", group: "data", name: "Calculate with a formula", find: "compute expression formula transform calculate column calculator arithmetic",
    fields: [text("expr", "Formula", "", { hint: "Arithmetic such as (220.1 + 98.7)/2, or R code with column names such as Weight * 0.4536. A list of values becomes a new column." }), text("name", "Name for a new column", "", { hint: "Optional" })],
    gen: function (v) {
      if (blankv(v.expr)) throw ue("Enter a formula.");
      var nm = blankv(v.name) ? "Formula" : String(v.name).trim();
      var L = ["new <- with(data, " + String(v.expr).trim() + ")", "new"];
      var R = ["if (!is.atomic(new) || !length(new)) stop(\"The formula did not give numbers or text.\")",
        ".res <- if (length(new) == 1) list(tables = list(.kv(\"Result\", Value = new))) else list(add = list(" + addCol(nm, "new") + "))"];
      return { pre: L, check: [], res: R, sub: String(v.expr).trim() };
    } });
  def({ id: "sort", group: "data", name: "Sort", find: "sort order arrange ascending descending",
    fields: [col("c", "Sort by", { any: true }), seg("dir", "Order", [["asc", "Smallest first"], ["desc", "Largest first"]], "asc"), seg("scope", "Rows", [["all", "Move whole rows"], ["one", "Sort only this column"]], "all")],
    gen: function (v) {
      needCol(v, "c", "a column");
      var dec = v.dir === "desc" ? "TRUE" : "FALSE", L, R;
      if (v.scope === "one") { L = ["sort(" + C(v.c).replace("d$", "data$") + ", decreasing = " + dec + ")"]; R = [".res <- list(replace = list(" + addCol(v.c, "sort(data[[" + q(v.c) + "]], decreasing = " + dec + ")") + "))"]; }
      else { L = ["data[order(data$" + rname(v.c) + ", decreasing = " + dec + "), ]"]; R = [".o <- order(data[[" + q(v.c) + "]], decreasing = " + dec + ")", ".res <- list(replace = lapply(names(data), function(k) list(name = k, values = as.list(unname(data[[k]][.o])))))"]; }
      return { pre: L, check: [], res: R, sub: v.c };
    } });
  def({ id: "recode", group: "data", name: "Recode values", find: "recode rename categories values change",
    fields: [col("c", "Column", { any: true }), text("map", "Changes", "", { area: true, hint: "One per line, old value = new value" }), text("name", "Name for the new column", "")],
    gen: function (v) {
      needCol(v, "c", "a column");
      var pairs = String(v.map || "").split(/\n+/).map(function (l) { return l.trim(); }).filter(Boolean).map(function (l) {
        var i = l.indexOf("="); if (i < 1) throw ue("Write each change as old value = new value."); return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
      });
      if (!pairs.length) throw ue("Enter at least one change.");
      var nm = blankv(v.name) ? v.c + " recoded" : String(v.name).trim();
      var L = ["x <- as.character(data$" + rname(v.c) + ")", "new <- x"].concat(pairs.map(function (p) { return "new[x == " + rstr(p[0]) + "] <- " + rstr(p[1]); })).concat(["new"]);
      return { pre: L, check: [], res: [".res <- list(add = list(" + addCol(nm, "new") + "))"], sub: v.c };
    } });
  def({ id: "bin", group: "data", name: "Bin into classes", find: "bin classes group cut intervals",
    fields: [col("c", "Column"), num("start", "Lower limit of the first class"), num("width", "Class width"), text("name", "Name for the new column", "")],
    gen: function (v) {
      needCol(v, "c", "a column");
      var s0 = rnum(v.start, "the lower limit"), w = rnum(v.width, "the class width"), nm = blankv(v.name) ? v.c + " classes" : String(v.name).trim();
      var L = ["x <- data$" + rname(v.c), "breaks <- seq(" + s0 + ", by = " + w + ", length.out = floor((max(x, na.rm = TRUE) - " + s0 + ") / " + w + ") + 2)", "new <- as.character(cut(x, breaks, right = FALSE))", "new"];
      return { pre: L, check: [".num(data[[" + q(v.c) + "]], " + q(v.c) + ")", "if (" + w + " <= 0) stop(\"The class width must be more than 0.\")"], res: [".res <- list(add = list(" + addCol(nm, "new") + "))"], sub: v.c };
    } });
  def({ id: "zscore", group: "data", name: "Standardize (z-scores)", find: "standardize z score",
    fields: [col("c", "Column"), text("name", "Name for the new column", "")],
    gen: function (v) {
      needCol(v, "c", "a column");
      var nm = blankv(v.name) ? v.c + " z-scores" : String(v.name).trim();
      var L = ["x <- data$" + rname(v.c), "new <- (x - mean(x, na.rm = TRUE)) / sd(x, na.rm = TRUE)", "new"];
      return { pre: L, check: [".num(data[[" + q(v.c) + "]], " + q(v.c) + ")"], res: [".res <- list(add = list(" + addCol(nm, "new") + "))"], sub: v.c };
    } });
  def({ id: "rank", group: "data", name: "Rank", find: "rank order ties",
    fields: [col("c", "Column"), text("name", "Name for the new column", "")],
    gen: function (v) {
      needCol(v, "c", "a column");
      var nm = blankv(v.name) ? v.c + " ranks" : String(v.name).trim();
      return { pre: ["new <- rank(data$" + rname(v.c) + ", na.last = \"keep\")  # ties get the average rank", "new"], check: [".num(data[[" + q(v.c) + "]], " + q(v.c) + ")"], res: [".res <- list(add = list(" + addCol(nm, "new") + "))"], sub: v.c };
    } });
  def({ id: "sample", group: "data", name: "Random sample", find: "random sample select resample bootstrap",
    fields: [col("c", "Sample from", { any: true }), num("size", "Sample size"), num("k", "Number of samples", "1"), chk("repl", "Sample with replacement", false), num("seed", "Seed", "", { hint: "Optional. The same seed gives the same samples." })],
    gen: function (v) {
      needCol(v, "c", "a column");
      var n = rnum(v.size, "the sample size"), k = rnum(v.k, "the number of samples"), L = [];
      if (!blankv(v.seed)) L.push("set.seed(" + rnum(v.seed, "the seed") + ")");
      L.push("x <- data$" + rname(v.c)); L.push("x <- x[!is.na(x) & x != \"\"]");
      L.push("samples <- replicate(" + k + ", sample(x, " + n + ", replace = " + (v.repl ? "TRUE" : "FALSE") + "), simplify = FALSE)");
      var K = ["if (" + k + " < 1 || " + k + " > 200) stop(\"Take from 1 to 200 samples.\")"];
      if (!v.repl) K.push("if (" + n + " > sum(!is.na(data[[" + q(v.c) + "]]) & data[[" + q(v.c) + "]] != \"\")) stop(\"Without replacement, the sample size cannot be more than the number of values.\")");
      var R = [".res <- list(add = lapply(seq_along(samples), function(i) list(name = paste0(" + rstr("Sample") + ", i), values = as.list(samples[[i]]))))"];
      return { pre: L, check: K, res: R, sub: v.c };
    } });
  var SIMS = [["norm", "Normal"], ["unif", "Uniform"], ["binom", "Binomial"], ["pois", "Poisson"], ["exp", "Exponential"]];
  def({ id: "simulate", group: "data", name: "Simulate data", find: "simulate random generate rnorm",
    fields: [sel("dist", "Distribution", SIMS, "norm"),
      when(function (v) { return v.dist === "norm"; }, [num("p1", "Mean", "0"), num("p2", "Standard deviation", "1")]),
      when(function (v) { return v.dist === "unif"; }, [num("p1", "Minimum", "0"), num("p2", "Maximum", "1")]),
      when(function (v) { return v.dist === "binom"; }, [num("p1", "Number of trials n", ""), num("p2", "Probability of success p", "")]),
      when(function (v) { return v.dist === "pois"; }, [num("p1", "Mean", "")]), when(function (v) { return v.dist === "exp"; }, [num("p1", "Rate", "1")]),
      num("rows", "Values in each column"), num("k", "Number of columns", "1"), num("seed", "Seed", "", { hint: "Optional" })],
    gen: function (v) {
      var n = rnum(v.rows, "the number of values"), k = rnum(v.k, "the number of columns"), L = [], fn = "r" + v.dist;
      var args = { norm: [rnum(v.p1, "the mean"), rnum(v.p2, "the standard deviation")], unif: [rnum(v.p1, "the minimum"), rnum(v.p2, "the maximum")], binom: [rnum(v.p1, "n"), rnum(v.p2, "p")], pois: [rnum(v.p1, "the mean")], exp: [rnum(v.p1, "the rate")] }[v.dist];
      if (!blankv(v.seed)) L.push("set.seed(" + rnum(v.seed, "the seed") + ")");
      L.push("sims <- replicate(" + k + ", " + fn + "(" + n + ", " + args.join(", ") + "), simplify = FALSE)");
      var K = ["if (" + k + " < 1 || " + k + " > 200) stop(\"Make from 1 to 200 columns.\")", "if (" + n + " < 1 || " + n + " > 100000) stop(\"Use from 1 to 100000 values.\")"];
      return { pre: L, check: K, res: [".res <- list(add = lapply(seq_along(sims), function(i) list(name = paste0(" + rstr(SIMS.filter(function (s) { return s[0] === v.dist; })[0][1]) + ", i), values = as.list(sims[[i]]))))"], sub: SIMS.filter(function (s) { return s[0] === v.dist; })[0][1] };
    } });
  def({ id: "stack", group: "data", name: "Stack columns", find: "stack combine long values groups",
    fields: [cols("cs", "Columns to stack", { min: 2, any: true })],
    gen: function (v) {
      if (!v.cs || v.cs.length < 2) throw ue("Choose at least two columns.");
      var L = ["s <- stack(lapply(data[c(" + v.cs.map(q).join(", ") + ")], function(z) z[!is.na(z) & z != \"\"]))", "s"];
      return { pre: L, check: [], res: [".res <- list(add = list(" + addCol("Stacked values", "s$values") + ", " + addCol("Column", "as.character(s$ind)") + "))"], sub: v.cs.join(", ") };
    } });
  def({ id: "unstack", group: "data", name: "Split by group", find: "unstack split separate groups columns",
    fields: [col("vals", "Values", { any: true }), col("grp", "Groups", { any: true })],
    gen: function (v) {
      needCol(v, "vals", "the values column"); needCol(v, "grp", "the groups column");
      var L = ["parts <- split(data$" + rname(v.vals) + ", data$" + rname(v.grp) + ")", "parts"];
      return { pre: L, check: [], res: [".res <- list(add = lapply(names(parts), function(g) list(name = paste0(" + rstr(v.vals + " ") + ", g), values = as.list(parts[[g]]))))"], sub: v.vals + " by " + v.grp };
    } });
  def({ id: "seq", group: "data", name: "Number sequence", find: "sequence numbers 1 to n index",
    fields: [num("from", "From", "1"), num("to", "To"), num("by", "Step", "1"), text("name", "Name for the new column", "Index")],
    gen: function (v) {
      var L = ["new <- seq(" + rnum(v.from, "the first value") + ", " + rnum(v.to, "the last value") + ", by = " + rnum(v.by, "the step") + ")", "new"];
      return { pre: L, check: ["if (abs((" + rnum(v.to, "the last value") + " - " + rnum(v.from, "the first value") + ") / " + rnum(v.by, "the step") + ") > 100000) stop(\"That sequence is too long.\")"], res: [".res <- list(add = list(" + addCol(blankv(v.name) ? "Index" : String(v.name).trim(), "new") + "))"], sub: "" };
    } });
  def({ id: "rowstats", group: "data", name: "Row statistics", find: "row mean sum across columns sample means",
    fields: [cols("cs", "Columns", { min: 2 }), sel("fn", "Statistic", [["mean", "Mean"], ["sum", "Sum"], ["sd", "Standard deviation"], ["median", "Median"], ["min", "Minimum"], ["max", "Maximum"]], "mean"), text("name", "Name for the new column", "")],
    gen: function (v) {
      if (!v.cs || v.cs.length < 2) throw ue("Choose at least two columns.");
      var nm = blankv(v.name) ? "Row " + v.fn : String(v.name).trim();
      var L = ["m <- as.matrix(data[c(" + v.cs.map(q).join(", ") + ")])", "new <- apply(m, 1, " + v.fn + ")", "new"];
      return { pre: L, check: v.cs.map(function (c) { return ".num(data[[" + q(c) + "]], " + q(c) + ")"; }), res: [".res <- list(add = list(" + addCol(nm, "new") + "))"], sub: v.cs.join(", ") };
    } });

  // ============================================================ R console
  def({ id: "console", group: "r", name: "Run R code", find: "r console script code",
    fields: [text("code", "R code", "", { area: true, code: true, hint: "Columns are variables with their names. to_sheet(x, \"Name\") puts a result in the sheet." })],
    gen: function (v) {
      if (blankv(v.code)) throw ue("Type some R code.");
      return { pre: [String(v.code)], check: [], res: [".res <- list(add = if (!is.null(.sheet_out)) list(.sheet_out) else NULL); .sheet_out <- NULL"], console: true, plot: true, sub: "" };
    } });

  var BY = {}; LIST.forEach(function (m) { BY[m.id] = m; });
  LIST.forEach(function (m) { if (m.alias) { var t = BY[m.alias]; m.fields = t.fields; m.gen = t.gen; } });
  return { list: LIST, byId: BY, groups: GROUPS, rname: rname, rstr: rstr, DISTS: DISTS, ue: ue, prelude: pre };
})();
