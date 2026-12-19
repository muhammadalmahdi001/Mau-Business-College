import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { Sql, describe } from "../../core/lib/sql.mjs";
const DEMO = `CREATE TABLE IF NOT EXISTS course (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL UNIQUE, credits INTEGER CHECK (credits > 0));
CREATE TABLE IF NOT EXISTS student (id INTEGER PRIMARY KEY, name VARCHAR(30) NOT NULL, cohort TEXT DEFAULT 'A');
CREATE TABLE IF NOT EXISTS enrol (student_id INTEGER REFERENCES student(id), course_id INTEGER REFERENCES course(id), mark REAL, PRIMARY KEY (student_id, course_id));
INSERT INTO course (title, credits) VALUES ('Networking', 4), ('Databases', 3), ('Maths', 2);
INSERT INTO student (id, name, cohort) VALUES (1, 'Amina', 'A'), (2, 'Brian', 'B'), (3, 'Chebet', 'A');
INSERT INTO enrol VALUES (1, 1, 78), (1, 2, 64), (2, 1, 55), (3, 2, 91);
BEGIN;
DELETE FROM enrol WHERE mark < 60;
SAVEPOINT s1;
UPDATE enrol SET mark = mark + 5;
ROLLBACK TO s1;
COMMIT;
BEGIN;
DELETE FROM enrol;
ROLLBACK;
SELECT s.name, c.title, e.mark FROM enrol e JOIN student s ON s.id = e.student_id JOIN course c ON c.id = e.course_id WHERE e.mark > (SELECT AVG(mark) FROM enrol) ORDER BY e.mark DESC;
SELECT c.title, COUNT(e.student_id) AS enrolled, ROUND(AVG(e.mark), 1) AS avg_mark FROM course c LEFT JOIN enrol e ON e.course_id = c.id GROUP BY c.title ORDER BY enrolled DESC, c.title;
SELECT name FROM student s WHERE NOT EXISTS (SELECT 1 FROM enrol e WHERE e.student_id = s.id);
INSERT INTO enrol VALUES (9, 1, 50);
INSERT INTO course (title, credits) VALUES ('Maths', 2);`;
export default svc({
  id: "SDL-301",
  lab: "SDLAB",
  title: "SQL engine: DDL, DML, joins with subqueries and transactions",
  summary:
    "A working relational engine for learners (replaces the SELECT-only subset of SDL-103): CREATE/ALTER/DROP TABLE and indexes, INSERT/UPDATE/DELETE, INNER/LEFT/RIGHT/CROSS joins, derived tables, correlated scalar/IN/EXISTS subqueries, GROUP BY/HAVING, UNION, constraints (PRIMARY KEY, UNIQUE, NOT NULL, CHECK, DEFAULT, FOREIGN KEY with RESTRICT) and real transactions with SAVEPOINT / ROLLBACK TO. Every statement is atomic, the database persists per learner between runs.",
  stateful: true,
  fields: [
    f("script", "area", DEMO, "SQL script (separate statements with ;)"),
    f("reset", "text", "yes", "start from an empty database", ["yes", "no"]),
    f("stopOnError", "text", "no", "stop at the first error", ["no", "yes"]),
  ],
  run(i, ctx) {
    need(
      i.script.trim().length > 0 && i.script.length <= 40000,
      "script must be 1-40000 characters",
    );
    const key = "sqldb",
      saved = i.reset === "yes" ? null : ctx.ws.get(key),
      eng = new Sql(saved || undefined),
      results = eng.run(i.script, { stopOnError: i.stopOnError === "yes" });
    const size = JSON.stringify(eng.export()).length;
    need(size <= 4e6, "database is larger than 4 MB: drop some data");
    ctx.ws.put(key, eng.export());
    const errors = results.filter((r) => r.type === "error");
    return {
      statements: results.length,
      succeeded: results.length - errors.length,
      failed: errors.length,
      results,
      errors: errors.map((e) => ({ sql: e.sql, error: e.error })),
      inTransaction: eng.inTransaction,
      schema: describe(eng.db),
      note: "A statement that fails changes nothing (atomic). An open transaction stays open between runs until you COMMIT or ROLLBACK. Identifiers are case-insensitive.",
    };
  },
});
