"""Exception hierarchy.  Feature: SIL022 (AI Exception Management) - persistence in core/exceptions.py."""
from __future__ import annotations


class SilasError(Exception):
    status = 500
    code = "internal_error"

    def __init__(self, message: str = "", *, detail: dict | None = None):
        super().__init__(message or self.code)
        self.message = message or self.code
        self.detail = detail or {}

    def to_dict(self) -> dict:
        return {"error": {"code": self.code, "message": self.message, "detail": self.detail}}


class ValidationError(SilasError):
    status, code = 422, "validation_error"


class NotFound(SilasError):
    status, code = 404, "not_found"


class Conflict(SilasError):
    status, code = 409, "conflict"


class AuthError(SilasError):
    status, code = 401, "unauthenticated"


class Forbidden(SilasError):
    status, code = 403, "forbidden"


class RateLimited(SilasError):
    status, code = 429, "rate_limited"


class ServiceUnavailable(SilasError):
    status, code = 503, "service_unavailable"


class MaintenanceMode(ServiceUnavailable):
    code = "maintenance_mode"


class FeatureDisabled(ServiceUnavailable):
    code = "feature_disabled"


class NoModelAvailable(ServiceUnavailable):
    """Raised instead of ever fabricating an answer (Directive 4: NO FAKE AI)."""
    code = "no_model_available"


class ProviderError(SilasError):
    status, code = 502, "provider_error"

    def __init__(self, message="", *, provider: str = "", retryable: bool = True, detail=None):
        super().__init__(message, detail=detail)
        self.provider = provider
        self.retryable = retryable


class DependencyMissing(ServiceUnavailable):
    """An optional external dependency (BLACK feature) is not installed."""
    code = "dependency_missing"

    def __init__(self, package: str, feature: str = "", hint: str = ""):
        super().__init__(f"Optional dependency '{package}' is not installed" + (f" (needed by {feature})" if feature else ""),
                         detail={"package": package, "feature": feature, "install": hint or f"pip install {package}"})
        self.package = package


class ForbiddenPolicy(Forbidden):
    """Blocked by an institutional data-handling policy (e.g. confidential data -> external provider)."""
    code = "blocked_by_data_policy"
