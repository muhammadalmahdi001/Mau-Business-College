// Complexity metrics from a REAL JavaScript parse (acorn, vendored in core/lib/vendor, MIT). No regex or brace matching touches the source,
// so regex literals, template literals, comments, strings and ASI cannot confuse it.
//   cyclomatic  = McCabe: 1 + if, ?:, for, for-in, for-of, while, do-while, case (not default), catch, &&, ||, ??, &&=, ||=, ??=
//                 (nested functions are separate rows and are NOT included in their parent, as ESLint's `complexity` rule does)
//   cognitive   = SonarSource "Cognitive Complexity" (2021 white paper): +1 per break in linear flow, plus the nesting level for if / ternary / switch / loops / catch;
//                 `else if` and `else` +1 without nesting; each run of the same logical operator +1; recursion +1; labelled break/continue +1.
//                 Nested functions raise the nesting level and their score counts towards the enclosing function (the spec's rule).
import * as acorn from "./vendor/acorn.mjs";
import { VErr } from "../util.mjs";

const SKIP = new Set(["type", "start", "end", "loc", "range", "raw", "regex", "value", "bigint"]);
const isNode = (v) => v && typeof v === "object" && typeof v.type === "string";
const kids = (n) => {
  const out = [];
  for (const k of Object.keys(n)) {
    if (SKIP.has(k) && !(k === "value" && isNode(n[k]))) continue;
    const v = n[k];
    if (Array.isArray(v)) {
      for (const x of v) if (isNode(x)) out.push(x);
    } else if (isNode(v)) out.push(v);
  }
  return out;
};
const FN = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);
const LOOP = new Set([
  "ForStatement",
  "ForInStatement",
  "ForOfStatement",
  "WhileStatement",
  "DoWhileStatement",
]);
const LOGIC_ASSIGN = new Set(["&&=", "||=", "??="]);

export const parse = (code) => {
  const comments = [];
  let ast,
    mode = "module";
  const opts = {
    ecmaVersion: "latest",
    locations: true,
    allowHashBang: true,
    allowReturnOutsideFunction: true,
    allowAwaitOutsideFunction: true,
    onComment: comments,
  };
  try {
    ast = acorn.parse(code, { ...opts, sourceType: "module" });
  } catch (e1) {
    comments.length = 0;
    try {
      ast = acorn.parse(code, { ...opts, sourceType: "script" });
      mode = "script";
    } catch (e2) {
      const e = e1.pos <= e2.pos ? e2 : e1,
        loc = e.loc || {}; // report whichever mode got further
      throw new VErr(
        `JavaScript syntax error at line ${loc.line}, column ${(loc.column ?? 0) + 1}: ${e.message.replace(/\s*\(\d+:\d+\)$/, "")}`,
        { line: loc.line, column: (loc.column ?? 0) + 1 },
      );
    }
  }
  return { ast, comments, mode };
};

const keyName = (k, computed) =>
  computed
    ? "[computed]"
    : k.type === "Identifier"
      ? k.name
      : k.type === "PrivateIdentifier"
        ? "#" + k.name
        : String(k.value);
const memberName = (m) =>
  m.type === "Identifier"
    ? m.name
    : m.type === "ThisExpression"
      ? "this"
      : m.type === "MemberExpression"
        ? `${memberName(m.object)}.${m.computed ? "[…]" : keyName(m.property, false)}`
        : "?";

// Collect every function-like node with a human name derived from its context.
const collectFunctions = (root) => {
  const out = [];
  const walk = (n, parent, cls) => {
    let nextCls = cls;
    if (n.type === "ClassDeclaration" || n.type === "ClassExpression")
      nextCls = n.id?.name || cls || "(anonymous class)";
    if (FN.has(n.type) || n.type === "StaticBlock") {
      let name = n.id?.name,
        kind =
          n.type === "ArrowFunctionExpression"
            ? "arrow"
            : n.type === "FunctionDeclaration"
              ? "function"
              : "function expression";
      if (n.type === "StaticBlock") {
        name = `${cls || "class"}.<static block>`;
        kind = "static block";
      } else if (parent) {
        if (!name && parent.type === "VariableDeclarator" && parent.id.type === "Identifier")
          name = parent.id.name;
        else if (!name && parent.type === "AssignmentExpression") name = memberName(parent.left);
        else if (!name && parent.type === "MethodDefinition") {
          name = `${cls ? cls + "." : ""}${keyName(parent.key, parent.computed)}`;
          kind =
            parent.kind === "constructor"
              ? "constructor"
              : parent.kind === "get"
                ? "getter"
                : parent.kind === "set"
                  ? "setter"
                  : parent.static
                    ? "static method"
                    : "method";
        } else if (!name && parent.type === "PropertyDefinition") {
          name = `${cls ? cls + "." : ""}${keyName(parent.key, parent.computed)}`;
          kind = "class field function";
        } else if (!name && parent.type === "Property") {
          name = keyName(parent.key, parent.computed);
          kind =
            parent.kind === "get"
              ? "getter"
              : parent.kind === "set"
                ? "setter"
                : parent.method
                  ? "method"
                  : kind;
        } else if (!name && parent.type === "AssignmentPattern") name = parent.left.name;
      }
      if (n.async) kind = "async " + kind;
      if (n.generator) kind = "generator " + kind;
      out.push({
        node: n,
        name: name || `(anonymous @ line ${n.loc.start.line})`,
        kind,
        anonymous: !name,
      });
    }
    for (const k of kids(n)) walk(k, n, nextCls);
  };
  walk(root, null, null);
  return out;
};

// ---- McCabe ----
const cyclomatic = (fn) => {
  const pts = [],
    implicit = { optionalChains: 0, defaultValues: 0 };
  let n = 1;
  const add = (node, what) => {
    n++;
    pts.push({ line: node.loc.start.line, construct: what });
  };
  const v = (node) => {
    if (node !== fn && (FN.has(node.type) || node.type === "StaticBlock")) return;
    switch (node.type) {
      case "IfStatement":
        add(node, "if");
        break;
      case "ConditionalExpression":
        add(node, "?:");
        break;
      case "ForStatement":
        add(node, "for");
        break;
      case "ForInStatement":
        add(node, "for…in");
        break;
      case "ForOfStatement":
        add(node, "for…of");
        break;
      case "WhileStatement":
        add(node, "while");
        break;
      case "DoWhileStatement":
        add(node, "do…while");
        break;
      case "SwitchCase":
        if (node.test) add(node, "case");
        break;
      case "CatchClause":
        add(node, "catch");
        break;
      case "LogicalExpression":
        add(node, node.operator);
        break;
      case "AssignmentExpression":
        if (LOGIC_ASSIGN.has(node.operator)) add(node, node.operator);
        break;
      case "ChainExpression":
        implicit.optionalChains++;
        break;
      case "AssignmentPattern":
        implicit.defaultValues++;
        break;
    }
    for (const k of kids(node)) v(k);
  };
  if (fn.type === "Program") for (const k of kids(fn)) v(k);
  else v(fn);
  return { n, pts, implicit };
};

// ---- SonarSource cognitive complexity ----
const cognitive = (fn, selfName) => {
  const items = [];
  let total = 0;
  const inc = (node, type, by, nesting) => {
    total += by;
    items.push({ line: node.loc.start.line, construct: type, increment: by, nesting });
  };
  const seq = (root, nesting) => {
    // one logical-operator expression tree: +1 per run of identical operators
    const ops = [];
    const flat = (x) => {
      if (x.type === "LogicalExpression") {
        flat(x.left);
        ops.push({ op: x.operator, node: x });
        flat(x.right);
      } else visit(x, nesting);
    };
    flat(root);
    let prev = null;
    for (const o of ops) {
      if (o.op !== prev) inc(o.node, o.op, 1, 0);
      prev = o.op;
    }
  };
  const visit = (node, nesting, elseIf = false) => {
    switch (node.type) {
      case "IfStatement": {
        if (elseIf) inc(node, "else if", 1, 0);
        else inc(node, "if", 1 + nesting, nesting);
        visit(node.test, nesting);
        visit(node.consequent, nesting + 1);
        if (node.alternate) {
          if (node.alternate.type === "IfStatement") visit(node.alternate, nesting, true);
          else {
            inc(node.alternate, "else", 1, 0);
            visit(node.alternate, nesting + 1);
          }
        }
        return;
      }
      case "ConditionalExpression":
        inc(node, "?:", 1 + nesting, nesting);
        visit(node.test, nesting);
        visit(node.consequent, nesting + 1);
        visit(node.alternate, nesting + 1);
        return;
      case "ForStatement":
      case "ForInStatement":
      case "ForOfStatement":
      case "WhileStatement":
      case "DoWhileStatement": {
        inc(
          node,
          node.type
            .replace("Statement", "")
            .replace(/([a-z])([A-Z])/g, "$1…$2")
            .toLowerCase(),
          1 + nesting,
          nesting,
        );
        for (const k of kids(node)) visit(k, k === node.body ? nesting + 1 : nesting);
        return;
      }
      case "SwitchStatement":
        inc(node, "switch", 1 + nesting, nesting);
        visit(node.discriminant, nesting);
        for (const c of node.cases) visit(c, nesting + 1);
        return;
      case "CatchClause":
        inc(node, "catch", 1 + nesting, nesting);
        if (node.param) visit(node.param, nesting);
        visit(node.body, nesting + 1);
        return;
      case "LogicalExpression":
        seq(node, nesting);
        return;
      case "BreakStatement":
      case "ContinueStatement":
        if (node.label)
          inc(
            node,
            `${node.type === "BreakStatement" ? "break" : "continue"} ${node.label.name}`,
            1,
            0,
          );
        return;
      case "CallExpression": {
        const c = node.callee;
        if (
          selfName &&
          ((c.type === "Identifier" && c.name === selfName) ||
            (c.type === "MemberExpression" &&
              c.object.type === "ThisExpression" &&
              !c.computed &&
              c.property.name === selfName.split(".").pop()))
        )
          inc(node, "recursion", 1, 0);
        break;
      }
      default:
        if (node !== fn && (FN.has(node.type) || node.type === "StaticBlock")) {
          if (fn.type !== "Program") for (const k of kids(node)) visit(k, nesting + 1);
          return;
        }
    }
    for (const k of kids(node)) visit(k, nesting);
  };
  if (fn.type === "Program") for (const k of kids(fn)) visit(k, 0);
  else for (const k of kids(fn)) visit(k, 0);
  return { total, items };
};

// ---- nesting depth of control structures inside one function (nested functions are their own rows) ----
const maxDepth = (fn) => {
  let best = 0;
  const v = (node, d, elseIf = false) => {
    if (node !== fn && (FN.has(node.type) || node.type === "StaticBlock")) return;
    let nd = d;
    if (node.type === "IfStatement" && !elseIf) nd = d + 1;
    else if (LOOP.has(node.type) || node.type === "SwitchStatement" || node.type === "TryStatement")
      nd = d + 1;
    best = Math.max(best, nd);
    if (node.type === "IfStatement") {
      v(node.test, nd);
      v(node.consequent, nd);
      if (node.alternate) v(node.alternate, nd, node.alternate.type === "IfStatement");
      return;
    }
    for (const k of kids(node)) v(k, nd);
  };
  if (fn.type === "Program") for (const k of kids(fn)) v(k, 0);
  else v(fn, 0);
  return best;
};

const countStatements = (fn) => {
  let n = 0;
  const v = (x) => {
    if (x !== fn && (FN.has(x.type) || x.type === "StaticBlock")) return;
    if (
      /Statement$|Declaration$/.test(x.type) &&
      x.type !== "BlockStatement" &&
      x.type !== "FunctionDeclaration" &&
      x.type !== "ClassDeclaration"
    )
      n++;
    for (const k of kids(x)) v(k);
  };
  v(fn);
  return n;
};
const countReturns = (fn) => {
  let n = 0;
  const v = (x) => {
    if (x !== fn && (FN.has(x.type) || x.type === "StaticBlock")) return;
    if (x.type === "ReturnStatement") n++;
    for (const k of kids(x)) v(k);
  };
  v(fn);
  return n;
};

export function analyseSource(
  code,
  { thresholdModerate = 10, thresholdHigh = 20, cognitiveThreshold = 15 } = {},
) {
  const { ast, comments, mode } = parse(code),
    lines = code.split("\n");
  const commentOnly = new Set();
  for (const c of comments) {
    for (let l = c.loc.start.line; l <= c.loc.end.line; l++) {
      const text = lines[l - 1] ?? "";
      const s = l === c.loc.start.line ? c.loc.start.column : 0,
        e = l === c.loc.end.line ? c.loc.end.column : text.length;
      if (text.slice(0, s).trim() === "" && text.slice(e).trim() === "") commentOnly.add(l);
    }
  }
  const loc = (a, b) => {
    let n = 0;
    for (let l = a; l <= b; l++) if ((lines[l - 1] ?? "").trim() && !commentOnly.has(l)) n++;
    return n;
  };
  const fns = collectFunctions(ast),
    rows = [];
  const row = (name, kind, node, extra = {}) => {
    const root = node.type === "Program" ? node : node,
      cc = cyclomatic(root),
      cg = cognitive(root, extra.recursionName ?? name),
      start = node.loc.start.line,
      end = node.loc.end.line;
    const risk = cc.n > thresholdHigh ? 2 : cc.n > thresholdModerate ? 1 : 0,
      cr = cg.total > cognitiveThreshold * 2 ? 2 : cg.total > cognitiveThreshold ? 1 : 0,
      worst = Math.max(risk, cr);
    return {
      function: name,
      kind,
      line: start,
      endLine: end,
      params: node.params ? node.params.length : 0,
      cyclomatic: cc.n,
      cognitiveScore: cg.total,
      maxNesting: maxDepth(root),
      loc: loc(start, end),
      statements: countStatements(root),
      returns: countReturns(root),
      implicitBranches: cc.implicit.optionalChains + cc.implicit.defaultValues,
      optionalChains: cc.implicit.optionalChains,
      defaultValues: cc.implicit.defaultValues,
      risk:
        worst === 2
          ? "HIGH: split into smaller functions"
          : worst === 1
            ? "MODERATE: consider refactoring"
            : "LOW",
      riskBasis:
        worst === 0
          ? "cyclomatic and cognitive both within limits"
          : [
              risk >= cr
                ? `cyclomatic ${cc.n} > ${risk === 2 ? thresholdHigh : thresholdModerate}`
                : "",
              cr >= risk
                ? `cognitive ${cg.total} > ${cr === 2 ? cognitiveThreshold * 2 : cognitiveThreshold}`
                : "",
            ]
              .filter(Boolean)
              .join("; "),
      minTestsForBranchCoverage: cc.n,
      decisionPoints: cc.pts.slice(0, 60),
      cognitiveBreakdown: cg.items.slice(0, 60),
    };
  };
  for (const fn of fns)
    rows.push(row(fn.name, fn.kind, fn.node, { recursionName: fn.anonymous ? null : fn.name }));
  const top = row("(top-level code)", "program", ast);
  if (!rows.length || top.cyclomatic > 1) rows.push(top);
  return { rows, mode, functionCount: fns.length };
}
