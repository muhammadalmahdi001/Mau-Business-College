// A40 RPT028 — report filters. A filter is {field, op, value} (equals, not equals, in, contains, at least, at most, between) on a column of the report; unknown columns, operators and malformed values are refused with a plain message, and the filters are applied to the table before it is exported. `describe` lists the columns and operators the screen can offer.
import { applyFilters, filterProblem, type Filter, type ReportTable } from "./a40-rpt-rules.js";
import { fail } from "./a35-kit.js";
export const OPERATORS = [
  { op: "eq", label: "is" },
  { op: "neq", label: "is not" },
  { op: "in", label: "is one of" },
  { op: "contains", label: "contains" },
  { op: "gte", label: "at least" },
  { op: "lte", label: "at most" },
  { op: "between", label: "between" },
];
export const describe = (t: ReportTable) => ({ columns: t.columns, operators: OPERATORS });
export const apply = (t: ReportTable, f: Filter[]) => {
  const bad = filterProblem(t, f);
  if (bad) return fail(400, bad);
  return applyFilters(t, f);
};
