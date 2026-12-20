"""Schema-validated model access for RES and DOC (same contract as ``edu.common.EduLLM``, parameterised by service family).

Every call goes through ``ModelService.chat``.  No model => ``503 no_model_available``; nothing here fabricates model output.  Each system prompt carries a
``[<family>-task:<name>]`` marker so operators can route, monitor and test per task.
"""
from __future__ import annotations
from dataclasses import dataclass, field
from typing import Any, Callable, Iterable

from ..chat.intent import LANG_NAMES
from ..core.security import Principal
from ..core.util import jdumps
from ..errors import ValidationError
from ..models.base import ChatMessage
from ..models.normalize import extract_json, validate_response

RES_BASE = (
    "You are the research engine of SILAS, the AI platform of MAU BUSINESS COLLEGE (a Kenyan business college). You help students, trainers and staff with "
    "research in business, accounting, management, ICT, entrepreneurship, marketing and human resources. Use only the SOURCE passages and facts you are given; "
    "never invent studies, authors, statistics, quotations, DOIs or page numbers. When you quote, quote exactly. When the sources do not support a statement, say so. "
    "Cite sources by their markers like [1] or [smith2020]. Use Kenyan context (KES, counties, KRA, SACCOs, M-Pesa) only where the sources support it."
)
DOC_BASE = (
    "You are the document-intelligence engine of SILAS, the AI platform of MAU BUSINESS COLLEGE (a Kenyan business college). You read, summarise, translate, "
    "rewrite and answer questions about institutional documents (policies, fee structures, timetables, contracts, reports, assignments, minutes). Use only the "
    "text you are given; never invent clauses, figures, names, dates or page numbers. Preserve numbers, names, dates and currency amounts exactly. When the "
    "document does not contain the answer, say that it does not."
)


def lang_name(code: str | None) -> str:
    return LANG_NAMES.get(code or "en", code or "English")


@dataclass
class LLMResult:
    data: Any
    model: str = ""
    tokens_in: int = 0
    tokens_out: int = 0
    attempts: int = 1
    warnings: list[str] = field(default_factory=list)
    raw: str = ""

    def meta(self) -> dict:
        return {"model": self.model, "tokens": {"in": self.tokens_in, "out": self.tokens_out}, "attempts": self.attempts, "warnings": self.warnings}


Validator = Callable[[Any], list[str]]


class TaskLLM:
    def __init__(self, app, family: str, base: str):
        self.app, self.family, self.base = app, family, base

    def _chat(self, p: Principal, msgs, *, classification, temperature, max_tokens, json_schema, prefer_model):
        return self.app.models.chat(p, msgs, classification=classification, temperature=temperature, max_tokens=max_tokens, json_schema=json_schema,
                                    prefer_model=prefer_model, require_valid=False)

    def _system(self, task: str, extra: str, lang: str | None, schema: dict | None) -> str:
        lg = f"\nWrite all human-readable text in {lang_name(lang)}." if lang and lang != "en" else ""
        tail = f"\nReturn ONLY a JSON value that satisfies this JSON Schema, with no commentary:\n{jdumps(schema)}" if schema else ""
        return f"{self.base}\n[{self.family}-task:{task}]\n{extra}{lg}{tail}"

    def structured(self, p: Principal, task: str, instruction: str, schema: dict, *, context: str = "", system_extra: str = "", classification: str = "internal",
                   temperature: float = 0.2, max_tokens: int = 1800, validators: Iterable[Validator] = (), language: str | None = None, soft: bool = False,
                   prefer_model: str | None = None) -> LLMResult:
        msgs = [ChatMessage("system", self._system(task, system_extra, language, schema)), ChatMessage("user", (context + "\n\n" if context else "") + instruction)]
        res = self._chat(p, msgs, classification=classification, temperature=temperature, max_tokens=max_tokens, json_schema=schema, prefer_model=prefer_model)
        tin, tout, attempts, model = res.tokens_in, res.tokens_out, 1, res.model
        issues, parsed = self._issues(res.text, schema, validators), self._parse(res.text)
        if issues:
            msgs += [ChatMessage("assistant", res.text), ChatMessage("user", "That output has problems: " + "; ".join(issues[:8]) + ". Return the corrected JSON only.")]
            res = self._chat(p, msgs, classification=classification, temperature=max(0.0, temperature - 0.2), max_tokens=max_tokens, json_schema=schema, prefer_model=prefer_model)
            tin, tout, attempts, model = tin + res.tokens_in, tout + res.tokens_out, 2, res.model
            issues, parsed = self._issues(res.text, schema, validators), self._parse(res.text)
        if issues and not soft:
            raise ValidationError("model output failed quality checks", detail={"task": task, "issues": issues[:10]})
        self.app.metering.record(f"{self.family}.generations", 1, tenant_id=p.tenant_id, user_id=p.user_id, dimension=task)
        return LLMResult(parsed, model, tin, tout, attempts, issues[:10] if issues else [], res.text)

    @staticmethod
    def _parse(text: str) -> Any:
        try:
            return extract_json(text)
        except ValueError:
            return None

    @staticmethod
    def _issues(text: str, schema: dict, validators: Iterable[Validator]) -> list[str]:
        rep = validate_response(text, json_schema=schema, expect_json=True)
        issues = list(rep.issues)
        if rep.parsed is not None and not issues:
            for v in validators:
                issues += v(rep.parsed)
        return issues

    def text(self, p: Principal, task: str, instruction: str, *, context: str = "", system_extra: str = "", classification: str = "internal", temperature: float = 0.2,
             max_tokens: int = 1200, history: list[ChatMessage] | None = None, language: str | None = None, prefer_model: str | None = None) -> LLMResult:
        msgs = [ChatMessage("system", self._system(task, system_extra, language, None))] + list(history or []) + [ChatMessage("user", (context + "\n\n" if context else "") + instruction)]
        res = self._chat(p, msgs, classification=classification, temperature=temperature, max_tokens=max_tokens, json_schema=None, prefer_model=prefer_model)
        self.app.metering.record(f"{self.family}.generations", 1, tenant_id=p.tenant_id, user_id=p.user_id, dimension=task)
        return LLMResult(res.text, res.model, res.tokens_in, res.tokens_out)
