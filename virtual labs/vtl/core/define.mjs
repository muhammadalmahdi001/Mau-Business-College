// Every feature is one module exporting svc({...}). Contract documented in docs/API_AND_DATA_MODEL.md
// f(name, type, default, label, options)  -> options (array) renders a dropdown in the UI.
export const f = (name, type, def, label, options) => ({
  name,
  type,
  default: def,
  label: label || name,
  ...(options ? { options } : {}),
});
// untested: string naming the tool the build environment lacked (e.g. a browser). Fully coded, only verification outstanding -> register shows BLACK.
// partial: string describing a *declared* limitation (register shows YELLOW). auto: { every:'5m', input:{} } = run by the autopilot with no human.
export const svc = (m) => {
  for (const k of ["id", "lab", "title", "summary", "run", "fields"])
    if (!m[k]) throw new Error(`service ${m.id}: missing ${k}`);
  if (m.auto && m.actor !== "admin")
    throw new Error(`service ${m.id}: autopilot jobs must be actor 'admin'`);
  return Object.freeze({
    actor: "student",
    units: [],
    stateful: false,
    partial: null,
    untested: null,
    auto: null,
    ...m,
  });
};
