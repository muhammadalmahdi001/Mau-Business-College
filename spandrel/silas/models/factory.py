"""MOD001 Universal LLM Adapter factory: maps provider kinds to adapter classes and builds them from stored provider rows."""
from __future__ import annotations
from ..errors import ValidationError
from .anthropic_adapter import AnthropicAdapter
from .base import ProviderAdapter, ProviderConfig
from .custom_adapter import CustomInstitutionalAdapter
from .gemini_adapter import GeminiAdapter
from .huggingface import HuggingFaceInferenceAdapter, HuggingFaceLocalAdapter
from .ollama_adapter import OllamaAdapter
from .openai_compat import DeepSeekAdapter, OpenAICompatAdapter

ADAPTERS: dict[str, type[ProviderAdapter]] = {
    "openai_compatible": OpenAICompatAdapter, "openai": OpenAICompatAdapter, "vllm": OpenAICompatAdapter, "lmstudio": OpenAICompatAdapter,
    "gemini": GeminiAdapter, "anthropic": AnthropicAdapter, "deepseek": DeepSeekAdapter, "ollama": OllamaAdapter,
    "huggingface": HuggingFaceInferenceAdapter, "huggingface_local": HuggingFaceLocalAdapter, "custom": CustomInstitutionalAdapter,
}

# Where each kind sends data - used by SEC22-style data-handling policy checks (see ModelRegistry.policy_allows).
DEFAULT_DATA_POLICY = {"ollama": "local_only", "huggingface_local": "local_only", "vllm": "local_only", "lmstudio": "local_only",
                       "custom": "institutional", "openai": "external", "openai_compatible": "external", "gemini": "external",
                       "anthropic": "external", "deepseek": "external", "huggingface": "external"}


def build_adapter(cfg: ProviderConfig) -> ProviderAdapter:
    cls = ADAPTERS.get(cfg.kind)
    if cls is None:
        raise ValidationError(f"unknown provider kind '{cfg.kind}'", detail={"supported": sorted(ADAPTERS)})
    return cls(cfg)
