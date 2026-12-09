# Third-party notices

Stats Workbench's own code is licensed under the GNU General Public License version 3 or later (see `LICENSE`). The `webr` folder contains unmodified files from webR 0.6.1, which come with their own licenses.

## webR 0.6.1

- **Project:** https://github.com/r-wasm/webr
- **Release used:** the `webr` package version 0.6.1 on npm (https://www.npmjs.com/package/webr/v/0.6.1)
- **Source code for this release:** https://github.com/r-wasm/webr/tree/v0.6.1
- **License file:** `webr/LICENSE-webR.md`, copied unchanged from the release

| Files | License |
|---|---|
| `webr/webr.js`, `webr/webr-worker.js` | MIT License, Copyright (c) 2023 webR authors |
| `webr/R.js`, `webr/R.wasm`, `webr/libRblas.so`, `webr/libRlapack.so`, `webr/vfs/` | GNU GPL version 3. These are the webR binaries, which contain R and its libraries. |

## R 4.6.0

The webR binaries contain R 4.6.0, by the R Core Team and contributors worldwide.

- **Project:** https://www.r-project.org
- **License:** GNU GPL version 2 or version 3
- **Source code:** https://cran.r-project.org/src/base/R-4/

webR's license file lists the other components it includes or uses when building: PCRE2 (BSD), XZ Utils (public domain), libgfortran (GNU GPL), LLVM Flang (Apache 2.0), Dragonegg (GNU GPL v2), jsTree (MIT), xterm.js (MIT) and Noto Fonts (SIL Open Font License). Their source code is linked from `webr/LICENSE-webR.md`.

## Not included

- **Fonts:** no font files ship with Stats Workbench. The page uses fonts already installed on the device.
- **Data:** all sample data sets and test data are invented for this project.
