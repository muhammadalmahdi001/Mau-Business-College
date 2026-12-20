"""MOD022 Model Context Window Management - budget-aware fitting of conversations into a model's window."""
from __future__ import annotations
from dataclasses import dataclass, field
from typing import Callable
from ..core.util import estimate_tokens
from .base import ChatMessage

PER_MESSAGE_OVERHEAD = 4


def count_messages(msgs: list[ChatMessage]) -> int:
    return sum(estimate_tokens(m.content) + PER_MESSAGE_OVERHEAD + 85 * len(m.images) for m in msgs)


def truncate_middle(text: str, max_tokens: int, marker: str = "\n[… content omitted to fit context window …]\n") -> str:
    if estimate_tokens(text) <= max_tokens:
        return text
    chars = max(40, max_tokens * 4 - len(marker))
    while True:   # the estimator is word-aware, so shrink until the *estimate* fits (guaranteed to terminate: chars floor is 40)
        head, tail = int(chars * 0.65), int(chars * 0.35)
        out = text[:head].rstrip() + marker + text[-tail:].lstrip()
        if estimate_tokens(out) <= max_tokens or chars <= 40:
            return out
        chars = int(chars * 0.8)


@dataclass
class FitReport:
    messages: list[ChatMessage]
    tokens: int
    budget: int
    dropped: int = 0
    truncated: int = 0
    summarized: bool = False
    notes: list[str] = field(default_factory=list)

    @property
    def fits(self) -> bool:
        return self.tokens <= self.budget


class ContextWindowManager:
    def __init__(self, safety_margin: float = 0.05):
        self.margin = safety_margin

    def budget(self, context_window: int, reserve_output: int) -> int:
        return max(64, int(context_window * (1 - self.margin)) - reserve_output)

    def fit(self, messages: list[ChatMessage], *, context_window: int, reserve_output: int = 1024,
            summarizer: Callable[[list[ChatMessage]], str] | None = None) -> FitReport:
        """Strategy: keep system + final user turn untouched; shrink oversized middle messages; drop oldest turns
        (optionally replaced by a summary); as a last resort truncate the final user turn."""
        budget = self.budget(context_window, reserve_output)
        msgs = [ChatMessage(m.role, m.content, list(m.images)) for m in messages]
        rep = FitReport(msgs, count_messages(msgs), budget)
        if rep.fits:
            return rep
        system = [m for m in msgs if m.role == "system"]
        convo = [m for m in msgs if m.role != "system"]
        last = convo[-1:] if convo else []
        middle = convo[:-1] if convo else []
        # 1. cap individual middle messages
        cap = max(200, budget // 6)
        for m in middle:
            if estimate_tokens(m.content) > cap:
                m.content = truncate_middle(m.content, cap)
                rep.truncated += 1
        def total():
            return count_messages(system + middle + last)
        # 2. drop oldest turns
        dropped_msgs: list[ChatMessage] = []
        while middle and total() > budget:
            dropped_msgs.append(middle.pop(0))
        rep.dropped = len(dropped_msgs)
        if dropped_msgs and summarizer:
            try:
                summary = summarizer(dropped_msgs)
                if summary:
                    summary = truncate_middle(summary, max(100, budget // 5))
                    cand = ChatMessage("system", "Summary of earlier conversation:\n" + summary)
                    if count_messages(system + [cand] + middle + last) <= budget:
                        system = system + [cand]
                        rep.summarized = True
            except Exception as exc:
                rep.notes.append(f"summarizer failed: {exc}")
        # 3. truncate the system prompt, then the final user turn
        if count_messages(system + middle + last) > budget and system:
            room = max(100, budget - count_messages(middle + last))
            for s in system:
                if estimate_tokens(s.content) > room:
                    s.content = truncate_middle(s.content, room)
                    rep.truncated += 1
                    rep.notes.append("system prompt truncated")
        if count_messages(system + middle + last) > budget and last:
            room = max(64, budget - count_messages(system + middle))
            last[0].content = truncate_middle(last[0].content, room)
            rep.truncated += 1
            rep.notes.append("final user message truncated")
        rep.messages = system + middle + last
        rep.tokens = count_messages(rep.messages)
        return rep
