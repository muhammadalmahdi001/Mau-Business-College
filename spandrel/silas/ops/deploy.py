"""OPS019 Container Deployment, OPS020 Development Environment Configuration, OPS021 Production Environment Configuration, OPS025 Deployment Documentation.

Deployment files are data like any other, so they can be checked before they are used:

* Dockerfile  - base image pinned, non-root user, health check, no secrets baked in, no remote ADD, layer order that keeps the dependency layer cached, apt caches cleaned;
* compose     - parsed as YAML (anchors and merge keys resolved): every service with a restart policy and health check, only the gateway publishing a port, no inline passwords, pinned image tags, a volume
                for every database, and a comparison of the services it runs with the services this release defines, so a microservice that was added but never deployed is noticed;
* environment - a set of SILAS_* variables validated against the real Settings: unknown names (with the likely intended one), values of the wrong kind, placeholders left in, and the production rules the
                application itself enforces at start-up, reported together instead of one failure at a time;
* profiles    - what a development environment may be and what production must be, as a checklist, and a diff between two environments;
* guide       - the deployment guide generated from the live installation (services, ports, variables, volumes, steps), so the document cannot drift from the software.
"""
from __future__ import annotations

import difflib
import os
import re
import time
from pathlib import Path

from ..adm.registers import PACKAGE_ROOT
from ..core.config import Settings
from ..core.service_descriptor import ALL_SERVICES
from ..errors import NotFound, ValidationError

PLACEHOLDER = re.compile(r"(?i)(change[_-]?me|changeme|replace[_-]?me|example|your[_-]|xxxx|todo|password123|^secret$|^test$)")
SECRET_FIELDS = {"secret_key", "fernet_key", "portal_sso_secret", "portal_api_token", "hf_token", "portal_sso_public_key_pem"}
DESCRIPTIONS = {
    "database_url": ("PostgreSQL connection string (SQLite is for development and tests)", "required in production"), "secret_key": ("signs session tokens; at least 32 random characters", "required in production"),
    "fernet_key": ("encrypts provider API keys and backups at rest", "required in production"), "environment": ("'production' turns on start-up validation", "recommended"),
    "portal_base_url": ("base URL of the college portal for single sign-on and record lookup", "optional"), "portal_sso_secret": ("shared secret for portal single sign-on (HS256)", "optional"),
    "portal_sso_public_key_pem": ("public key for portal single sign-on (RS256)", "optional"), "portal_sso_issuer": ("expected token issuer", "optional"), "portal_sso_audience": ("expected token audience", "optional"),
    "portal_api_token": ("token SILAS uses to call the portal", "optional"), "token_ttl_s": ("session lifetime in seconds", "optional"), "document_dir": ("where uploaded documents are stored; must be on a persistent volume", "recommended"),
    "backup_dir": ("where backups are written; should be on a different disk from the database", "recommended"), "hf_home": ("Hugging Face cache directory for local models", "optional"), "hf_token": ("Hugging Face access token", "optional"),
    "hf_embedding_model": ("embedding model repository", "optional"), "hf_chat_model": ("local chat model repository", "optional"), "hf_reranker_model": ("re-ranking model repository", "optional"),
    "hf_device": ("auto, cpu, cuda or mps", "optional"), "ollama_url": ("address of an Ollama server", "optional"), "default_tenant": ("identifier of the college", "recommended"),
    "default_tenant_name": ("display name of the college", "recommended"), "redis_url": ("Redis for the shared job queue; empty uses the database queue", "recommended with several nodes"),
    "worker_count": ("background worker threads per process", "optional"), "bind_host": ("address to listen on", "optional"), "bind_port": ("port to listen on", "optional")}


class Deployment:
    def __init__(self, app, root: Path | None = None):
        self.app = app
        self.root = Path(root) if root else PACKAGE_ROOT

    def _read(self, name: str, text: str | None) -> tuple[str, str]:
        if text is not None:
            return text, "(supplied)"
        p = self.root / "deploy" / name
        if not p.exists():
            raise NotFound(f"deploy/{name} is not present on this server")
        return p.read_text(encoding="utf-8"), f"deploy/{name}"

    # ------------------------------------------------------------------ Dockerfile
    def lint_dockerfile(self, text: str | None = None) -> dict:
        src, where = self._read("Dockerfile", text)
        findings: list[dict] = []

        def add(sev, rule, detail, line=None):
            findings.append({"severity": sev, "rule": rule, "detail": detail, "line": line})
        lines, joined, buf, start = [], [], "", 0
        for n, raw in enumerate(src.splitlines(), 1):
            s = raw.strip()
            if not s or s.startswith("#"):
                continue
            if not buf:
                start = n
            if s.endswith("\\"):
                buf += s[:-1] + " "
                continue
            joined.append((start, (buf + s).strip()))
            buf = ""
        instr = [(n, l.split(None, 1)[0].upper(), l.split(None, 1)[1] if len(l.split(None, 1)) > 1 else "") for n, l in joined]
        froms = [(n, a) for n, i, a in instr if i == "FROM"]
        if not froms:
            add("high", "from", "no FROM instruction")
        for n, a in froms:
            image = a.split()[0]
            if image != "scratch" and (":" not in image.split("/")[-1] or image.endswith(":latest")):
                add("high", "pinned-base-image", f"'{image}' is not pinned to a version; builds will change without warning", n)
            elif "@sha256:" not in image:
                add("info", "digest-pin", f"'{image}' is pinned by tag; a digest pin also protects against a tag being re-pushed", n)
        users = [(n, a) for n, i, a in instr if i == "USER"]
        if not users or users[-1][1].strip() in ("root", "0"):
            add("high", "non-root-user", "the container runs as root; add a USER line for an unprivileged account")
        if not any(i == "HEALTHCHECK" for _, i, _ in instr):
            add("medium", "healthcheck", "no HEALTHCHECK, so the orchestrator cannot tell a hung process from a healthy one")
        for n, i, a in instr:
            if i in ("ENV", "ARG") and re.search(r"(?i)(password|secret|token|api[_-]?key|private)", a.split("=")[0].split()[0] if a else ""):
                val = a.split("=", 1)[1].strip() if "=" in a else ""
                if val and not val.startswith("$"):
                    add("high", "secret-in-image", f"{i} sets a secret-looking value, which stays in the image layers", n)
            if i == "ADD" and re.search(r"https?://", a):
                add("medium", "remote-add", "ADD from a URL is not verified; download in a RUN step and check a checksum", n)
            if i == "RUN":
                if "apt-get install" in a and "rm -rf /var/lib/apt/lists" not in a:
                    add("low", "apt-cache", "apt lists are not removed in the same layer", n)
                if "apt-get install" in a and "--no-install-recommends" not in a:
                    add("low", "apt-recommends", "apt-get install without --no-install-recommends adds unneeded packages", n)
                if re.search(r"\bpip install\b", a) and "--no-cache-dir" not in a and not any(ii == "ENV" and "PIP_NO_CACHE_DIR" in aa for _, ii, aa in instr):
                    add("low", "pip-cache", "pip cache is kept in the layer", n)
                if re.search(r"curl[^|]*\|\s*(ba)?sh", a):
                    add("high", "pipe-to-shell", "piping a download into a shell runs unverified code at build time", n)
        order = [i for _, i, _ in instr]
        copies = [(n, a) for n, i, a in instr if i == "COPY"]
        first_src = next((n for n, a in copies if re.match(r"(silas|\.)(\s|/)", a)), None)
        first_req = next((n for n, a in copies if "requirements" in a), None)
        if first_src and first_req and first_src < first_req:
            add("medium", "layer-cache", "application source is copied before the requirements files, so every code change reinstalls all packages", first_src)
        if "EXPOSE" not in order:
            add("low", "expose", "no EXPOSE; document the port the service listens on")
        if "WORKDIR" not in order:
            add("low", "workdir", "no WORKDIR")
        if not any(i == "ENTRYPOINT" or i == "CMD" for _, i, _ in instr):
            add("high", "start-command", "no ENTRYPOINT or CMD")
        return self._result(where, findings, {"instructions": len(instr), "stages": len(froms)})

    # ------------------------------------------------------------------ compose
    def lint_compose(self, text: str | None = None) -> dict:
        try:
            import yaml
        except ImportError as exc:
            raise ValidationError("PyYAML is required to parse the compose file (pip install pyyaml)") from exc
        src, where = self._read("docker-compose.yml", text)
        try:
            doc = yaml.safe_load(src)
        except yaml.YAMLError as exc:
            raise ValidationError(f"the compose file is not valid YAML: {str(exc)[:150]}") from exc
        if not isinstance(doc, dict) or not isinstance(doc.get("services"), dict):
            raise ValidationError("the compose file has no 'services' section")
        findings: list[dict] = []

        def add(sev, rule, detail, service=None):
            findings.append({"severity": sev, "rule": rule, "detail": detail, "service": service})
        services = doc["services"]
        top_volumes = set((doc.get("volumes") or {}).keys())
        published = []
        for name, s in services.items():
            s = s or {}
            image = s.get("image")
            if image and (":" not in image.split("/")[-1] or image.endswith(":latest")):
                add("high", "pinned-image", f"image '{image}' is not pinned", name)
            if not s.get("restart"):
                add("medium", "restart-policy", "no restart policy; the service stays down after a crash or reboot", name)
            if not s.get("healthcheck") and not s.get("build") and not s.get("<<"):
                add("low", "healthcheck", "no health check defined in compose (an image HEALTHCHECK may cover it)", name)
            env = s.get("environment") or {}
            pairs = env.items() if isinstance(env, dict) else (e.split("=", 1) if "=" in e else (e, "") for e in env)
            for k, v in pairs:
                if re.search(r"(?i)(password|secret|token|api[_-]?key)", str(k)) and v and not str(v).startswith("${"):
                    add("high", "inline-secret", f"{k} has a literal value in the compose file; use ${{VAR}} substitution or a secrets file", name)
            for port in s.get("ports") or []:
                published.append((name, str(port)))
            for vol in s.get("volumes") or []:
                src_v = str(vol).split(":")[0]
                if not src_v.startswith(("/", ".", "~")) and src_v not in top_volumes and ":" in str(vol):
                    add("medium", "undeclared-volume", f"volume '{src_v}' is not declared under volumes:", name)
            if "postgres" in str(image or "") or "pgvector" in str(image or ""):
                if not any("/var/lib/postgresql" in str(v) for v in s.get("volumes") or []):
                    add("high", "database-volume", "the database has no persistent volume; its data is lost with the container", name)
            if s.get("privileged"):
                add("high", "privileged", "privileged container", name)
            limits = ((s.get("deploy") or {}).get("resources") or {}).get("limits") or s.get("mem_limit")
            if not limits and (name == "db" or "worker" in name or name == "models"):
                add("info", "resource-limits", "no memory limit; one runaway process can take the host down", name)
        gateways = {n for n, _ in published}
        extra = [(n, p) for n, p in published if n not in ("gateway", "nginx", "proxy", "traefik", "caddy")]
        if extra:
            add("medium", "published-ports", "internal services publish host ports: " + ", ".join(f"{n} {p}" for n, p in extra), None)
        want = {d.name for d in ALL_SERVICES if d.kind == "service"}
        have = {self._service_flag(s) for s in services.values()} - {None}
        missing = sorted(want - have)
        if missing and "all" not in have:
            add("medium", "missing-services", f"this release defines services that no container runs: {', '.join(missing)}", None)
        return self._result(where, findings, {"services": sorted(services), "published_ports": published, "microservices_defined": sorted(want), "microservices_deployed": sorted(have & want), "microservices_missing": missing})

    @staticmethod
    def _service_flag(s: dict | None) -> str | None:
        cmd = (s or {}).get("command")
        if isinstance(cmd, list) and "--service" in cmd:
            i = cmd.index("--service")
            return str(cmd[i + 1]) if i + 1 < len(cmd) else None
        if isinstance(cmd, str) and "--service" in cmd:
            m = re.search(r"--service[ =](\w+)", cmd)
            return m.group(1) if m else None
        return None

    # ------------------------------------------------------------------ environment
    def parse_env(self, text: str) -> dict[str, str]:
        out = {}
        for raw in text.splitlines():
            line = raw.split("#", 1)[0].strip() if "=" in raw.split("#", 1)[0] else ""
            if not line or line.startswith("export "):
                line = line[7:] if line.startswith("export ") else line
            if "=" in line:
                k, v = line.split("=", 1)
                out[k.strip()] = v.strip().strip("'\"")
        return out

    def lint_environment(self, env: dict[str, str] | None = None, *, profile: str = "production") -> dict:
        if profile not in ("production", "development"):
            raise ValidationError("profile must be production or development")
        env = {k: v for k, v in (os.environ if env is None else env).items() if k.startswith("SILAS_") or k in ("HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE", "PORT")}
        fields = Settings.__dataclass_fields__
        known = {"SILAS_" + f.upper(): f for f in fields}
        findings: list[dict] = []

        def add(sev, rule, detail, var=None):
            findings.append({"severity": sev, "rule": rule, "detail": detail, "variable": var})
        for k in env:
            if k.startswith("SILAS_") and k not in known and k not in ("SILAS_UPSTREAMS", "SILAS_LOG_LEVEL", "SILAS_NODE_ID", "SILAS_LOG_FORMAT"):
                close = difflib.get_close_matches(k, list(known), n=1, cutoff=0.7)
                add("medium", "unknown-variable", f"{k} is not a setting SILAS reads" + (f"; did you mean {close[0]}?" if close else ""), k)
        for k, field in known.items():
            if k in env and fields[field].type in (int, "int"):
                try:
                    int(env[k])
                except ValueError:
                    add("high", "wrong-type", f"{k}='{env[k]}' must be a whole number", k)
        for k, v in env.items():
            if known.get(k, "") in SECRET_FIELDS and PLACEHOLDER.search(v or ""):
                add("high", "placeholder-secret", f"{k} still holds a placeholder", k)
        if profile == "production":
            vals = {known[k]: v for k, v in env.items() if k in known}
            try:
                probe = Settings(**{f: (int(v) if fields[f].type in (int, "int") and str(v).isdigit() else v) for f, v in vals.items() if fields[f].type not in (int, "int") or str(v).isdigit()})
                probe.validate()
            except ValidationError as exc:
                for part in str(exc.message).split("; "):
                    add("high", "startup-validation", part)
            if vals.get("environment") != "production":
                add("high", "environment", "SILAS_ENVIRONMENT is not 'production', so start-up validation is off")
            if vals.get("secret_key") and len(set(vals["secret_key"])) < 10:
                add("medium", "weak-secret", "SILAS_SECRET_KEY has very few distinct characters; generate one with `python -m silas.cli genkeys`", "SILAS_SECRET_KEY")
            if not vals.get("redis_url"):
                add("low", "redis", "no SILAS_REDIS_URL: the database job queue is used, which is fine for one node but not for scaling out", "SILAS_REDIS_URL")
            if env.get("HF_HUB_OFFLINE") != "1" and not vals.get("hf_chat_model") == "":
                add("info", "hf-offline", "HF_HUB_OFFLINE is not 1; the server may try to download models at run time", "HF_HUB_OFFLINE")
            dd, bd = vals.get("document_dir", ""), vals.get("backup_dir", "")
            if dd and bd and (bd == dd or bd.startswith(dd.rstrip("/") + "/")):
                add("medium", "backup-location", "backups are inside the documents directory; a restore of one overwrites the other", "SILAS_BACKUP_DIR")
            if "localhost" in vals.get("database_url", "") or "127.0.0.1" in vals.get("database_url", ""):
                add("low", "database-host", "the database is on localhost; in containers use the service name", "SILAS_DATABASE_URL")
            if not vals.get("portal_sso_secret") and not vals.get("portal_sso_public_key_pem") and vals.get("portal_base_url"):
                add("medium", "sso", "a portal URL is set but no SSO secret or public key, so portal sign-in will fail", "SILAS_PORTAL_SSO_SECRET")
        else:
            if env.get("SILAS_ENVIRONMENT") == "production":
                add("medium", "environment", "a development profile with SILAS_ENVIRONMENT=production will refuse to start without production secrets")
            if env.get("SILAS_DATABASE_URL", "sqlite").startswith("postgresql") and "localhost" not in env.get("SILAS_DATABASE_URL", ""):
                add("low", "dev-database", "a development environment is pointed at a remote PostgreSQL server; check it is not the production database", "SILAS_DATABASE_URL")
        return self._result(f"environment ({profile})", findings, {"variables_checked": len(env), "profile": profile})

    def lint_env_template(self, text: str | None = None, profile: str = "production") -> dict:
        src, where = self._read("env.production.template", text)
        env = self.parse_env(src)
        res = self.lint_environment(env, profile=profile)
        required = ["SILAS_ENVIRONMENT", "SILAS_DATABASE_URL", "SILAS_SECRET_KEY", "SILAS_FERNET_KEY"]
        res["missing_required"] = [k for k in required if k not in env]
        res["source"] = where
        return res

    def live_environment(self) -> dict:
        """The running process's own settings with secrets masked, and what production would require of them."""
        s = self.app.settings
        shown = {}
        for f in Settings.__dataclass_fields__:
            v = getattr(s, f)
            shown[f] = ("(set, %d chars)" % len(v) if v else "(empty)") if f in SECRET_FIELDS else v
        gaps = []
        try:
            probe = Settings(**{**s.__dict__, "environment": "production"})
            probe.validate()
        except ValidationError as exc:
            gaps = str(exc.message).split("; ")
        return {"environment": s.environment, "settings": shown, "ready_for_production": not gaps and s.environment == "production", "would_block_production_start": gaps}

    # ------------------------------------------------------------------ profiles
    def profile_checklist(self) -> dict:
        s = self.app.settings
        dev = [("uses a local SQLite file or a throw-away PostgreSQL", s.database_url.startswith("sqlite") or "localhost" in s.database_url), ("no real student data is loaded", None), ("provider keys are test keys with spending limits", None),
               ("debug logging is allowed", True)]
        prod = [("SILAS_ENVIRONMENT=production", s.environment == "production"), ("PostgreSQL database", not s.database_url.startswith("sqlite")), ("SECRET_KEY of 32+ characters", len(s.secret_key) >= 32), ("FERNET_KEY set", bool(s.fernet_key)),
                ("backups on a different disk from the database", None), ("Redis queue when more than one node runs", bool(s.redis_url) or None), ("document directory on a persistent volume", None), ("TLS terminates in front of the gateway", None)]
        return {"development": [{"expectation": a, "met": b} for a, b in dev], "production": [{"expectation": a, "met": b} for a, b in prod],
                "note": "'met: null' means the application cannot see it from inside; confirm it during deployment review."}

    def compare_env(self, a: dict[str, str], b: dict[str, str]) -> dict:
        keys = sorted(set(a) | set(b))
        rows = []
        for k in keys:
            va, vb = a.get(k), b.get(k)
            if va == vb:
                continue
            f = k.removeprefix("SILAS_").lower()
            sec = f in SECRET_FIELDS
            rows.append({"variable": k, "only_in": "a" if vb is None else "b" if va is None else "both", "a": "(hidden)" if sec and va else va, "b": "(hidden)" if sec and vb else vb})
        return {"differences": rows, "count": len(rows), "same": len(keys) - len(rows)}

    # ------------------------------------------------------------------ documentation
    def guide(self) -> str:
        s = self.app.settings
        services = [d for d in ALL_SERVICES if d.kind == "service"]
        ports = {"platform": 8810, "models": 8811, "chat": 8812, "knowledge": 8813, "edu": 8814, "doc": 8815, "res": 8816, "ana": 8817}
        n_mig = self.app.db.scalar("SELECT COUNT(*) FROM schema_migrations", default=0)
        out = [f"# Spandrel deployment guide", "", f"Generated {time.strftime('%d %B %Y %H:%M', time.gmtime())} UTC from the running installation ({s.default_tenant_name}). Database schema version: {n_mig} migrations applied.", "",
               "## 1. What you are deploying", "", f"One image runs every role. This release defines {len(services)} services: " + ", ".join(d.name for d in services) + ". In the supplied compose file they are fronted by one gateway on port 8800.", "",
               "## 2. Requirements", "", "- Docker with Compose v2, or Python 3.12 for a direct install", "- PostgreSQL 16 with pgvector (production), Redis 7 (recommended)", "- 4 GB RAM per node without local models; 16 GB or a GPU with a local chat model",
               "- Persistent storage for documents, backups and (optionally) the model cache; backups on a different disk from the database", "", "## 3. Settings", "", "| Variable | Meaning | Need | Default |", "|---|---|---|---|"]
        for f in Settings.__dataclass_fields__:
            desc, need = DESCRIPTIONS.get(f, ("", "optional"))
            default = getattr(Settings(), f)
            out.append(f"| SILAS_{f.upper()} | {desc} | {need} | {'' if f in SECRET_FIELDS else repr(default)} |")
        out += ["", "Generate the two keys with `python -m silas.cli genkeys`. Keep copies of both in your secret store: without the Fernet key, stored provider keys and encrypted backups cannot be read.", "",
                "## 4. First installation", "", "1. Copy `deploy/env.production.template` to `deploy/env.production` and fill in every value.", "2. Check it: `POST /api/v1/ops/deployment/environment` (or `python -m silas.cli doctor`).",
                "3. `docker compose -f deploy/docker-compose.yml up -d db redis`", "4. `docker compose run --rm platform migrate` applies the database schema.", "5. Create the first administrator: `docker compose run --rm platform createadmin`.",
                "6. Download models if you run them locally: `python scripts/download_models.py`, then keep `HF_HUB_OFFLINE=1`.", "7. `docker compose up -d`, then open `/api/v1/health/ready`.", "", "## 4a. Services and ports", "", "| Service | Port | Container command |", "|---|---|---|"]
        for d in services:
            out.append(f"| {d.name} | {ports.get(d.name, 'in the gateway process')} | `serve --service {d.name}` |")
        out += ["", "## 5. Health checks", "", "- `/api/v1/health/live`: the process is up (use for restarts).", "- `/api/v1/health/ready`: the process can serve (use for load balancers; fails while draining or in maintenance).",
                "- `/api/v1/ops/metrics`: Prometheus metrics (requires an operations token).", "", "## 6. Upgrading", "", "1. Read the release notes and `GET /api/v1/ops/migrations/plan`.", "2. Rehearse: `POST /api/v1/ops/migrations/rehearse` runs the migrations on a copy of the live database.",
                "3. Schedule a maintenance window (`POST /api/v1/adm/maintenance`) and take a verified backup (`POST /api/v1/adm/backups/run`).", "4. Deploy the new image; the first start applies migrations under a lock, so only one node migrates.",
                "5. Check `GET /api/v1/ops/readiness`. If it fails, follow the bad-release procedure in the disaster recovery plan.", "", "## 7. Scaling out", "",
                "Run `GET /api/v1/ops/scaling/state` first. PostgreSQL and shared storage are required. Set `ops.leader_only_scheduler` to true so only one node fires scheduled tasks. Rate limits are per node.", "",
                "## 8. Backups and recovery", "", "Backups are taken and verified by the administration module; see the disaster recovery plan at `GET /api/v1/ops/dr/plan` for each failure scenario, its steps and targets.", "",
                "## 9. Troubleshooting", "", "| Symptom | Likely cause | First check |", "|---|---|---|", "| Refuses to start in production | missing or weak secret, SQLite database | `POST /ops/deployment/environment` |",
                "| 503 on every page | maintenance mode on | `GET /adm/maintenance/notice` |", "| 'database is locked' | SQLite with more than one process | move to PostgreSQL |", "| Models time out | provider outage or cold local model | provider overview, circuit state |",
                "| Tokens rejected after restart | SECRET_KEY changed | restore the previous key |", "| Backups cannot be opened | FERNET_KEY changed | restore the previous key |", ""]
        return "\n".join(out)

    # ------------------------------------------------------------------ common
    @staticmethod
    def _result(where: str, findings: list[dict], extra: dict) -> dict:
        rank = {"high": 0, "medium": 1, "low": 2, "info": 3}
        findings.sort(key=lambda f: rank[f["severity"]])
        counts = {k: sum(1 for f in findings if f["severity"] == k) for k in rank}
        return {"source": where, "verdict": "fail" if counts["high"] else "warn" if counts["medium"] else "pass", "counts": counts, "findings": findings, **extra}
