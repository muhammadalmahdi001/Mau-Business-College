// Command-line parsing for the lab terminal. Pure functions (no DOM) so they can be tested in Node.

/** Split a line into tokens, honouring 'single' and "double" quotes and backslash escapes. */
export function tokenize(line) {
  const out = [];
  let cur = "";
  let quote = null;
  let has = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === "\\" && i + 1 < line.length && (line[i + 1] === quote || line[i + 1] === "\\")) {
        cur += line[++i];
      } else if (c === quote) quote = null;
      else cur += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      has = true;
    } else if (/\s/.test(c)) {
      if (cur || has) {
        out.push(cur);
        cur = "";
        has = false;
      }
    } else {
      cur += c;
      has = true;
    }
  }
  if (quote) throw new Error(`Unclosed ${quote} quote`);
  if (cur || has) out.push(cur);
  return out;
}

export const FEATURE_ID = /^[A-Za-z]+-\d{2,4}$/;

/**
 * Parse "run IPL-003 cidr=10.0.0.0/24 newPrefix=26 --json" into
 * { cmd, args, flags, kv }. `kv` holds name=value pairs; bare words go to args.
 */
export function parseCommand(line) {
  const toks = tokenize(line.trim());
  if (!toks.length) return null;
  const [cmd, ...rest] = toks;
  const args = [];
  const flags = new Set();
  const kv = {};
  for (const t of rest) {
    if (t.startsWith("--") && t.length > 2) flags.add(t.slice(2));
    else {
      const eq = t.indexOf("=");
      if (eq > 0 && /^[\w.-]+$/.test(t.slice(0, eq))) kv[t.slice(0, eq)] = t.slice(eq + 1);
      else args.push(t);
    }
  }
  return { cmd: cmd.toLowerCase(), args, flags, kv };
}

/** Check name=value pairs against a feature's fields. Returns { ok, unknown, values }. */
export function bindFields(fields, kv) {
  const names = new Set(fields.map((f) => f.name));
  const unknown = Object.keys(kv).filter((k) => !names.has(k));
  return {
    ok: !unknown.length,
    unknown,
    values: Object.fromEntries(Object.entries(kv).filter(([k]) => names.has(k))),
  };
}

export const COMMANDS = [
  "help",
  "ls",
  "info",
  "run",
  "again",
  "set",
  "last",
  "fav",
  "unfav",
  "note",
  "hist",
  "open",
  "stats",
  "timer",
  "goto",
  "clear",
];

/** Completion candidates for the word being typed at the end of `line`. */
export function complete(line, ids) {
  const endsSpace = /\s$/.test(line);
  const parts = line.trimStart().split(/\s+/);
  if (parts.length === 1 && !endsSpace)
    return {
      prefix: parts[0],
      options: COMMANDS.filter((c) => c.startsWith(parts[0].toLowerCase())),
      replace: (o) => o,
    };
  const word = endsSpace ? "" : parts[parts.length - 1];
  const needsId = ["info", "run", "fav", "unfav", "open", "note", "ls"].includes(
    parts[0].toLowerCase(),
  );
  if (needsId && parts.length <= 2 + (endsSpace ? 1 : 0) && !word.includes("=")) {
    const up = word.toUpperCase();
    return {
      prefix: word,
      options: ids.filter((i) => i.startsWith(up)).slice(0, 30),
      replace: (o) => o,
    };
  }
  return { prefix: word, options: [], replace: (o) => o };
}

export function commonPrefix(list) {
  if (!list.length) return "";
  let p = list[0];
  for (const s of list) while (!s.startsWith(p)) p = p.slice(0, -1);
  return p;
}
