#!/usr/bin/env node
// INT-172 / INT-173: offline tools for signed audit exports and archives. Nothing here needs the gateway to be running.
//   node tools/ops/audit-export.mjs keygen --out DIR                 write audit-signing.key (secret) and audit-signing.pub
//   node tools/ops/audit-export.mjs verify FILE --pubkey audit-signing.pub     verify a downloaded export offline (exit 1 if altered)
//   node tools/ops/audit-export.mjs export --db FILE --key audit-signing.key [--action A] [--actor X] [--target T] --out FILE
//   node tools/ops/audit-export.mjs verify-archives --db FILE --dir DIR --pubkey audit-signing.pub
import { readFileSync, writeFileSync, mkdirSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { Store } from "../../integration/identity-mapping/store.mjs";
import {
  generateKeyPair,
  loadSigner,
  exportAudit,
  verifyAuditExport,
  verifyArchives,
} from "../../integration/governance/auditexport.mjs";
const [cmd, ...rest] = process.argv.slice(2),
  opt = {},
  pos = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith("--")) opt[rest[i].slice(2)] = rest[++i];
  else pos.push(rest[i]);
}
try {
  if (cmd === "keygen") {
    const k = generateKeyPair(),
      d = opt.out || ".";
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, "audit-signing.key"), k.privateKeyPem, { mode: 0o600 });
    writeFileSync(join(d, "audit-signing.pub"), k.publicKeyPem);
    try {
      chmodSync(join(d, "audit-signing.key"), 0o600);
    } catch {
      /* windows */
    }
    console.log(
      `wrote ${join(d, "audit-signing.key")} (keep secret; set MAU_AUDIT_SIGNING_KEY) and ${join(d, "audit-signing.pub")} (give to reviewers)`,
    );
  } else if (cmd === "verify") {
    const v = verifyAuditExport(
      JSON.parse(readFileSync(pos[0], "utf8")),
      readFileSync(opt.pubkey, "utf8"),
    );
    console.log(JSON.stringify(v, null, 2));
    process.exit(v.ok ? 0 : 1);
  } else if (cmd === "export") {
    const s = new Store(opt.db),
      b = exportAudit(
        s,
        {
          action: opt.action,
          actor: opt.actor,
          target: opt.target,
          fromSeq: opt["from-seq"],
          toSeq: opt["to-seq"],
        },
        loadSigner(readFileSync(opt.key, "utf8")),
      );
    writeFileSync(opt.out, JSON.stringify(b));
    console.log(
      `exported ${b.count} entries (${b.contiguous ? "contiguous" : "filtered"}) to ${opt.out}`,
    );
    s.close();
  } else if (cmd === "verify-archives") {
    const s = new Store(opt.db),
      v = verifyArchives(s, opt.dir, readFileSync(opt.pubkey, "utf8"));
    console.log(JSON.stringify(v, null, 2));
    s.close();
    process.exit(v.ok ? 0 : 1);
  } else {
    console.error(
      "usage: audit-export.mjs keygen | verify FILE --pubkey P | export --db D --key K --out F | verify-archives --db D --dir DIR --pubkey P",
    );
    process.exit(2);
  }
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
