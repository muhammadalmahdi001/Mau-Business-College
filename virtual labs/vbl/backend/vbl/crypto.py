"""Batch 27 - SXSEC008 field-level encryption for stored secrets.

What is encrypted: values the server must be able to read back in clear to do its job - MFA (TOTP) seeds, webhook signing secrets and
integration signing credentials. (Passwords and API keys are not here: they are stored only as salted/plain hashes and never need to be recovered.)
What is NOT covered: the SQLite file itself, its backups and the other columns. Use full-disk/volume encryption for those; this layer exists so
that a copied database file or backup does not hand over the means to forge logins, webhooks or portal events.

Mechanics: Fernet (AES-128-CBC + HMAC-SHA256, from the `cryptography` package). Sealed values look like  enc1:<token>  so plaintext rows written
before this batch keep working and can be upgraded by tools/rewrap_secrets.py.
Keys: VBL_DATA_KEY = one or more urlsafe-base64 32-byte keys, comma separated; the FIRST encrypts, all can decrypt (rotation: put the new key
first, run rewrap, then drop the old one). Without VBL_DATA_KEY a key is derived from VBL_SECRET so development works, but key_source() reports
'derived' and the deployment checklist (README) says to set a dedicated key: a key derived from the token secret means one leak exposes both.
Generate a key:  python3 -c "from vbl.crypto import generate_key; print(generate_key())"
"""

import base64
import hashlib
import os

try:
    from cryptography.fernet import Fernet, InvalidToken, MultiFernet

    AVAILABLE = True
except ImportError:  # pragma: no cover - exercised by tests through the AVAILABLE flag
    Fernet = InvalidToken = MultiFernet = None
    AVAILABLE = False

PREFIX = "enc1:"
ALLOW_PLAINTEXT = "VBL_ALLOW_PLAINTEXT_SECRETS"  # =1: store secrets unencrypted when `cryptography` is not installed (development, Termux). Never the default.


class CryptoError(Exception):
    pass


def plaintext_mode():
    """True when secrets are being stored unencrypted because the package is missing AND the operator explicitly allowed it."""
    return not AVAILABLE and os.environ.get(ALLOW_PLAINTEXT) == "1"


def generate_key():
    if not AVAILABLE:
        raise CryptoError(
            "the 'cryptography' package is not installed (pip install cryptography)"
        )
    return Fernet.generate_key().decode()


def _keys():
    if not AVAILABLE:
        raise CryptoError(
            f"the 'cryptography' package is required to encrypt stored secrets (pip install cryptography); set {ALLOW_PLAINTEXT}=1 to store them unencrypted"
        )
    raw = os.environ.get("VBL_DATA_KEY", "").strip()
    if raw:
        keys = [k.strip() for k in raw.split(",") if k.strip()]
        try:
            return [Fernet(k.encode()) for k in keys], "configured"
        except Exception as exc:  # noqa: BLE001
            raise CryptoError(
                "VBL_DATA_KEY is not a valid Fernet key (urlsafe base64, 32 bytes)"
            ) from exc
    secret = os.environ.get("VBL_SECRET")
    if not secret:
        raise CryptoError("neither VBL_DATA_KEY nor VBL_SECRET is set")
    return [
        Fernet(
            base64.urlsafe_b64encode(
                hashlib.sha256(b"vbl-data-key/v1:" + secret.encode()).digest()
            )
        )
    ], "derived"


def key_source():
    """'configured' (VBL_DATA_KEY), 'derived' (from VBL_SECRET; development only) or 'none' (plaintext mode)."""
    return "none" if plaintext_mode() else _keys()[1]


def is_sealed(value):
    return isinstance(value, str) and value.startswith(PREFIX)


def seal(plaintext):
    if plaintext is None:
        return None
    if not isinstance(plaintext, str):
        raise CryptoError("only strings are sealed")
    if is_sealed(plaintext) or plaintext_mode():
        return plaintext  # never double-encrypt; plaintext mode is the operator's explicit choice
    fernets, _ = _keys()
    return PREFIX + fernets[0].encrypt(plaintext.encode()).decode()


def unseal(stored):
    """Sealed value -> plaintext. A value without the prefix is a legacy plaintext row and is returned as is."""
    if stored is None or not is_sealed(stored):
        return stored
    fernets, _ = _keys()
    try:
        return MultiFernet(fernets).decrypt(stored[len(PREFIX) :].encode()).decode()
    except InvalidToken as exc:
        raise CryptoError(
            "cannot decrypt a stored secret: wrong or missing VBL_DATA_KEY"
        ) from exc


BPREFIX = b"VBLENC1:"


def is_sealed_bytes(data):
    return (
        isinstance(data, (bytes, bytearray)) and bytes(data[: len(BPREFIX)]) == BPREFIX
    )


def seal_bytes(data):
    """Batch 50 (IN006 / SXSEC008): file bytes and backups, same keys as the field secrets. Never double-encrypts; plaintext mode is the operator's explicit choice."""
    if not isinstance(data, (bytes, bytearray)):
        raise CryptoError("only bytes are sealed")
    if is_sealed_bytes(data) or plaintext_mode():
        return bytes(data)
    fernets, _ = _keys()
    return BPREFIX + fernets[0].encrypt(bytes(data))


def unseal_bytes(stored):
    """Sealed bytes -> plaintext. Bytes without the prefix are a legacy plain file and are returned as is."""
    if not is_sealed_bytes(stored):
        return bytes(stored)
    fernets, _ = _keys()
    try:
        return MultiFernet(fernets).decrypt(bytes(stored[len(BPREFIX) :]))
    except InvalidToken as exc:
        raise CryptoError(
            "cannot decrypt stored bytes: wrong or missing VBL_DATA_KEY"
        ) from exc


# (table, key column, secret column)
SECRET_COLUMNS = (
    ("mfa_factors", "user_id", "secret"),
    ("integration_credentials", "id", "secret"),
    ("webhook_subscriptions", "id", "secret"),
)


def rewrap(db):
    """Encrypts every plaintext secret and re-encrypts sealed ones under the current primary key. Idempotent. Returns counts per table."""
    out = {}
    with db.tx():
        for table, key, col in SECRET_COLUMNS:
            n = 0
            for row in db.all(f"SELECT {key} k, {col} v FROM {table}"):
                new = seal(unseal(row["v"]))
                if new != row["v"] and (not is_sealed(row["v"]) or True):
                    db.run(f"UPDATE {table} SET {col}=? WHERE {key}=?", (new, row["k"]))
                    n += 1
            out[table] = n
    return out


def inventory(db):
    """How many stored secrets are sealed / still plaintext, per table (for the security dashboard and the deployment checklist)."""
    out = {}
    for table, key, col in SECRET_COLUMNS:
        rows = db.all(f"SELECT {col} v FROM {table}")
        out[table] = {
            "sealed": sum(1 for r in rows if is_sealed(r["v"])),
            "plaintext": sum(1 for r in rows if not is_sealed(r["v"])),
        }
    return out
