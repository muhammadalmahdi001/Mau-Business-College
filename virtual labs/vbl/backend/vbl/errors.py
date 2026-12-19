class VBLError(Exception):
    status = 400


class ValidationFailed(VBLError):
    status = 422


class Forbidden(VBLError):
    status = 403


class NotFound(VBLError):
    status = 404


class Conflict(VBLError):
    status = 409


class AuthFailed(VBLError):
    status = 401


class IntegrityError(VBLError):
    status = 409


class RateLimited(VBLError):
    status = 429


class NotConfigured(VBLError):
    """A feature the server has not been set up for (a missing secret or setting). 503, not 500: the caller did nothing wrong and an
    operator can fix it. The message never names the setting, because some of these routes are public; the log line does."""

    status = 503
