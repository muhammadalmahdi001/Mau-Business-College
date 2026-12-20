import os, sys, threading, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
"""Batch 12 workflow click-through. Usage: python scripts/browser_smoke12h.py spandrel.token"""
from wsgiref.simple_server import make_server, WSGIRequestHandler
from explore_lib import *
from playwright.sync_api import sync_playwright
from silas.web.static import StaticFront
class Q(WSGIRequestHandler):
    def log_message(self,*a): pass
x=boot(); S="student"; A="admin"; R="registrar"; T="staff"
srv=make_server("127.0.0.1",8898,StaticFront(x.wsgi),handler_class=Q); threading.Thread(target=srv.serve_forever,daemon=True).start()
tok={r:x.c[r].token for r in x.c}; TK=sys.argv[1]; U="http://127.0.0.1:8898"
def fill(pg,label,val):
    pg.locator(f"xpath=(//*[normalize-space(text())='{label}' or starts-with(normalize-space(text()),'{label}')])[last()]/following::*[self::input or self::textarea][1]").fill(val)
btn=lambda pg,n,**k: pg.get_by_role("button",name=n,**k)
with sync_playwright() as p:
    b=p.chromium.launch()
    def page(role):
        pg=b.new_context(viewport={"width":1280,"height":900}).new_page(); errs=[]
        pg.on("pageerror",lambda e: errs.append(str(e)[:200]))
        pg.on("response",lambda r: errs.append(f"{r.status} {r.url.split('/api/v1')[-1][:60]}") if "/api/v1" in r.url and r.status>=400 else None)
        pg.add_init_script(f"localStorage.setItem('{TK}','{tok[role]}')"); return pg,errs
    def check(n,c,e): print("PASS" if c and not e else "FAIL",n,e[:3])
    import time
    from tests.mock_portal import MockPortal
    from tests.test_intg_core import USERS
    from silas.intg.common import Clock
    Clock.sleep=staticmethod(lambda s: None)
    mock=MockPortal(); T0=x.app.settings.default_tenant; x.app.config.set("intg.allow_loopback",True,tenant_id=T0)
    cl=x.c; ad=cl["admin"]; J=lambda r: (r["json"].get("data") or r["json"]); hub=x.app.intg
    mock.set("/api/health",{"ok":True}); mock.set("/api/users",[dict(u) for u in USERS])
    def con(role="admin"):
        pg,e=page(role); pg.goto(U+"/connections"); pg.wait_for_timeout(1500); return pg,e
    def tab(pg,n): pg.get_by_role("tab",name=n).click(); pg.wait_for_timeout(900)
    # --- connector save + test through the screen
    pg,e=con(); btn(pg,"Add").click(); pg.wait_for_timeout(500)
    d=pg.get_by_role("dialog"); ins=d.locator("input:not([type=checkbox]):not([type=radio])")
    ins.nth(0).fill("lms"); d.locator("select").first.select_option(label="Lms"); ins.nth(1).fill(mock.url)
    if ins.count()>2: ins.nth(2).fill("secret-lms-123")
    d.get_by_role("button",name="Save").click(); pg.wait_for_timeout(1500)
    cons=lambda: str(J(ad.get("/intg/connectors")))
    check("connector saved","lms" in cons() and "secret-lms-123" not in cons(),e)
    n0=len(mock.calls); pg.locator("tr",has_text="lms").get_by_role("button",name="Test").click(); pg.wait_for_timeout(2000)
    check("connector test reached the portal",any(c["path"]=="/api/ping" for c in mock.calls[n0:]),e)
    # --- data sync: preview changes nothing, apply does
    hub.registry.save(x.users["admin"],"portal","portal",mock.url,auth_type="bearer",secret="secret-portal",options={"retries":1})
    cnt=lambda: x.app.db.one("SELECT COUNT(*) AS n FROM users")["n"]
    pg,e=con("registrar"); tab(pg,"Data syncs"); row=pg.locator("tr",has_text="People and accounts").first
    b0=cnt(); row.get_by_role("button",name="Preview").click(); pg.wait_for_timeout(2500); check("sync preview changed nothing",cnt()==b0,e); pg.keyboard.press("Escape"); pg.wait_for_timeout(500)
    row.get_by_role("button",name="Apply").click(); pg.wait_for_timeout(500)
    if pg.get_by_role("dialog").count(): pg.get_by_role("dialog").get_by_role("button").last.click()
    pg.wait_for_timeout(3000); check("sync apply created users",cnt()>b0,e)
    # --- outbox: one retried, one discarded
    mock.fail["/api/things"]=[422,422]
    a=hub.outbox.enqueue(T0,"portal","test","/api/things",{"a":1}); c2=hub.outbox.enqueue(T0,"portal","test","/api/things",{"b":2}); hub.outbox.process()
    ob=lambda i: hub.outbox.get(T0,i)["status"]
    pg,e=con(); tab(pg,"Sending and receiving")
    btn(pg,"Retry",exact=True).first.click(); pg.wait_for_timeout(500)
    if pg.get_by_role("dialog").count(): pg.get_by_role("dialog").get_by_role("button").last.click()
    pg.wait_for_timeout(1500); sts=sorted([ob(a["id"]),ob(c2["id"])]); check("outbox retry requeued one",set(sts)=={"dead","pending"},e)
    btn(pg,"Discard",exact=True).first.click(); pg.wait_for_timeout(500)
    pg.get_by_role("dialog").locator("input:not([type=checkbox]), textarea").first.fill("bad payload, not needed"); pg.get_by_role("dialog").get_by_role("button",name="Discard").click(); pg.wait_for_timeout(1500)
    sts=sorted([ob(a["id"]),ob(c2["id"])]); check("outbox discard kept the reason",sts.count("discarded")==1 and "bad payload" in str(x.app.db.query("SELECT * FROM intg_outbox")),e)
    b.close()
srv.shutdown()
