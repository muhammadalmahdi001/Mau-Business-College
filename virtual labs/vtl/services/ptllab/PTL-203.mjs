import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
const props = (s) => s.properties || {},
  req = (s) => new Set(s.required || []);
const cmp = (a, b, path, out) => {
  const ta = a.type,
    tb = b.type;
  if (ta !== tb && ta !== undefined)
    out.push({ path, change: `type ${ta} -> ${tb}`, breaking: "both" });
  if (a.enum && b.enum) {
    const rem = a.enum.filter((x) => !b.enum.includes(x)),
      add = b.enum.filter((x) => !a.enum.includes(x));
    if (rem.length)
      out.push({ path, change: `enum values removed: ${rem.join(", ")}`, breaking: "backward" });
    if (add.length)
      out.push({ path, change: `enum values added: ${add.join(", ")}`, breaking: "forward" });
  }
  for (const k of ["minimum", "minLength", "minItems"])
    if ((b[k] ?? -Infinity) > (a[k] ?? -Infinity))
      out.push({
        path,
        change: `${k} tightened ${a[k] ?? "none"} -> ${b[k]}`,
        breaking: "backward",
      });
  for (const k of ["maximum", "maxLength", "maxItems"])
    if ((b[k] ?? Infinity) < (a[k] ?? Infinity))
      out.push({
        path,
        change: `${k} tightened ${a[k] ?? "none"} -> ${b[k]}`,
        breaking: "backward",
      });
  if (ta === "object" || a.properties || b.properties) {
    const pa = props(a),
      pb = props(b),
      ra = req(a),
      rb = req(b);
    for (const k of Object.keys(pa)) {
      if (!(k in pb))
        out.push({
          path: `${path}.${k}`,
          change: ra.has(k) ? "required field removed" : "optional field removed",
          breaking: ra.has(k) ? "forward" : "none",
        });
      else cmp(pa[k], pb[k], `${path}.${k}`, out);
    }
    for (const k of Object.keys(pb))
      if (!(k in pa))
        out.push({
          path: `${path}.${k}`,
          change: rb.has(k) ? "new REQUIRED field" : "new optional field",
          breaking: rb.has(k) ? "backward" : "none",
        });
    for (const k of rb)
      if (ra.has(k) === false && k in pa)
        out.push({
          path: `${path}.${k}`,
          change: "optional field became required",
          breaking: "backward",
        });
    for (const k of ra)
      if (!rb.has(k) && k in pb)
        out.push({
          path: `${path}.${k}`,
          change: "required field became optional",
          breaking: "forward",
        });
  }
  if (a.items && b.items) cmp(a.items, b.items, `${path}[]`, out);
};
export default svc({
  id: "PTL-203",
  lab: "PTLLAB",
  title:
    "Event-schema compatibility checker: backward / forward / full compatibility between schema versions",
  summary:
    "Compares two versions of a JSON schema for a domain event the portal consumes and lists every change with whether it breaks consumers on the old schema reading new data (backward), new consumers reading old data (forward) or both, then states the overall compatibility class and the safe release order for producers and consumers.",
  fields: [
    f("oldSchema", "json", {
      type: "object",
      required: ["learner", "unit", "score"],
      properties: {
        learner: { type: "string" },
        unit: { type: "string" },
        score: { type: "number", minimum: 0, maximum: 100 },
        status: { type: "string", enum: ["draft", "submitted", "marked"] },
      },
    }),
    f("newSchema", "json", {
      type: "object",
      required: ["learner", "unit", "score", "term"],
      properties: {
        learner: { type: "string" },
        unit: { type: "string" },
        score: { type: "number", minimum: 0, maximum: 100 },
        status: { type: "string", enum: ["draft", "submitted", "marked", "moderated"] },
        term: { type: "string" },
        comment: { type: "string" },
      },
    }),
  ],
  run(i) {
    need(
      i.oldSchema &&
        i.newSchema &&
        typeof i.oldSchema === "object" &&
        typeof i.newSchema === "object",
      "oldSchema and newSchema objects required",
    );
    const ch = [];
    cmp(i.oldSchema, i.newSchema, "$", ch);
    const back = ch.filter((c) => c.breaking === "backward" || c.breaking === "both"),
      fwd = ch.filter((c) => c.breaking === "forward" || c.breaking === "both"),
      cls =
        !back.length && !fwd.length
          ? "FULL (compatible both ways)"
          : !back.length
            ? "BACKWARD only (new consumers read old and new data... wait: see readings)"
            : !fwd.length
              ? "FORWARD only"
              : "BREAKING (neither)";
    const label =
      !back.length && !fwd.length
        ? "FULL"
        : back.length && fwd.length
          ? "NONE (breaking both ways)"
          : back.length
            ? "forward-compatible only"
            : "backward-compatible only";
    return {
      totalChanges: ch.length,
      changes: ch,
      backwardCompatible: !back.length,
      forwardCompatible: !fwd.length,
      compatibilityClass: label,
      definitions: {
        backward: "consumers using the NEW schema can read data written with the OLD schema",
        forward: "consumers still on the OLD schema can read data written with the NEW schema",
      },
      breakingForBackward: back.map((c) => `${c.path}: ${c.change}`),
      breakingForForward: fwd.map((c) => `${c.path}: ${c.change}`),
      releaseOrder:
        !back.length && fwd.length
          ? "upgrade CONSUMERS first, then producers"
          : back.length && !fwd.length
            ? "upgrade PRODUCERS first, then consumers"
            : back.length && fwd.length
              ? "needs a new event type/version and a migration window with dual publishing"
              : "any order",
      note: "Adding an optional field is safe both ways only if old consumers ignore unknown fields; adding an enum value breaks old consumers that switch exhaustively.",
    };
  },
});
