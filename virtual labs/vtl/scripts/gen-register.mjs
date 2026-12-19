import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { loadRegistry } from "../core/registry.mjs";
import { Store } from "../core/store.mjs";
import { makeCtx } from "../core/app.mjs";
import { buildRegister } from "../core/register.mjs";
const root = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
const reg = await loadRegistry(),
  st = new Store(fs.mkdtempSync(path.join(os.tmpdir(), "vtl-reg-")));
const R = await buildRegister(reg, st, makeCtx);
const rows = R.rows;
fs.writeFileSync(path.join(root, "docs/register.json"), JSON.stringify({ ...R, rows }, null, 1));
const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`,
  mark = { BUILT: "🟩", BLACK: "⬛", PARTIAL: "🟨", UNBUILT: "⬜", BROKEN: "🟥" };
const csv = [
  "ID,Lab,Status,Feature,Autonomous,Note,Untested because",
  ...rows.map((r) =>
    [r.id, r.lab, r.status, q(r.title), r.autonomous, q(r.partial), q(r.untested)].join(","),
  ),
].join("\n");
fs.writeFileSync(path.join(root, "VTL_FEATURE_REGISTER.csv"), csv);
const color = {
    BUILT: "#2e9e4f",
    BLACK: "#111",
    PARTIAL: "#f2c230",
    UNBUILT: "#fff",
    BROKEN: "#d33",
  },
  esc = (s) =>
    String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
const html = `<!doctype html><meta charset=utf-8><title>VTL feature register (batch 4)</title><style>body{font:14px sans-serif;margin:24px}td,th{border:1px solid #bbb;padding:4px 8px}table{border-collapse:collapse}.b{width:22px;height:22px;display:block;border:1px solid #444}</style><h1>VTL register (all batches)</h1><p>Green = built (runs + dedicated test + no declared limitation) · Black = fully written, only browser/tool testing outstanding · Yellow = partial · Blank = unbuilt. Built ${R.totals.built} · black ${R.totals.black} · partial ${R.totals.partial} · unbuilt ${R.totals.unbuilt} · broken ${R.totals.broken}</p><table><tr><th></th><th>ID</th><th>Lab</th><th>Feature</th><th>Auto</th><th>Note / untested because</th></tr>${rows.map((r) => `<tr><td><span class=b style="background:${color[r.status]}"></span></td><td>${r.id}</td><td>${r.lab}</td><td>${esc(r.title)}</td><td>${r.autonomous}</td><td>${esc(r.untested || r.partial)}</td></tr>`).join("")}</table>`;
fs.writeFileSync(path.join(root, "VTL_FEATURE_REGISTER.html"), html);
const py = `import json,sys\nfrom openpyxl import Workbook\nfrom openpyxl.styles import PatternFill,Font\nd=json.load(open(sys.argv[1]));wb=Workbook();ws=wb.active;ws.title='Register'\nws.append(['','ID','Lab','Feature','Autonomous','Status','Note'])\nfill={'BUILT':'2E9E4F','BLACK':'111111','PARTIAL':'F2C230','BROKEN':'DD3333'}\nfor r in d['rows']:\n  ws.append(['',r['id'],r['lab'],r['title'],r.get('autonomous',''),r['status'],r.get('untested') or r.get('partial','')])\n  if r['status'] in fill: ws.cell(ws.max_row,1).fill=PatternFill('solid',fgColor=fill[r['status']])\nfor c in ws[1]: c.font=Font(bold=True)\nws.column_dimensions['D'].width=70;ws.column_dimensions['G'].width=60;ws.freeze_panes='A2'\nwb.save(sys.argv[2])`;
const pyf = path.join(os.tmpdir(), "mkxlsx.py");
fs.writeFileSync(pyf, py);
try {
  execFileSync("python3", [
    pyf,
    path.join(root, "docs/register.json"),
    path.join(root, "VTL_FEATURE_REGISTER.xlsx"),
  ]);
} catch (e) {
  console.error("xlsx skipped:", e.message);
}
console.log(R.totals);
