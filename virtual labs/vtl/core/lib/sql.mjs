// A small but real relational SQL engine (zero dependencies). Everything lives in a JSON-serialisable object so it can be persisted per learner.
// Supported: CREATE/DROP/ALTER TABLE, CREATE [UNIQUE] INDEX, INSERT (VALUES / SELECT), UPDATE, DELETE,
// SELECT with INNER/LEFT/RIGHT/CROSS joins, derived tables, scalar / IN / EXISTS (correlated) subqueries, GROUP BY / HAVING, aggregates,
// DISTINCT, ORDER BY, LIMIT/OFFSET, UNION [ALL], CASE, CAST, scalar functions, three-valued NULL logic,
// constraints (PRIMARY KEY, NOT NULL, UNIQUE, CHECK, DEFAULT, AUTOINCREMENT, FOREIGN KEY with RESTRICT),
// transactions (BEGIN / COMMIT / ROLLBACK / SAVEPOINT / ROLLBACK TO / RELEASE) and statement-level atomicity.
// Identifiers are case-insensitive and folded to lower case.
import { VErr } from "../util.mjs";
const err = (m) => new VErr(m);
const RESERVED = new Set(
  "SELECT FROM WHERE GROUP BY HAVING ORDER LIMIT OFFSET JOIN INNER LEFT RIGHT CROSS OUTER ON USING UNION ALL AND OR NOT IN IS NULL LIKE BETWEEN EXISTS CASE WHEN THEN ELSE END AS SET VALUES INTO DISTINCT ASC DESC".split(
    " ",
  ),
);
const AGG = new Set(["COUNT", "SUM", "AVG", "MIN", "MAX", "GROUP_CONCAT"]);
export const MAX_ROWS = 100000;

export function lex(src) {
  const t = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === "-" && src[i + 1] === "-") {
      while (i < n && src[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && src[i + 1] === "*") {
      const e = src.indexOf("*/", i + 2);
      if (e < 0) throw err("SQL syntax error: unterminated comment");
      i = e + 2;
      continue;
    }
    if (/\d/.test(c) || (c === "." && /\d/.test(src[i + 1] || ""))) {
      const m = /\d*\.?\d+(?:[eE][+-]?\d+)?|\d+\./y;
      m.lastIndex = i;
      const r = m.exec(src);
      t.push({ t: "num", v: Number(r[0]) });
      i += r[0].length;
      continue;
    }
    if (c === "'") {
      let s = "",
        j = i + 1;
      for (; ; j++) {
        if (j >= n) throw err("SQL syntax error: unterminated string");
        if (src[j] === "'") {
          if (src[j + 1] === "'") {
            s += "'";
            j++;
            continue;
          }
          break;
        }
        s += src[j];
      }
      t.push({ t: "str", v: s });
      i = j + 1;
      continue;
    }
    if (c === '"' || c === "`") {
      const e = src.indexOf(c, i + 1);
      if (e < 0) throw err("SQL syntax error: unterminated quoted name");
      t.push({ t: "id", v: src.slice(i + 1, e) });
      i = e + 1;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < n && /[\w$]/.test(src[j])) j++;
      const w = src.slice(i, j);
      t.push({ t: "w", v: w, u: w.toUpperCase() });
      i = j;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (["<=", ">=", "<>", "!=", "||", "=="].includes(two)) {
      t.push({ t: "op", v: two });
      i += 2;
      continue;
    }
    if ("=<>+-*/%(),.;".includes(c)) {
      t.push({ t: "op", v: c });
      i++;
      continue;
    }
    throw err(`SQL syntax error: unexpected character "${c}"`);
  }
  return t;
}
const splitStatements = (tokens) => {
  const out = [];
  let cur = [];
  for (const k of tokens) {
    if (k.t === "op" && k.v === ";") {
      if (cur.length) out.push(cur);
      cur = [];
    } else cur.push(k);
  }
  if (cur.length) out.push(cur);
  return out;
};

class Parser {
  constructor(tokens) {
    this.tk = [...tokens, { t: "eof", v: "" }];
    this.p = 0;
  }
  get cur() {
    return this.tk[this.p];
  }
  isW(...ws) {
    const t = this.cur;
    return t.t === "w" && ws.includes(t.u);
  }
  isOp(...os) {
    const t = this.cur;
    return t.t === "op" && os.includes(t.v);
  }
  eatW(w) {
    if (this.isW(w)) {
      this.p++;
      return true;
    }
    return false;
  }
  eatOp(o) {
    if (this.isOp(o)) {
      this.p++;
      return true;
    }
    return false;
  }
  needW(w) {
    if (!this.eatW(w)) this.fail(`expected ${w}`);
  }
  needOp(o) {
    if (!this.eatOp(o)) this.fail(`expected "${o}"`);
  }
  fail(m) {
    const t = this.cur;
    throw err(
      `SQL syntax error: ${m} near ${t.t === "eof" ? "end of statement" : JSON.stringify(String(t.v))}`,
    );
  }
  ident() {
    const t = this.cur;
    if (t.t === "id" || (t.t === "w" && !RESERVED.has(t.u))) {
      this.p++;
      return t.v.toLowerCase();
    }
    this.fail("expected a name");
  }
  done() {
    if (this.cur.t !== "eof") this.fail("unexpected extra text");
  }
  statement() {
    const t = this.cur;
    if (t.t !== "w") this.fail("expected a statement");
    switch (t.u) {
      case "SELECT": {
        const s = this.select();
        this.done();
        return s;
      }
      case "INSERT":
        return this.insert();
      case "UPDATE":
        return this.update();
      case "DELETE":
        return this.del();
      case "CREATE":
        return this.create();
      case "DROP":
        return this.drop();
      case "ALTER":
        return this.alter();
      case "BEGIN":
      case "START": {
        this.p++;
        this.eatW("TRANSACTION");
        this.done();
        return { k: "begin" };
      }
      case "COMMIT":
      case "END": {
        this.p++;
        this.eatW("TRANSACTION");
        this.done();
        return { k: "commit" };
      }
      case "ROLLBACK": {
        this.p++;
        this.eatW("TRANSACTION");
        let to = null;
        if (this.eatW("TO")) {
          this.eatW("SAVEPOINT");
          to = this.ident();
        }
        this.done();
        return { k: "rollback", to };
      }
      case "SAVEPOINT": {
        this.p++;
        const name = this.ident();
        this.done();
        return { k: "savepoint", name };
      }
      case "RELEASE": {
        this.p++;
        this.eatW("SAVEPOINT");
        const name = this.ident();
        this.done();
        return { k: "release", name };
      }
      default:
        this.fail(`unsupported statement ${t.u}`);
    }
  }
  // ---------- SELECT ----------
  select() {
    const cores = [],
      all = [];
    cores.push(this.core());
    while (this.isW("UNION")) {
      this.p++;
      all.push(this.eatW("ALL"));
      cores.push(this.core());
    }
    const order = [];
    if (this.eatW("ORDER")) {
      this.needW("BY");
      do {
        const e = this.expr();
        let dir = 1;
        if (this.eatW("DESC")) dir = -1;
        else this.eatW("ASC");
        order.push({ e, dir });
      } while (this.eatOp(","));
    }
    let limit = null,
      offset = null;
    if (this.eatW("LIMIT")) {
      limit = this.expr();
      if (this.eatW("OFFSET")) offset = this.expr();
      else if (this.eatOp(",")) {
        offset = limit;
        limit = this.expr();
      }
    }
    return { k: "select", cores, all, order, limit, offset };
  }
  core() {
    this.needW("SELECT");
    const distinct = this.eatW("DISTINCT");
    this.eatW("ALL");
    const items = [];
    do {
      if (this.isOp("*")) {
        this.p++;
        items.push({ star: true });
        continue;
      }
      if (
        this.cur.t !== "eof" &&
        this.tk[this.p + 1]?.v === "." &&
        this.tk[this.p + 2]?.v === "*" &&
        (this.cur.t === "w" || this.cur.t === "id")
      ) {
        const tb = this.ident();
        this.p += 2;
        items.push({ star: true, table: tb });
        continue;
      }
      const e = this.expr();
      let alias = null;
      if (this.eatW("AS")) alias = this.ident();
      else if (this.cur.t === "id" || (this.cur.t === "w" && !RESERVED.has(this.cur.u)))
        alias = this.ident();
      items.push({ e, alias });
    } while (this.eatOp(","));
    let from = null;
    if (this.eatW("FROM")) from = this.from();
    const where = this.eatW("WHERE") ? this.expr() : null;
    const group = [];
    if (this.eatW("GROUP")) {
      this.needW("BY");
      do group.push(this.expr());
      while (this.eatOp(","));
    }
    const having = this.eatW("HAVING") ? this.expr() : null;
    return { distinct, items, from, where, group, having };
  }
  source() {
    if (this.eatOp("(")) {
      if (!this.isW("SELECT")) this.fail("expected SELECT in derived table");
      const sub = this.select();
      this.needOp(")");
      this.eatW("AS");
      const alias = this.ident();
      return { sub, alias };
    }
    const table = this.ident();
    let alias = table;
    if (this.eatW("AS")) alias = this.ident();
    else if (this.cur.t === "id" || (this.cur.t === "w" && !RESERVED.has(this.cur.u)))
      alias = this.ident();
    return { table, alias };
  }
  from() {
    const first = this.source(),
      joins = [];
    for (;;) {
      if (this.eatOp(",")) {
        joins.push({ type: "cross", src: this.source() });
        continue;
      }
      let type = null;
      if (this.eatW("JOIN")) type = "inner";
      else if (this.isW("INNER")) {
        this.p++;
        this.needW("JOIN");
        type = "inner";
      } else if (this.isW("CROSS")) {
        this.p++;
        this.needW("JOIN");
        type = "cross";
      } else if (this.isW("LEFT", "RIGHT")) {
        type = this.cur.u.toLowerCase();
        this.p++;
        this.eatW("OUTER");
        this.needW("JOIN");
      }
      if (!type) break;
      const src = this.source();
      let on = null,
        using = null;
      if (this.eatW("ON")) on = this.expr();
      else if (this.eatW("USING")) {
        this.needOp("(");
        using = [];
        do using.push(this.ident());
        while (this.eatOp(","));
        this.needOp(")");
      } else if (type !== "cross") this.fail("JOIN needs ON or USING");
      joins.push({ type, src, on, using });
    }
    return { first, joins };
  }
  // ---------- expressions ----------
  expr() {
    return this.or();
  }
  or() {
    let l = this.and();
    while (this.eatW("OR")) l = { k: "bin", op: "OR", l, r: this.and() };
    return l;
  }
  and() {
    let l = this.not();
    while (this.eatW("AND")) l = { k: "bin", op: "AND", l, r: this.not() };
    return l;
  }
  not() {
    if (this.isW("NOT") && !(this.tk[this.p + 1]?.u === "EXISTS")) {
      this.p++;
      return { k: "un", op: "NOT", e: this.not() };
    }
    return this.cmp();
  }
  cmp() {
    let l = this.add();
    for (;;) {
      if (this.isOp("=", "==", "<>", "!=", "<", ">", "<=", ">=")) {
        let op = this.cur.v;
        this.p++;
        if (op === "==") op = "=";
        if (op === "!=") op = "<>";
        l = { k: "bin", op, l, r: this.add() };
        continue;
      }
      if (this.isW("IS")) {
        this.p++;
        const neg = this.eatW("NOT");
        if (this.eatW("NULL")) l = { k: "isnull", e: l, neg };
        else if (this.isW("TRUE", "FALSE")) {
          const v = this.cur.u === "TRUE";
          this.p++;
          l = { k: "istruth", e: l, v, neg };
        } else this.fail("expected NULL, TRUE or FALSE after IS");
        continue;
      }
      let neg = false;
      const save = this.p;
      if (this.isW("NOT")) {
        neg = true;
        this.p++;
      }
      if (this.eatW("LIKE")) {
        l = { k: "like", e: l, pat: this.add(), neg };
        continue;
      }
      if (this.eatW("BETWEEN")) {
        const lo = this.add();
        this.needW("AND");
        const hi = this.add();
        l = { k: "between", e: l, lo, hi, neg };
        continue;
      }
      if (this.eatW("IN")) {
        this.needOp("(");
        if (this.isW("SELECT")) {
          const sub = this.select();
          this.needOp(")");
          l = { k: "in", e: l, sub, neg };
        } else {
          const list = [];
          do list.push(this.expr());
          while (this.eatOp(","));
          this.needOp(")");
          l = { k: "in", e: l, list, neg };
        }
        continue;
      }
      this.p = save;
      return l;
    }
  }
  add() {
    let l = this.mul();
    while (this.isOp("+", "-", "||")) {
      const op = this.cur.v;
      this.p++;
      l = { k: "bin", op, l, r: this.mul() };
    }
    return l;
  }
  mul() {
    let l = this.unary();
    while (this.isOp("*", "/", "%")) {
      const op = this.cur.v;
      this.p++;
      l = { k: "bin", op, l, r: this.unary() };
    }
    return l;
  }
  unary() {
    if (this.isOp("-")) {
      this.p++;
      return { k: "un", op: "-", e: this.unary() };
    }
    if (this.isOp("+")) {
      this.p++;
      return this.unary();
    }
    return this.primary();
  }
  primary() {
    const t = this.cur;
    if (t.t === "num") {
      this.p++;
      return { k: "lit", v: t.v };
    }
    if (t.t === "str") {
      this.p++;
      return { k: "lit", v: t.v };
    }
    if (t.t === "w") {
      if (t.u === "NULL") {
        this.p++;
        return { k: "lit", v: null };
      }
      if (t.u === "TRUE") {
        this.p++;
        return { k: "lit", v: true };
      }
      if (t.u === "FALSE") {
        this.p++;
        return { k: "lit", v: false };
      }
      if (t.u === "EXISTS" || (t.u === "NOT" && this.tk[this.p + 1]?.u === "EXISTS")) {
        const neg = t.u === "NOT";
        this.p += neg ? 2 : 1;
        this.needOp("(");
        const sub = this.select();
        this.needOp(")");
        return { k: "exists", sub, neg };
      }
      if (t.u === "CASE") {
        this.p++;
        const operand = this.isW("WHEN") ? null : this.expr(),
          whens = [];
        while (this.eatW("WHEN")) {
          const c = this.expr();
          this.needW("THEN");
          whens.push({ c, r: this.expr() });
        }
        if (!whens.length) this.fail("CASE needs WHEN");
        const els = this.eatW("ELSE") ? this.expr() : null;
        this.needW("END");
        return { k: "case", operand, whens, els };
      }
      if (t.u === "CAST" && this.tk[this.p + 1]?.v === "(") {
        this.p += 2;
        const e = this.expr();
        this.needW("AS");
        const ty = this.type();
        this.needOp(")");
        return { k: "cast", e, ty };
      }
    }
    if (t.t === "op" && t.v === "(") {
      this.p++;
      if (this.isW("SELECT")) {
        const sub = this.select();
        this.needOp(")");
        return { k: "sub", sub };
      }
      const e = this.expr();
      this.needOp(")");
      return e;
    }
    if (t.t === "w" || t.t === "id") {
      if (t.t === "w" && this.tk[this.p + 1]?.v === "(" && this.tk[this.p + 1].t === "op") {
        this.p += 2;
        const name = t.u;
        if (AGG.has(name)) {
          if (this.eatOp("*")) {
            this.needOp(")");
            if (name !== "COUNT") this.fail("only COUNT accepts *");
            return { k: "agg", name, star: true };
          }
          const distinct = this.eatW("DISTINCT");
          const arg = this.expr();
          let sep = null;
          if (name === "GROUP_CONCAT" && this.eatOp(",")) sep = this.expr();
          this.needOp(")");
          return { k: "agg", name, arg, distinct, sep };
        }
        const args = [];
        if (!this.isOp(")"))
          do args.push(this.expr());
          while (this.eatOp(","));
        this.needOp(")");
        return { k: "fn", name, args };
      }
      const a = this.ident();
      if (this.isOp(".")) {
        this.p++;
        return { k: "col", t: a, n: this.ident() };
      }
      return { k: "col", t: null, n: a };
    }
    this.fail("expected an expression");
  }
  type() {
    const t = this.cur;
    if (t.t !== "w") this.fail("expected a type name");
    this.p++;
    let name = t.u,
      len = null;
    if (this.eatOp("(")) {
      len = this.cur.v;
      this.p++;
      if (this.eatOp(",")) this.p++;
      this.needOp(")");
    }
    return { name, len: len == null ? null : Number(len) };
  }
  // ---------- DML / DDL ----------
  insert() {
    this.p++;
    this.needW("INTO");
    const table = this.ident();
    let cols = null;
    if (this.isOp("(")) {
      this.p++;
      cols = [];
      do cols.push(this.ident());
      while (this.eatOp(","));
      this.needOp(")");
    }
    if (this.isW("SELECT")) {
      const sub = this.select();
      this.done();
      return { k: "insert", table, cols, sub };
    }
    this.needW("VALUES");
    const rows = [];
    do {
      this.needOp("(");
      const r = [];
      do r.push(this.expr());
      while (this.eatOp(","));
      this.needOp(")");
      rows.push(r);
    } while (this.eatOp(","));
    this.done();
    return { k: "insert", table, cols, rows };
  }
  update() {
    this.p++;
    const table = this.ident();
    this.needW("SET");
    const sets = [];
    do {
      const c = this.ident();
      this.needOp("=");
      sets.push({ c, e: this.expr() });
    } while (this.eatOp(","));
    const where = this.eatW("WHERE") ? this.expr() : null;
    this.done();
    return { k: "update", table, sets, where };
  }
  del() {
    this.p++;
    this.needW("FROM");
    const table = this.ident();
    const where = this.eatW("WHERE") ? this.expr() : null;
    this.done();
    return { k: "delete", table, where };
  }
  coldef() {
    const name = this.ident(),
      ty = this.type(),
      c = {
        name,
        type: ty.name,
        len: ty.len,
        notNull: false,
        unique: false,
        pk: false,
        auto: false,
        def: undefined,
        check: null,
        ref: null,
      };
    for (;;) {
      if (this.eatW("PRIMARY")) {
        this.needW("KEY");
        c.pk = true;
        c.notNull = true;
        if (this.eatW("AUTOINCREMENT")) c.auto = true;
      } else if (this.eatW("AUTOINCREMENT")) c.auto = true;
      else if (this.eatW("NOT")) {
        this.needW("NULL");
        c.notNull = true;
      } else if (this.eatW("NULL")) {
        /* nullable */
      } else if (this.eatW("UNIQUE")) c.unique = true;
      else if (this.eatW("DEFAULT")) {
        const e = this.unary();
        c.def =
          e.k === "lit"
            ? e.v
            : e.k === "un" && e.e.k === "lit"
              ? -e.e.v
              : this.fail("DEFAULT must be a constant");
      } else if (this.eatW("CHECK")) {
        this.needOp("(");
        c.check = this.expr();
        this.needOp(")");
      } else if (this.eatW("REFERENCES")) {
        const rt = this.ident();
        let rc = null;
        if (this.eatOp("(")) {
          rc = this.ident();
          this.needOp(")");
        }
        c.ref = { table: rt, col: rc };
      } else break;
    }
    return c;
  }
  create() {
    this.p++;
    let unique = false;
    if (this.eatW("UNIQUE")) unique = true;
    if (this.eatW("INDEX")) {
      const name = this.ident();
      this.needW("ON");
      const table = this.ident();
      this.needOp("(");
      const cols = [];
      do cols.push(this.ident());
      while (this.eatOp(","));
      this.needOp(")");
      this.done();
      return { k: "createindex", name, table, cols, unique };
    }
    this.needW("TABLE");
    let ine = false;
    if (this.eatW("IF")) {
      this.needW("NOT");
      this.needW("EXISTS");
      ine = true;
    }
    const name = this.ident();
    this.needOp("(");
    const cols = [],
      tcons = [];
    do {
      if (this.isW("PRIMARY")) {
        this.p++;
        this.needW("KEY");
        this.needOp("(");
        const c = [];
        do c.push(this.ident());
        while (this.eatOp(","));
        this.needOp(")");
        tcons.push({ pk: c });
      } else if (this.isW("UNIQUE")) {
        this.p++;
        this.needOp("(");
        const c = [];
        do c.push(this.ident());
        while (this.eatOp(","));
        this.needOp(")");
        tcons.push({ unique: c });
      } else if (this.isW("FOREIGN")) {
        this.p++;
        this.needW("KEY");
        this.needOp("(");
        const c = this.ident();
        this.needOp(")");
        this.needW("REFERENCES");
        const rt = this.ident();
        let rc = null;
        if (this.eatOp("(")) {
          rc = this.ident();
          this.needOp(")");
        }
        tcons.push({ fk: { col: c, table: rt, refCol: rc } });
      } else if (this.isW("CHECK")) {
        this.p++;
        this.needOp("(");
        const e = this.expr();
        this.needOp(")");
        tcons.push({ check: e });
      } else cols.push(this.coldef());
    } while (this.eatOp(","));
    this.needOp(")");
    this.done();
    return { k: "createtable", name, ine, cols, tcons };
  }
  drop() {
    this.p++;
    if (this.eatW("INDEX")) {
      const name = this.ident();
      this.done();
      return { k: "dropindex", name };
    }
    this.needW("TABLE");
    let ie = false;
    if (this.eatW("IF")) {
      this.needW("EXISTS");
      ie = true;
    }
    const name = this.ident();
    this.done();
    return { k: "droptable", name, ie };
  }
  alter() {
    this.p++;
    this.needW("TABLE");
    const table = this.ident();
    if (this.eatW("ADD")) {
      this.eatW("COLUMN");
      const col = this.coldef();
      this.done();
      return { k: "addcol", table, col };
    }
    if (this.eatW("DROP")) {
      this.eatW("COLUMN");
      const col = this.ident();
      this.done();
      return { k: "dropcol", table, col };
    }
    if (this.eatW("RENAME")) {
      if (this.eatW("TO")) {
        const to = this.ident();
        this.done();
        return { k: "renametable", table, to };
      }
      this.eatW("COLUMN");
      const from = this.ident();
      this.needW("TO");
      const to = this.ident();
      this.done();
      return { k: "renamecol", table, from, to };
    }
    this.fail("expected ADD, DROP or RENAME");
  }
}

// ---------- value semantics ----------
const isNum = (v) => typeof v === "number";
const truth = (v) =>
  v === null || v === undefined
    ? null
    : typeof v === "boolean"
      ? v
      : isNum(v)
        ? v !== 0
        : String(v).length > 0 && !Number.isNaN(Number(v))
          ? Number(v) !== 0
          : false;
const cmpVals = (a, b) => {
  if (isNum(a) && isNum(b)) return a < b ? -1 : a > b ? 1 : 0;
  if (typeof a === "boolean") a = +a;
  if (typeof b === "boolean") b = +b;
  if (isNum(a) && isNum(b)) return a < b ? -1 : a > b ? 1 : 0;
  if (isNum(a) && !isNum(b)) return -1;
  if (!isNum(a) && isNum(b)) return 1;
  const x = String(a),
    y = String(b);
  return x < y ? -1 : x > y ? 1 : 0;
};
const likeRe = (pat) =>
  new RegExp(
    "^" +
      String(pat)
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replace(/%/g, ".*")
        .replace(/_/g, ".") +
      "$",
    "is",
  );
const keyOf = (v) => (v === null ? "N" : typeof v + ":" + v);
const labelOf = (e) =>
  e.k === "col"
    ? e.n
    : e.k === "agg"
      ? `${e.name.toLowerCase()}(${e.star ? "*" : e.distinct ? "distinct " + labelOf(e.arg) : labelOf(e.arg)})`
      : e.k === "fn"
        ? `${e.name.toLowerCase()}(${e.args.map(labelOf).join(", ")})`
        : e.k === "lit"
          ? String(e.v)
          : e.k === "cast"
            ? `cast(${labelOf(e.e)})`
            : e.k === "bin"
              ? `${labelOf(e.l)}${e.op}${labelOf(e.r)}`
              : e.k === "sub"
                ? "(subquery)"
                : "expr";
const hasAgg = (e) => {
  if (!e || typeof e !== "object") return false;
  if (e.k === "agg") return true;
  if (e.k === "sub" || e.k === "exists") return false;
  if (e.k === "in" && !e.sub) return hasAgg(e.e) || e.list.some(hasAgg);
  return Object.values(e).some((v) =>
    Array.isArray(v) ? v.some(hasAgg) : v && typeof v === "object" && v.k ? hasAgg(v) : false,
  );
};

export class Sql {
  constructor(state) {
    this.db = state?.db || { tables: {}, indexes: {} };
    this.tx = state?.tx || null;
    this.lastInsertId = null;
  }
  export() {
    return { db: this.db, tx: this.tx };
  }
  get inTransaction() {
    return !!this.tx;
  }
  tbl(name) {
    const t = this.db.tables[name];
    if (!t) throw err(`no such table: ${name}`);
    return t;
  }
  // Run a whole script; every statement is atomic. stopOnError=false keeps going and reports each error.
  run(script, { stopOnError = true } = {}) {
    const stmts = splitStatements(lex(script)),
      out = [];
    if (stmts.length > 200) throw err("script too long: 200 statements maximum");
    for (const toks of stmts) {
      const text = toks
        .map((x) => (x.t === "str" ? `'${x.v}'` : x.v))
        .join(" ")
        .slice(0, 90);
      try {
        out.push({ sql: text, ...this.exec(toks) });
      } catch (e) {
        if (!(e instanceof VErr)) throw e;
        out.push({ sql: text, type: "error", error: e.message });
        if (stopOnError) break;
      }
    }
    return out;
  }
  exec(toks) {
    const ast = new Parser(toks).statement(),
      snap = structuredClone(this.db),
      lastId = this.lastInsertId;
    try {
      return this.apply(ast);
    } catch (e) {
      this.db = snap;
      this.lastInsertId = lastId;
      throw e;
    }
  }
  apply(a) {
    switch (a.k) {
      case "select": {
        const r = this.runSelect(a, null);
        return {
          type: "select",
          columns: r.labels,
          rows: r.recs.map((x) => x.out),
          count: r.recs.length,
        };
      }
      case "begin":
        if (this.tx) throw err("cannot start a transaction within a transaction");
        this.tx = { base: structuredClone(this.db), saves: [] };
        return { type: "begin" };
      case "commit":
        if (!this.tx) throw err("cannot commit: no transaction is active");
        this.tx = null;
        return { type: "commit" };
      case "rollback":
        if (!this.tx) throw err("cannot rollback: no transaction is active");
        if (a.to) {
          const i = this.tx.saves.findIndex((s) => s.name === a.to);
          if (i < 0) throw err(`no such savepoint: ${a.to}`);
          this.db = structuredClone(this.tx.saves[i].db);
          this.tx.saves.length = i + 1;
          return { type: "rollback", to: a.to };
        }
        this.db = this.tx.base;
        this.tx = null;
        return { type: "rollback" };
      case "savepoint":
        if (!this.tx) throw err("SAVEPOINT needs an active transaction (BEGIN first)");
        this.tx.saves.push({ name: a.name, db: structuredClone(this.db) });
        return { type: "savepoint", name: a.name };
      case "release": {
        if (!this.tx) throw err("no transaction is active");
        const i = this.tx.saves.findIndex((s) => s.name === a.name);
        if (i < 0) throw err(`no such savepoint: ${a.name}`);
        this.tx.saves.length = i;
        return { type: "release", name: a.name };
      }
      case "createtable":
        return this.createTable(a);
      case "droptable": {
        if (!this.db.tables[a.name]) {
          if (a.ie) return { type: "drop", note: "table did not exist" };
          throw err(`no such table: ${a.name}`);
        }
        for (const [n, t] of Object.entries(this.db.tables))
          if (n !== a.name && t.cols.some((c) => c.ref?.table === a.name))
            throw err(`cannot drop ${a.name}: table ${n} has a foreign key referencing it`);
        delete this.db.tables[a.name];
        for (const [n, ix] of Object.entries(this.db.indexes))
          if (ix.table === a.name) delete this.db.indexes[n];
        return { type: "drop" };
      }
      case "createindex": {
        const t = this.tbl(a.table);
        for (const c of a.cols)
          if (!t.cols.some((x) => x.name === c)) throw err(`no such column: ${c}`);
        if (this.db.indexes[a.name]) throw err(`index ${a.name} already exists`);
        if (a.unique) {
          const seen = new Set();
          for (const r of t.rows) {
            const k = a.cols.map((c) => keyOf(r[c])).join("|");
            if (!a.cols.some((c) => r[c] === null) && seen.has(k))
              throw err(`cannot create unique index: duplicate values in ${a.cols.join(",")}`);
            seen.add(k);
          }
        }
        this.db.indexes[a.name] = { table: a.table, cols: a.cols, unique: a.unique };
        return { type: "createindex" };
      }
      case "dropindex":
        if (!this.db.indexes[a.name]) throw err(`no such index: ${a.name}`);
        delete this.db.indexes[a.name];
        return { type: "dropindex" };
      case "addcol": {
        const t = this.tbl(a.table);
        if (t.cols.some((c) => c.name === a.col.name)) throw err(`duplicate column: ${a.col.name}`);
        if (a.col.pk) throw err("cannot ADD a PRIMARY KEY column");
        if (a.col.notNull && a.col.def === undefined && t.rows.length)
          throw err("cannot add a NOT NULL column without a DEFAULT to a table that has rows");
        t.cols.push(a.col);
        for (const r of t.rows)
          r[a.col.name] = a.col.def === undefined ? null : this.coerce(a.col, a.col.def);
        return { type: "alter" };
      }
      case "dropcol": {
        const t = this.tbl(a.table),
          c = t.cols.find((x) => x.name === a.col);
        if (!c) throw err(`no such column: ${a.col}`);
        if (c.pk || t.pk?.includes(a.col)) throw err("cannot drop a PRIMARY KEY column");
        if (t.cols.length === 1) throw err("cannot drop the only column");
        if (t.uniques.some((u) => u.includes(a.col)))
          throw err("cannot drop a column used by a UNIQUE constraint");
        if (
          Object.values(this.db.indexes).some(
            (ix) => ix.table === a.table && ix.cols.includes(a.col),
          )
        )
          throw err("cannot drop a column used by an index");
        for (const [n, o] of Object.entries(this.db.tables))
          if (o.cols.some((x) => x.ref?.table === a.table && (x.ref.col || o.pkName) === a.col))
            throw err(`column is referenced by ${n}`);
        t.cols = t.cols.filter((x) => x.name !== a.col);
        for (const r of t.rows) delete r[a.col];
        return { type: "alter" };
      }
      case "renametable": {
        const t = this.tbl(a.table);
        if (this.db.tables[a.to]) throw err(`table ${a.to} already exists`);
        this.db.tables[a.to] = t;
        delete this.db.tables[a.table];
        for (const o of Object.values(this.db.tables))
          for (const c of o.cols) if (c.ref?.table === a.table) c.ref.table = a.to;
        for (const ix of Object.values(this.db.indexes)) if (ix.table === a.table) ix.table = a.to;
        return { type: "alter" };
      }
      case "renamecol": {
        const t = this.tbl(a.table),
          c = t.cols.find((x) => x.name === a.from);
        if (!c) throw err(`no such column: ${a.from}`);
        if (t.cols.some((x) => x.name === a.to)) throw err(`duplicate column: ${a.to}`);
        c.name = a.to;
        for (const r of t.rows) {
          r[a.to] = r[a.from];
          delete r[a.from];
        }
        t.pk = t.pk.map((x) => (x === a.from ? a.to : x));
        t.uniques = t.uniques.map((u) => u.map((x) => (x === a.from ? a.to : x)));
        for (const o of Object.values(this.db.tables))
          for (const x of o.cols)
            if (x.ref?.table === a.table && x.ref.col === a.from) x.ref.col = a.to;
        return { type: "alter" };
      }
      case "insert":
        return this.insert(a);
      case "update":
        return this.update(a);
      case "delete":
        return this.delete(a);
      default:
        throw err(`unsupported statement ${a.k}`);
    }
  }
  createTable(a) {
    if (this.db.tables[a.name]) {
      if (a.ine) return { type: "create", note: "table already existed" };
      throw err(`table ${a.name} already exists`);
    }
    if (!a.cols.length) throw err("a table needs at least one column");
    const names = new Set();
    for (const c of a.cols) {
      if (names.has(c.name)) throw err(`duplicate column: ${c.name}`);
      names.add(c.name);
      if (
        !/^(INT|INTEGER|BIGINT|SMALLINT|REAL|FLOAT|DOUBLE|DECIMAL|NUMERIC|TEXT|VARCHAR|CHAR|STRING|BOOLEAN|BOOL|DATE)$/.test(
          c.type,
        )
      )
        throw err(`unsupported column type ${c.type}`);
    }
    const t = {
      cols: a.cols,
      pk: a.cols.filter((c) => c.pk).map((c) => c.name),
      uniques: a.cols.filter((c) => c.unique && !c.pk).map((c) => [c.name]),
      checks: [],
      rows: [],
      seq: 0,
    };
    for (const tc of a.tcons) {
      if (tc.pk) {
        if (t.pk.length) throw err("multiple PRIMARY KEY definitions");
        for (const c of tc.pk) {
          const col = a.cols.find((x) => x.name === c);
          if (!col) throw err(`no such column in PRIMARY KEY: ${c}`);
          col.notNull = true;
        }
        t.pk = tc.pk;
      }
      if (tc.unique) {
        for (const c of tc.unique) if (!names.has(c)) throw err(`no such column in UNIQUE: ${c}`);
        t.uniques.push(tc.unique);
      }
      if (tc.fk) {
        const col = a.cols.find((x) => x.name === tc.fk.col);
        if (!col) throw err(`no such column in FOREIGN KEY: ${tc.fk.col}`);
        col.ref = { table: tc.fk.table, col: tc.fk.refCol };
      }
      if (tc.check) t.checks.push(tc.check);
    }
    if (t.pk.length > 1 && a.cols.some((c) => c.pk && c.auto))
      throw err("AUTOINCREMENT needs a single-column PRIMARY KEY");
    for (const c of a.cols) {
      if (c.auto && !/^(INT|INTEGER|BIGINT|SMALLINT)$/.test(c.type))
        throw err("AUTOINCREMENT needs an integer column");
      if (c.check) t.checks.push(c.check);
      if (c.ref) {
        const target = c.ref.table === a.name ? t : this.db.tables[c.ref.table];
        if (!target) throw err(`foreign key references unknown table ${c.ref.table}`);
        const rc = c.ref.col || target.pk?.[0];
        if (!rc || !target.cols.some((x) => x.name === rc))
          throw err(`foreign key target column not found in ${c.ref.table}`);
        c.ref.col = rc;
        const isKey =
          (target.pk.length === 1 && target.pk[0] === rc) ||
          target.uniques.some((u) => u.length === 1 && u[0] === rc);
        if (!isKey)
          throw err(
            `foreign key must reference a PRIMARY KEY or UNIQUE column (${c.ref.table}.${rc})`,
          );
      }
    }
    this.db.tables[a.name] = t;
    return { type: "create" };
  }
  coerce(c, v) {
    if (v === null || v === undefined) return null;
    const ty = c.type;
    if (/^(INT|INTEGER|BIGINT|SMALLINT)$/.test(ty)) {
      if (typeof v === "boolean") return +v;
      const n = typeof v === "string" ? (v.trim() === "" ? NaN : Number(v)) : v;
      if (!Number.isFinite(n))
        throw err(`datatype mismatch: "${v}" is not an integer for column ${c.name}`);
      if (!Number.isInteger(n))
        throw err(`datatype mismatch: ${n} is not an integer for column ${c.name}`);
      return n;
    }
    if (/^(REAL|FLOAT|DOUBLE|DECIMAL|NUMERIC)$/.test(ty)) {
      const n =
        typeof v === "boolean"
          ? +v
          : typeof v === "string"
            ? v.trim() === ""
              ? NaN
              : Number(v)
            : v;
      if (!Number.isFinite(n))
        throw err(`datatype mismatch: "${v}" is not a number for column ${c.name}`);
      return n;
    }
    if (/^(BOOLEAN|BOOL)$/.test(ty)) {
      if (typeof v === "boolean") return v;
      if (v === 1 || v === 0) return v === 1;
      if (/^(true|false)$/i.test(String(v))) return /^true$/i.test(String(v));
      throw err(`datatype mismatch: "${v}" is not a boolean for column ${c.name}`);
    }
    if (ty === "DATE") {
      const s = String(v);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(s) ||
        Number.isNaN(Date.parse(s + "T00:00:00Z")) ||
        new Date(s + "T00:00:00Z").toISOString().slice(0, 10) !== s
      )
        throw err(`invalid date "${v}" for column ${c.name} (use YYYY-MM-DD)`);
      return s;
    }
    const s = String(v);
    if (c.len && ty !== "TEXT" && s.length > c.len)
      throw err(`value too long for ${ty}(${c.len}) column ${c.name}`);
    return s;
  }
  checkRow(name, t, row, selfIdx = -1) {
    for (const c of t.cols) {
      if (c.notNull && (row[c.name] === null || row[c.name] === undefined))
        throw err(`NOT NULL constraint failed: ${name}.${c.name}`);
    }
    const uniq = [
      ...(t.pk.length ? [t.pk] : []),
      ...t.uniques,
      ...Object.values(this.db.indexes)
        .filter((ix) => ix.table === name && ix.unique)
        .map((ix) => ix.cols),
    ];
    for (const cols of uniq) {
      if (cols.some((c) => row[c] === null)) continue;
      const k = cols.map((c) => keyOf(row[c])).join("|");
      for (let i = 0; i < t.rows.length; i++)
        if (i !== selfIdx && cols.map((c) => keyOf(t.rows[i][c])).join("|") === k)
          throw err(`UNIQUE constraint failed: ${name}.${cols.join(", ")}`);
    }
    for (const c of t.cols)
      if (c.ref && row[c.name] !== null) {
        const p = c.ref.table === name ? t : this.tbl(c.ref.table);
        if (
          !p.rows.some((r) => keyOf(r[c.ref.col]) === keyOf(row[c.name])) &&
          !(c.ref.table === name && keyOf(row[c.ref.col]) === keyOf(row[c.name]))
        )
          throw err(
            `FOREIGN KEY constraint failed: ${name}.${c.name} = ${row[c.name]} has no parent in ${c.ref.table}.${c.ref.col}`,
          );
      }
    for (const ck of t.checks) {
      const ctx = {
        row: { [name]: row },
        schema: [{ alias: name, cols: t.cols.map((x) => x.name) }],
        outer: null,
      };
      if (this.ev(ck, ctx) === false) throw err(`CHECK constraint failed: ${name}`);
    }
  }
  restrictDelete(name, t, row) {
    for (const [n, o] of Object.entries(this.db.tables))
      for (const c of o.cols)
        if (
          c.ref?.table === name &&
          row[c.ref.col] !== null &&
          o.rows.some(
            (r) => !(n === name && r === row) && keyOf(r[c.name]) === keyOf(row[c.ref.col]),
          )
        )
          throw err(
            `FOREIGN KEY constraint failed: ${n}.${c.name} still references ${name}.${c.ref.col} = ${row[c.ref.col]} (RESTRICT)`,
          );
  }
  insert(a) {
    const name = a.table,
      t = this.tbl(name),
      cols = a.cols || t.cols.map((c) => c.name);
    for (const c of cols) if (!t.cols.some((x) => x.name === c)) throw err(`no such column: ${c}`);
    if (new Set(cols).size !== cols.length) throw err("duplicate column in INSERT list");
    let vals;
    if (a.sub) {
      const r = this.runSelect(a.sub, null);
      vals = r.recs.map((x) => x.out);
      if (r.labels.length !== cols.length)
        throw err(
          `INSERT ... SELECT returns ${r.labels.length} columns but ${cols.length} expected`,
        );
    } else {
      vals = a.rows.map((r) => {
        if (r.length !== cols.length) throw err(`${r.length} values for ${cols.length} columns`);
        return r.map((e) => this.ev(e, { row: {}, schema: [], outer: null }));
      });
    }
    let n = 0;
    if (t.rows.length + vals.length > MAX_ROWS) throw err(`row limit (${MAX_ROWS}) exceeded`);
    for (const v of vals) {
      const row = {};
      for (const c of t.cols) {
        const i = cols.indexOf(c.name);
        let x = i >= 0 ? v[i] : c.def !== undefined ? c.def : null;
        if ((x === null || x === undefined) && c.auto) x = null;
        row[c.name] = i >= 0 || c.def !== undefined ? this.coerce(c, x) : null;
      }
      for (const c of t.cols)
        if (c.auto) {
          if (row[c.name] === null) row[c.name] = ++t.seq;
          else t.seq = Math.max(t.seq, row[c.name]);
        }
      this.checkRow(name, t, row);
      t.rows.push(row);
      this.lastInsertId = t.pk.length === 1 ? row[t.pk[0]] : t.rows.length;
      n++;
    }
    return { type: "insert", changes: n, lastInsertId: this.lastInsertId };
  }
  update(a) {
    const name = a.table,
      t = this.tbl(name);
    for (const s of a.sets)
      if (!t.cols.some((c) => c.name === s.c)) throw err(`no such column: ${s.c}`);
    const schema = [{ alias: name, cols: t.cols.map((c) => c.name) }],
      hits = [];
    t.rows.forEach((r, i) => {
      if (!a.where || truth(this.ev(a.where, { row: { [name]: r }, schema, outer: null })) === true)
        hits.push(i);
    });
    const next = hits.map((i) => {
      const r = t.rows[i],
        ctx = { row: { [name]: r }, schema, outer: null },
        nr = { ...r };
      for (const s of a.sets)
        nr[s.c] = this.coerce(
          t.cols.find((c) => c.name === s.c),
          this.ev(s.e, ctx),
        );
      return nr;
    });
    const old = hits.map((i) => t.rows[i]);
    hits.forEach((i, k) => {
      t.rows[i] = next[k];
    });
    hits.forEach((i, k) => this.checkRow(name, t, next[k], i));
    for (const [n, o] of Object.entries(this.db.tables))
      for (const c of o.cols)
        if (c.ref?.table === name)
          for (const r of old) {
            const changed = next[old.indexOf(r)][c.ref.col] !== r[c.ref.col];
            if (
              changed &&
              o.rows.some((x) => keyOf(x[c.name]) === keyOf(r[c.ref.col])) &&
              !next.some((q) => keyOf(q[c.ref.col]) === keyOf(r[c.ref.col]))
            )
              throw err(
                `FOREIGN KEY constraint failed: ${n}.${c.name} still references ${name}.${c.ref.col} = ${r[c.ref.col]} (RESTRICT)`,
              );
          }
    return { type: "update", changes: hits.length };
  }
  delete(a) {
    const name = a.table,
      t = this.tbl(name),
      schema = [{ alias: name, cols: t.cols.map((c) => c.name) }],
      gone = t.rows.filter(
        (r) =>
          !a.where || truth(this.ev(a.where, { row: { [name]: r }, schema, outer: null })) === true,
      );
    t.rows = t.rows.filter((r) => !gone.includes(r));
    for (const r of gone) this.restrictDelete(name, t, r);
    return { type: "delete", changes: gone.length };
  }
  // ---------- SELECT ----------
  runSelect(a, outer) {
    const parts = a.cores.map((c) => this.runCore(c, outer));
    let labels = parts[0].labels,
      recs = parts[0].recs;
    for (let i = 1; i < parts.length; i++) {
      if (parts[i].labels.length !== labels.length)
        throw err("UNION parts must have the same number of columns");
      recs = [...recs, ...parts[i].recs];
      if (!a.all[i - 1]) {
        const seen = new Set();
        recs = recs.filter((r) => {
          const k = JSON.stringify(r.out);
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
      }
      recs = recs.map((r) => ({ out: r.out }));
    }
    if (a.order.length) {
      const keyFns = a.order.map((o) => {
        if (o.e.k === "lit" && Number.isInteger(o.e.v)) {
          if (o.e.v < 1 || o.e.v > labels.length)
            throw err(`ORDER BY position ${o.e.v} is out of range`);
          return (r) => r.out[o.e.v - 1];
        }
        if (o.e.k === "col" && !o.e.t) {
          const idx = labels.indexOf(o.e.n);
          if (idx >= 0 && labels.indexOf(o.e.n) === labels.lastIndexOf(o.e.n))
            return (r) => r.out[idx];
        }
        if (parts.length > 1)
          throw err("ORDER BY on a UNION must use an output column name or position");
        return (r) => this.ev(o.e, r.ctx, r.grp);
      });
      const keyed = recs.map((r) => ({ r, k: keyFns.map((fn) => fn(r)) }));
      keyed.sort((x, y) => {
        for (let i = 0; i < a.order.length; i++) {
          const p = x.k[i],
            q = y.k[i];
          if (p === q) continue;
          if (p === null) return -a.order[i].dir;
          if (q === null) return a.order[i].dir;
          const c = cmpVals(p, q);
          if (c) return c * a.order[i].dir;
        }
        return 0;
      });
      recs = keyed.map((x) => x.r);
    }
    if (a.limit || a.offset) {
      const lim = a.limit ? this.ev(a.limit, { row: {}, schema: [], outer: null }) : Infinity,
        off = a.offset ? this.ev(a.offset, { row: {}, schema: [], outer: null }) : 0;
      if (
        (a.limit && !Number.isInteger(lim)) ||
        (a.offset && !Number.isInteger(off)) ||
        lim < 0 ||
        off < 0
      )
        throw err("LIMIT/OFFSET must be non-negative integers");
      recs = recs.slice(off, lim === Infinity ? undefined : off + lim);
    }
    return { labels, recs };
  }
  source(src, outer) {
    if (src.table) {
      const t = this.tbl(src.table);
      return {
        schema: [{ alias: src.alias, cols: t.cols.map((c) => c.name) }],
        rows: t.rows.map((r) => ({ [src.alias]: r })),
      };
    }
    const r = this.runSelect(src.sub, null),
      seen = new Set();
    for (const l of r.labels) {
      if (seen.has(l))
        throw err(
          `derived table "${src.alias}" has duplicate column name "${l}": give them aliases`,
        );
      seen.add(l);
    }
    return {
      schema: [{ alias: src.alias, cols: r.labels }],
      rows: r.recs.map((x) => ({
        [src.alias]: Object.fromEntries(r.labels.map((l, i) => [l, x.out[i]])),
      })),
    };
  }
  fromRows(from, outer) {
    if (!from) return { schema: [], rows: [{}] };
    let cur = this.source(from.first, outer);
    const aliases = new Set(cur.schema.map((s) => s.alias));
    for (const j of from.joins) {
      const right = this.source(j.src, outer);
      if (aliases.has(j.src.alias))
        throw err(`table alias "${j.src.alias}" used twice: give one of them an alias`);
      aliases.add(j.src.alias);
      const schema = [...cur.schema, ...right.schema];
      let on = j.on;
      if (j.using) {
        const conds = j.using.map((c) => {
          const la = cur.schema.find((s) => s.cols.includes(c)),
            ra = right.schema[0];
          if (!la || !ra.cols.includes(c)) throw err(`USING column ${c} must exist on both sides`);
          return {
            k: "bin",
            op: "=",
            l: { k: "col", t: la.alias, n: c },
            r: { k: "col", t: ra.alias, n: c },
          };
        });
        on = conds.reduce((x, y) => ({ k: "bin", op: "AND", l: x, r: y }));
      }
      const nullOf = (sch) =>
          Object.fromEntries(
            sch.map((s) => [s.alias, Object.fromEntries(s.cols.map((c) => [c, null]))]),
          ),
        out = [],
        hitR = new Set();
      for (const l of cur.rows) {
        let m = false;
        for (let ri = 0; ri < right.rows.length; ri++) {
          const row = { ...l, ...right.rows[ri] };
          if (j.type === "cross" || !on || truth(this.ev(on, { row, schema, outer })) === true) {
            out.push(row);
            m = true;
            hitR.add(ri);
            if (out.length > MAX_ROWS * 5) throw err("join produced too many rows");
          }
        }
        if (!m && j.type === "left") out.push({ ...l, ...nullOf(right.schema) });
      }
      if (j.type === "right")
        right.rows.forEach((r, ri) => {
          if (!hitR.has(ri)) out.push({ ...nullOf(cur.schema), ...r });
        });
      cur = { schema, rows: out };
    }
    return cur;
  }
  // Static column check so unknown/ambiguous names are reported even when no row is ever evaluated (empty tables).
  validate(e, schema, outer) {
    if (!e || typeof e !== "object") return;
    if (e.k === "col") {
      const chain = [{ schema }];
      for (let o = outer; o; o = o.outer) chain.push(o);
      for (const lvl of chain) {
        const hits = lvl.schema.filter((x) => (!e.t || x.alias === e.t) && x.cols.includes(e.n));
        if (hits.length > 1)
          throw err(`ambiguous column name: ${e.n} (qualify it as table.${e.n})`);
        if (hits.length === 1) return;
      }
      throw err(`no such column: ${e.t ? e.t + "." : ""}${e.n}`);
    }
    if (e.k === "sub" || e.k === "exists") return;
    if (e.k === "in") {
      this.validate(e.e, schema, outer);
      if (e.list) e.list.forEach((x) => this.validate(x, schema, outer));
      return;
    }
    for (const v of Object.values(e)) {
      if (Array.isArray(v)) {
        for (const x of v) {
          if (x && x.k) this.validate(x, schema, outer);
          else if (x && x.c) {
            this.validate(x.c, schema, outer);
            this.validate(x.r, schema, outer);
          }
        }
      } else if (v && typeof v === "object" && v.k) this.validate(v, schema, outer);
    }
  }
  runCore(c, outer) {
    const src = this.fromRows(c.from, outer),
      schema = src.schema;
    const items = [];
    for (const it of c.items) {
      if (it.star) {
        const sc = it.table ? schema.filter((s) => s.alias === it.table) : schema;
        if (it.table && !sc.length) throw err(`no such table: ${it.table}`);
        if (!c.from) throw err("SELECT * needs a FROM clause");
        for (const s of sc)
          for (const col of s.cols) items.push({ e: { k: "col", t: s.alias, n: col }, label: col });
      } else items.push({ e: it.e, label: it.alias || labelOf(it.e) });
    }
    const aliasNames = new Set(items.map((i) => i.label)),
      vOuter = outer ? { schema: outer.schema, outer: outer.outer } : null;
    for (const i of items) this.validate(i.e, schema, outer);
    if (c.where) this.validate(c.where, schema, outer);
    for (const g of c.group)
      if (!(g.k === "col" && !g.t && aliasNames.has(g.n))) this.validate(g, schema, outer);
    if (c.having) this.validate(c.having, schema, outer);
    let rows = src.rows.map((row) => ({ row, schema, outer }));
    if (c.where) {
      if (hasAgg(c.where)) throw err("aggregate functions are not allowed in WHERE (use HAVING)");
      rows = rows.filter((x) => truth(this.ev(c.where, x)) === true);
    }
    const groupBy = c.group.map((g) =>
      g.k === "col" &&
      !g.t &&
      !schema.some((s) => s.cols.includes(g.n)) &&
      items.some((i) => i.label === g.n)
        ? items.find((i) => i.label === g.n).e
        : g,
    );
    const grouped = c.group.length > 0 || items.some((i) => hasAgg(i.e)) || hasAgg(c.having);
    let recs;
    if (grouped) {
      const groups = new Map();
      if (groupBy.length)
        for (const x of rows) {
          const k = groupBy.map((g) => keyOf(this.ev(g, x))).join("|");
          if (!groups.has(k)) groups.set(k, []);
          groups.get(k).push(x);
        }
      else groups.set("", rows);
      recs = [];
      for (const g of groups.values()) {
        const rep = g[0] || {
          row: Object.fromEntries(
            schema.map((s) => [s.alias, Object.fromEntries(s.cols.map((cl) => [cl, null]))]),
          ),
          schema,
          outer,
        };
        if (c.having && truth(this.ev(c.having, rep, g)) !== true) continue;
        recs.push({ out: items.map((i) => this.ev(i.e, rep, g)), ctx: rep, grp: g });
      }
    } else recs = rows.map((x) => ({ out: items.map((i) => this.ev(i.e, x)), ctx: x }));
    if (c.distinct) {
      const seen = new Set();
      recs = recs.filter((r) => {
        const k = JSON.stringify(r.out);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    }
    return { labels: items.map((i) => i.label), recs };
  }
  // ---------- expression evaluation ----------
  lookup(ctx, t, n) {
    for (let c = ctx; c; c = c.outer) {
      const hits = c.schema.filter((s) => (!t || s.alias === t) && s.cols.includes(n));
      if (hits.length > 1) throw err(`ambiguous column name: ${n} (qualify it as table.${n})`);
      if (hits.length === 1) return c.row[hits[0].alias][n];
    }
    throw err(`no such column: ${t ? t + "." : ""}${n}`);
  }
  ev(e, ctx, grp) {
    switch (e.k) {
      case "lit":
        return e.v;
      case "col":
        return this.lookup(ctx, e.t, e.n);
      case "un": {
        const v = this.ev(e.e, ctx, grp);
        if (e.op === "NOT") {
          const t = truth(v);
          return t === null ? null : !t;
        }
        if (v === null) return null;
        if (!isNum(v)) throw err("cannot negate a non-number");
        return -v;
      }
      case "bin": {
        if (e.op === "AND") {
          const l = truth(this.ev(e.l, ctx, grp));
          if (l === false) return false;
          const r = truth(this.ev(e.r, ctx, grp));
          if (r === false) return false;
          return l === null || r === null ? null : true;
        }
        if (e.op === "OR") {
          const l = truth(this.ev(e.l, ctx, grp));
          if (l === true) return true;
          const r = truth(this.ev(e.r, ctx, grp));
          if (r === true) return true;
          return l === null || r === null ? null : false;
        }
        const l = this.ev(e.l, ctx, grp),
          r = this.ev(e.r, ctx, grp);
        if (l === null || r === null) return null;
        switch (e.op) {
          case "=":
            return cmpVals(l, r) === 0;
          case "<>":
            return cmpVals(l, r) !== 0;
          case "<":
            return cmpVals(l, r) < 0;
          case ">":
            return cmpVals(l, r) > 0;
          case "<=":
            return cmpVals(l, r) <= 0;
          case ">=":
            return cmpVals(l, r) >= 0;
          case "||":
            return String(l) + String(r);
        }
        const a = typeof l === "boolean" ? +l : l,
          b = typeof r === "boolean" ? +r : r;
        if (!isNum(a) || !isNum(b)) {
          const x = Number(a),
            y = Number(b);
          if (!Number.isFinite(x) || !Number.isFinite(y))
            throw err(`cannot apply ${e.op} to non-numeric values`);
          return this.arith(e.op, x, y);
        }
        return this.arith(e.op, a, b);
      }
      case "isnull": {
        const v = this.ev(e.e, ctx, grp) === null;
        return e.neg ? !v : v;
      }
      case "istruth": {
        const t = truth(this.ev(e.e, ctx, grp)),
          v = t === e.v;
        return e.neg ? !v : v;
      }
      case "like": {
        const v = this.ev(e.e, ctx, grp),
          p = this.ev(e.pat, ctx, grp);
        if (v === null || p === null) return null;
        const m = likeRe(p).test(String(v));
        return e.neg ? !m : m;
      }
      case "between": {
        const v = this.ev(e.e, ctx, grp),
          lo = this.ev(e.lo, ctx, grp),
          hi = this.ev(e.hi, ctx, grp);
        if (v === null || lo === null || hi === null) return null;
        const m = cmpVals(v, lo) >= 0 && cmpVals(v, hi) <= 0;
        return e.neg ? !m : m;
      }
      case "in": {
        const v = this.ev(e.e, ctx, grp);
        let list;
        if (e.sub) {
          const r = this.runSelect(e.sub, ctx);
          if (r.labels.length !== 1) throw err("subquery in IN must return exactly one column");
          list = r.recs.map((x) => x.out[0]);
        } else list = e.list.map((x) => this.ev(x, ctx, grp));
        if (v === null) return list.length ? null : e.neg;
        let sawNull = false;
        for (const x of list) {
          if (x === null) {
            sawNull = true;
            continue;
          }
          if (cmpVals(v, x) === 0) return !e.neg;
        }
        return sawNull ? null : e.neg;
      }
      case "exists": {
        const r = this.runSelect(e.sub, ctx);
        const has = r.recs.length > 0;
        return e.neg ? !has : has;
      }
      case "sub": {
        const r = this.runSelect(e.sub, ctx);
        if (r.labels.length !== 1) throw err("scalar subquery must return exactly one column");
        if (r.recs.length > 1) throw err("scalar subquery returned more than one row");
        return r.recs.length ? r.recs[0].out[0] : null;
      }
      case "case": {
        if (e.operand) {
          const o = this.ev(e.operand, ctx, grp);
          for (const w of e.whens) {
            const c = this.ev(w.c, ctx, grp);
            if (o !== null && c !== null && cmpVals(o, c) === 0) return this.ev(w.r, ctx, grp);
          }
        } else
          for (const w of e.whens)
            if (truth(this.ev(w.c, ctx, grp)) === true) return this.ev(w.r, ctx, grp);
        return e.els ? this.ev(e.els, ctx, grp) : null;
      }
      case "cast": {
        const v = this.ev(e.e, ctx, grp);
        if (v === null) return null;
        return this.coerce(
          {
            name: "value",
            type: { VARCHAR: "TEXT", CHAR: "TEXT", STRING: "TEXT" }[e.ty.name] || e.ty.name,
            len: null,
          },
          e.ty.name === "INTEGER" || e.ty.name === "INT" ? Math.trunc(Number(v)) : v,
        );
      }
      case "agg":
        return this.aggregate(e, grp);
      case "fn":
        return this.fn(e, ctx, grp);
      default:
        throw err("cannot evaluate expression");
    }
  }
  arith(op, a, b) {
    switch (op) {
      case "+":
        return a + b;
      case "-":
        return a - b;
      case "*":
        return a * b;
      case "/":
        if (b === 0) throw err("division by zero");
        return a / b;
      case "%":
        if (b === 0) throw err("division by zero");
        return a % b;
    }
    throw err(`unknown operator ${op}`);
  }
  aggregate(e, grp) {
    if (!grp) throw err(`aggregate ${e.name} is not allowed here`);
    if (e.star) return grp.length;
    let vals = grp.map((g) => this.ev(e.arg, g)).filter((v) => v !== null);
    if (e.distinct) {
      const s = new Set();
      vals = vals.filter((v) => {
        const k = keyOf(v);
        if (s.has(k)) return false;
        s.add(k);
        return true;
      });
    }
    switch (e.name) {
      case "COUNT":
        return vals.length;
      case "SUM":
      case "AVG": {
        if (!vals.length) return null;
        const ns = vals.map((v) => {
          const x = typeof v === "boolean" ? +v : Number(v);
          if (!Number.isFinite(x)) throw err(`${e.name} needs numeric values`);
          return x;
        });
        const s = ns.reduce((p, q) => p + q, 0);
        return e.name === "SUM" ? s : s / ns.length;
      }
      case "MIN":
        return vals.length ? vals.reduce((p, q) => (cmpVals(q, p) < 0 ? q : p)) : null;
      case "MAX":
        return vals.length ? vals.reduce((p, q) => (cmpVals(q, p) > 0 ? q : p)) : null;
      case "GROUP_CONCAT": {
        const sep = e.sep ? this.ev(e.sep, grp[0] || { row: {}, schema: [] }) : ",";
        return vals.length ? vals.map(String).join(sep) : null;
      }
    }
    throw err(`unknown aggregate ${e.name}`);
  }
  fn(e, ctx, grp) {
    const a = e.args.map((x) => this.ev(x, ctx, grp)),
      n = e.name,
      arity = (lo, hi = lo) => {
        if (a.length < lo || a.length > hi)
          throw err(`${n} takes ${lo === hi ? lo : lo + "-" + hi} argument(s)`);
      };
    switch (n) {
      case "COALESCE":
        if (!a.length) throw err("COALESCE needs arguments");
        return a.find((v) => v !== null) ?? null;
      case "IFNULL":
        arity(2);
        return a[0] !== null ? a[0] : a[1];
      case "NULLIF":
        arity(2);
        return a[0] !== null && a[1] !== null && cmpVals(a[0], a[1]) === 0 ? null : a[0];
      case "UPPER":
        arity(1);
        return a[0] === null ? null : String(a[0]).toUpperCase();
      case "LOWER":
        arity(1);
        return a[0] === null ? null : String(a[0]).toLowerCase();
      case "LENGTH":
        arity(1);
        return a[0] === null ? null : String(a[0]).length;
      case "TRIM":
        arity(1);
        return a[0] === null ? null : String(a[0]).trim();
      case "ABS":
        arity(1);
        return a[0] === null ? null : Math.abs(Number(a[0]));
      case "ROUND": {
        arity(1, 2);
        if (a[0] === null) return null;
        const d = a[1] ?? 0,
          m = 10 ** d;
        return Math.round((Number(a[0]) + Number.EPSILON * Math.sign(Number(a[0]))) * m) / m;
      }
      case "SUBSTR":
      case "SUBSTRING": {
        arity(2, 3);
        if (a[0] === null) return null;
        const s = String(a[0]);
        let st = a[1] > 0 ? a[1] - 1 : Math.max(0, s.length + a[1]);
        return a[2] === undefined ? s.slice(st) : s.slice(st, st + a[2]);
      }
      case "REPLACE":
        arity(3);
        return a.includes(null) ? null : String(a[0]).split(String(a[1])).join(String(a[2]));
      case "CONCAT":
        return a.map((v) => (v === null ? "" : String(v))).join("");
      case "MAX":
        arity(2, 20);
        return a.includes(null) ? null : a.reduce((p, q) => (cmpVals(q, p) > 0 ? q : p));
      case "MIN":
        arity(2, 20);
        return a.includes(null) ? null : a.reduce((p, q) => (cmpVals(q, p) < 0 ? q : p));
      default:
        throw err(`unknown function ${n}`);
    }
  }
}
export const describe = (db) =>
  Object.fromEntries(
    Object.entries(db.tables).map(([n, t]) => [
      n,
      {
        columns: t.cols.map(
          (c) =>
            `${c.name} ${c.type}${c.len ? `(${c.len})` : ""}${c.pk || t.pk.includes(c.name) ? " PRIMARY KEY" : ""}${c.notNull && !c.pk ? " NOT NULL" : ""}${c.unique ? " UNIQUE" : ""}${c.ref ? ` -> ${c.ref.table}(${c.ref.col})` : ""}`,
        ),
        rows: t.rows.length,
      },
    ]),
  );

// ---------- additive helpers used by SDL-103 (learner-tables SQL): statement-level access and a measured query plan ----------
export { Parser, splitStatements };
const countSubs = (n) => {
  if (!n || typeof n !== "object") return 0;
  let c = n.sub || n.k === "exists" ? 1 : 0;
  for (const v of Object.values(n))
    c += Array.isArray(v) ? v.reduce((s, x) => s + countSubs(x), 0) : countSubs(v);
  return c;
};
/** Measured plan for a parsed SELECT against the engine's CURRENT data: row counts after every join, filter and aggregation. */
export function explain(eng, a) {
  const lines = [];
  a.cores.forEach((c, ci) => {
    const pre = a.cores.length > 1 ? `[part ${ci + 1}] ` : "";
    if (!c.from) lines.push(`${pre}CONSTANT ROW (no FROM clause)`);
    else {
      const f = c.from.first,
        name = (s) =>
          s.table
            ? s.table + (s.alias !== s.table ? ` AS ${s.alias}` : "")
            : `derived table ${s.alias}`;
      lines.push(
        `${pre}SCAN ${name(f)} (${f.table ? eng.tbl(f.table).rows.length : eng.source(f, null).rows.length} rows)`,
      );
      c.from.joins.forEach((j, k) => {
        const r = eng.fromRows({ first: f, joins: c.from.joins.slice(0, k + 1) }, null);
        lines.push(
          `${j.type.toUpperCase()} JOIN ${name(j.src)} (nested loop${j.using ? ", USING" : ""}) -> ${r.rows.length} rows`,
        );
      });
    }
    if (c.where) {
      const src = eng.fromRows(c.from, null);
      const kept = src.rows.filter(
        (row) => truth(eng.ev(c.where, { row, schema: src.schema, outer: null })) === true,
      ).length;
      lines.push(`FILTER (WHERE) -> ${kept} rows`);
    }
    const out = eng.runCore(c, null);
    if (c.group.length || c.items.some((i) => i.e && hasAgg(i.e)))
      lines.push(
        `${c.group.length ? "GROUP BY " + c.group.length + " key(s)" : "AGGREGATE"} -> ${out.recs.length} ${c.group.length ? "groups" : "row"}${c.having ? " after HAVING" : ""}`,
      );
    if (c.distinct) lines.push(`DISTINCT -> ${out.recs.length} rows`);
    const subs = countSubs([c.items, c.where, c.having]);
    if (subs) lines.push(`SUBQUERIES: ${subs} (re-evaluated per row when correlated)`);
  });
  if (a.cores.length > 1)
    lines.push(
      `UNION${a.all.some(Boolean) ? " (ALL for some parts)" : " (duplicates removed)"} of ${a.cores.length} parts`,
    );
  if (a.order.length) lines.push(`SORT by ${a.order.length} key(s)`);
  if (a.limit || a.offset) lines.push("LIMIT/OFFSET applied");
  return lines;
}
