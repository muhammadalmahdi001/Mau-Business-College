import { defineService } from "../../core/service";
export interface ImportRule {
  source: "csv" | "json" | "host_portal";
  entity: "unit" | "criterion" | "programme";
  allowedFields: string[];
  requiredFields: string[];
  maxRows: number;
  approvedBy?: string;
}
/** Allowed curriculum imports: an import is checked against the configured rule for its source and entity (fields, size, approval) and its rows are checked for required fields, duplicates and unknown columns BEFORE anything is loaded. */
export default defineService<
  {
    rules: ImportRule[];
    import: {
      source: ImportRule["source"];
      entity: ImportRule["entity"];
      rows: Array<Record<string, string>>;
      idField: string;
    };
  },
  {
    allowed: boolean;
    problems: string[];
    accepted: number;
    rejectedRows: Array<{ row: number; why: string }>;
    unknownColumns: string[];
  }
>(
  {
    code: "POE-ADM-014",
    name: "Configure allowed curriculum imports",
    roles: ["programme_coordinator", "institution_admin", "registrar"],
  },
  ({ rules, import: imp }) => {
    const r = rules.find((x) => x.source === imp.source && x.entity === imp.entity);
    if (!r)
      return {
        allowed: false,
        problems: [`no import rule allows ${imp.entity} from ${imp.source}`],
        accepted: 0,
        rejectedRows: [],
        unknownColumns: [],
      };
    const problems: string[] = [];
    if (!r.approvedBy) problems.push("this import rule has not been approved");
    if (imp.rows.length > r.maxRows)
      problems.push(`${imp.rows.length} rows exceeds the limit of ${r.maxRows}`);
    const cols = new Set(imp.rows.flatMap((x) => Object.keys(x)));
    const unknown = [...cols].filter((c) => !r.allowedFields.includes(c));
    if (unknown.length) problems.push(`columns not allowed: ${unknown.join(", ")}`);
    const missingCols = r.requiredFields.filter((f) => !cols.has(f));
    if (missingCols.length) problems.push(`required columns missing: ${missingCols.join(", ")}`);
    const rej: Array<{ row: number; why: string }> = [];
    const seen = new Set<string>();
    let ok = 0;
    imp.rows.forEach((row, n) => {
      const miss = r.requiredFields.filter((f) => !row[f]?.trim());
      const id = row[imp.idField]?.trim();
      if (miss.length) rej.push({ row: n + 1, why: `empty: ${miss.join(", ")}` });
      else if (!id) rej.push({ row: n + 1, why: `no ${imp.idField}` });
      else if (seen.has(id)) rej.push({ row: n + 1, why: `duplicate ${imp.idField} '${id}'` });
      else if (/^[=+\-@]/.test(Object.values(row).join(" ").trim()))
        rej.push({ row: n + 1, why: "a cell starts with a formula character" });
      else {
        seen.add(id);
        ok++;
      }
    });
    return {
      allowed: !problems.length,
      problems,
      accepted: problems.length ? 0 : ok,
      rejectedRows: rej,
      unknownColumns: unknown,
    };
  },
);
