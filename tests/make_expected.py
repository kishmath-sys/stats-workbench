#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Write tests/cases.json: invented data sets, form settings for each method, and expected
values computed independently with NumPy and SciPy (not with R).

Run: python3 tests/make_expected.py   (needs numpy and scipy)
"""
import json
import math
import pathlib

import numpy as np
from scipy import stats

HERE = pathlib.Path(__file__).resolve().parent

# ---------------------------------------------------------------- invented data
SCORES = [62, 71, 58, 80, 77, 69, 74, 85, 66, 73, 79, 70]
G1 = [12.1, 14.3, 11.8, 15.2, 13.7, 12.9, 14.8, 13.3, 12.4, 15.9]
G2 = [10.9, 12.2, 11.4, 13.1, 10.6, 12.8, 11.9, 12.5]
BEFORE = [148, 152, 139, 160, 155, 143, 150, 158]
AFTER = [144, 150, 140, 153, 149, 141, 147, 151]
X = [1.2, 2.5, 3.1, 4.0, 4.8, 5.5, 6.3, 7.1, 8.0, 8.8]
Y = [3.9, 6.1, 6.8, 8.9, 9.7, 11.6, 12.4, 14.8, 15.9, 17.6]
A3 = [21, 25, 19, 23, 27, 22]
B3 = [26, 29, 24, 31, 28, 27]
C3 = [20, 18, 23, 21, 19, 22]
PLACES = ["Home", "Library", "Cafe", "Home", "Lab", "Home", "Library", "Cafe", "Home", "Library"]
OBS = [18, 25, 22, 35]
VALUES = [0, 1, 2, 3, 4]
PROBS = [0.10, 0.25, 0.35, 0.20, 0.10]
AGES = [17, 19, 22, 24, 25, 31, 33, 38, 41, 46, 52, 58, 63]


def pct2(x, p):
    """Percentile rule: L = n p / 100; whole L averages positions L and L + 1, otherwise round L up."""
    s = sorted(x)
    n = len(s)
    L = n * p / 100
    if abs(L - round(L)) < 1e-12:
        L = int(round(L))
        return (s[L - 1] + s[L]) / 2 if L < n else s[-1]
    return s[math.ceil(L) - 1]


def tail(dist_cdf_val, alt):
    """P-value from the left-tail probability of the statistic."""
    if alt == "lt":
        return dist_cdf_val
    if alt == "gt":
        return 1 - dist_cdf_val
    return 2 * min(dist_cdf_val, 1 - dist_cdf_val)


cases = []


def add(method, v, expect, data=None, label=""):
    cases.append({"m": method, "label": label, "data": data, "v": v, "expect": expect})


# ---------------------------------------------------------------- describe
x = np.array(SCORES, float)
add("summary", {"cs": ["Score"], "st_n": True, "st_mean": True, "st_variance": True, "st_sd": True, "st_se": True,
                "st_median": True, "st_min": True, "st_max": True, "st_q1": True, "st_q3": True, "st_range": True, "st_mode": False},
    {"n": 12, "Mean": x.mean(), "Variance": x.var(ddof=1), "Std. dev.": x.std(ddof=1), "Std. error": x.std(ddof=1) / math.sqrt(12),
     "Median": float(np.median(x)), "Min": 58, "Max": 85, "Q1": pct2(SCORES, 25), "Q3": pct2(SCORES, 75), "Range": 27},
    {"Score": SCORES}, "one column")
add("summary", {"cs": ["Score"], "st_q1": True, "st_q3": True, "pcts": "10, 90"},
    {"Q1": pct2(AGES, 25), "Q3": pct2(AGES, 75), "P10": pct2(AGES, 10), "P90": pct2(AGES, 90)}, {"Score": AGES}, "percentile rule")

ages = np.array(AGES)
counts = [int(((ages >= lo) & (ages < lo + 15)).sum()) for lo in (15, 30, 45, 60)]
add("freq", {"c": "Ages", "fs_count": True, "fs_rel": True, "bin": True, "start": "15", "width": "15"},
    {"[15,30) | Frequency": counts[0], "[30,45) | Frequency": counts[1], "[45,60) | Frequency": counts[2], "[60,75) | Frequency": counts[3],
     "[15,30) | Relative frequency": counts[0] / len(AGES)}, {"Ages": AGES}, "classes")
add("freq", {"c": "Place", "fs_count": True, "fs_rel": True},
    {"Home | Frequency": 4, "Library | Frequency": 3, "Cafe | Relative frequency": 0.2}, {"Place": PLACES}, "categories")

table = np.array([[20, 30, 10], [25, 15, 20]])
chi2, p, dof, _ = stats.chi2_contingency(table, correction=False)
add("twoway", {"src": "sum", "counts": "20 30 10\n25 15 20", "test": True}, {"Chi-square": chi2, "DF": dof, "P-value": p}, None, "chi-square test")

r = stats.pearsonr(X, Y)
add("corr", {"cs": ["X", "Y"]}, {"X | Y": r.statistic}, {"X": X, "Y": Y})

# ---------------------------------------------------------------- means
t1 = stats.ttest_1samp(SCORES, 70, alternative="greater")
add("t1", {"src": "data", "c": "Score", "perform": "test", "h0": "70", "alt": "gt"},
    {"t": t1.statistic, "P-value": t1.pvalue, "DF": 11}, {"Score": SCORES}, "test")
se = x.std(ddof=1) / math.sqrt(12)
tc = stats.t.ppf(0.95, 11)
add("t1", {"src": "data", "c": "Score", "perform": "ci", "level": "0.90"},
    {"Lower limit": x.mean() - tc * se, "Upper limit": x.mean() + tc * se}, {"Score": SCORES}, "interval")
# summary statistics input
tt = (87.3 - 90) / (13.4 / math.sqrt(35))
add("t1", {"src": "sum", "xbar": "87.3", "s": "13.4", "n": "35", "perform": "test", "h0": "90", "alt": "ne"},
    {"t": tt, "P-value": 2 * stats.t.cdf(-abs(tt), 34)}, None, "summary statistics")
z = (105 - 100) / (15 / 6)
add("z1", {"src": "sum", "xbar": "105", "n": "36", "sigma": "15", "perform": "test", "h0": "100", "alt": "gt"},
    {"z": z, "P-value": stats.norm.sf(z)}, None)

welch = stats.ttest_ind(G1, G2, equal_var=False, alternative="two-sided")
g1, g2 = np.array(G1), np.array(G2)
v1, v2 = g1.var(ddof=1) / len(G1), g2.var(ddof=1) / len(G2)
dfw = (v1 + v2) ** 2 / (v1 ** 2 / (len(G1) - 1) + v2 ** 2 / (len(G2) - 1))
add("t2", {"src": "data", "c1": "Group 1", "c2": "Group 2", "perform": "test", "h0": "0", "alt": "ne"},
    {"t": welch.statistic, "P-value": welch.pvalue, "DF": dfw}, {"Group 1": G1, "Group 2": G2}, "Welch")
pooled = stats.ttest_ind(G1, G2, equal_var=True, alternative="greater")
add("t2", {"src": "data", "c1": "Group 1", "c2": "Group 2", "pool": True, "perform": "test", "h0": "0", "alt": "gt"},
    {"t": pooled.statistic, "P-value": pooled.pvalue, "DF": len(G1) + len(G2) - 2}, {"Group 1": G1, "Group 2": G2}, "pooled")
d = g1.mean() - g2.mean()
tcw = stats.t.ppf(0.975, dfw)
add("t2", {"src": "data", "c1": "Group 1", "c2": "Group 2", "perform": "ci", "level": "0.95"},
    {"Lower limit": d - tcw * math.sqrt(v1 + v2), "Upper limit": d + tcw * math.sqrt(v1 + v2)}, {"Group 1": G1, "Group 2": G2}, "Welch interval")

pr = stats.ttest_rel(BEFORE, AFTER, alternative="greater")
add("paired", {"c1": "Before", "c2": "After", "perform": "test", "h0": "0", "alt": "gt"},
    {"t": pr.statistic, "P-value": pr.pvalue, "DF": 7}, {"Before": BEFORE, "After": AFTER})

# ---------------------------------------------------------------- proportions
ph = 132 / 400
z = (ph - 0.30) / math.sqrt(0.30 * 0.70 / 400)
add("p1", {"src": "sum", "x": "132", "n": "400", "method": "z", "perform": "test", "h0": "0.30", "alt": "gt"},
    {"z": z, "P-value": stats.norm.sf(z)}, None, "test uses p0")
zc = stats.norm.ppf(0.975)
add("p1", {"src": "sum", "x": "132", "n": "400", "method": "z", "perform": "ci", "level": "0.95"},
    {"Lower limit": ph - zc * math.sqrt(ph * (1 - ph) / 400), "Upper limit": ph + zc * math.sqrt(ph * (1 - ph) / 400)}, None, "Wald interval")
p1, p2 = 58 / 120, 45 / 130
pbar = (58 + 45) / 250
z = (p1 - p2) / math.sqrt(pbar * (1 - pbar) * (1 / 120 + 1 / 130))
add("p2", {"src": "sum", "x1": "58", "n1": "120", "x2": "45", "n2": "130", "perform": "test", "h0": "0", "alt": "ne"},
    {"z": z, "P-value": 2 * stats.norm.sf(abs(z))}, None, "pooled test")
seu = math.sqrt(p1 * (1 - p1) / 120 + p2 * (1 - p2) / 130)
zc = stats.norm.ppf(0.995)
add("p2", {"src": "sum", "x1": "58", "n1": "120", "x2": "45", "n2": "130", "perform": "ci", "level": "0.99"},
    {"Lower limit": p1 - p2 - zc * seu, "Upper limit": p1 - p2 + zc * seu}, None, "unpooled interval")

# ---------------------------------------------------------------- variances
s2 = 6.2 ** 2
chi = 24 * s2 / 25
add("v1", {"src": "sum", "have": "sd", "s": "6.2", "n": "25", "perform": "test", "h0": "25", "alt": "gt"},
    {"Chi-square": chi, "P-value": stats.chi2.sf(chi, 24)}, None, "test")
add("v1", {"src": "sum", "have": "sd", "s": "6.2", "n": "25", "perform": "ci", "level": "0.90"},
    {"Lower limit": 24 * s2 / stats.chi2.ppf(0.95, 24), "Upper limit": 24 * s2 / stats.chi2.ppf(0.05, 24)}, None, "interval")
F = g1.var(ddof=1) / g2.var(ddof=1)
add("v2", {"src": "data", "c1": "Group 1", "c2": "Group 2", "perform": "test", "h0": "1", "alt": "ne"},
    {"F": F, "P-value": tail(stats.f.cdf(F, len(G1) - 1, len(G2) - 1), "ne")}, {"Group 1": G1, "Group 2": G2}, "two-sided")

# ---------------------------------------------------------------- nonparametric (data without ties)
above = sum(1 for v in SCORES if v > 68)
below = sum(1 for v in SCORES if v < 68)
add("sign", {"c": "Score", "h0": "68", "alt": "gt"},
    {"Above": above, "Below": below, "P-value": stats.binomtest(above, above + below, 0.5, alternative="greater").pvalue}, {"Score": SCORES})
mw = stats.mannwhitneyu(G1, G2, alternative="two-sided", method="exact")
add("ranksum", {"src": "data", "c1": "Group 1", "c2": "Group 2", "h0": "0", "alt": "ne"},
    {"W": mw.statistic, "P-value": mw.pvalue}, {"Group 1": G1, "Group 2": G2})
kw = stats.kruskal(G1, G2, A3)
add("kw", {"src": "data", "cs": ["Group 1", "Group 2", "Third"]}, {"Chi-square": kw.statistic, "P-value": kw.pvalue},
    {"Group 1": G1, "Group 2": G2, "Third": A3})

# ---------------------------------------------------------------- regression, ANOVA, chi-square
lr = stats.linregress(X, Y)
n = len(X)
xb = np.mean(X)
sxx = sum((xi - xb) ** 2 for xi in X)
resid = np.array(Y) - (lr.intercept + lr.slope * np.array(X))
s = math.sqrt((resid ** 2).sum() / (n - 2))
x0 = 5.0
yhat = lr.intercept + lr.slope * x0
tq = stats.t.ppf(0.975, n - 2)
se_mean = s * math.sqrt(1 / n + (x0 - xb) ** 2 / sxx)
se_pred = s * math.sqrt(1 + 1 / n + (x0 - xb) ** 2 / sxx)
add("reg", {"x": "X", "y": "Y", "alt": "ne", "xnew": "5", "level": "0.95"},
    {"Slope | Estimate": lr.slope, "Intercept | Estimate": lr.intercept, "r": lr.rvalue, "Std. error of the estimate (s)": s,
     "Slope | t": lr.slope / lr.stderr, "5 | Predicted Y": yhat, "5 | CI lower": yhat - tq * se_mean, "5 | PI upper": yhat + tq * se_pred},
    {"X": X, "Y": Y})
ct = stats.pearsonr(X, Y, alternative="greater")
add("corrtest", {"x": "X", "y": "Y", "alt": "gt"}, {"r": ct.statistic, "P-value": ct.pvalue}, {"X": X, "Y": Y})
an = stats.f_oneway(A3, B3, C3)
add("anova1", {"src": "data", "cs": ["A", "B", "C"]}, {"Between groups | F": an.statistic, "Between groups | P-value": an.pvalue},
    {"A": A3, "B": B3, "C": C3})
gf = stats.chisquare(OBS)
add("gof", {"obs": "Observed", "expk": "equal"}, {"Chi-square": gf.statistic, "P-value": gf.pvalue, "DF": 3}, {"Observed": OBS})

# ---------------------------------------------------------------- distributions
add("d_norm", {"mean": "100", "sd": "15", "find": "p", "op": "le", "a": "120"}, {"P(X ≤ 120)": stats.norm.cdf(120, 100, 15)})
add("d_norm", {"mean": "0", "sd": "1", "find": "p", "op": "between", "a": "-1.2", "b": "0.8"}, {"P(-1.2 ≤ X ≤ 0.8)": stats.norm.cdf(0.8) - stats.norm.cdf(-1.2)})
add("d_norm", {"mean": "0", "sd": "1", "find": "x", "qside": "ge", "qp": "0.05"}, {"x": stats.norm.isf(0.05)}, None, "cutoff")
add("d_t", {"df": "15", "find": "x", "qside": "ge", "qp": "0.025"}, {"x": stats.t.isf(0.025, 15)}, None, "cutoff")
add("d_chisq", {"df": "10", "find": "p", "op": "gt", "a": "18.3"}, {"P(X > 18.3)": stats.chi2.sf(18.3, 10)})
add("d_f", {"df1": "4", "df2": "20", "find": "p", "op": "ge", "a": "2.9"}, {"P(X ≥ 2.9)": stats.f.sf(2.9, 4, 20)})
add("d_binom", {"size": "12", "prob": "0.35", "find": "p", "op": "eq", "a": "5"}, {"P(X = 5)": stats.binom.pmf(5, 12, 0.35)})
add("d_binom", {"size": "12", "prob": "0.35", "find": "p", "op": "lt", "a": "5"}, {"P(X < 5)": stats.binom.cdf(4, 12, 0.35)})
add("d_binom", {"size": "12", "prob": "0.35", "find": "p", "op": "between", "a": "3", "b": "6"}, {"P(3 ≤ X ≤ 6)": stats.binom.cdf(6, 12, 0.35) - stats.binom.cdf(2, 12, 0.35)})
add("d_pois", {"lambda": "4.2", "find": "p", "op": "ge", "a": "6"}, {"P(X ≥ 6)": stats.poisson.sf(5, 4.2)})
vals, probs = np.array(VALUES), np.array(PROBS)
mu = (vals * probs).sum()
add("discrete", {"xs": "Value", "ps": "Probability"}, {"Mean": mu, "Std. dev.": math.sqrt(((vals - mu) ** 2 * probs).sum())}, {"Value": VALUES, "Probability": PROBS})

# ---------------------------------------------------------------- sample size
add("ssp", {"level": "0.95", "me": "0.03", "phat": "0.5"}, {"Required sample size": math.ceil(stats.norm.ppf(0.975) ** 2 * 0.25 / 0.03 ** 2)})
add("ssm", {"level": "0.99", "me": "2", "sigma": "12"}, {"Required sample size": math.ceil((stats.norm.ppf(0.995) * 12 / 2) ** 2)})

# ---------------------------------------------------------------- errors a student should see
add("summary", {"cs": ["Place"], "st_mean": True}, {"error": "not numbers"}, {"Place": PLACES}, "text column")

out = HERE / "cases.json"
out.write_text(json.dumps(cases, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
print(f"Wrote {len(cases)} cases to {out}")
