// SPDX-License-Identifier: GPL-3.0-or-later
// Runs each case in cases.json through the real method code and R (webR in Node),
// then compares R's numbers with the expected values from make_expected.py (SciPy).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { WebR } from 'webr';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, '..', 'src');
const require = createRequire(import.meta.url);
const webrDir = path.dirname(require.resolve('webr')) + path.sep;

globalThis.window = {};
const Methods = new Function(fs.readFileSync(path.join(src, 'methods.js'), 'utf8') + '\nreturn Methods;')();
const cases = JSON.parse(fs.readFileSync(path.join(here, 'cases.json'), 'utf8'));

const webR = new WebR({ baseUrl: webrDir });
await webR.init();
await webR.evalRVoid(fs.readFileSync(path.join(src, 'helpers.R'), 'utf8'));
await webR.evalRVoid('pdf(NULL)');

const isNum = (t) => /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(t);
function bind(cols) {
  if (!cols) return 'data <- data.frame()';
  const names = Object.keys(cols), n = Math.max(...names.map((k) => cols[k].length)), lines = [];
  names.forEach((k) => {
    const vals = cols[k].map(String), numeric = vals.every((v) => v === '' || isNum(v));
    const padded = vals.concat(Array(n - vals.length).fill(''));
    lines.push(`${Methods.rname(k)} <- c(${padded.map((v) => (v === '' ? 'NA' : numeric ? v : Methods.rstr(v))).join(', ')})`);
  });
  lines.push(`data <- data.frame(${names.map((k) => `${Methods.rstr(k)} = ${Methods.rname(k)}`).join(', ')}, check.names = FALSE, stringsAsFactors = FALSE)`);
  names.forEach((k) => lines.push(`${Methods.rname(k)} <- ${Methods.rname(k)}[!is.na(${Methods.rname(k)})]`));
  return lines.join('\n');
}
// every number in the result, keyed by "row label" (label and value lists) or "row | column" (tables)
function flatten(j) {
  const out = {};
  const put = (k, v) => { if (!(k in out)) out[k] = v; };
  (j.tables || []).forEach((t) => {
    if (t.kv || (t.head[0] === 'Statistic' && t.head.length === 2)) t.rows.forEach((r) => put(String(r[0]), r[1]));
    else t.rows.forEach((r) => r.slice(1).forEach((c, i) => put(`${r[0]} | ${t.head[i + 1]}`, c)));
  });
  return out;
}
const num = (v) => (v && typeof v === 'object' && 'p' in v ? v.p : v);
const close = (a, b) => typeof a === 'number' && Math.abs(a - b) <= 1e-7 * Math.max(1, Math.abs(b));

let failures = 0;
for (const c of cases) {
  const name = `${c.m}${c.label ? ' (' + c.label + ')' : ''}`;
  const problems = [];
  try {
    const v = { ...c.v };
    const g = Methods.byId[c.m].gen(v);
    const body = [bind(c.data), ...Methods.prelude(v), ...g.check, ...g.pre, ...g.res].join('\n');
    const code = `.res <- NULL\n.wb_last <- tryCatch({\n${body}\n.wb_json(.res)\n}, error = function(e) .wb_json(list(error = conditionMessage(e))))`;
    const shelter = await new webR.Shelter();
    try {
      await shelter.captureR(code, { withAutoprint: false, captureStreams: true, captureConditions: false });
    } finally { await shelter.purge(); }
    const j = JSON.parse(await webR.evalRString('.wb_last'));
    const got = flatten(j);
    for (const [k, want] of Object.entries(c.expect)) {
      if (k === 'error') { if (!j.error || !j.error.includes(want)) problems.push(`expected an error about "${want}", got ${j.error || 'no error'}`); continue; }
      if (j.error) { problems.push(`R error: ${j.error}`); break; }
      if (!(k in got)) { problems.push(`no value labeled "${k}"`); continue; }
      if (!close(num(got[k]), want)) problems.push(`${k}: R gave ${num(got[k])}, expected ${want}`);
    }
  } catch (e) { problems.push(`could not run: ${e.message}`); }
  if (problems.length) { failures++; console.log(`FAIL ${name}\n  ${problems.join('\n  ')}`); }
  else console.log(`ok   ${name}`);
}
console.log(`\n${cases.length - failures} of ${cases.length} cases passed`);
process.exit(failures ? 1 : 0);
