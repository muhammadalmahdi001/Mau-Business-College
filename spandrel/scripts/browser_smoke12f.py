import os, sys, threading, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
"""Batch 12 workflow click-through. Usage: python scripts/browser_smoke12f.py spandrel.token"""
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
    ad=x.c["admin"]; st=x.c["staff"]; rg=x.c["registrar"]
    # decisions (staff)
    pg,e=page("staff"); pg.goto(U+"/decisions"); pg.wait_for_timeout(1500)
    pg.get_by_label("Short title").fill("Pick lab"); pg.get_by_label("The question").fill("Which lab first?")
    pg.get_by_label("Options, one per line").fill("Alpha\nBeta"); pg.get_by_label("What matters").fill("Cost:2")
    pg.get_by_label("Alpha on Cost").fill("3"); pg.get_by_label("Beta on Cost").fill("5"); btn(pg,"Save decision").click(); pg.wait_for_timeout(1200)
    D=lambda: st.get("/ins/decisions")["json"]["data"]["decisions"]
    check("decision saved",len(D())==1,e)
    btn(pg,"Work it out").click(); pg.wait_for_timeout(1200); check("decision analysed",D()[0]["status"]=="analysed",e)
    check("owner cannot record own decision",pg.get_by_text("someone else has to record it").count()==1 and pg.get_by_role("button",name="Record decision").is_disabled(),e)
    pg,e=page("registrar"); pg.goto(U+"/decisions"); pg.wait_for_timeout(1500); btn(pg,"Open").first.click(); pg.wait_for_timeout(900)
    pg.get_by_label("Chosen option").select_option("beta"); pg.get_by_label("Why").fill("Beta is cheaper and good enough for now."); btn(pg,"Record decision").click(); btn(pg,"Yes, record").click(); pg.wait_for_timeout(1200)
    check("decision recorded",D()[0]["status"]=="decided" and D()[0]["decision"]=="beta",e)
    # processes (staff writes, registrar approves)
    pg,e=page("staff"); pg.goto(U+"/processes"); pg.wait_for_timeout(1500)
    pg.get_by_label("Short code").fill("lab_access"); pg.get_by_label("Name",exact=True).fill("Lab access"); pg.get_by_label("Step 1 title").fill("Supervisor agrees"); btn(pg,"Send for approval").click(); pg.wait_for_timeout(1200)
    check("process waits",any(p["kind"]=="process" for p in rg.get("/ins/records/pending")["json"]["data"]["pending"]),e)
    check("author sees no approve button",btn(pg,"Approve").count()==0,e)
    pg,e=page("registrar"); pg.goto(U+"/processes"); pg.wait_for_timeout(1500); btn(pg,"Approve").click(); btn(pg,"Yes, approve").click(); pg.wait_for_timeout(1200)
    pr=rg.get("/ins/processes"); check("second person approves",pr["status"]==200 and any(p["key"]=="lab_access" for p in (pr["json"].get("data") or pr["json"])["processes"]),e)
    # reports (admin)
    pg,e=page("admin"); pg.goto(U+"/reports"); pg.wait_for_timeout(1500); btn(pg,"Make report").click(); pg.wait_for_timeout(1200)
    check("report made",len(ad.get("/intg/reports")["json"]["data"]["reports"])>=1 and pg.get_by_text("Report details").count()==1,e)
    # signing (admin)
    x.app.config.set("intg.allow_loopback", True, tenant_id=x.app.settings.default_tenant)
    r=ad.put("/intg/connectors/portal",{"kind":"portal","base_url":"http://127.0.0.1:9","auth_type":"hmac","secret":"s3cret-value-123"}); 
    pg,e=page("admin"); pg.goto(U+"/signing"); pg.wait_for_timeout(1500)
    pg.get_by_label("Connection name").fill("portal"); pg.get_by_label("Message body").fill("{}"); btn(pg,"Make signature").click(); pg.wait_for_timeout(1000)
    check("signature shown, no secret",pg.get_by_text("Headers to send").count()==1 and "s3cret-value-123" not in pg.content(),[str(r["json"])[:150]] if pg.get_by_text("Headers to send").count()==0 else e)
    pg,e=page("trainer"); pg.goto(U+"/signing"); pg.wait_for_timeout(1200); check("trainer cannot open signing",pg.get_by_text("Make signature").count()==0,e)
    b.close()
srv.shutdown()
