"""VBI043 — Integration API Versioning (VBL side). Pure logic, no framework dependency, so it is
unit-testable without FastAPI (which this sandbox cannot install). vbl/api/app.py wires it into an
HTTP middleware; the portal side has the same contract in src/integration/versioning.ts."""

SUPPORTED_API_VERSIONS = ("v1",)
CURRENT_API_VERSION = "v1"
VERSION_HEADER = "X-Integration-Api-Version"


def negotiate(requested):
    """requested is the raw Accept-Version header value (or None). Returns (ok, message)."""
    if requested and requested not in SUPPORTED_API_VERSIONS:
        return False, (
            f'Unsupported Accept-Version "{requested}". This deployment supports: '
            f"{', '.join(SUPPORTED_API_VERSIONS)}."
        )
    return True, None


# ---- API018 (batch 26): versioning for the whole public API, not only /integration/* ----------------------------------------------------
# A version is selected by the path (/api/v1/...) and may be confirmed with an Accept-Version header; the two must agree. Every response
# says which version served it. A version in DEPRECATED_VERSIONS still works but is answered with Deprecation / Sunset headers so clients
# get warning before it is removed.
import re

DEPRECATED_VERSIONS = {}  # version -> sunset date (HTTP-date or ISO date string), e.g. {"v1": "2027-06-30"}
_PATH_VERSION = re.compile(r"^/api/(v\d+)(/.*)?$")


def version_from_path(path):
    """('v1', '/rest') for '/api/v1/rest'; (None, path) for paths outside the versioned API."""
    m = _PATH_VERSION.match(path or "")
    return (m.group(1), m.group(2) or "") if m else (None, path)


def resolve(path, accept_version=None):
    """Returns (version, normalised_path_under_current_version). Raises ValueError(message) for an unsupported or conflicting version."""
    ver, rest = version_from_path(path)
    if ver is None:
        return None, path
    if ver not in SUPPORTED_API_VERSIONS:
        raise ValueError(
            f'API version "{ver}" is not supported. This deployment supports: {", ".join(SUPPORTED_API_VERSIONS)}.'
        )
    if accept_version and accept_version != ver:
        raise ValueError(
            f'Accept-Version "{accept_version}" conflicts with the version in the path ("{ver}").'
        )
    return ver, f"/api/{CURRENT_API_VERSION}{rest}"


def deprecation_headers(version):
    if version in DEPRECATED_VERSIONS:
        return {
            "Deprecation": "true",
            "Sunset": str(DEPRECATED_VERSIONS[version]),
            "Link": f'</api/{CURRENT_API_VERSION}/docs>; rel="successor-version"',
        }
    return {}
