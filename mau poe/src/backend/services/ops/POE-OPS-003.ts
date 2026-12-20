import { defineService } from "../../core/service";

export interface IndexAnalysisOutput {
  tables: number;
  foreignKeys: number;
  unindexedForeignKeys: Array<{
    table: string;
    column: string;
    references: string;
    suggestion: string;
  }>;
  redundantIndexes: Array<{ table: string; index: string; coveredBy: string }>;
}

function topLevelSplit(body: string): string[] {
  const out: string[] = [];
  let depth = 0,
    cur = "";
  for (const ch of body) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Statically analyses migration SQL: every foreign-key column must lead an index or primary key (a partial index does not count, as it skips rows), otherwise joins and deletes on it scan the table; also reports indexes made redundant by a longer index that covers the same rows. */
export default defineService<{ sql: string }, IndexAnalysisOutput>(
  {
    code: "POE-OPS-003",
    name: "Apply appropriate database indexes",
    roles: ["system_admin", "qa_officer", "auditor"],
  },
  ({ sql }) => {
    const clean = sql.replace(/--.*$/gm, "");
    const tables = new Map<
      string,
      { fks: Array<{ col: string; ref: string }>; leading: Set<string>; pkLeading?: string }
    >();
    for (const m of clean.matchAll(/CREATE TABLE\s+([\w.]+)\s*\(/gi)) {
      const start = m.index! + m[0].length;
      let depth = 1,
        i = start;
      while (i < clean.length && depth > 0) {
        if (clean[i] === "(") depth++;
        if (clean[i] === ")") depth--;
        i++;
      }
      const t = {
        fks: [] as Array<{ col: string; ref: string }>,
        leading: new Set<string>(),
        pkLeading: undefined as string | undefined,
      };
      for (const def of topLevelSplit(clean.slice(start, i - 1))) {
        const pk = /^PRIMARY KEY\s*\(([^)]+)\)/i.exec(def);
        if (pk) {
          t.pkLeading = pk[1].split(",")[0].trim();
          t.leading.add(t.pkLeading);
          continue;
        }
        const col = /^(\w+)\s+/.exec(def)?.[1];
        if (!col || /^(CONSTRAINT|UNIQUE|CHECK|FOREIGN)$/i.test(col)) continue;
        if (/PRIMARY KEY/i.test(def)) t.leading.add(col);
        const ref = /REFERENCES\s+([\w.]+)/i.exec(def);
        if (ref) t.fks.push({ col, ref: ref[1] });
      }
      tables.set(m[1], t);
    }
    const idx: Array<{ table: string; name: string; cols: string[]; where?: string }> = [];
    for (const m of clean.matchAll(
      /CREATE\s+(?:UNIQUE\s+)?INDEX\s+(\w+)\s+ON\s+([\w.]+)\s*\(([^)]+)\)(?:\s+WHERE\s+([^;]+))?/gi,
    )) {
      const cols = m[3].split(",").map((c) => c.trim().split(/\s+/)[0]);
      const where = m[4]?.replace(/\s+/g, " ").trim();
      idx.push({ table: m[2], name: m[1], cols, where });
      if (!where) tables.get(m[2])?.leading.add(cols[0]);
    }
    const unindexed: IndexAnalysisOutput["unindexedForeignKeys"] = [];
    let fkCount = 0;
    tables.forEach((t, name) =>
      t.fks.forEach((f) => {
        fkCount++;
        if (!t.leading.has(f.col))
          unindexed.push({
            table: name,
            column: f.col,
            references: f.ref,
            suggestion: `CREATE INDEX ${name.split(".").pop()}_${f.col}_idx ON ${name} (${f.col});`,
          });
      }),
    );
    const redundant: IndexAnalysisOutput["redundantIndexes"] = [];
    idx.forEach((a) =>
      idx
        .filter(
          (b) =>
            b !== a &&
            b.table === a.table &&
            b.cols.length > a.cols.length &&
            a.cols.every((c, i) => b.cols[i] === c) &&
            (b.where === undefined || b.where === a.where),
        )
        .slice(0, 1)
        .forEach((b) => redundant.push({ table: a.table, index: a.name, coveredBy: b.name })),
    );
    return {
      tables: tables.size,
      foreignKeys: fkCount,
      unindexedForeignKeys: unindexed.sort((a, b) =>
        (a.table + a.column).localeCompare(b.table + b.column),
      ),
      redundantIndexes: redundant,
    };
  },
);
