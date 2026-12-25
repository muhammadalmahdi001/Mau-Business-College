"""Deploys every MAU service to Cloudflare (same service split as Render).
Needs env: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, DEPLOY_SECRETS (JSON)."""
import json, os, pathlib, subprocess, sys, urllib.parse

ROOT = pathlib.Path(__file__).resolve().parents[2]
HERE = ROOT / "deploy/cloudflare"
S = json.loads(os.environ["DEPLOY_SECRETS"])
REF = "fobsxuyptlvlblmsxrye"
for v in S.values():
    if v:
        for line in str(v).splitlines():
            print(f"::add-mask::{line}")

def url(name):
    return f"https://{name}.eneur.workers.dev"

API, WEB = url("mau-business-college-api"), url("mau-business-college-web")
LIVE, SPANDREL = url("mau-live-class"), url("spandrel")
LABS_API, LABS_WEB = url("mau-virtual-labs-api"), url("mau-virtual-labs-web")
POE_API, POE_WEB, POE_APP = url("mau-poe-api"), url("mau-poe-web"), url("mau-poe-app")

def run(cmd, cwd=ROOT, env=None):
    subprocess.run(cmd, cwd=cwd, shell=True, check=True, env={**os.environ, **(env or {})})

def pooler_host():
    for n in (0, 1):
        host = f"aws-{n}-eu-central-1.pooler.supabase.com"
        r = subprocess.run(["psql", f"postgresql://mau_app.{REF}:{S['DB_APP']}@{host}:5432/postgres", "-tAc", "select 1"], capture_output=True)
        if r.returncode == 0:
            return host
    sys.exit("Cannot log in to the Supabase pooler")

HOST = pooler_host()

def db(role, key, query=""):
    pwd = urllib.parse.quote_plus(S[key])
    return f"postgresql://{role}.{REF}:{pwd}@{HOST}:5432/postgres{query}"

def pick(*keys):
    return {k: S[k] for k in keys if S.get(k)}

def put_secrets(cfg, secrets):
    f = HERE / ".secrets.json"
    f.write_text(json.dumps(secrets))
    try:
        run(f"npx wrangler secret bulk .secrets.json -c {cfg}", HERE)
    finally:
        f.unlink()

def deploy(name, extra, secrets=None):
    cfg = HERE / f".{name}.json"
    cfg.write_text(json.dumps({"name": name, "compatibility_date": "2026-12-01", "compatibility_flags": ["nodejs_compat"],
                               "workers_dev": True, "observability": {"enabled": True}, **extra}))
    run(f"npx wrangler deploy -c {cfg.name}", HERE)
    if secrets:
        put_secrets(cfg.name, secrets)

def container(name, directory, dockerfile, port, env, sleep="30m"):
    ctx = ROOT / directory
    deploy(name, {
        "main": "src/container.js",
        "containers": [{"class_name": "AppContainer", "image": str(ctx / dockerfile), "image_build_context": str(ctx),
                        "max_instances": 1, "instance_type": "basic"}],
        "durable_objects": {"bindings": [{"name": "APP", "class_name": "AppContainer"}]},
        "migrations": [{"tag": "v1", "new_sqlite_classes": ["AppContainer"]}],
    }, {"CONTAINER_PORT": str(port), "SLEEP_AFTER": sleep, **env})

def static(name, directory, build, output, env=None):
    run(build, ROOT / directory, env)
    deploy(name, {"assets": {"directory": str(ROOT / directory / output), "not_found_handling": "single-page-application"}})

def backend():
    container("mau-business-college-api", "backend", "Dockerfile", 4000, {
        "NODE_ENV": "production", "PORT": "4000", "TRUST_PROXY": "1", "DB_POOL_SIZE": "5", "UPLOAD_DIR": "/app/uploads",
        "INSTITUTION_TZ": "Africa/Nairobi", "REMINDER_SCHEDULER_ENABLED": "true",
        "DATABASE_URL": db("mau_app", "DB_APP", "?schema=public&connection_limit=5"),
        "FRONTEND_ORIGIN": WEB, "PORTAL_API_PUBLIC_URL": API,
        "LIVE_CLASS_URL": LIVE, "POE_URL": POE_API, "POE_FRONTEND_URL": POE_APP,
        "VBL_INTEGRATION_URL": LABS_WEB, "VBL_PUBLIC_URL": LABS_WEB,
        "SUPABASE_URL": f"https://{REF}.supabase.co", "SUPABASE_STORAGE_BUCKET": "admission-documents",
        **pick("JWT_SECRET", "INTEGRATION_SECRET_ENCRYPTION_KEY", "METRICS_TOKEN", "OIDC_SIGNING_KEY_B64",
               "SEED_ADMIN_EMAIL", "SEED_ADMIN_PASSWORD", "LIVE_CLASS_PORTAL_KEY", "LIVE_CLASS_OIDC_CLIENT_SECRET",
               "POE_PORTAL_KEY", "POE_OIDC_CLIENT_SECRET", "PORTAL_SSO_SECRET", "PORTAL_WEBHOOK_SECRET",
               "VBL_WEBHOOK_SECRET", "SUPABASE_SERVICE_ROLE_KEY"),
    }, sleep="2h")

def web():
    run("npm ci --no-audit --no-fund && npm run build", ROOT / "frontend")
    csp = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
           "font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; media-src 'self' blob: https:; "
           "frame-src https:; connect-src 'self' https:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'")
    (ROOT / "frontend/dist/_headers").write_text(
        f"/*\n  Content-Security-Policy: {csp}\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: SAMEORIGIN\n"
        "  Referrer-Policy: strict-origin-when-cross-origin\n  Permissions-Policy: camera=(self), microphone=(self), geolocation=()\n")
    deploy("mau-business-college-web", {
        "main": "src/web.js",
        "assets": {"directory": str(ROOT / "frontend/dist"), "binding": "ASSETS",
                   "not_found_handling": "single-page-application", "run_worker_first": ["/api/*"]},
        "services": [{"binding": "API", "service": "mau-business-college-api"}],
    })

def live():
    oidc = f"{API}/api/sync/live/oidc"
    secret = S["LIVE_CLASS_OIDC_CLIENT_SECRET"]
    container("mau-live-class", "live class", "Dockerfile", 4300, {
        "PORT": "4300", "LC_ENV": "production", "LC_TRUST_PROXY": "1",
        "LC_PG_URL": db("mau_live", "DB_LIVE", "?sslmode=require"), "LC_PG_PRIMARY": "1",
        "LC_PORTAL_URL": f"{API}/api/sync/live", "LC_PORTAL_KEY": S["LIVE_CLASS_PORTAL_KEY"],
        "LC_PUBLIC_URL": LIVE, "LC_ORIGINS": WEB, "LC_LAB_ORIGINS": LABS_WEB,
        "LC_OIDC_ISSUER": oidc, "LC_OIDC_CLIENT_ID": "mau-live-class", "LC_OIDC_CLIENT_SECRET": secret,
        "LC_OIDC_REDIRECT_URI": f"{LIVE}/api/v1/auth/oidc/callback", "LC_OIDC_ID_CLAIM": "sub",
        "LC_SSO_AUTH_URL": f"{WEB}/oidc/authorize.html", "LC_SSO_TOKEN_URL": f"{oidc}/token",
        "LC_SSO_USERINFO_URL": f"{oidc}/userinfo", "LC_SSO_CLIENT_ID": "mau-live-class", "LC_SSO_CLIENT_SECRET": secret,
        "LC_SSO_REDIRECT_URI": f"{LIVE}/api/v1/auth/sso/callback", "LC_SSO_ID_FIELD": "sub",
        **pick("LC_TOKEN_SECRET", "LC_BACKUP_KEY"),
    }, sleep="2h")

def spandrel():
    container("spandrel", "spandrel", "deploy/Dockerfile", 8800, {
        "PORT": "8800", "SILAS_BIND_HOST": "0.0.0.0", "SILAS_BIND_PORT": "8800", "SILAS_ENVIRONMENT": "production",
        "SILAS_DATABASE_URL": db("mau_spandrel", "DB_SPANDREL", "?sslmode=require"),
        "SILAS_DEFAULT_TENANT": "mau-business-college", "SILAS_DEFAULT_TENANT_NAME": "MAU BUSINESS COLLEGE",
        "SILAS_BACKUP_DIR": "/data/backups", "SILAS_DOCUMENT_DIR": "/data/documents",
        "SPANDREL_ADMIN_EMAIL": S["SEED_ADMIN_EMAIL"], "SPANDREL_ADMIN_NAME": "MAU Administrator",
        **pick("SILAS_SECRET_KEY", "SILAS_FERNET_KEY", "SPANDREL_ADMIN_PASSWORD_HASH", "SPANDREL_GEMINI_API_KEY"),
    })

def labs_api():
    container("mau-virtual-labs-api", "virtual labs", "deployment/render/backend/Dockerfile", 10000, {
        "PORT": "10000", "MAU_LOGIN_MODE": "both", "MAU_PUBLIC_URL": LABS_WEB, "MAU_PORTAL_URL": WEB,
        "MAU_PORTAL_SSO_SECRET": S["PORTAL_SSO_SECRET"], "PORTAL_WEBHOOK_URL": f"{API}/api/integration/v1/webhooks/vbl",
        "MAU_VBL_WORKERS": "webhooks,sync", "VBL_DEFAULT_INSTITUTION_CODE": "MAU",
        "MAU_BOOTSTRAP_EMAIL": S["SEED_ADMIN_EMAIL"], "MAU_BOOTSTRAP_NAME": "MAU Administrator",
        **pick("MAU_BOOTSTRAP_PASSWORD", "MAU_EVENT_SECRET_PORTAL", "MAU_EVENT_SECRET_VBL", "MAU_EVENT_SECRET_VTL",
               "MAU_SECRETS_KEY", "MAU_VBL_SECRET", "MAU_VBL_WEBHOOK_SECRET", "MAU_VTL_PORTAL_JWT_SECRET",
               "MAU_VTL_PORTAL_SECRET", "MAU_VTL_SECRET", "PORTAL_WEBHOOK_SECRET", "VBL_WEBHOOK_SECRET", "VBL_DATA_KEY"),
    }, sleep="6h")

def labs_web():
    container("mau-virtual-labs-web", "virtual labs", "deployment/render/frontend/Dockerfile", 10000, {
        "LABS_API_UPSTREAM": LABS_API.removeprefix("https://"), "LABS_API_SCHEME": "https", "MAU_PORTAL_URL": WEB,
    })

def poe():
    container("mau-poe-api", "mau poe", "Dockerfile", 8080, {
        "NODE_ENV": "production", "PORT": "8080", "POE_PUBLIC_URL": POE_API, "POE_FRONTEND_URL": POE_APP,
        "POE_CORS_ORIGINS": f"{WEB},{POE_WEB},{POE_APP}", "POE_PORTAL_API_URL": API,
        "POE_TRUSTED_PROXIES": "10.0.0.0/8,172.16.0.0/12", "POE_PG_URL": db("mau_poe", "DB_POE"), "POE_PG_SCHEMA": "poe",
        "POE_PG_TLS_VERIFY": "1",
        **pick("POE_SECRET", "POE_METRICS_TOKEN", "POE_PORTAL_KEY", "POE_OIDC_CLIENT_SECRET"),
    }, sleep="2h")
    static("mau-poe-web", "mau poe", "npm install --no-audit --no-fund && node tools/build-console.mjs", "dist",
           {"POE_API_BASE": f"{POE_API}/api/poe"})
    static("mau-poe-app", "mau poe", "npm ci --no-audit --no-fund && node tools/build-app.mjs", "dist-app",
           {"POE_API_ORIGIN": POE_API})

# api must exist before web (service binding)
STEPS = {"api": backend, "web": web, "live": live, "spandrel": spandrel, "labs-api": labs_api, "labs-web": labs_web, "poe": poe}
failed = []
for step in (sys.argv[1:] or ["all"]):
    for name, fn in STEPS.items():
        if step in ("all", name):
            print(f"===== {name} =====", flush=True)
            try:
                fn()
            except subprocess.CalledProcessError as e:
                print(f"FAILED {name}: exit {e.returncode}")
                failed.append(name)

health = [f"{API}/api/ready", WEB, f"{LIVE}/api/v1/ready", f"{SPANDREL}/api/v1/health/live", f"{LABS_API}/health/live",
          f"{LABS_WEB}/platform/healthz.txt", f"{POE_API}/healthz", POE_WEB, POE_APP]
unhealthy = []
for u in health:
    try:
        run(f"curl -s -o /dev/null -m 280 --retry 8 --retry-delay 20 --retry-all-errors -f -w '%{{http_code}} {u}\\n' {u}")
    except subprocess.CalledProcessError:
        print(f"NOT READY {u}")
        unhealthy.append(u)
if unhealthy:
    failed.extend(unhealthy)
sys.exit(f"Failed steps: {failed}" if failed else 0)
