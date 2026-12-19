import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha } from "../../core/util.mjs";
import crypto from "node:crypto";
export default svc({
  id: "RM-023",
  lab: "RMLAB",
  title: "Fixity check & integrity verification",
  summary:
    "Recomputes SHA-256 (and optionally MD5/SHA-1) of supplied file contents against a manifest; reports intact, altered, missing and unlisted files - a real checksum audit on training files.",
  fields: [
    f("files", "json", [
      {
        path: "data/minutes-2024-01.txt",
        text: "Minutes of the council meeting held on 5 January 2024.",
      },
      {
        path: "data/minutes-2024-02.txt",
        text: "Minutes of the council meeting held on 2 February 2024 (EDITED).",
      },
      { path: "data/extra.txt", text: "Not in manifest" },
    ]),
    f("manifest", "json", [
      {
        path: "data/minutes-2024-01.txt",
        sha256: crypto
          .createHash("sha256")
          .update("Minutes of the council meeting held on 5 January 2024.")
          .digest("hex"),
      },
      {
        path: "data/minutes-2024-02.txt",
        sha256: crypto
          .createHash("sha256")
          .update("Minutes of the council meeting held on 2 February 2024.")
          .digest("hex"),
      },
      { path: "data/minutes-2024-03.txt", sha256: "a".repeat(64) },
    ]),
  ],
  run(i) {
    const F = Object.fromEntries(i.files.map((x) => [x.path, x])),
      res = i.manifest.map((m) => {
        need(/^[0-9a-f]{64}$/i.test(m.sha256), `${m.path}: sha256 must be 64 hex chars`);
        const x = F[m.path];
        if (!x) return { path: m.path, status: "MISSING", expected: m.sha256 };
        const h = crypto
          .createHash("sha256")
          .update(x.text ?? "")
          .digest("hex");
        return {
          path: m.path,
          status: h === m.sha256.toLowerCase() ? "INTACT" : "ALTERED",
          expected: m.sha256,
          actual: h,
          bytes: Buffer.byteLength(x.text ?? ""),
        };
      }),
      listed = new Set(i.manifest.map((m) => m.path)),
      extra = i.files.filter((x) => !listed.has(x.path)).map((x) => x.path);
    return {
      results: res,
      unlistedFiles: extra,
      summary: {
        intact: res.filter((r) => r.status === "INTACT").length,
        altered: res.filter((r) => r.status === "ALTERED").length,
        missing: res.filter((r) => r.status === "MISSING").length,
        unlisted: extra.length,
      },
      passed: res.every((r) => r.status === "INTACT") && !extra.length,
      response:
        "On ALTERED/MISSING: quarantine, restore from replica (RM-025), record the event in the preservation log and investigate cause.",
      scopeNote: "Verifies the supplied training files only - not an external production archive.",
    };
  },
});
