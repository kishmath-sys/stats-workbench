# Design notes

## Purpose

Stats Workbench gives introductory statistics students a free tool for the calculations a course needs, from summary statistics to regression and ANOVA, with R doing the math. It is meant to support learning, so the interface leaves the statistical decisions to the student.

## Teaching principles

1. **Students choose the method.** The method list is organized by statistical method, and the filter box matches method names only. Nothing turns a word problem into a method.
2. **Students write the hypotheses.** The H0 value starts blank and the HA symbol starts on Choose. HA repeats the H0 value in a read-only box so the pair reads as a complete statement. The regression slope and correlation tests use the same block with H0 fixed at 0.
3. **Students write the probability statement.** Probability tools ask for the form of the statement (X = x, X ≤ x, X < x, X ≥ x, X > x or a ≤ X ≤ b) and the values. Cutoffs are found from P(X ≤ x) = p or P(X ≥ x) = p, so a central area has to be turned into a tail area first.
4. **Results are complete and neutral.** Every result shows the full table with nothing highlighted. There are no interpretation sentences and no decisions about H0.
5. **The student decides what the problem gives.** Each method offers raw data or summary statistics.
6. **A few things are deliberately left to the student:**
   - Sample size asks for the margin of error, not the interval width.
   - The variance interval gives limits for σ², so students take square roots for σ.
7. **Visual checks:**
   - Probability results show a shaded curve.
   - Histograms can add a normal curve.
   - Tests can show the P-value region on a curve. This is off by default.

## Interface

- **Sheet:**
  - Columns are A, B, C until named in the name row.
  - Typing, pasting from a spreadsheet and opening CSV files all work.
  - Undo and redo cover every change.
  - Cells starting with `=` are R formulas.
- **Methods:** a list grouped by method on the right. Opening a method shows its form. Run sends it to R.
- **Results:** a running list under the sheet, newest first.
  - Each result has Edit, Show R code, Copy, Save graph and Remove.
  - A list of labeled values spreads across columns to use the width.
  - Summary statistics for one column become a compact grid. For several columns, each column is one row.
  - Graphs sit beside the numbers when there is room.
- **Look:** a pale green grid like engineering paper, navy text, dark green actions, and yellow for the current cell and shaded areas.

## How a method works

Each entry in `src/methods.js` has:

- `id`, `group`, `name` and `find` (extra words for the filter box)
- `fields`: the form, built from small helpers (`col`, `cols`, `num`, `text`, `sel`, `seg`, `chk`, `hyp`, `when` and so on)
- `gen(values)`: returns the R code, in parts
  - `pre`: plain R a student could run, shown under Show R code
  - `check`: hidden checks that give clear error messages, such as "This column has values that are not numbers"
  - `res`: hidden code that collects the numbers into `.res`

When a method runs, the page:

1. Sends the sheet to R. Each used column becomes a variable and a column of the data frame `data`.
2. Runs the parts inside `tryCatch`.
3. Reads `.res` back as JSON, written by `.wb_json()` in `src/helpers.R`.
4. Formats the numbers.
5. Turns R graphs into images, each with a text description and a Graph data table.

## Computation conventions

| Topic | Rule |
|---|---|
| Quartiles and percentiles | `quantile(type = 2)`: L = n·p/100; whole L averages positions L and L + 1, otherwise round L up |
| Boxplot | Drawn with `bxp()` from those quartiles. Fences are optional and off by default. |
| Frequency classes | `cut(right = FALSE)`: [lower, upper) |
| One proportion | The z test uses p₀ in the standard error. Wald interval. Exact binomial option. |
| Two proportions | Pooled test when H0 is a difference of 0. Unpooled interval. |
| Two means | Welch by default, with a pooled option |
| Two-sided chi-square and F tests | 2 × the smaller tail |
| Display | 8 significant digits. P-values to 4 decimals, or <0.0001. |

## Accessibility

The target is WCAG 2.2 level AA. These checks were done:

- **Automated:** axe-core, covering WCAG 2.0, 2.1 and 2.2 A and AA plus best practices. It found nothing on the start screen, a method form, results with graphs, the settings dialog and the phone layout, including with the sheet scrolled.
- **Checked by script:**
  - keyboard-only use: load data, open a method, fill it in, run it, with focus moving to the result
  - focus not hidden under the sheet's sticky headers (2.4.11)
  - resizing without dragging, using the Taller sheet and Taller results buttons (2.5.7)
  - reflow at 320 px and 200% zoom (1.4.10, 1.4.4)
  - text spacing (1.4.12)
  - contrast of text and control borders (1.4.3, 1.4.11)
- **Other measures:**
  - Selected options show a check mark, not color alone.
  - Shaded graph areas are hatched.
  - Highlighted probability bars carry a marker.
  - Sample data loads with a button rather than when the menu changes.
- **Still to do:** testing with NVDA, JAWS and VoiceOver, and with Windows high contrast mode.
