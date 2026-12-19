"""Batch 52 - identity provider sign-in (IN003, IN014) and LTI 1.3 (IN001).

OidcService   OpenID Connect authorization-code flow with PKCE. The ID token is verified here (signature from the provider's JWKS or the client secret
              for HS256, issuer, audience, expiry, nonce); `none` and any algorithm not on the allow-list are refused. A person is matched by a linked
              identity, then by a verified e-mail inside the institution. Accounts are created only when the administrator turned `auto_create` on, never
              with an administrator role. MFA rule (settles the open decision): when the Lab requires or has enabled MFA for the person, the provider
              must say it did MFA (amr), otherwise sign-in is refused and the person uses password + code.
LtiService    LTI 1.3 resource-link launch (OIDC third-party initiated login, id_token from the platform's JWKS, nonce used once, deployment id checked)
              and Assignment & Grade Services score passback with a client-credentials grant signed by the Lab's own RSA key (published at /lti/jwks).
Only `cryptography` is needed for RS256; without it only HS256 works and LTI is unavailable.
"""

import base64
import hashlib
import json
import secrets
import time
import urllib.parse
from datetime import datetime, timedelta, timezone

from .. import crypto
from ..audit import record
from ..db import dumps, loads, new_id, now
from ..errors import AuthFailed, Conflict, Forbidden, NotFound, ValidationFailed
from ..security import Actor, hash_password, require, require_institution
from .connectors import ExternalError

try:
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding, rsa

    HAVE_RSA = True
except ImportError:  # pragma: no cover
    HAVE_RSA = False

UTC = timezone.utc
STATE_TTL_MIN = 10
MFA_AMR = ("mfa", "otp", "hwk", "sms", "swk", "fpt", "pin")


# ===================================================================================================== JWT
def b64u(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def b64u_dec(s):
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def _int(s):
    return int.from_bytes(b64u_dec(s), "big")


def _rsa_public(jwk):
    if not HAVE_RSA:
        raise AuthFailed("RS256 needs the 'cryptography' package")
    return rsa.RSAPublicNumbers(_int(jwk["e"]), _int(jwk["n"])).public_key()


def decode_unverified(token):
    try:
        h, p, s = token.split(".")
        return json.loads(b64u_dec(h)), json.loads(b64u_dec(p)), s
    except (ValueError, AttributeError, UnicodeDecodeError):
        raise AuthFailed("the identity token is not a valid JWT")


def verify_jwt(
    token,
    *,
    keys=None,
    hs_secret=None,
    algs=("RS256",),
    issuer=None,
    audience=None,
    nonce=None,
    leeway=60,
    now_ts=None,
):
    """Raises AuthFailed with a plain reason; returns the claims. `keys` is a JWKS list (RS256), `hs_secret` the shared secret (HS256)."""
    head, claims, _sig = decode_unverified(token)
    alg = head.get("alg")
    if alg not in algs or alg in ("none", "None"):
        raise AuthFailed(
            "the identity token uses a signing algorithm that is not allowed"
        )
    signing_input = ".".join(token.split(".")[:2]).encode()
    sig = b64u_dec(token.split(".")[2])
    if alg == "RS256":
        cands = [
            k
            for k in (keys or [])
            if k.get("kty") == "RSA"
            and (not head.get("kid") or k.get("kid") == head.get("kid"))
            and k.get("use", "sig") == "sig"
        ]
        if not cands:
            raise AuthFailed("no key matches the identity token")
        ok = False
        for k in cands:
            try:
                _rsa_public(k).verify(
                    sig, signing_input, padding.PKCS1v15(), hashes.SHA256()
                )
                ok = True
                break
            except Exception:  # noqa: BLE001 - InvalidSignature or a bad key: try the next
                continue
        if not ok:
            raise AuthFailed("the identity token signature is not valid")
    elif alg == "HS256":
        import hmac

        if not hs_secret or not hmac.compare_digest(
            hmac.new(hs_secret.encode(), signing_input, hashlib.sha256).digest(), sig
        ):
            raise AuthFailed("the identity token signature is not valid")
    else:
        raise AuthFailed("unsupported signing algorithm")
    t = now_ts if now_ts is not None else time.time()
    if issuer is not None and str(claims.get("iss", "")).rstrip("/") != issuer.rstrip(
        "/"
    ):
        raise AuthFailed("the identity token was issued by someone else")
    aud = claims.get("aud")
    auds = aud if isinstance(aud, list) else [aud]
    if audience is not None and audience not in auds:
        raise AuthFailed("the identity token was issued for another application")
    if isinstance(aud, list) and len(aud) > 1 and claims.get("azp") != audience:
        raise AuthFailed(
            "the identity token has several audiences and no matching authorized party"
        )
    if not isinstance(claims.get("exp"), (int, float)) or claims["exp"] + leeway < t:
        raise AuthFailed("the identity token has expired")
    if isinstance(claims.get("nbf"), (int, float)) and claims["nbf"] - leeway > t:
        raise AuthFailed("the identity token is not valid yet")
    if isinstance(claims.get("iat"), (int, float)) and claims["iat"] - leeway > t:
        raise AuthFailed("the identity token was issued in the future")
    if nonce is not None and claims.get("nonce") != nonce:
        raise AuthFailed("the identity token does not belong to this sign-in")
    return claims


def sign_rs256(private_pem, claims, kid):
    if not HAVE_RSA:
        raise ExternalError("signing needs the 'cryptography' package")
    key = serialization.load_pem_private_key(private_pem.encode(), password=None)
    head = b64u(
        json.dumps(
            {"alg": "RS256", "typ": "JWT", "kid": kid}, separators=(",", ":")
        ).encode()
    )
    body = b64u(json.dumps(claims, separators=(",", ":")).encode())
    sig = key.sign(f"{head}.{body}".encode(), padding.PKCS1v15(), hashes.SHA256())
    return f"{head}.{body}.{b64u(sig)}"


def public_jwk(private_pem, kid):
    key = (
        serialization.load_pem_private_key(private_pem.encode(), password=None)
        .public_key()
        .public_numbers()
    )
    ib = lambda n: b64u(n.to_bytes((n.bit_length() + 7) // 8, "big"))
    return {
        "kty": "RSA",
        "use": "sig",
        "alg": "RS256",
        "kid": kid,
        "n": ib(key.n),
        "e": ib(key.e),
    }


class _Keys:
    """JWKS cache: refetched when a key id is unknown or after ten minutes."""

    def __init__(self, v):
        self.v, self.cache = v, {}

    def get(self, uri, kid=None):
        hit = self.cache.get(uri)
        if (
            hit
            and time.time() - hit[0] < 600
            and (not kid or any(k.get("kid") == kid for k in hit[1]))
        ):
            return hit[1]
        r = self.v.outbound.request("GET", uri)
        if not r.ok:
            raise ExternalError(f"the key set could not be fetched ({r.status})")
        keys = r.json().get("keys")
        if not isinstance(keys, list):
            raise ExternalError("the key set is not in the expected shape")
        self.cache[uri] = (time.time(), keys)
        return keys


# ===================================================================================================== OIDC
class OidcService:
    def __init__(self, v):
        self.v, self.db = v, v.db
        self.keys = _Keys(v)
        self.disco = {}

    def _inst(self, code):
        r = self.db.one(
            "SELECT id FROM institutions WHERE code=?", ((code or "").strip(),)
        )
        if not r:
            raise NotFound("institution")
        return r["id"]

    def _endpoints(self, cfg):
        need = ("authorization_endpoint", "token_endpoint", "jwks_uri")
        if all(cfg.get(k) for k in need):
            return {k: cfg[k] for k in need}
        iss = cfg["issuer"].rstrip("/")
        if iss not in self.disco:
            r = self.v.outbound.request(
                "GET", iss + "/.well-known/openid-configuration"
            )
            if not r.ok:
                raise ExternalError(
                    f"the provider's discovery document could not be fetched ({r.status})"
                )
            d = r.json()
            if d.get("issuer", "").rstrip("/") != iss:
                raise ExternalError("the discovery document names a different issuer")
            self.disco[iss] = d
        d = self.disco[iss]
        return {k: cfg.get(k) or d.get(k) for k in need}

    # ---- start / callback --------------------------------------------------------------------------------------
    def start(self, institution_code, purpose="LOGIN", user_id=None):
        inst = self._inst(institution_code)
        cfg, _ = self.v.connectors.load(inst, "OIDC")
        ep = self._endpoints(cfg)
        state, nonce, verifier = (
            secrets.token_urlsafe(24),
            secrets.token_urlsafe(24),
            secrets.token_urlsafe(48),
        )
        self.db.insert(
            "oidc_states",
            state=state,
            institution_id=inst,
            nonce=nonce,
            verifier=verifier,
            purpose=purpose,
            user_id=user_id,
            created_at=now(),
        )
        challenge = b64u(hashlib.sha256(verifier.encode()).digest())
        q = {
            "response_type": "code",
            "client_id": cfg["client_id"],
            "redirect_uri": cfg["redirect_uri"],
            "scope": cfg.get("scopes") or "openid email profile",
            "state": state,
            "nonce": nonce,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
        }
        return {
            "authorization_url": ep["authorization_endpoint"]
            + ("&" if "?" in ep["authorization_endpoint"] else "?")
            + urllib.parse.urlencode(q),
            "state": state,
        }

    def start_link(self, actor, institution_code=None):
        """A signed-in person links their provider identity to this account (so later sign-in does not depend on e-mail matching)."""
        inst = require_institution(actor)
        code = self.db.one("SELECT code FROM institutions WHERE id=?", (inst,))["code"]
        return self.start(code, "LINK", actor.user_id)

    def callback(self, state, code, device="oidc"):
        if not state or not code:
            raise ValidationFailed("state and code are required")
        with self.db.tx():
            st = self.db.one("SELECT * FROM oidc_states WHERE state=?", (state,))
            if not st or st["used_at"]:
                raise AuthFailed(
                    "this sign-in was not started here or was already used"
                )
            self.db.run(
                "UPDATE oidc_states SET used_at=? WHERE state=?", (now(), state)
            )
        if datetime.fromisoformat(st["created_at"]) < datetime.now(UTC) - timedelta(
            minutes=STATE_TTL_MIN
        ):
            raise AuthFailed("this sign-in took too long; start again")
        inst = st["institution_id"]
        cfg, sec = self.v.connectors.load(inst, "OIDC")
        ep = self._endpoints(cfg)
        r = self.v.outbound.request(
            "POST",
            ep["token_endpoint"],
            form={
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": cfg["redirect_uri"],
                "client_id": cfg["client_id"],
                "client_secret": sec.get("client_secret", ""),
                "code_verifier": st["verifier"],
            },
        )
        if not r.ok:
            raise AuthFailed(f"the identity provider refused the code ({r.status})")
        tok = r.json().get("id_token")
        if not tok:
            raise AuthFailed("the identity provider sent no identity token")
        head, _, _ = decode_unverified(tok)
        claims = verify_jwt(
            tok,
            keys=self.keys.get(ep["jwks_uri"], head.get("kid"))
            if head.get("alg") == "RS256"
            else None,
            hs_secret=sec.get("client_secret"),
            algs=("RS256", "HS256"),
            issuer=cfg["issuer"],
            audience=cfg["client_id"],
            nonce=st["nonce"],
        )
        claims["iss"] = cfg["issuer"].rstrip("/")
        if st["purpose"] == "LINK":
            return self._link(inst, st["user_id"], claims)
        return self._sign_in(inst, cfg, claims, device)

    # ---- people ---------------------------------------------------------------------------------------------------
    def _link(self, inst, user_id, claims):
        sub = claims.get("sub")
        if not sub:
            raise AuthFailed("the identity token has no subject")
        taken = self.db.one(
            "SELECT user_id FROM external_identities WHERE issuer=? AND subject=?",
            (claims["iss"], sub),
        )
        if taken and taken["user_id"] != user_id:
            raise Conflict(
                "this provider identity is already linked to another account"
            )
        with self.db.tx():
            if not taken:
                self.db.insert(
                    "external_identities",
                    issuer=claims["iss"],
                    subject=sub,
                    institution_id=inst,
                    user_id=user_id,
                    email=claims.get("email"),
                    created_at=now(),
                    last_login=now(),
                )
            u = self.db.one("SELECT * FROM users WHERE id=?", (user_id,))
            record(
                self.db,
                Actor(u["id"], inst, u["role"]),
                "auth.identity_linked",
                "user",
                user_id,
                {"issuer": claims["iss"]},
            )
        return {"linked": True}

    def unlink(self, actor, issuer=None):
        inst = require_institution(actor)
        with self.db.tx():
            n = self.db.run(
                "DELETE FROM external_identities WHERE user_id=? AND institution_id=?"
                + (" AND issuer=?" if issuer else ""),
                (actor.user_id, inst) + ((issuer,) if issuer else ()),
            ).rowcount
            record(
                self.db,
                actor,
                "auth.identity_unlinked",
                "user",
                actor.user_id,
                {"count": n},
            )
        return {"unlinked": n}

    def identities(self, actor):
        inst = require_institution(actor)
        return [
            dict(r)
            for r in self.db.all(
                "SELECT issuer, email, created_at, last_login FROM external_identities WHERE user_id=? AND institution_id=?",
                (actor.user_id, inst),
            )
        ]

    def _mfa_gate(self, user, claims, cfg):
        sf = self.v.platform.second_factor
        if sf is None or not (
            sf.mfa_enabled(user["id"]) or sf.enrolment_required(user)
        ):
            return
        ok = set(cfg.get("mfa_amr") or MFA_AMR)
        amr = claims.get("amr") or []
        if not isinstance(amr, list) or not ok.intersection(amr):
            raise Forbidden(
                "this account needs multi-factor sign-in and the identity provider did not report it; sign in with your password and code instead"
            )

    def _role(self, cfg, claims):
        rc = cfg.get("role_claim")
        mapping = cfg.get("role_map") or {}
        val = claims.get(rc) if rc else None
        for x in val if isinstance(val, list) else [val]:
            if x in mapping and mapping[x] in ("student", "trainer", "assessor"):
                return mapping[x]
        d = cfg.get("default_role") or "student"
        return d if d in ("student", "trainer", "assessor") else "student"

    def _sign_in(self, inst, cfg, claims, device):
        sub, iss = claims.get("sub"), claims.get("iss")
        if not sub:
            raise AuthFailed("the identity token has no subject")
        ident = self.db.one(
            "SELECT * FROM external_identities WHERE issuer=? AND subject=? AND institution_id=?",
            (iss, sub, inst),
        )
        user = None
        if ident:
            user = self.db.one("SELECT * FROM users WHERE id=?", (ident["user_id"],))
        else:
            ec = cfg.get("email_claim") or "email"
            email = (claims.get(ec) or "").strip().lower()
            if not email or claims.get("email_verified") is not True:
                raise AuthFailed(
                    "the identity provider did not give a verified e-mail address"
                )
            doms = [d.lower().lstrip("@") for d in (cfg.get("allowed_domains") or [])]
            if doms and email.rsplit("@", 1)[-1] not in doms:
                raise Forbidden("this e-mail domain is not allowed to sign in here")
            user = self.db.one(
                "SELECT * FROM users WHERE email=? AND institution_id=?", (email, inst)
            )
            if not user:
                if not cfg.get("auto_create"):
                    raise Forbidden(
                        "there is no account for this person; ask an administrator to create it"
                    )
                with self.db.tx():
                    uid = self.db.insert(
                        "users",
                        institution_id=inst,
                        email=email,
                        name=(claims.get("name") or email.split("@")[0])[:120],
                        pw_hash=hash_password(secrets.token_urlsafe(24) + "Aa1!"),
                        role=self._role(cfg, claims),
                        created_at=now(),
                    )
                    record(
                        self.db,
                        None,
                        "auth.sso_account_created",
                        "user",
                        uid,
                        {"issuer": iss},
                        institution_id=inst,
                    )
                user = self.db.one("SELECT * FROM users WHERE id=?", (uid,))
        if not user or not user["active"]:
            raise AuthFailed("account inactive")
        self._mfa_gate(user, claims, cfg)
        with self.db.tx():
            if ident:
                self.db.run(
                    "UPDATE external_identities SET last_login=? WHERE issuer=? AND subject=?",
                    (now(), iss, sub),
                )
            else:
                self.db.insert(
                    "external_identities",
                    issuer=iss,
                    subject=sub,
                    institution_id=inst,
                    user_id=user["id"],
                    email=claims.get("email"),
                    created_at=now(),
                    last_login=now(),
                )
            record(
                self.db,
                Actor(user["id"], inst, user["role"]),
                "auth.oidc_login",
                "user",
                user["id"],
                {"issuer": iss},
            )
        return {"token": self.v.platform.sso_login(user["id"], device=device)}


# ===================================================================================================== LTI 1.3
LTI = "https://purl.imsglobal.org/spec/lti/claim/"
AGS = "https://purl.imsglobal.org/spec/lti-ags/claim/endpoint"
SCORE_SCOPE = "https://purl.imsglobal.org/spec/lti-ags/scope/score"


class LtiService:
    def __init__(self, v):
        self.v, self.db = v, v.db
        self.keys = _Keys(v)

    def _inst(self, code):
        r = self.db.one(
            "SELECT id FROM institutions WHERE code=?", ((code or "").strip(),)
        )
        if not r:
            raise NotFound("institution")
        return r["id"]

    def _admin(self, actor):
        require(actor, "user.manage")
        return require_institution(actor)

    # ---- the Lab's own key ----------------------------------------------------------------------------------------
    def generate_key(self, actor):
        inst = self._admin(actor)
        if not HAVE_RSA:
            raise Conflict("LTI needs the 'cryptography' package")
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        pem = key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        ).decode()
        kid = "vbl-" + secrets.token_hex(4)
        self.v.connectors.put(actor, "LTI", {"kid": kid}, {"private_key_pem": pem})
        return {"kid": kid, "jwks": {"keys": [public_jwk(pem, kid)]}}

    def jwks(self, institution_code):
        inst = self._inst(institution_code)
        cfg, sec = self.v.connectors.load(inst, "LTI")
        if not sec.get("private_key_pem"):
            raise Conflict("no key has been generated for LTI")
        return {"keys": [public_jwk(sec["private_key_pem"], cfg["kid"])]}

    # ---- launch -------------------------------------------------------------------------------------------------------
    def login_initiation(self, institution_code, params):
        inst = self._inst(institution_code)
        cfg, _ = self.v.connectors.load(inst, "LTI")
        if (
            params.get("iss") != cfg["issuer"]
            or params.get("client_id", cfg["client_id"]) != cfg["client_id"]
        ):
            raise AuthFailed("the platform is not the one set up for this institution")
        if not params.get("login_hint") or not params.get("target_link_uri"):
            raise ValidationFailed("login_hint and target_link_uri are required")
        state, nonce = secrets.token_urlsafe(24), secrets.token_urlsafe(24)
        self.db.insert(
            "lti_nonces",
            nonce=nonce,
            institution_id=inst,
            state=state,
            created_at=now(),
        )
        q = {
            "scope": "openid",
            "response_type": "id_token",
            "client_id": cfg["client_id"],
            "redirect_uri": params["target_link_uri"],
            "login_hint": params["login_hint"],
            "state": state,
            "response_mode": "form_post",
            "nonce": nonce,
            "prompt": "none",
        }
        if params.get("lti_message_hint"):
            q["lti_message_hint"] = params["lti_message_hint"]
        return {
            "redirect_url": cfg["auth_url"]
            + ("&" if "?" in cfg["auth_url"] else "?")
            + urllib.parse.urlencode(q),
            "state": state,
        }

    def launch(self, institution_code, id_token, state, device="lti"):
        inst = self._inst(institution_code)
        cfg, _ = self.v.connectors.load(inst, "LTI")
        n = self.db.one(
            "SELECT * FROM lti_nonces WHERE state=? AND institution_id=?", (state, inst)
        )
        if not n or n["used_at"]:
            raise AuthFailed("this launch was not started here or was already used")
        if datetime.fromisoformat(n["created_at"]) < datetime.now(UTC) - timedelta(
            minutes=STATE_TTL_MIN
        ):
            raise AuthFailed("this launch took too long; start again")
        head, _, _ = decode_unverified(id_token)
        claims = verify_jwt(
            id_token,
            keys=self.keys.get(cfg["jwks_uri"], head.get("kid")),
            algs=("RS256",),
            issuer=cfg["issuer"],
            audience=cfg["client_id"],
            nonce=n["nonce"],
        )
        with self.db.tx():
            if (
                self.db.run(
                    "UPDATE lti_nonces SET used_at=? WHERE nonce=? AND used_at IS NULL",
                    (now(), n["nonce"]),
                ).rowcount
                != 1
            ):
                raise AuthFailed("this launch was already used")
        if (
            claims.get(LTI + "version") != "1.3.0"
            or claims.get(LTI + "message_type") != "LtiResourceLinkRequest"
        ):
            raise AuthFailed("this is not an LTI 1.3 resource link launch")
        if (
            cfg.get("deployment_id")
            and claims.get(LTI + "deployment_id") != cfg["deployment_id"]
        ):
            raise AuthFailed(
                "the deployment is not the one set up for this institution"
            )
        email = (claims.get("email") or "").strip().lower()
        user = (
            self.db.one(
                "SELECT * FROM users WHERE email=? AND institution_id=? AND active=1",
                (email, inst),
            )
            if email
            else None
        )
        if not user:
            raise Forbidden(
                "there is no Lab account for this person; the e-mail the LMS sent must match a Lab account"
            )
        sf = self.v.platform.second_factor
        if sf is not None and (
            sf.mfa_enabled(user["id"]) or sf.enrolment_required(user)
        ):
            raise Forbidden(
                "this account needs multi-factor sign-in; sign in to the Lab directly"
            )
        ags = claims.get(AGS) or {}
        ctx = claims.get(LTI + "context") or {}
        rl = claims.get(LTI + "resource_link") or {}
        with self.db.tx():
            lid = self.db.insert(
                "lti_launches",
                institution_id=inst,
                user_id=user["id"],
                lms_user=str(claims["sub"]),
                context_id=ctx.get("id"),
                resource_link_id=rl.get("id"),
                lineitem_url=ags.get("lineitem"),
                lineitems_url=ags.get("lineitems"),
                ags_scopes=dumps(ags.get("scope") or []),
                unit_id=None,
                created_at=now(),
            )
            record(
                self.db,
                Actor(user["id"], inst, user["role"]),
                "auth.lti_launch",
                "lti_launch",
                lid,
                {"context": ctx.get("id")},
            )
        return {
            "token": self.v.platform.sso_login(user["id"], device=device),
            "launch_id": lid,
            "can_return_grades": SCORE_SCOPE in (ags.get("scope") or [])
            and bool(ags.get("lineitem")),
        }

    # ---- score passback -------------------------------------------------------------------------------------------------
    def _access_token(self, inst, cfg, sec):
        if not sec.get("private_key_pem"):
            raise Conflict("no LTI key has been generated")
        t = int(time.time())
        assertion = sign_rs256(
            sec["private_key_pem"],
            {
                "iss": cfg["client_id"],
                "sub": cfg["client_id"],
                "aud": cfg["token_url"],
                "iat": t,
                "exp": t + 300,
                "jti": secrets.token_urlsafe(12),
            },
            cfg["kid"],
        )
        r = self.v.outbound.request(
            "POST",
            cfg["token_url"],
            form={
                "grant_type": "client_credentials",
                "client_assertion_type": "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
                "client_assertion": assertion,
                "scope": SCORE_SCOPE,
            },
        )
        if not r.ok or not r.json().get("access_token"):
            raise ExternalError(f"the LMS refused the grade service token ({r.status})")
        return r.json()["access_token"]

    def send_score(self, actor, launch_id, score, max_score=100.0, comment=None):
        """Staff send a student's score for the launched LMS item. The LMS decides what to do with it; a Lab competency status is never changed by it."""
        require(actor, "assessment.read_all")
        inst = require_institution(actor)
        if actor.kind != "human":
            raise Forbidden("signed-in staff only")
        la = self.db.one(
            "SELECT * FROM lti_launches WHERE id=? AND institution_id=?",
            (launch_id, inst),
        )
        if not la:
            raise NotFound("launch")
        if not la["lineitem_url"] or SCORE_SCOPE not in loads(la["ags_scopes"] or "[]"):
            raise Conflict("the LMS did not offer grade return for this launch")
        if (
            isinstance(score, bool)
            or not isinstance(score, (int, float))
            or isinstance(max_score, bool)
            or not isinstance(max_score, (int, float))
            or max_score <= 0
            or not 0 <= score <= max_score
        ):
            raise ValidationFailed("score must be between 0 and max_score")
        cfg, sec = self.v.connectors.load(inst, "LTI")
        status, err = "SENT", None
        try:
            tok = self._access_token(inst, cfg, sec)
            url = la["lineitem_url"].rstrip("/") + "/scores"
            body = {
                "userId": la["lms_user"],
                "scoreGiven": score,
                "scoreMaximum": max_score,
                "activityProgress": "Completed",
                "gradingProgress": "FullyGraded",
                "timestamp": datetime.now(UTC).isoformat(timespec="seconds"),
            }
            if comment:
                body["comment"] = str(comment)[:500]
            r = self.v.outbound.request(
                "POST",
                url,
                {
                    "Authorization": "Bearer " + tok,
                    "Content-Type": "application/vnd.ims.lis.v1.score+json",
                },
                json_body=body,
            )
            if not r.ok:
                status, err = "FAILED", f"the LMS answered {r.status}"
        except ExternalError as e:
            status, err = "FAILED", str(e)
        with self.db.tx():
            pid = self.db.insert(
                "lti_passbacks",
                institution_id=inst,
                launch_id=launch_id,
                student_id=la["user_id"],
                score=float(score),
                max_score=float(max_score),
                status=status,
                error=err,
                sent_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "lti.score_sent",
                "lti_launch",
                launch_id,
                {"status": status, "student_id": la["user_id"]},
            )
        return {"id": pid, "status": status, "error": err}

    def passbacks(self, actor, launch_id=None):
        require(actor, "assessment.read_all")
        inst = require_institution(actor)
        q, a = "SELECT * FROM lti_passbacks WHERE institution_id=?", [inst]
        if launch_id:
            q, a = q + " AND launch_id=?", a + [launch_id]
        return [
            dict(r)
            for r in self.db.all(q + " ORDER BY created_at DESC LIMIT 200", tuple(a))
        ]
