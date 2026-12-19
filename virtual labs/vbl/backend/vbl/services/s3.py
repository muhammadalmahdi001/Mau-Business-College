"""Batch 52 (IN006) - an S3-compatible storage backend (AWS S3, MinIO, Cloudflare R2, Backblaze B2 ...) with AWS Signature Version 4 written against
the standard library only. It plugs into StorageService like the memory and local-directory backends (put / get / delete / exists), so quotas, scanning,
checksums and the sealed-at-rest wrapper all apply unchanged.

Deployment settings (environment, because where bytes live is a deployment decision, not an institution's):
  VBL_S3_BUCKET, VBL_S3_ACCESS_KEY, VBL_S3_SECRET_KEY            required to turn it on
  VBL_S3_REGION (default us-east-1), VBL_S3_ENDPOINT (default https://s3.<region>.amazonaws.com), VBL_S3_PREFIX (default 'vbl/'),
  VBL_S3_PATH_STYLE=1 (MinIO and most self-hosted stores), VBL_S3_ALLOW_HTTP=1 (private network only)
"""

import datetime
import hashlib
import hmac
import os
import re
import urllib.parse

from .connectors import ExternalError

KEY = re.compile(r"^[0-9a-f]{32}/[0-9a-f]{32}$")
EMPTY_SHA = hashlib.sha256(b"").hexdigest()


def _hmac(key, msg):
    return hmac.new(key, msg.encode(), hashlib.sha256).digest()


def _quote(s, safe="-_.~"):
    return urllib.parse.quote(s, safe=safe)


def sign_v4(
    method,
    host,
    path,
    query,
    headers,
    payload_hash,
    access_key,
    secret_key,
    region,
    service="s3",
    amz_date=None,
):
    """Returns the headers to send (including Authorization). `headers` are the ones the caller will send (host is added). `path` is already the
    URI path (not yet encoded); `query` is a dict."""
    amz_date = amz_date or datetime.datetime.now(datetime.timezone.utc).strftime(
        "%Y%m%dT%H%M%SZ"
    )
    day = amz_date[:8]
    h = {k.lower(): " ".join(str(v).split()) for k, v in headers.items()}
    h["host"], h["x-amz-date"], h["x-amz-content-sha256"] = host, amz_date, payload_hash
    names = sorted(h)
    canon_headers = "".join(f"{k}:{h[k]}\n" for k in names)
    canon_query = "&".join(
        f"{_quote(k)}={_quote(str(v))}" for k, v in sorted(query.items())
    )
    canon = "\n".join(
        [
            method,
            _quote(path, safe="/-_.~"),
            canon_query,
            canon_headers,
            ";".join(names),
            payload_hash,
        ]
    )
    scope = f"{day}/{region}/{service}/aws4_request"
    to_sign = "\n".join(
        [
            "AWS4-HMAC-SHA256",
            amz_date,
            scope,
            hashlib.sha256(canon.encode()).hexdigest(),
        ]
    )
    k = _hmac(
        _hmac(_hmac(_hmac(("AWS4" + secret_key).encode(), day), region), service),
        "aws4_request",
    )
    sig = hmac.new(k, to_sign.encode(), hashlib.sha256).hexdigest()
    out = {k_: v for k_, v in headers.items()}
    out.update(
        {
            "x-amz-date": amz_date,
            "x-amz-content-sha256": payload_hash,
            "Authorization": f"AWS4-HMAC-SHA256 Credential={access_key}/{scope}, SignedHeaders={';'.join(names)}, Signature={sig}",
        }
    )
    return out


class S3Backend:
    def __init__(
        self,
        outbound,
        bucket,
        access_key,
        secret_key,
        region="us-east-1",
        endpoint=None,
        prefix="vbl/",
        path_style=False,
        allow_http=False,
    ):
        self.out, self.bucket, self.ak, self.sk, self.region = (
            outbound,
            bucket,
            access_key,
            secret_key,
            region,
        )
        self.endpoint = (endpoint or f"https://s3.{region}.amazonaws.com").rstrip("/")
        self.prefix = prefix if prefix.endswith("/") or not prefix else prefix + "/"
        self.path_style, self.allow_http = path_style, allow_http
        u = urllib.parse.urlparse(self.endpoint)
        if (
            u.scheme not in ("https", "http")
            or not u.hostname
            or (u.scheme == "http" and not allow_http)
        ):
            raise ValueError(
                "the S3 endpoint must be https (set VBL_S3_ALLOW_HTTP=1 for a private network)"
            )

    @classmethod
    def from_env(cls, outbound):
        e = os.environ
        if not (
            e.get("VBL_S3_BUCKET")
            and e.get("VBL_S3_ACCESS_KEY")
            and e.get("VBL_S3_SECRET_KEY")
        ):
            return None
        return cls(
            outbound,
            e["VBL_S3_BUCKET"],
            e["VBL_S3_ACCESS_KEY"],
            e["VBL_S3_SECRET_KEY"],
            e.get("VBL_S3_REGION", "us-east-1"),
            e.get("VBL_S3_ENDPOINT"),
            e.get("VBL_S3_PREFIX", "vbl/"),
            e.get("VBL_S3_PATH_STYLE") == "1",
            e.get("VBL_S3_ALLOW_HTTP") == "1",
        )

    def _target(self, key):
        if not KEY.match(key):
            raise ValueError("bad storage key")
        u = urllib.parse.urlparse(self.endpoint)
        obj = self.prefix + key
        if self.path_style:
            return u.scheme, u.netloc, f"/{self.bucket}/{obj}"
        return u.scheme, f"{self.bucket}.{u.netloc}", f"/{obj}"

    def _call(self, method, key, body=b"", ok=(200, 204)):
        scheme, host, path = self._target(key)
        sha = hashlib.sha256(body).hexdigest() if body else EMPTY_SHA
        hdrs = sign_v4(
            method,
            host,
            path,
            {},
            {"Content-Length": str(len(body))} if body else {},
            sha,
            self.ak,
            self.sk,
            self.region,
        )
        url = f"{scheme}://{host}{_quote(path, safe='/-_.~')}"
        r = self.out.request(
            method,
            url,
            hdrs,
            body=body or None,
            timeout=30,
            resolve=not self.allow_http,
            allow_http=self.allow_http,
        )
        if r.status not in ok:
            if r.status == 404 and method in ("GET", "HEAD"):
                raise KeyError(key)
            raise ExternalError(f"the object store answered {r.status}")
        return r

    def put(self, key, data):
        self._call("PUT", key, bytes(data))

    def get(self, key):
        return self._call("GET", key).body

    def delete(self, key):
        try:
            self._call("DELETE", key, ok=(200, 204, 404))
        except ExternalError:
            raise

    def exists(self, key):
        try:
            self._call("HEAD", key)
            return True
        except KeyError:
            return False
