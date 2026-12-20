#!/usr/bin/env python3
"""Generates src/backend/core/input-schemas.ts: for every service, the top-level fields of its declared input type with kind and required-ness.
defineService validates each request against it BEFORE the service runs and answers with a 422 that names every bad field. Only cleanly-typed fields are checked
(string, number, boolean, string[], number[], string-literal unions, objects, arrays); anything else is left to the service ('x'). Re-run after adding a service."""
import re, json, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
def balanced(s, i, o='{', c='}'):
    d = 0
    for j in range(i, len(s)):
        if s[j] == o: d += 1
        elif s[j] == c:
            d -= 1
            if d == 0: return j
    return -1
def split_depth(s, seps):
    parts, d, cur, q = [], 0, '', None
    for ch in s:
        if q:
            cur += ch
            if ch == q: q = None
            continue
        if ch in '\'"`': q = ch; cur += ch; continue
        if ch in '{[(<': d += 1
        elif ch in '}])>': d -= 1
        if ch in seps and d == 0:
            if cur.strip(): parts.append(cur.strip())
            cur = ''
        else: cur += ch
    if cur.strip(): parts.append(cur.strip())
    return parts
def first_type_arg(src):
    i = src.find('defineService<')
    if i < 0: return None
    j = i + len('defineService<'); d = 0; q = None
    for k in range(j, len(src)):
        ch = src[k]
        if q:
            if ch == q: q = None
            continue
        if ch in '\'"`': q = ch; continue
        if ch in '{[(<': d += 1
        elif ch == '>' and src[k-1] == '=': continue
        elif ch in '}])>': d -= 1
        if d < 0 or (ch == ',' and d == 0): return src[j:k].strip()
    return None
def bodies_of(text, src, depth=0):
    if depth > 4: return None
    out = []
    for member in split_depth(text.strip(), '|'):
        member = member.strip()
        if member.startswith('{'): out.append(member[1:balanced(member, 0)]); continue
        m = re.fullmatch(r'(\w+)', member)
        if not m: return None
        n = m.group(1); mm = re.search(rf'interface\s+{n}\b[^{{]*{{', src)
        if mm: k = mm.end() - 1; out.append(src[k+1:balanced(src, k)]); continue
        mm = re.search(rf'type\s+{n}\s*=\s*', src)
        if not mm: return None
        k = mm.end(); d = 0; q = None; e = len(src)
        for x in range(k, len(src)):
            ch = src[x]
            if q:
                if ch == q: q = None
                continue
            if ch in '\'"`': q = ch; continue
            if ch in '{[(<': d += 1
            elif ch == '>' and src[x-1] == '=': continue
            elif ch in '}])>': d -= 1
            if ch == ';' and d == 0: e = x; break
        sub = bodies_of(src[k:e], src, depth + 1)
        if sub is None: return None
        out += sub
    return out
def input_bodies(src):
    t = first_type_arg(src)
    return None if t is None else bodies_of(t, src)
def kind(ty, src):
    members = split_depth(ty, '|'); opt = False; keep = []
    for m in members:
        if m in ('undefined', 'null'): opt = True
        else: keep.append(m)
    if len(keep) != 1:
        if keep and all(re.fullmatch(r"'[^']*'", m) for m in keep): return ('e', [m[1:-1] for m in keep], opt)
        return ('x', None, opt)
    t = keep[0].strip()
    if t == 'string': return ('s', None, opt)
    if t == 'number': return ('n', None, opt)
    if t == 'boolean': return ('b', None, opt)
    if t in ('string[]', 'Array<string>', 'ReadonlyArray<string>'): return ('sa', None, opt)
    if t in ('number[]', 'Array<number>'): return ('na', None, opt)
    if re.fullmatch(r"'[^']*'", t): return ('e', [t[1:-1]], opt)
    if t.endswith('[]') or t.startswith('Array<') or t.startswith('ReadonlyArray<'): return ('a', None, opt)
    if (t.startswith('{') and balanced(t, 0) == len(t) - 1) or t.startswith('Record<') or t.startswith('Partial<Record<'): return ('o', None, opt)
    if re.fullmatch(r'\w+', t):
        if re.search(rf'interface\s+{t}\b', src) : return ('o', None, opt)
        mm = re.search(rf'type\s+{t}\s*=\s*([^;]+);', src)
        if mm:
            return kind(mm.group(1).strip(), src) if not mm.group(1).strip().startswith('{') else ('o', None, opt)
    return ('x', None, opt)
schemas = {}
for f in sorted((ROOT/'src/backend/services').rglob('POE-*.ts')):
    src = f.read_text(); m = re.search(r"code:\s*'(POE-[A-Z]+-\d{3})'", src)
    if not m: continue
    bodies = input_bodies(src)
    if bodies is None: continue
    union = len(bodies) > 1; merged = {}; order = []
    for b in bodies:
        b = re.sub(r'//[^\n]*|/\*.*?\*/', '', b, flags=re.S)
        for p in split_depth(b, ';,\n'):
            mm = re.match(r"(?:readonly\s+)?['\"]?([A-Za-z_]\w*)['\"]?(\?)?\s*:\s*(.+)$", p, re.S)
            if not mm: continue
            k, opts, opt = kind(mm.group(3).strip(), src); name = mm.group(1); req = 0 if (mm.group(2) or opt or union) else 1
            if name not in merged: merged[name] = [name, k, req] + ([list(opts)] if opts else []); order.append(name)
            else:
                cur = merged[name]
                if cur[1] == 'e' and k == 'e': cur[3] = sorted(set(cur[3]) | set(opts))
                elif cur[1] != k: cur[1] = 'x'; cur = cur[:3]; merged[name] = cur
    fields = [merged[n] for n in order]
    if fields: schemas[m.group(1)] = fields
out = ["// AUTO-GENERATED by tools/gen-input-schemas.py - do not edit. Per service: [field, kind, required, options?]. Kinds: s string, n number, b boolean, sa string[], na number[], e one of options, o object, a array, x unchecked.",
       "export type FieldDef = [name: string, kind: 's' | 'n' | 'b' | 'sa' | 'na' | 'e' | 'o' | 'a' | 'x', required: 0 | 1, options?: string[]];",
       "export const INPUT_SCHEMAS: Record<string, FieldDef[]> = " + json.dumps(schemas, separators=(',', ':')) + ";", ""]
(ROOT/'src/backend/core/input-schemas.ts').write_text('\n'.join(out))
kinds = {}
for v in schemas.values():
    for f in v: kinds[f[1]] = kinds.get(f[1], 0) + 1
print(len(schemas), 'services with a schema;', kinds)
