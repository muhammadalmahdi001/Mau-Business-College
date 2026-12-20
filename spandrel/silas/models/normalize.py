"""MOD033 Model Output Normalization and MOD034 Model Response Validation."""
from __future__ import annotations
import json
import re
import unicodedata
from dataclasses import dataclass, field
from typing import Any

_THINK = re.compile(r"<think(?:ing)?>.*?</think(?:ing)?>", re.S | re.I)
_ARTIFACTS = re.compile(r"<\|(?:im_end|im_start|endoftext|eot_id|end_of_text|start_header_id|end_header_id|assistant|user|system)\|>|</s>|<s>|\[/?INST\]|<<SYS>>|<</SYS>>|<end_of_turn>|<start_of_turn>(?:model|user)?")
_FENCE_JSON = re.compile(r"```(?:json)?\s*(.*?)```", re.S | re.I)


def normalize_text(text: str, *, strip_reasoning: bool = True) -> tuple[str, dict]:
    """Returns (clean_text, info) where info reports what was removed (for audit/diagnostics)."""
    info = {"reasoning_removed": False, "artifacts_removed": 0}
    if strip_reasoning:
        stripped = _THINK.sub("", text)
        # unterminated <think> block (truncated generation) is removed too
        stripped = re.sub(r"<think>.*\Z", "", stripped, flags=re.S | re.I)
        info["reasoning_removed"] = stripped != text
        text = stripped
    text, n = _ARTIFACTS.subn("", text)
    info["artifacts_removed"] = n
    text = unicodedata.normalize("NFC", text).replace("\r\n", "\n").replace("\r", "\n").replace("\u200b", "")
    text = re.sub(r"[ \t]+\n", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip(), info


def extract_json(text: str) -> Any:
    """Parse JSON from a model answer that may be fenced or surrounded by prose.  Raises ValueError if none found."""
    text = text.strip()
    for cand in [text] + [m.group(1).strip() for m in _FENCE_JSON.finditer(text)]:
        try:
            return json.loads(cand)
        except ValueError:
            pass
    for opener, closer in (("{", "}"), ("[", "]")):
        start = text.find(opener)
        while start != -1:
            depth, in_str, esc = 0, False, False
            for i in range(start, len(text)):
                ch = text[i]
                if in_str:
                    esc = (ch == "\\" and not esc)
                    if ch == '"' and not esc:
                        in_str = False
                    elif ch != "\\":
                        esc = False
                elif ch == '"':
                    in_str = True
                elif ch == opener:
                    depth += 1
                elif ch == closer:
                    depth -= 1
                    if depth == 0:
                        try:
                            return json.loads(text[start:i + 1])
                        except ValueError:
                            break
            start = text.find(opener, start + 1)
    raise ValueError("no JSON value found in model output")


@dataclass
class ValidationReport:
    ok: bool
    issues: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    parsed: Any = None


REFUSAL_PATTERNS = re.compile(r"^(i('| a)m sorry,? but i (can('|no)t|am unable)|i cannot (help|assist|comply)|as an ai language model,? i (can('|no)t|don't))", re.I)


def _check_schema(value: Any, schema: dict, path: str, issues: list[str]) -> None:
    """Small JSON-schema subset: type, required, properties, items, enum, minimum/maximum, minLength/maxLength."""
    t = schema.get("type")
    py = {"object": dict, "array": list, "string": str, "integer": int, "number": (int, float), "boolean": bool, "null": type(None)}
    if t and not (isinstance(value, py[t]) and not (t in ("integer", "number") and isinstance(value, bool))):
        issues.append(f"{path or '$'}: expected {t}")
        return
    if "enum" in schema and value not in schema["enum"]:
        issues.append(f"{path or '$'}: not in enum")
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if "minimum" in schema and value < schema["minimum"]:
            issues.append(f"{path}: below minimum")
        if "maximum" in schema and value > schema["maximum"]:
            issues.append(f"{path}: above maximum")
    if isinstance(value, str):
        if len(value) < schema.get("minLength", 0):
            issues.append(f"{path}: too short")
        if len(value) > schema.get("maxLength", 10**9):
            issues.append(f"{path}: too long")
    if isinstance(value, dict):
        for r in schema.get("required", []):
            if r not in value:
                issues.append(f"{path}.{r}: required")
        for k, sub in schema.get("properties", {}).items():
            if k in value:
                _check_schema(value[k], sub, f"{path}.{k}", issues)
    if isinstance(value, list) and "items" in schema:
        for i, v in enumerate(value):
            _check_schema(v, schema["items"], f"{path}[{i}]", issues)


def detect_repetition(text: str, min_len: int = 200) -> bool:
    """Degenerate-loop detector: a short n-gram repeated many times dominates the output."""
    if len(text) < min_len:
        return False
    words = text.split()
    if len(words) < 40:
        return False
    for n in (3, 5, 8):
        grams: dict[tuple, int] = {}
        for i in range(len(words) - n):
            g = tuple(words[i:i + n])
            grams[g] = grams.get(g, 0) + 1
        if grams and max(grams.values()) * n / len(words) > 0.5:
            return True
    return False


def validate_response(text: str, *, finish_reason: str = "stop", json_schema: dict | None = None, expect_json: bool = False,
                      max_chars: int | None = None, forbidden_substrings: list[str] | None = None, min_chars: int = 1) -> ValidationReport:
    rep = ValidationReport(True)
    if len(text.strip()) < min_chars:
        rep.issues.append("empty response")
    if finish_reason == "length":
        rep.warnings.append("truncated: output hit max_tokens")
    if finish_reason == "content_filter":
        rep.issues.append("provider content filter blocked the response")
    if max_chars and len(text) > max_chars:
        rep.issues.append(f"response longer than {max_chars} characters")
    if detect_repetition(text):
        rep.issues.append("degenerate repetition detected")
    if REFUSAL_PATTERNS.search(text.strip()):
        rep.warnings.append("response looks like a refusal")
    for s in forbidden_substrings or []:
        if s and s.lower() in text.lower():
            rep.issues.append("response contains forbidden content")
            break
    if expect_json or json_schema:
        try:
            rep.parsed = extract_json(text)
            if json_schema:
                _check_schema(rep.parsed, json_schema, "", rep.issues)
        except ValueError:
            rep.issues.append("response is not valid JSON")
    rep.ok = not rep.issues
    return rep
