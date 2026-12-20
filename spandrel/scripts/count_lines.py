"""Counts real lines of code: non-blank, non-comment, non-docstring-only lines (physical lines of Python statements)."""
import io
import sys
import tokenize
from pathlib import Path


def real_lines(path: Path) -> int:
    src = path.read_text()
    lines = set()
    try:
        toks = list(tokenize.generate_tokens(io.StringIO(src).readline))
    except tokenize.TokenError:
        return sum(1 for l in src.splitlines() if l.strip() and not l.strip().startswith("#"))
    prev_sig = None
    for i, t in enumerate(toks):
        if t.type in (tokenize.COMMENT, tokenize.NL, tokenize.NEWLINE, tokenize.INDENT, tokenize.DEDENT, tokenize.ENDMARKER):
            continue
        if t.type == tokenize.STRING and (prev_sig is None or prev_sig in (tokenize.NEWLINE, tokenize.INDENT, tokenize.DEDENT, tokenize.NL)) and t.string.lstrip("rbfRBF").startswith(('"""', "'''")):
            nxt = next((x for x in toks[i + 1:] if x.type not in (tokenize.NL, tokenize.COMMENT)), None)
            if nxt is not None and nxt.type == tokenize.NEWLINE:
                prev_sig = tokenize.NEWLINE
                continue
        for ln in range(t.start[0], t.end[0] + 1):
            lines.add(ln)
        prev_sig = t.type
    return len(lines)


if __name__ == "__main__":
    total = 0
    for arg in sys.argv[1:]:
        if arg.startswith("-"):
            continue
        base = Path(arg)
        for f in ([base] if base.is_file() else sorted(base.rglob("*.py"))):
            n = real_lines(f)
            total += n
            if "-v" in sys.argv:
                print(f"{n:6d} {f}")
    print(total)
