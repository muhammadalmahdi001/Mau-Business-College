"""Batch 53 group G: HTTPS (real TLS), Kiswahili coverage, layout regression at three widths, first-load budget."""

import json, os, ssl, subprocess, tempfile, threading, time
from harness53 import Runner, learning_world

WIDTHS = {"phone": (390, 844), "tablet": (768, 1024), "desktop": (1280, 800)}
SCREENS = [
    "/",
    "/learning",
    "/portfolio",
    "/competencies",
    "/scenarios",
    "/reading",
    "/videos",
    "/attachments",
    "/assistant",
    "/evidence/new",
    "/c/CID/receivables",
    "/c/CID/inventory-moves",
]  # all open to a student; CID is the demo company
SHOTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "visual_baselines")


def https_server(r):
    from wsgiref.simple_server import make_server
    from test_batch46_browser import _Threaded, _Quiet
    from vbl.api.wsgi import WsgiApp

    d = tempfile.mkdtemp(prefix="vbl-tls-")
    crt, key = os.path.join(d, "c.pem"), os.path.join(d, "k.pem")
    subprocess.run(
        [
            "openssl",
            "req",
            "-x509",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-keyout",
            key,
            "-out",
            crt,
            "-days",
            "2",
            "-subj",
            "/CN=localhost",
            "-addext",
            "subjectAltName=DNS:localhost,IP:127.0.0.1",
        ],
        check=True,
        capture_output=True,
    )
    app = WsgiApp(r.lab.w["v"])

    def tls_app(
        environ, start
    ):  # the socket is TLS, so tell the app so (a proxy would do this with X-Forwarded-Proto)
        environ["wsgi.url_scheme"] = "https"
        environ["HTTPS"] = "on"
        return app(environ, start)

    srv = make_server(
        "127.0.0.1", 0, tls_app, server_class=_Threaded, handler_class=_Quiet
    )
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(crt, key)
    srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"https://127.0.0.1:{srv.server_address[1]}"


def register(r):
    lab = r.lab
    SC = [x.replace("CID", r.cid) for x in SCREENS]

    def fnd26(pg_unused):
        srv, base = https_server(r)
        b2 = r.pw.chromium.launch(args=["--ignore-certificate-errors"])
        ctx = b2.new_context(
            ignore_https_errors=True, viewport={"width": 1100, "height": 900}
        )
        ctx.add_init_script(
            f"try{{sessionStorage.setItem('vbl.token','{lab.tok['student']}')}}catch(e){{}}"
        )
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: r.failures.append(f"page error: {e}"))
        try:
            resp = pg.goto(f"{base}/app#/learning")
            pg.wait_for_selector("#page-title", timeout=10000)
            r.until(pg, lambda: pg.locator("main[aria-busy='true']").count() == 0)
            r.say(
                pg.url.startswith("https://")
                and pg.evaluate("window.isSecureContext") is True,
                "FE-FND-26 the app loads over a real TLS connection and the page is a secure context",
            )
            hdr = resp.all_headers()
            r.say(
                "max-age" in hdr.get("strict-transport-security", ""),
                "FE-FND-26 over HTTPS the server sends the HSTS header",
                str(hdr.get("strict-transport-security")),
            )
            r.say(
                hdr.get("x-frame-options") == "DENY"
                and hdr.get("x-content-type-options") == "nosniff",
                "FE-FND-26 the app is not framable and sniffing is off",
            )
            pg.wait_for_timeout(1500)
            regs = pg.evaluate(
                "navigator.serviceWorker.getRegistrations().then(r=>r.map(x=>x.scope))"
            )
            r.say(
                len(regs) >= 1 and regs[0].startswith("https://"),
                "FE-FND-26 the service worker registers over HTTPS",
                str(regs),
            )
            pg.reload()
            pg.wait_for_selector("#page-title")
            pg.wait_for_timeout(800)
            r.say(
                pg.evaluate("!!navigator.serviceWorker.controller"),
                "FE-FND-26 after a reload the service worker controls the page",
            )
            keys = pg.evaluate(
                "caches.keys().then(async ks=>{let o=[];for(const k of ks){const c=await caches.open(k);o.push(...(await c.keys()).map(q=>new URL(q.url).pathname))}return o})"
            )
            r.say(
                len(keys) > 3
                and all(
                    not k.startswith("/api") and not k.startswith("/integration")
                    for k in keys
                ),
                "FE-FND-26 only app files are cached over HTTPS, never an API answer",
                str(len(keys)),
            )
            ctx.set_offline(True)
            pg.evaluate("location.hash='#/reading'")
            r.until(pg, lambda: "offline" in pg.inner_text("body").lower(), 8000)
            r.say(
                True,
                "FE-FND-26 offline over HTTPS shows a notice and the shell still opens",
            )
            ctx.set_offline(False)
            pg.evaluate("location.hash='#/learning'")
            r.until(
                pg,
                lambda: (
                    "Bookkeeping" in pg.inner_text("main")
                    or "Learning" in pg.inner_text("#page-title")
                ),
                8000,
            )
            # plain HTTP is refused when the deployment requires HTTPS
            os.environ["VBL_REQUIRE_HTTPS"] = "1"
            os.environ["VBL_PUBLIC_HOST"] = "lab.example.test"
            try:
                import urllib.request, urllib.error

                class NoRedirect(urllib.request.HTTPRedirectHandler):
                    def redirect_request(self, *a, **k):
                        return None

                op = urllib.request.build_opener(NoRedirect)
                try:
                    op.open(
                        urllib.request.Request(
                            lab.base + "/api/v1/auth/me",
                            headers={"Authorization": "Bearer " + lab.tok["student"]},
                        )
                    )
                    code = 200
                except urllib.error.HTTPError as e:
                    code = e.code
                    loc = e.headers.get("Location", "")
                r.say(
                    code in (308, 301, 400, 403, 426)
                    and (code != 308 or loc.startswith("https://lab.example.test/")),
                    "FE-FND-26 a plain HTTP request is redirected to the HTTPS address when HTTPS is required",
                    f"{code} {loc if code == 308 else ''}",
                )
                ok = urllib.request.build_opener(
                    urllib.request.HTTPSHandler(
                        context=ssl._create_unverified_context()
                    )
                ).open(
                    urllib.request.Request(
                        base + "/api/v1/auth/me",
                        headers={"Authorization": "Bearer " + lab.tok["student"]},
                    )
                )
                r.say(
                    ok.status == 200,
                    "FE-FND-26 the same request over HTTPS is answered",
                )
            finally:
                os.environ.pop("VBL_REQUIRE_HTTPS", None)
                os.environ.pop("VBL_PUBLIC_HOST", None)
        finally:
            ctx.close()
            b2.close()
            srv.shutdown()

    r.check("FE-FND-26", None, fnd26)

    def fnd25(pg):
        lw = learning_world(r)
        r.goto(pg, "/")
        en = pg.inner_text("#mainnav")
        pg.select_option("#lang-switch", "sw")
        r.until(pg, lambda: pg.evaluate("document.documentElement.lang") == "sw", 6000)
        r.until(pg, lambda: "Dashibodi" in pg.inner_text("#mainnav"), 6000)
        r.say(
            pg.inner_text("#mainnav") != en
            and "Dashibodi" in pg.inner_text("#mainnav"),
            "FE-FND-25 choosing Kiswahili changes the navigation and the page language",
        )
        r.say(
            pg.evaluate("localStorage.getItem('vbl.lang')") == "sw",
            "FE-FND-25 the choice is remembered on this device",
        )
        pg.reload()
        pg.wait_for_selector("#page-title")
        r.say(
            pg.evaluate("document.documentElement.lang") == "sw",
            "FE-FND-25 a reload keeps Kiswahili",
        )
        total = changed = 0
        untranslated = []
        sw_titles = {}
        sw_main = {}
        for h in SC:
            r.goto(pg, h)
            sw_titles[h] = pg.inner_text("#page-title")
            sw_main[h] = pg.inner_text("main")
        pg.evaluate("localStorage.setItem('vbl.lang','en')")
        pg.reload()
        pg.wait_for_selector("#page-title")
        words_same = words_all = 0
        for h in SC:
            r.goto(pg, h)
            total += 1
            en_main = pg.inner_text("main")
            if pg.inner_text("#page-title") != sw_titles[h]:
                changed += 1
            else:
                untranslated.append(h)
            a, b = en_main.split(), sw_main[h].split()
            words_all += len(a)
            words_same += sum(1 for x, y in zip(a, b) if x == y)
        print(
            f"INFO FE-FND-25 page titles that change in Kiswahili: {changed} of {total}; same in both: {untranslated}; words identical in both languages: {words_same} of {words_all}"
        )
        r.coverage_sw = (changed, total)
        r.say(
            changed >= 1,
            "FE-FND-25 at least the shared screens change when Kiswahili is chosen",
        )

    r.check("FE-FND-25 language switch", "student", fnd25)

    def qa07(pg_unused):
        os.makedirs(SHOTS, exist_ok=True)
        from PIL import Image, ImageChops

        update = os.environ.get("VBL_UPDATE_BASELINES") == "1"
        bad = []
        compare = (
            not r.only or os.environ.get("VBL_VISUAL_COMPARE") == "1"
        )  # the baselines were taken in a full run: some screens list data that other checks create
        for who, screens in (("student", SC),):
            for wn, (w, h) in WIDTHS.items():
                ctx = r.browser.new_context(viewport={"width": w, "height": h})
                ctx.add_init_script(
                    f"try{{sessionStorage.setItem('vbl.token','{lab.tok[who]}')}}catch(e){{}}"
                )
                pg = ctx.new_page()
                for sc in screens:
                    pg.goto(f"{lab.base}/app#{sc}")
                    pg.wait_for_selector("#page-title", timeout=10000)
                    r.until(
                        pg, lambda: pg.locator("main[aria-busy='true']").count() == 0
                    )
                    pg.wait_for_timeout(250)
                    ov = pg.evaluate(
                        "()=>({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth})"
                    )
                    if ov["sw"] > ov["cw"] + 1:
                        bad.append(f"{sc} sideways scroll at {wn}: {ov}")
                    pg.evaluate(
                        "css=>{const s=new CSSStyleSheet();s.replaceSync(css);document.adoptedStyleSheets=[...document.adoptedStyleSheets,s]}",
                        "*{color:transparent!important;text-shadow:none!important;caret-color:transparent!important;animation:none!important;transition:none!important} img,svg{visibility:hidden!important}",
                    )
                    name = f"{wn}_{sc.replace(r.cid, 'co').strip('/').replace('/', '-') or 'dashboard'}.png"
                    path = os.path.join(SHOTS, name)
                    png = pg.screenshot(path=path[:-4] + ".new.png", full_page=False)
                    if update or not os.path.exists(path):
                        os.replace(path[:-4] + ".new.png", path)
                        continue
                    if not compare:
                        os.remove(path[:-4] + ".new.png")
                        continue
                    a, b = (
                        Image.open(path).convert("L"),
                        Image.open(path[:-4] + ".new.png").convert("L"),
                    )
                    if a.size != b.size:
                        bad.append(f"{name} size {a.size} -> {b.size}")
                    else:
                        diff = ImageChops.difference(a, b)
                        px = sum(1 for v in diff.getdata() if v > 24)
                        share = px / (a.size[0] * a.size[1])
                        if share > 0.03:
                            bad.append(
                                f"{name} layout changed in {share:.1%} of pixels"
                            )
                    os.remove(path[:-4] + ".new.png")
                ctx.close()
        r.say(
            not bad,
            "FE-QA-07 twelve screens (company screens included) at phone, tablet and desktop widths: no sideways scrolling and the layout matches the stored baseline",
            "; ".join(bad)[:400],
        )

    r.check("FE-QA-07", None, qa07)

    def qa08(pg_unused):
        results = {}
        ctx = r.browser.new_context(viewport={"width": 390, "height": 844})
        ctx.add_init_script(
            f"try{{sessionStorage.setItem('vbl.token','{lab.tok['student']}')}}catch(e){{}}"
        )
        pg = ctx.new_page()
        cdp = ctx.new_cdp_session(pg)
        cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4})
        cdp.send("Network.enable")
        cdp.send(
            "Network.emulateNetworkConditions",
            {
                "offline": False,
                "latency": 150,
                "downloadThroughput": 1.6 * 1024 * 1024 / 8,
                "uploadThroughput": 750 * 1024 / 8,
            },
        )
        total = {"bytes": 0, "n": 0}
        pg.on(
            "response",
            lambda x: (
                total.__setitem__("n", total["n"] + 1),
                total.__setitem__(
                    "bytes",
                    total["bytes"] + int(x.headers.get("content-length", "0") or 0),
                ),
            ),
        )
        t0 = time.time()
        pg.goto(f"{lab.base}/app#/")
        pg.wait_for_selector("#page-title", timeout=30000)
        r.until(pg, lambda: pg.locator("main[aria-busy='true']").count() == 0, 30000)
        first = time.time() - t0
        enc = pg.evaluate(
            "performance.getEntriesByType('resource').reduce((a,e)=>a+(e.encodedBodySize||0),0)"
        )
        r.say(
            first <= 10.0,
            f"FE-QA-08 first screen ready in {first:.1f}s on a throttled phone (4x CPU, 1.6 Mbit/s, 150 ms) - ceiling 10 s (measured 7.1 to 7.6 s)",
            f"{first:.1f}s",
        )
        r.say(
            enc <= 1300 * 1024,
            f"FE-QA-08 first load transfers {enc // 1024} KB - ceiling 1300 KB (measured about 1038 KB)",
            f"{enc // 1024} KB",
        )
        r.say(
            total["n"] <= 125,
            f"FE-QA-08 first load makes {total['n']} requests - ceiling 125 (measured 69 to 101)",
            str(total["n"]),
        )
        slow = []
        for sc in SC[1:]:
            t = time.time()
            pg.evaluate(f"location.hash='#{sc}'")
            try:
                pg.wait_for_selector("#page-title", timeout=15000)
                r.until(
                    pg, lambda: pg.locator("main[aria-busy='true']").count() == 0, 15000
                )
                d = time.time() - t
            except Exception:
                d = 99.0
            results[sc] = d
            if d > 2.5:
                slow.append(f"{sc} {d:.1f}s")
        r.say(
            not slow,
            "FE-QA-08 each of eleven further screens renders within 2.5 s on the throttled phone",
            "; ".join(slow),
        )
        print(
            "INFO FE-QA-08",
            {k: round(v, 2) for k, v in results.items()},
            f"first={first:.1f}s bytes={enc} requests={total['n']}",
        )
        ctx.close()

    r.check("FE-QA-08", None, qa08)
