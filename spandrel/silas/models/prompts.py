"""MOD032 Model-Specific Prompt Optimization - adapts the same logical request to each model family's conventions."""
from __future__ import annotations
import re
from dataclasses import dataclass
from .base import ChatMessage, ChatRequest

FAMILIES = [
    ("llama", r"llama|meta-llama"), ("mistral", r"mistral|mixtral|ministral"), ("qwen", r"qwen"), ("gemma", r"gemma"), ("phi", r"\bphi|phi-"),
    ("deepseek", r"deepseek"), ("gpt", r"gpt|^o\d"), ("claude", r"claude"), ("gemini", r"gemini"), ("smollm", r"smollm"), ("falcon", r"falcon"),
]


@dataclass(frozen=True)
class FamilyProfile:
    supports_system: bool = True
    json_native: bool = False
    stop: tuple[str, ...] = ()
    concise_hint: str = ""
    max_system_chars: int = 12000
    temperature_cap: float | None = None


PROFILES: dict[str, FamilyProfile] = {
    "gpt": FamilyProfile(json_native=True), "claude": FamilyProfile(), "gemini": FamilyProfile(json_native=True),
    "deepseek": FamilyProfile(json_native=True), "qwen": FamilyProfile(json_native=True, stop=("<|im_end|>",)),
    "llama": FamilyProfile(stop=("<|eot_id|>",), json_native=False), "mistral": FamilyProfile(supports_system=False, stop=("</s>",)),
    "gemma": FamilyProfile(supports_system=False, stop=("<end_of_turn>",), concise_hint="Answer directly and concisely."),
    "phi": FamilyProfile(max_system_chars=4000, concise_hint="Answer directly. Do not repeat the question."),
    "smollm": FamilyProfile(max_system_chars=2500, concise_hint="Keep answers short and factual.", temperature_cap=0.5),
    "falcon": FamilyProfile(supports_system=False), "default": FamilyProfile(),
}


def detect_family(model_name: str) -> str:
    n = model_name.lower()
    for fam, pat in FAMILIES:
        if re.search(pat, n):
            return fam
    return "default"


class PromptOptimizer:
    def __init__(self, profiles: dict[str, FamilyProfile] | None = None):
        self.profiles = profiles or PROFILES

    def profile(self, model_name: str) -> FamilyProfile:
        return self.profiles.get(detect_family(model_name), self.profiles["default"])

    def optimize(self, req: ChatRequest, *, supports_json_mode: bool = False, extra_instruction: str = "") -> ChatRequest:
        prof = self.profile(req.model)
        msgs = [ChatMessage(m.role, m.content, list(m.images)) for m in req.messages]
        system_parts = [m.content for m in msgs if m.role == "system"]
        rest = [m for m in msgs if m.role != "system"]
        if extra_instruction:
            system_parts.append(extra_instruction)
        if prof.concise_hint:
            system_parts.append(prof.concise_hint)
        if req.json_mode and not (supports_json_mode and prof.json_native):
            system_parts.append("Respond with a single valid JSON object and nothing else. Do not wrap it in markdown.")
        system = "\n\n".join(p for p in system_parts if p)
        if len(system) > prof.max_system_chars:
            system = system[:prof.max_system_chars].rsplit("\n", 1)[0]
        if system:
            if prof.supports_system:
                rest.insert(0, ChatMessage("system", system))
            else:   # fold system prompt into the first user turn
                for i, m in enumerate(rest):
                    if m.role == "user":
                        rest[i] = ChatMessage("user", f"{system}\n\n---\n\n{m.content}", m.images)
                        break
                else:
                    rest.insert(0, ChatMessage("user", system))
        rest = self._alternate(rest) if not prof.supports_system else rest
        stops = list(dict.fromkeys(list(req.stop) + list(prof.stop)))
        temp = min(req.temperature, prof.temperature_cap) if prof.temperature_cap is not None else req.temperature
        json_mode = req.json_mode and supports_json_mode and prof.json_native
        return ChatRequest(rest, req.model, temp, req.max_tokens, req.top_p, stops, json_mode, req.timeout_s, dict(req.extra))

    @staticmethod
    def _alternate(msgs: list[ChatMessage]) -> list[ChatMessage]:
        """Strict user/assistant alternation required by several chat templates."""
        out: list[ChatMessage] = []
        for m in msgs:
            if out and out[-1].role == m.role:
                out[-1] = ChatMessage(m.role, out[-1].content + "\n\n" + m.content, out[-1].images + m.images)
            else:
                out.append(m)
        return out
