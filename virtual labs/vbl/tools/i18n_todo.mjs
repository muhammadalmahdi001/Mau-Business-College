#!/usr/bin/env node
// FE-FND-25: the translator's to-do list. Lists every English string passed to t("...") in the web app, and every string in helpers47 TEXTS,
// that has no entry in the Kiswahili catalogue. Run from the project root:   node tools/i18n_todo.mjs [--all]
// It reads source text only (no browser needed). Strings built with t(variable) are not found by the scan; helpers47.TEXTS covers the ones that matter.
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const APP = join(ROOT, "backend", "vbl", "static", "app");
const { CATALOGUE } = await import(pathToFileURL(join(APP, "i18n.js")).href);
const { TEXTS } = await import(pathToFileURL(join(APP, "helpers47.js")).href);
const sw = CATALOGUE.sw || {};
const found = new Map();                                                       // string -> files
const RX = /(?<![\w.$])(?:t|M|T)\(\s*"((?:[^"\\\n]|\\.)*)"/g;                 // t("..."), M("...") (helper messages) and T("...")
for (const f of readdirSync(APP).filter((n) => n.endsWith(".js") && !/^i18n/.test(n))) {
  const src = readFileSync(join(APP, f), "utf8");
  for (const m of src.matchAll(RX)) { const s = JSON.parse(`"${m[1]}"`); if (!found.has(s)) found.set(s, new Set()); found.get(s).add(f); }
}
for (const s of TEXTS) { if (!found.has(s)) found.set(s, new Set()); found.get(s).add("helpers47.js TEXTS"); }
const missing = [...found.keys()].filter((s) => !(s in sw)).sort();
const only47 = (s) => [...found.get(s)].some((f) => /47/.test(f));
const list = process.argv.includes("--all") ? missing : missing.filter(only47);
for (const s of list) console.log(JSON.stringify(s) + "   <- " + [...found.get(s)].join(", "));
console.error(`${found.size} strings found, ${found.size - missing.length} translated, ${missing.length} without Kiswahili (${missing.filter(only47).length} of them in batch 47 files).`);
