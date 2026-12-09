# Contributing

Thank you for helping. A few rules keep the project useful for classes and free for everyone.

## Ground rules

- **Teaching first.** A new feature should not make a statistical decision for the student. That includes choosing a method, writing hypotheses, interpreting a result, or picking the correct tail. See the principles in [docs/DESIGN.md](docs/DESIGN.md).
- **Your own work only.** Do not copy code, wording, screenshots, icons or data from textbooks or commercial software. Invent example data.
- **Accessible.** New controls need visible labels, keyboard access, at least 3:1 contrast for borders and 4.5:1 for text, and targets of at least 24 by 24 pixels.
- **Base R only.** Methods use the packages that come with R, so nothing extra has to be downloaded.

## Adding a method

1. Add an entry in `src/methods.js` with `def({ id, group, name, find, fields, gen })`. Copy a similar method as a starting point.
2. In `gen`, put the R a student could run in `pre`, friendly checks in `check`, and the collection of results into `.res` in `res`. Use `.kv()` for a list of labeled values, `.tab()` for a table and `.p()` to mark a P-value.
3. Add a test case in `tests/make_expected.py`, with the expected values computed by SciPy or by hand, not by R. Then run `python3 tests/make_expected.py`.
4. Rebuild and test:

   ```
   python3 build.py
   cd tests && npm install && npm test
   ```

5. Open `index.html` through a local web server, try the method with the keyboard only, and check the result at a narrow window width.

## Reporting a problem

Please include:
- the method
- the data, or a small invented version of it
- what you expected
- what the tool showed
