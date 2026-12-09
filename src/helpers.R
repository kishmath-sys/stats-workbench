# SPDX-License-Identifier: GPL-3.0-or-later
# Stats Workbench helper functions. Loaded once when R starts.
# Results go back to the page as JSON built here with base R only.

.wb_q <- function(s) {
  s <- gsub("\\", "\\\\", s, fixed = TRUE)
  s <- gsub("\"", "\\\"", s, fixed = TRUE)
  s <- gsub("\n", "\\n", s, fixed = TRUE)
  s <- gsub("\t", "\\t", s, fixed = TRUE)
  s <- gsub("\r", "", s, fixed = TRUE)
  paste0("\"", s, "\"")
}
.wb_scalar <- function(v) {
  if (inherits(v, "wb_p")) return(paste0("{\"p\":", .wb_scalar(unclass(v)), "}"))
  if (is.factor(v)) v <- as.character(v)
  if (is.null(v) || length(v) == 0) return("null")
  if (is.na(v) && !is.nan(v)) return("null")
  if (is.character(v)) return(.wb_q(v))
  if (is.logical(v)) return(if (v) "true" else "false")
  v <- as.double(v)
  if (is.nan(v)) return("null")
  if (!is.finite(v)) return(.wb_q(if (v > 0) "Inf" else "-Inf"))
  trimws(formatC(v, digits = 15, format = "g"))
}
.wb_json <- function(x) {
  if (is.null(x)) return("null")
  if (is.data.frame(x)) x <- as.list(x)
  if (is.list(x) && !inherits(x, "wb_p")) {
    inner <- vapply(x, .wb_json, "")
    nm <- names(x)
    if (length(x) && !is.null(nm) && all(nzchar(nm))) return(paste0("{", paste0(.wb_q(nm), ":", inner, collapse = ","), "}"))
    return(paste0("[", paste(inner, collapse = ","), "]"))
  }
  if (length(x) == 1) return(.wb_scalar(x))
  if (inherits(x, "wb_p")) return(paste0("[", paste(vapply(seq_along(x), function(i) .wb_scalar(.p(unclass(x)[i])), ""), collapse = ","), "]"))
  paste0("[", paste(vapply(seq_along(x), function(i) .wb_scalar(x[i]), ""), collapse = ","), "]")
}

# mark a P-value so the page formats it as a P-value
.p <- function(p) structure(p, class = "wb_p")

# a results table: stats as rows or groups as columns, whatever the caller built
.tab <- function(df, caption = "", note = NULL) {
  df <- as.data.frame(df, stringsAsFactors = FALSE, check.names = FALSE)
  rows <- lapply(seq_len(nrow(df)), function(i) unname(lapply(df, function(col) col[[i]])))
  list(caption = caption, head = as.list(names(df)), rows = rows, note = note)
}
# a two-column table of labeled values
.kv <- function(caption, ...) {
  a <- list(...)
  list(caption = caption, head = list("", ""), rows = lapply(names(a), function(k) list(k, a[[k]])), kv = TRUE)
}

# numbers from a column, with a plain message when a column holds text
.num <- function(x, name = "This column") {
  if (is.null(x)) stop(name, " is empty.")
  if (!is.numeric(x)) {
    y <- suppressWarnings(as.numeric(as.character(x)))
    bad <- !is.na(x) & x != "" & is.na(y)
    if (any(bad)) stop(name, " has values that are not numbers, such as \"", as.character(x[bad][1]), "\".")
    x <- y
  }
  x[!is.na(x)]
}
.txt <- function(x) { x <- as.character(x); x[!is.na(x) & x != ""] }

# quartiles and percentiles: L = n p / 100; whole L averages positions L and L + 1, otherwise round L up (R's type 2)
.pct <- function(x, p) unname(quantile(x, p / 100, type = 2, names = FALSE))

.modes <- function(x) {
  if (!length(x)) return("")
  tb <- table(x)
  if (max(tb) == 1) return("No mode")
  m <- names(tb)[tb == max(tb)]
  if (is.numeric(x)) m <- format(sort(as.numeric(m)), digits = 15, trim = TRUE)
  paste(m, collapse = ", ")
}

# summary statistics for one set of numbers, in the order the page asks for
.stat_names <- c(n = "n", mean = "Mean", variance = "Variance", sd = "Std. dev.", se = "Std. error",
  median = "Median", range = "Range", min = "Min", max = "Max", q1 = "Q1", q3 = "Q3", iqr = "IQR",
  mode = "Mode", sum = "Sum", sumsq = "Sum of squares", cv = "Coef. of variation (%)", unalikeability = "Unalikeability")
.describe <- function(x, stats, pcts = numeric(0)) {
  n <- length(x)
  one <- function(s) switch(s,
    n = n, mean = mean(x), variance = if (n > 1) var(x) else NA, sd = if (n > 1) sd(x) else NA,
    se = if (n > 1) sd(x) / sqrt(n) else NA, median = median(x), range = diff(range(x)),
    min = min(x), max = max(x), q1 = .pct(x, 25), q3 = .pct(x, 75), iqr = .pct(x, 75) - .pct(x, 25),
    mode = .modes(x), sum = sum(x), sumsq = sum(x^2), cv = 100 * sd(x) / mean(x),
    unalikeability = { p <- table(x) / n; 1 - sum(p^2) }, NA)
  out <- lapply(stats, one)
  names(out) <- .stat_names[stats]
  if (length(pcts)) { pv <- lapply(pcts, function(p) .pct(x, p)); names(pv) <- paste0("P", format(pcts, trim = TRUE)); out <- c(out, pv) }
  out
}

# graphics defaults and colors
.ink <- "#1b2a41"; .pine <- "#1f5e4a"; .leaf <- "#8fc1ad"; .hi <- "#f2cf4a"; .clay <- "#b5532a"
.wb_par <- function(...) { par(mar = c(4.4, 4.6, 2.8, 1.2), las = 1, bty = "l", col.axis = .ink, col.lab = .ink, col.main = .ink, fg = .ink, cex.main = 1.05, font.main = 1); if (length(list(...))) par(...); invisible(NULL) }
.wb_pal <- function(k) rep(c("#8fc1ad", "#f2cf4a", "#9db4d6", "#d9a47f", "#c3b1d9", "#b9c97a", "#e8a3b5", "#a7d3e0"), length.out = k)

# draw a density or probability curve and shade regions
# dist: "norm", "t", "chisq", "f", "unif", "exp"; pars: named list of parameters
.wb_dens <- function(dist, pars) switch(dist,
  norm = function(x) dnorm(x, pars$mean, pars$sd), t = function(x) dt(x, pars$df),
  chisq = function(x) dchisq(x, pars$df), f = function(x) df(x, pars$df1, pars$df2),
  unif = function(x) dunif(x, pars$min, pars$max), exp = function(x) dexp(x, pars$rate))
.wb_quant <- function(dist, pars, p) switch(dist,
  norm = qnorm(p, pars$mean, pars$sd), t = qt(p, pars$df), chisq = qchisq(p, pars$df),
  f = qf(p, pars$df1, pars$df2), unif = qunif(p, pars$min, pars$max), exp = qexp(p, pars$rate))
.wb_curve <- function(dist, pars, regions = list(), marks = numeric(0), main = "", xlab = "X") {
  f <- .wb_dens(dist, pars)
  lo <- .wb_quant(dist, pars, 0.0005); hi <- .wb_quant(dist, pars, 0.9995)
  if (dist == "unif") { w <- pars$max - pars$min; lo <- pars$min - 0.1 * w; hi <- pars$max + 0.1 * w }
  if (dist %in% c("chisq", "f", "exp")) lo <- 0
  fin <- marks[is.finite(marks)]
  if (length(fin)) { lo <- min(lo, fin); hi <- max(hi, fin) }
  .wb_par()
  xs <- seq(lo, hi, length.out = 600)
  ys <- f(xs); ys[!is.finite(ys)] <- NA
  top <- max(ys, na.rm = TRUE); if (!is.finite(top) || top > 50) top <- quantile(ys, 0.98, na.rm = TRUE)
  plot(xs, ys, type = "n", ylim = c(0, top * 1.08), xlab = xlab, ylab = "Density", main = main, yaxs = "i")
  for (r in regions) {
    a <- max(r[1], lo); b <- min(r[2], hi)
    if (b > a) { sx <- seq(a, b, length.out = 300); sy <- f(sx); sy[!is.finite(sy)] <- top * 1.08
      polygon(c(a, sx, b), c(0, sy, 0), col = .hi, border = NA)
      polygon(c(a, sx, b), c(0, sy, 0), density = 14, angle = 45, col = "#6b5200", border = NA, lwd = 1.2) }
  }
  lines(xs, ys, lwd = 2, col = .pine)
  abline(h = 0, col = .ink)
  if (length(fin)) abline(v = fin, lty = 2, col = .ink)
}
# bars for a discrete distribution with highlighted values
.wb_bars <- function(xs, ps, on, main = "", xlab = "X") {
  .wb_par()
  plot(xs, ps, type = "h", lwd = max(2, min(14, 300 / length(xs))), lend = 1, col = ifelse(on, .clay, "#5f8a78"),
       ylim = c(0, max(ps) * 1.12), yaxs = "i", xlab = xlab, ylab = "Probability", main = main)
  if (any(on)) points(xs[on], ps[on], pch = 25, bg = .clay, col = .ink, cex = 1.1)
  abline(h = 0, col = .ink)
}
# the P-value region of a test drawn on its sampling distribution (optional teaching aid)
.wb_pshade <- function(dist, pars, stat, alt, main = "") {
  cdf <- switch(dist, norm = pnorm(stat), t = pt(stat, pars$df), chisq = pchisq(stat, pars$df), f = pf(stat, pars$df1, pars$df2))
  if (alt == "less") reg <- list(c(-Inf, stat)) else if (alt == "greater") reg <- list(c(stat, Inf)) else if (dist %in% c("norm", "t")) {
    reg <- list(c(-Inf, -abs(stat)), c(abs(stat), Inf))
  } else if (cdf < 0.5) {
    reg <- list(c(-Inf, stat), c(.wb_quant(dist, pars, 1 - cdf), Inf))
  } else reg <- list(c(-Inf, .wb_quant(dist, pars, 1 - cdf)), c(stat, Inf))
  .wb_curve(dist, pars, reg, marks = stat, main = main, xlab = "Test statistic")
}

# send a result to the sheet from the R console
.sheet_out <- NULL
to_sheet <- function(x, name = deparse(substitute(x))) { .sheet_out <<- list(name = name, values = as.list(as.character(x))); invisible(x) }
