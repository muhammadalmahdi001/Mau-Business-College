// Minimal JSON-Schema validator (draft-07 subset) so the integration layer needs no third-party package.
// Supports: type, enum, const, required, properties, additionalProperties(false|schema), items, minItems, maxItems,
// minLength, maxLength, pattern, minimum, maximum, format(date-time|uri), oneOf, anyOf, allOf, if/then.
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const typeOf = (v) =>
  v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v;
const typeOk = (t, v) =>
  t === "number"
    ? typeof v === "number" && Number.isFinite(v)
    : t === "integer"
      ? Number.isInteger(v)
      : typeOf(v) === t;
export function validate(schema, value, path = "$") {
  const errors = [];
  const err = (m) => errors.push(`${path}: ${m}`);
  if (schema === true || schema === undefined) return errors;
  if (schema === false) return [`${path}: not allowed`];
  if (schema.type) {
    const ts = [].concat(schema.type);
    if (!ts.some((t) => typeOk(t, value))) {
      err(`expected ${ts.join("|")}, got ${typeOf(value)}`);
      return errors;
    }
  }
  if (schema.const !== undefined && value !== schema.const)
    err(`must equal ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) err(`must be one of ${schema.enum.join(", ")}`);
  if (typeof value === "string") {
    if (schema.minLength !== undefined && value.length < schema.minLength)
      err(`shorter than ${schema.minLength}`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength)
      err(`longer than ${schema.maxLength}`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value))
      err(`does not match ${schema.pattern}`);
    if (
      schema.format === "date-time" &&
      (Number.isNaN(Date.parse(value)) || !/^\d{4}-\d\d-\d\dT/.test(value))
    )
      err("not an ISO date-time");
    if (schema.format === "uri" && !/^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(value)) err("not a URI");
  }
  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) err(`below ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) err(`above ${schema.maximum}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems)
      err(`fewer than ${schema.minItems} items`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems)
      err(`more than ${schema.maxItems} items`);
    if (schema.items)
      value.forEach((x, i) => errors.push(...validate(schema.items, x, `${path}[${i}]`)));
  }
  if (isObj(value)) {
    for (const k of schema.required || [])
      if (!(k in value) || value[k] === undefined) err(`missing required property "${k}"`);
    const props = schema.properties || {};
    for (const [k, s] of Object.entries(props))
      if (k in value) errors.push(...validate(s, value[k], `${path}.${k}`));
    if (schema.additionalProperties !== undefined && schema.additionalProperties !== true)
      for (const k of Object.keys(value))
        if (!(k in props)) {
          if (schema.additionalProperties === false) err(`unexpected property "${k}"`);
          else errors.push(...validate(schema.additionalProperties, value[k], `${path}.${k}`));
        }
  }
  if (schema.allOf) for (const s of schema.allOf) errors.push(...validate(s, value, path));
  if (schema.anyOf && !schema.anyOf.some((s) => validate(s, value, path).length === 0))
    err("matches none of anyOf");
  if (
    schema.oneOf &&
    schema.oneOf.filter((s) => validate(s, value, path).length === 0).length !== 1
  )
    err("must match exactly one of oneOf");
  if (schema.if && validate(schema.if, value, path).length === 0 && schema.then)
    errors.push(...validate(schema.then, value, path));
  return errors;
}
export const check = (schema, value) => {
  const e = validate(schema, value);
  return { ok: e.length === 0, errors: e };
};
