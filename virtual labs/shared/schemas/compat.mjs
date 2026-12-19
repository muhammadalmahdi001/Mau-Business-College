// @ts-check
// INT-194 (PRD-QLT-03): backward-compatibility rules for the v1 contracts. A change is COMPATIBLE only when every payload valid under the
// old schema is still valid under the new one AND consumers written for the old schema can still read what the new schema allows:
// new OPTIONAL properties and widened ranges are fine; anything else needs a new contract version (v2) with a migration.
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export function compareSchemas(oldS, newS, path = "$") {
  const r = { breaking: [], warnings: [], additive: [] },
    brk = (m) => r.breaking.push(`${path}: ${m}`),
    merge = (x) => {
      r.breaking.push(...x.breaking);
      r.warnings.push(...x.warnings);
      r.additive.push(...x.additive);
    };
  if (oldS === undefined) return r;
  if (newS === undefined) {
    brk("removed");
    return r;
  }
  if (!eq(oldS.type, newS.type))
    brk(`type changed from ${JSON.stringify(oldS.type)} to ${JSON.stringify(newS.type)}`);
  if ("const" in oldS && !eq(oldS.const, newS.const)) brk("const changed");
  if (oldS.enum) {
    if (!newS.enum) r.warnings.push("enum restriction removed");
    else {
      for (const v of oldS.enum)
        if (!newS.enum.includes(v)) brk(`enum value ${JSON.stringify(v)} removed`);
      for (const v of newS.enum)
        if (!oldS.enum.includes(v))
          r.warnings.push(
            `${path}: enum value ${JSON.stringify(v)} added (old consumers may not expect it)`,
          );
    }
  } else if (newS.enum) brk("enum restriction added");
  for (const k of ["maxLength", "maxItems", "maximum", "maxProperties"])
    if (oldS[k] !== undefined && (newS[k] === undefined ? false : newS[k] < oldS[k]))
      brk(`${k} tightened from ${oldS[k]} to ${newS[k]}`);
    else if (oldS[k] === undefined && newS[k] !== undefined) brk(`${k} added`);
  for (const k of ["minLength", "minItems", "minimum", "minProperties"])
    if (oldS[k] !== undefined && (newS[k] === undefined ? false : newS[k] > oldS[k]))
      brk(`${k} tightened from ${oldS[k]} to ${newS[k]}`);
    else if (oldS[k] === undefined && newS[k] !== undefined) brk(`${k} added`);
  if (!eq(oldS.pattern, newS.pattern)) brk("pattern changed");
  if (!eq(oldS.format, newS.format)) brk("format changed");
  if (oldS.additionalProperties !== false && newS.additionalProperties === false)
    brk("additionalProperties is now false");
  const oldReq = new Set(oldS.required || []),
    newReq = new Set(newS.required || []);
  for (const k of newReq) if (!oldReq.has(k)) brk(`property "${k}" is now required`);
  for (const k of oldReq)
    if (!newReq.has(k))
      r.warnings.push(
        `${path}: property "${k}" is no longer required (old consumers may rely on it)`,
      );
  const op = oldS.properties || {},
    np = newS.properties || {};
  for (const k of Object.keys(op)) {
    if (!(k in np)) brk(`property "${k}" removed`);
    else merge(compareSchemas(op[k], np[k], `${path}.${k}`));
  }
  for (const k of Object.keys(np))
    if (!(k in op))
      r.additive.push(`${path}.${k} added${newReq.has(k) ? " (required)" : " (optional)"}`);
  if (oldS.items) merge(compareSchemas(oldS.items, newS.items, `${path}[]`));
  for (const key of ["oneOf", "anyOf", "allOf"])
    if (oldS[key]) {
      if (!newS[key] || newS[key].length < oldS[key].length) brk(`${key} variants removed`);
      else
        oldS[key].forEach((v, i) => merge(compareSchemas(v, newS[key][i], `${path}.${key}[${i}]`)));
    }
  return r;
}
/** Compares two whole contract sets ({name: schema}). Removing a contract is breaking; adding one is additive. */
export function compareSets(oldSet, newSet) {
  const out = { compatible: true, breaking: [], warnings: [], additive: [] };
  for (const [name, s] of Object.entries(oldSet)) {
    if (!(name in newSet)) {
      out.breaking.push(`${name}: contract removed`);
      continue;
    }
    const c = compareSchemas(s, newSet[name], name);
    out.breaking.push(...c.breaking);
    out.warnings.push(...c.warnings);
    out.additive.push(...c.additive);
  }
  for (const name of Object.keys(newSet))
    if (!(name in oldSet)) out.additive.push(`${name}: new contract`);
  out.compatible = out.breaking.length === 0;
  return out;
}
