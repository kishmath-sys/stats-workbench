#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Build index.html from the files in src/. Run: python3 build.py"""
import pathlib

root = pathlib.Path(__file__).resolve().parent
src = root / "src"
page = (src / "shell.html").read_text(encoding="utf-8")
parts = {"/*STYLES*/": "app.css", "/*RHELPERS*/": "helpers.R", "/*METHODS*/": "methods.js", "/*APP*/": "app.js"}
for marker, name in parts.items():
    body = (src / name).read_text(encoding="utf-8")
    if "</script" in body.lower():
        raise SystemExit(f"{name} must not contain a closing script tag")
    if marker not in page:
        raise SystemExit(f"{marker} is missing from shell.html")
    page = page.replace(marker, body.rstrip())
(root / "index.html").write_text(page, encoding="utf-8")
print(f"Wrote index.html ({len(page):,} characters)")
