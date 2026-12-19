#!/usr/bin/env node
// INT-174 / INT-175: data-subject export and erasure from the command line (gateway stopped, or run against a copy).
//   node tools/ops/subject-export.mjs export --db FILE --unified-id ID --out FILE
//   node tools/ops/subject-export.mjs erase  --db FILE --unified-id ID --actor ADMIN --reason "request #12"
import { writeFileSync } from "node:fs";
import { Store } from "../../integration/identity-mapping/store.mjs";
import { Audit } from "../../integration/audit/audit.mjs";
import { subjectExport, eraseSubject } from "../../integration/governance/subject.mjs";
const [cmd, ...rest] = process.argv.slice(2),
  o = {};
for (let i = 0; i < rest.length; i += 2) o[rest[i].replace(/^--/, "")] = rest[i + 1];
try {
  const s = new Store(o.db || "data/integration/integration.db");
  if (cmd === "export") {
    const b = subjectExport(s, o["unified-id"]);
    writeFileSync(o.out || `subject-${o["unified-id"]}.json`, JSON.stringify(b, null, 2));
    console.log(
      `exported ${b.records.length} records, ${b.events.length} events, ${b.audit.length} audit lines`,
    );
  } else if (cmd === "erase") {
    const a = new Audit(s),
      r = eraseSubject(
        s,
        a,
        { revokeAllFor: (u) => s.run("DELETE FROM issued_tokens WHERE unified_id=?", u).changes },
        { unified_id: o["unified-id"], actor: o.actor || "cli", reason: o.reason },
      );
    console.log(JSON.stringify(r, null, 2));
    console.log("audit chain still valid:", a.verify().ok);
  } else {
    console.error("usage: subject-export.mjs export|erase --db FILE --unified-id ID ...");
    process.exit(2);
  }
  s.close();
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
