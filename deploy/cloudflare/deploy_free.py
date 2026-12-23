"""Free plan: the websites run on Cloudflare, the servers stay on Render. Runs in Workers Builds."""
import json, os, pathlib, shutil, ssl, subprocess, sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / ".cf"
OUT.mkdir(exist_ok=True)
# Workers Builds would otherwise force every Worker to the connected Worker's name.
ENV = {k: v for k, v in os.environ.items() if k not in ("WRANGLER_CI_OVERRIDE_NAME", "WRANGLER_CI_MATCH_TAG")}


def run(cmd, cwd=ROOT, env=None):
    subprocess.run(cmd, cwd=cwd, shell=True, check=True, env={**ENV, **(env or {})})


API = "https://mau-business-college-api.onrender.com"
LABS = "https://mau-virtual-labs-api.onrender.com"
POE = "https://mau-poe-api.onrender.com"

PROXY = """const proxy = (request, env) => {
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  const ip = request.headers.get("cf-connecting-ip");
  if (ip) headers.set("x-forwarded-for", ip);
  headers.set("x-forwarded-proto", "https");
  return fetch(new Request(env.UPSTREAM + url.pathname + url.search, new Request(request, { headers, redirect: "manual" })));
};
"""

PORTAL = PROXY + """export default {
  fetch(request, env) {
    return new URL(request.url).pathname.startsWith("/api/") ? proxy(request, env) : env.ASSETS.fetch(request);
  },
};
"""

LABS_WORKER = PROXY + """export default {
  fetch(request, env) {
    const url = new URL(request.url);
    const p = url.pathname;
    if (p === "/platform") return Response.redirect(url.origin + "/platform/", 301);
    if (p === "/") return env.ASSETS.fetch(new Request(url.origin + "/platform/", request));
    if (p === "/platform/go" || !p.startsWith("/platform/")) return proxy(request, env);
    return env.ASSETS.fetch(request);
  },
};
"""


def deploy(name, directory, code=None, upstream=None, spa=True):
    cfg = {"name": name, "compatibility_date": "2026-12-01", "workers_dev": True,
           "observability": {"enabled": True}, "assets": {"directory": str(directory)}}
    if spa:
        cfg["assets"]["not_found_handling"] = "single-page-application"
    if code:
        (OUT / f"{name}.js").write_text(code)
        cfg["main"] = f"{name}.js"
        cfg["assets"].update(binding="ASSETS", run_worker_first=True)
        cfg["vars"] = {"UPSTREAM": upstream}
    (OUT / f"{name}.json").write_text(json.dumps(cfg))
    run(f"npx --yes wrangler@4 deploy -c {name}.json", OUT)


def headers(directory, csp, path="/*", frame="SAMEORIGIN"):
    (directory / "_headers").write_text(
        f"{path}\n  Content-Security-Policy: {csp}\n  X-Content-Type-Options: nosniff\n"
        f"  X-Frame-Options: {frame}\n  Referrer-Policy: strict-origin-when-cross-origin\n")


def find_pooler():
    """Tells which Supabase pooler host serves the new project (no password needed)."""
    try:
        run("pip install -q pg8000")
        import site, importlib
        importlib.reload(site)
        import pg8000.native
        ctx = ssl.create_default_context()
        ctx.check_hostname, ctx.verify_mode = False, ssl.CERT_NONE
        for n in (0, 1):
            host = f"aws-{n}-eu-central-1.pooler.supabase.com"
            try:
                pg8000.native.Connection("mau_app.fobsxuyptlvlblmsxrye", host=host, database="postgres",
                                         password="probe", ssl_context=ctx, timeout=15)
            except Exception as e:
                print(f"POOLER {host}: {e}")
    except Exception as e:
        print(f"POOLER probe skipped: {e}")


def portal():
    run("npm ci --no-audit --no-fund && npm run build", ROOT / "frontend")
    dist = ROOT / "frontend/dist"
    headers(dist, "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
                  "font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; media-src 'self' blob: https:; "
                  "frame-src https:; connect-src 'self' https:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'")
    deploy("mau-business-college-web", dist, PORTAL, API)


def labs():
    labs_root = ROOT / "virtual labs"
    work = OUT / "labs-work"
    shutil.rmtree(work, ignore_errors=True)
    shutil.copytree(labs_root / "integration/gateway/public", work / "gateway/public")
    run(f'node "{labs_root}/deployment/render/patches/workbench.mjs" "{work}" shell')
    dist = OUT / "labs-dist"
    shutil.rmtree(dist, ignore_errors=True)
    shutil.copytree(work / "gateway/public", dist / "platform")
    (dist / "platform/healthz.txt").write_text("ok\n")
    (dist / "platform/mau-config.js").write_text('window.MAU_PORTAL_URL="https://mau-business-college-web.eneur.workers.dev";\n')
    headers(dist, "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; "
                  "connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'", "/platform/*", "DENY")
    deploy("mau-virtual-labs-web", dist, LABS_WORKER, LABS, spa=False)


def poe():
    d = ROOT / "mau poe"
    run("npm ci --no-audit --no-fund && node tools/build-app.mjs", d, {"POE_API_ORIGIN": POE})
    deploy("mau-poe-app", d / "dist-app")
    run("node tools/build-console.mjs", d, {"POE_API_BASE": f"{POE}/api/poe"})
    deploy("mau-poe-web", d / "dist")


find_pooler()
failed = []
for step in (portal, labs, poe):
    print(f"===== {step.__name__} =====", flush=True)
    try:
        step()
    except (subprocess.CalledProcessError, OSError) as e:
        print(f"FAILED {step.__name__}: {e}")
        failed.append(step.__name__)
sys.exit(f"Failed: {failed}" if failed else 0)
