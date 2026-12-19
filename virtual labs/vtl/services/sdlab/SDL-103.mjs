import { svc, f } from "../../core/define.mjs";
import { need, VErr } from "../../core/util.mjs";
import { Sql, Parser, lex, splitStatements, explain, describe } from "../../core/lib/sql.mjs";
// SQL over the learner's own tables. Runs on the same relational engine as SDL-301 (core/lib/sql.mjs), so the full dialect is available here too:
// SELECT with joins, derived tables, correlated subqueries, UNION, CASE, functions; INSERT / UPDATE / DELETE; CREATE / ALTER / DROP; transactions.
// What this service adds: the learner's JSON tables are loaded as typed tables (types inferred and shown), every SELECT gets a MEASURED query plan,
// and the tables as they stand after the script are returned so a result can be fed straight back in as the next run's input.
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/,
  DATE = /^\d{4}-\d{2}-\d{2}$/;
const inferType = (tn, cn, vals) => {
  const v = vals.filter((x) => x !== null && x !== undefined);
  if (!v.length) return "TEXT";
  const kinds = new Set(
    v.map((x) =>
      typeof x === "boolean"
        ? "bool"
        : typeof x === "number"
          ? Number.isInteger(x)
            ? "int"
            : "real"
          : typeof x === "string"
            ? "text"
            : "other",
    ),
  );
  need(
    !kinds.has("other"),
    `${tn}.${cn}: only numbers, text, booleans and null are allowed as cell values`,
  );
  if (kinds.size === 1) {
    const k = [...kinds][0];
    return k === "int"
      ? "INTEGER"
      : k === "real"
        ? "REAL"
        : k === "bool"
          ? "BOOLEAN"
          : v.every((x) => DATE.test(x) && !Number.isNaN(Date.parse(x + "T00:00:00Z")))
            ? "DATE"
            : "TEXT";
  }
  need(
    kinds.size === 2 && kinds.has("int") && kinds.has("real"),
    `Column ${tn}.${cn} mixes ${[...kinds].join(" and ")} values: make every value in a column the same kind`,
  );
  return "REAL";
};
const load = (T) => {
  const eng = new Sql(),
    types = {};
  need(
    T && typeof T === "object" && !Array.isArray(T),
    "tables must be an object: { tableName: [ {col: value}, ... ] }",
  );
  need(Object.keys(T).length <= 30, "at most 30 tables");
  let total = 0;
  for (const [raw, rows] of Object.entries(T)) {
    need(
      NAME.test(raw),
      `Invalid table name "${raw}": letters, digits and _ only, not starting with a digit`,
    );
    const tn = raw.toLowerCase();
    need(!eng.db.tables[tn], `Table names must differ ignoring case ("${raw}")`);
    need(
      Array.isArray(rows) && rows.length <= 5000,
      `table ${raw} must be an array of at most 5000 rows`,
    );
    total += rows.length;
    need(total <= 20000, "at most 20000 rows in total");
    need(
      rows.every((r) => r && typeof r === "object" && !Array.isArray(r)),
      `table ${raw}: every row must be an object`,
    );
    const colNames = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    need(
      colNames.length >= 1,
      `table ${raw} needs at least one column (an empty table cannot have its columns inferred: give it one row, or CREATE TABLE it in the script)`,
    );
    const seen = new Set();
    for (const c of colNames) {
      need(NAME.test(c), `Invalid column name "${c}" in ${raw}`);
      need(!seen.has(c.toLowerCase()), `Column names in ${raw} must differ ignoring case ("${c}")`);
      seen.add(c.toLowerCase());
    }
    const cols = colNames.map((c) => ({
      name: c.toLowerCase(),
      type: inferType(
        raw,
        c,
        rows.map((r) => r[c]),
      ),
    }));
    eng.db.tables[tn] = {
      cols,
      pk: [],
      uniques: [],
      checks: [],
      seq: 0,
      rows: rows.map((r) =>
        Object.fromEntries(
          colNames.map((c, i) => {
            let v = r[c];
            if (v === undefined) v = null;
            if (v !== null && cols[i].type === "REAL") v = Number(v);
            return [cols[i].name, v];
          }),
        ),
      ),
    };
    types[tn] = Object.fromEntries(cols.map((c) => [c.name, c.type]));
  }
  return { eng, types };
};
const uniqueLabels = (cols) => {
  const seen = new Map();
  return cols.map((c) => {
    const n = (seen.get(c) || 0) + 1;
    seen.set(c, n);
    return n === 1 ? c : `${c}_${n}`;
  });
};
const objectify = (columns, rows) => {
  const keys = uniqueLabels(columns);
  return rows.map((r) => Object.fromEntries(keys.map((k, j) => [k, r[j]])));
};
export default svc({
  id: "SDL-103",
  lab: "SDLAB",
  title: "SQL query engine over learner tables",
  summary:
    "Runs real SQL against the learner's own JSON tables on a full relational engine: SELECT with INNER/LEFT/RIGHT/CROSS joins, table aliases, derived tables, correlated and IN/EXISTS subqueries, UNION, CASE, aggregates, GROUP BY/HAVING, ORDER BY/LIMIT; INSERT/UPDATE/DELETE; CREATE/ALTER/DROP with constraints; BEGIN/SAVEPOINT/ROLLBACK/COMMIT. Column types are inferred and shown, every SELECT returns a measured query plan, errors are reported precisely, and the tables as they stand afterwards are returned.",
  fields: [
    f("tables", "json", {
      students: [
        { id: 1, name: "Amina", course: "ICT", fee: 42000 },
        { id: 2, name: "Brian", course: "ICT", fee: 38000 },
        { id: 3, name: "Carol", course: "Banking", fee: 30000 },
        { id: 4, name: "Dan", course: "Banking", fee: null },
      ],
      marks: [
        { sid: 1, unit: "NET", score: 78 },
        { sid: 1, unit: "SDL", score: 64 },
        { sid: 2, unit: "NET", score: 55 },
        { sid: 3, unit: "BNK", score: 91 },
      ],
    }),
    f(
      "query",
      "area",
      "SELECT s.course, COUNT(*), AVG(m.score) FROM students s JOIN marks m ON s.id = m.sid WHERE s.fee IS NOT NULL GROUP BY s.course HAVING COUNT(*) >= 1 ORDER BY s.course LIMIT 10",
      "SQL (one or more statements separated by ;)",
    ),
    f("stopOnError", "text", "yes", "stop at the first failing statement", ["yes", "no"]),
  ],
  run(i) {
    need(
      typeof i.query === "string" && i.query.trim().length > 0 && i.query.length <= 20000,
      "query must be 1-20000 characters",
    );
    const { eng, types } = load(i.tables),
      stmts = splitStatements(lex(i.query));
    need(stmts.length >= 1 && stmts.length <= 100, "1-100 statements");
    const results = [];
    let last = null;
    for (const toks of stmts) {
      const sql = toks
        .map((x) => (x.t === "str" ? `'${x.v}'` : x.v))
        .join(" ")
        .slice(0, 120);
      try {
        const ast = new Parser(toks).statement(),
          plan = ast.k === "select" ? explain(eng, ast) : undefined,
          r = eng.exec(toks);
        const entry = {
          sql,
          ...r,
          ...(r.type === "select" ? { matrix: r.rows, rows: objectify(r.columns, r.rows) } : {}),
          ...(plan ? { plan } : {}),
        };
        results.push(entry);
        if (r.type === "select") last = entry;
      } catch (e) {
        if (!(e instanceof VErr)) throw e;
        if (stmts.length === 1) throw e; // a single bad statement is a validation error, exactly as before
        results.push({ sql, type: "error", error: e.message });
        if (i.stopOnError !== "no") break;
      }
    }
    const errors = results
        .filter((r) => r.type === "error")
        .map((r) => ({ sql: r.sql, error: r.error })),
      after = Object.fromEntries(Object.entries(eng.db.tables).map(([n, t]) => [n, t.rows]));
    return {
      rowCount: last ? last.count : 0,
      columns: last ? last.columns : [],
      rows: last ? last.rows : [],
      matrix: last ? last.matrix : [],
      plan: last ? last.plan : [],
      statements: results.length,
      failed: errors.length,
      errors,
      results,
      columnTypes: types,
      schemaAfter: describe(eng.db),
      tablesAfter: after,
      inTransaction: eng.inTransaction,
      note: "Identifiers are case-insensitive and shown in lower case. NULL follows SQL three-valued logic (NULL = NULL is unknown). A statement that fails changes nothing. Data is rebuilt from the tables you supply on every run: copy tablesAfter back into tables to keep changes.",
    };
  },
});
