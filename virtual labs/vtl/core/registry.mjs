import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "services");
const PREFIX = {
  IPLAB: "IPL",
  ICTL: "ICTL",
  SDLAB: "SDL",
  CYBLAB: "CYB",
  AILAB: "AIL",
  STATLAB: "STL",
  INSLAB: "INS",
  BNKLAB: "BNK",
  FSSLAB: "FSS",
  PADLAB: "PAD",
  OFFLAB: "OFF",
  RMLAB: "RM",
  EVLAB: "EVL",
  SIMCORE: "SIM",
  GDLAB: "GDL",
  ATTLAB: "ATT",
  AUTLAB: "AUT",
  PTLLAB: "PTL",
};
export async function loadRegistry(only) {
  const reg = new Map();
  for (const dir of fs.readdirSync(ROOT))
    for (const file of fs
      .readdirSync(path.join(ROOT, dir))
      .filter((x) => x.endsWith(".mjs"))
      .sort()) {
      if (only && !only.some((id) => file.startsWith(id + "."))) continue;
      const m = (await import(pathToFileURL(path.join(ROOT, dir, file)).href)).default;
      if (!m) throw new Error(`${file}: no default export`);
      if (reg.has(m.id)) throw new Error(`Feature ID collision: ${m.id} (${file})`);
      if (!m.id.startsWith(PREFIX[m.lab] + "-"))
        throw new Error(`${m.id} does not match lab prefix of ${m.lab}`);
      if (!file.startsWith(m.id + "."))
        throw new Error(`${file} must be named after its feature ID ${m.id}`);
      reg.set(m.id, m);
    }
  return reg;
}
export const meta = (m) => ({
  id: m.id,
  lab: m.lab,
  title: m.title,
  summary: m.summary,
  actor: m.actor,
  stateful: m.stateful,
  units: m.units,
  fields: m.fields,
  partial: m.partial,
  untested: m.untested,
  auto: m.auto,
});
