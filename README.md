# Stats Workbench

[![Open Stats Workbench](https://img.shields.io/badge/open-Stats%20Workbench-1f5e4a?style=for-the-badge)](https://kishmath-sys.github.io/stats-workbench/)

[![Tests](https://github.com/kishmath-sys/stats-workbench/actions/workflows/tests.yml/badge.svg)](https://github.com/kishmath-sys/stats-workbench/actions/workflows/tests.yml)
[![License: GPL v3](https://img.shields.io/badge/license-GPL--3.0--or--later-1b2a41)](LICENSE)
[![R 4.6 via webR](https://img.shields.io/badge/R-4.6%20via%20webR-276DC3)](https://docs.r-wasm.org/webr/latest/)
[![Accessibility target: WCAG 2.2 AA](https://img.shields.io/badge/accessibility%20target-WCAG%202.2%20AA-1f5e4a)](docs/DESIGN.md#accessibility)

A free statistics workbench for introductory statistics courses. Students type or paste data into a sheet, choose a method, and R does the calculations inside the web browser. There is no server, no account and no install, and the data never leaves the student's device.

It runs R through [webR](https://docs.r-wasm.org/webr/latest/), which is R compiled to WebAssembly.

![Stats Workbench with a data sheet, the one-mean t test form and results](docs/screenshot.png)

## Try it

- **Online:** open **https://kishmath-sys.github.io/stats-workbench/**. The first start downloads R (about 20 MB); later starts are quicker.
- **From a download:** download this repository and open `index.html` in a current browser. Opened this way, the page downloads R from the webR site the first time, which needs an internet connection.

Current version: **1.0.0**. See [CHANGELOG.md](CHANGELOG.md).

## What it does

| Group | Methods |
|---|---|
| Data tools | Calculate with a formula, Sort, Recode values, Bin into classes, Standardize, Rank, Random sample, Simulate data, Stack columns, Split by group, Number sequence, Row statistics |
| Describe data | Summary statistics, Frequency table, Two-way table, Correlation matrix |
| Graphs | Histogram, Dotplot, Stem-and-leaf plot, Boxplot, Bar chart, Pie chart, Scatterplot, Normal probability plot, Time series plot |
| Distributions | Normal, t, Chi-square, F, Binomial, Poisson, Uniform, Exponential, Discrete (your own table) |
| Means | One mean: t; One mean: z (σ known); Two means: independent t; Two means: z (σ known); Paired means: t |
| Proportions | One proportion; Two proportions |
| Variances | One variance: chi-square; Two variances: F |
| Nonparametric | Sign test, Wilcoxon signed-rank, Mann-Whitney, Kruskal-Wallis |
| Regression and correlation | Simple linear regression, Multiple regression, Correlation test |
| ANOVA | One-way, Two-way |
| Chi-square tests | Goodness of fit, Independence (two-way table) |
| Sample size | For a proportion, For a mean |
| R | Run R code |

Most methods accept raw data from the sheet or summary statistics. Data methods can also use only some rows or separate results by a group column. Cells that start with `=` are R formulas, for example `=mean(Height)`.

Each result shows the full output and can be edited and run again. A Show R code button reveals the plain R commands that produced it.

## Designed for teaching

The tool is meant for students who are learning statistics, so it leaves the thinking to them:

- **Choosing a method:** methods are listed by name. Nothing picks the method from a description of the problem.
- **Hypotheses:** students type the value in H0 and choose the symbol in HA. Both start blank, and HA repeats the H0 value beside the symbol.
- **Probabilities:** students choose the form of the statement, such as P(X ≤ x), P(X > x) or P(a ≤ X ≤ b), and enter the values.
- **Output:** results are full tables with nothing highlighted. There are no interpretation sentences and no reject or fail-to-reject statements.
- **Raw data or summary statistics:** students decide which one a problem gives.
- **Graph aids:**
  - Probability results show a shaded curve.
  - A histogram can show a normal curve.
  - A test can show its P-value region. This is off by default.

## How the numbers are computed

These are the conventions most introductory courses use:

- **Quartiles and percentiles:** L = n·p/100. When L is a whole number, average the values in positions L and L + 1; otherwise round L up. This is R's `quantile(type = 2)`.
- **Boxplots:** drawn from those quartiles, with optional fences for outliers.
- **Frequency classes:** each class includes its lower limit, written [lower, upper).
- **One proportion:** the test uses p from H0 in the standard error. The interval is p̂ ± z·√(p̂(1 − p̂)/n). An exact binomial option is also available.
- **Two proportions:** the test pools the samples when H0 is p₁ − p₂ = 0. The interval does not pool.
- **Two means:** unpooled (Welch) by default, with an option to pool variances.
- **Two-sided chi-square and F tests:** the P-value is twice the smaller tail.
- **Sample sizes:** always rounded up.
- **Display:** 8 significant digits. P-values show 4 decimals, or <0.0001 when smaller. Both can be changed in Settings.

## Opening it with data from another page

A course page or worksheet can link to Stats Workbench with data already loaded:

```
index.html#data=Height:61,64,70,68&title=Worksheet%201&method=summary&select=Height
```

- **`data=Name:v1,v2,…`** adds a column. Repeat it for more columns.
- **`method`** opens a method, using its id (for example `summary`, `freq`, `hist`, `box`, `t1`, `p1` or `d_norm`).
- **`select`** chooses the column.
- **`set=field:value`** fills in other fields.

Students see what was loaded and can undo it.

## Publish your own copy with GitHub Pages

1. Fork this repository, or put these files in a repository of your own.
2. In the repository, open **Settings**, then **Pages**. Under Build and deployment, choose **Deploy from a branch**, pick your main branch and the root folder, and save.
3. After a minute the site is at `https://<your-account>.github.io/<repository-name>/`.

The `webr` folder holds the R runtime, so the hosted site loads R from itself rather than from another site. The empty `.nojekyll` file makes GitHub Pages serve every file as is.

To run it offline on your own computer, serve the folder with any local web server, for example `python3 -m http.server`, and open `http://localhost:8000`.

## Privacy

- **Data:** everything runs in the browser and nothing is sent to a server. The sheet and form settings are saved in the browser's local storage on that device.
- **Outside connections:** the only one is downloading R from `webr.r-wasm.org`, and only when the page is opened directly as a file instead of from a web site.

## Accessibility

The target is WCAG 2.2 level AA. The checks done so far are listed in [docs/DESIGN.md](docs/DESIGN.md#accessibility). It has not yet been tested with screen readers such as NVDA, JAWS or VoiceOver, so reports and fixes are welcome.

## Working on the code

| Path | What it is |
|---|---|
| `src/shell.html` | Page structure |
| `src/app.css` | Styles |
| `src/app.js` | Sheet, method forms, the R runner and results |
| `src/methods.js` | One entry per method: its form fields and the R code it writes |
| `src/helpers.R` | R functions loaded at start: the percentile rule, graph helpers and the result writer |
| `build.py` | Builds `index.html` from `src/` |
| `tests/` | Runs the methods through R in Node and compares with values from SciPy |
| `webr/` | The R runtime (webR 0.6.1, R 4.6.0) |

After changing anything in `src/`, rebuild with:

```
python3 build.py
```

To run the tests (Node 18 or newer):

```
cd tests
npm install
npm test
```

`tests/make_expected.py` regenerates the expected values with NumPy and SciPy, so the test answers do not come from R itself. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to add a method.

GitHub runs the same tests automatically on every change (`.github/workflows/tests.yml`).

## License

Copyright (C) 2026 Stats Workbench contributors.

Stats Workbench is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. It is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See [LICENSE](LICENSE) for the full text.

The `webr` folder contains R and webR, which come with their own licenses. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
