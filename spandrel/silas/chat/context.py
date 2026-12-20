"""SIL010 Conversation Context Manager, INT003 Context-Aware Conversations, INT025 Context Relevance Scoring.

Builds the model-ready message list: system prompt (persona, memory, summary) + relevance-selected history + retrieved sources +
the current turn.  Older turns that fit the budget but are irrelevant to the current query are dropped before relevant ones.
"""
from __future__ import annotations
import math
from collections import Counter
from dataclasses import dataclass, field
from ..core.util import estimate_tokens, tokenize
from ..models.base import ChatMessage
from ..models.context import PER_MESSAGE_OVERHEAD

FOLLOWUP_CUES = {"it", "that", "this", "those", "they", "them", "he", "she", "also", "again", "more", "another", "previous", "above", "earlier", "same", "continue", "elaborate"}


def _vec(text: str) -> Counter:
    return Counter(t for t in tokenize(text) if len(t) > 2)


def cosine(a: Counter, b: Counter) -> float:
    if not a or not b:
        return 0.0
    num = sum(a[t] * b.get(t, 0) for t in a)
    den = math.sqrt(sum(v * v for v in a.values())) * math.sqrt(sum(v * v for v in b.values()))
    return num / den if den else 0.0


def score_relevance(query: str, history: list[dict], *, recency_half_life: int = 6) -> list[float]:
    """INT025: relevance of each historical message to the current query: lexical cosine + recency decay + follow-up boost."""
    qv = _vec(query)
    is_followup = bool(FOLLOWUP_CUES & set(tokenize(query))) or len(tokenize(query)) <= 4
    n = len(history)
    scores = []
    for i, m in enumerate(history):
        cos = cosine(qv, _vec(m["content"]))
        age = n - 1 - i
        recency = 0.5 ** (age / recency_half_life)
        s = 0.6 * cos + 0.4 * recency
        if is_followup and age < 4:
            s += 0.25
        scores.append(round(min(1.0, s), 4))
    return scores


@dataclass
class BuiltContext:
    messages: list[ChatMessage]
    tokens: int
    included_history: int
    dropped_history: int
    relevance: dict[str, float] = field(default_factory=dict)


class ContextManager:
    def build(self, *, system_prompt: str, history: list[dict], query: str, budget_tokens: int, source_block: str | None = None,
              images: list[str] | None = None, min_recent_pairs: int = 1) -> BuiltContext:
        sys_tok = estimate_tokens(system_prompt) + PER_MESSAGE_OVERHEAD
        user_text = query if not source_block else f"{source_block}\n\nUser question: {query}"
        cur_tok = estimate_tokens(user_text) + PER_MESSAGE_OVERHEAD
        remaining = budget_tokens - sys_tok - cur_tok
        hist = [m for m in history if m["role"] in ("user", "assistant")]
        scores = score_relevance(query, hist)
        # always keep the most recent `min_recent_pairs` exchanges (verbatim continuity) if they fit
        forced = set(range(max(0, len(hist) - 2 * min_recent_pairs), len(hist)))
        order = sorted(range(len(hist)), key=lambda i: (i not in forced, -scores[i], -i))
        chosen: set[int] = set()
        for i in order:
            tok = estimate_tokens(hist[i]["content"]) + PER_MESSAGE_OVERHEAD
            if tok <= remaining:
                chosen.add(i)
                remaining -= tok
        picked = [hist[i] for i in sorted(chosen)]
        msgs = [ChatMessage("system", system_prompt)] + [ChatMessage(m["role"], m["content"]) for m in picked] + [ChatMessage("user", user_text, list(images or []))]
        total = budget_tokens - remaining
        return BuiltContext(msgs, total, len(picked), len(hist) - len(picked), {hist[i].get("id", str(i)): scores[i] for i in sorted(chosen)})
