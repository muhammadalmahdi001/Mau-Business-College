import os, sys, threading, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
"""Batch 12 workflow click-through. Usage: python scripts/browser_smoke12g.py spandrel.token"""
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
    cl=x.c; ad=cl["admin"]; J=lambda r: (r["json"].get("data") or r["json"])
    def tab(pg,n): pg.get_by_role("tab",name=n).click(); pg.wait_for_timeout(900)
    def sec(role,n):
        pg,e=page(role); pg.goto(U+"/security"); pg.wait_for_timeout(1500); tab(pg,n); return pg,e
    # erasure: student asks, admin (a different person) approves, then carries out
    r=cl["student"].post("/sec/deletions",{"reason":"I want my data removed from the system."}); rid=J(r).get("id") or J(r).get("request",{}).get("id")
    st=lambda: J(ad.get(f"/sec/deletions/{rid}"))
    # --- erasure approve then carry out
    pg,e=sec("admin","Retention and holds")
    btn(pg,"Approve",exact=True).click(); pg.wait_for_timeout(500); pg.get_by_role("dialog").get_by_role("button",name="Approve",exact=True).click(); pg.wait_for_timeout(1500)
    check("erasure approved",st().get("status")=="approved",e)
    phrase=(st().get("plan") or {}).get("confirmation_phrase") or "ERASE MY DATA"
    btn(pg,"Carry out").click(); pg.wait_for_timeout(500); pg.get_by_role("dialog").locator("input:not([type=checkbox]), textarea").first.fill(phrase); pg.get_by_role("dialog").get_by_role("button",name="Erase now").click(); pg.wait_for_timeout(2000)
    check("erasure carried out",st().get("status") in ("executed","completed","done"),e)
    # --- retention rules: add, switch on, run now
    btn(pg,"Add the standard rules").click(); pg.wait_for_timeout(1500)
    pol=lambda: J(ad.get("/sec/retention/policies"))["policies"]
    check("starter rules added",len(pol())>0 and not any(p["enabled"] for p in pol()),e)
    name=pol()[0]["name"]
    pg.locator("input[type=checkbox]").first.click(); pg.wait_for_timeout(500); pg.get_by_role("dialog").get_by_role("button").last.click(); pg.wait_for_timeout(1500)
    check("schedule enabled",next(p for p in pol() if p["name"]==name)["enabled"],e)
    btn(pg,"Run now").first.click(); pg.wait_for_timeout(500); pg.get_by_role("dialog").locator("input:not([type=checkbox]), textarea").first.fill(name); pg.get_by_role("dialog").get_by_role("button").last.click(); pg.wait_for_timeout(2000)
    last=next(p for p in pol() if p["name"]==name); check("retention run recorded",any(last.get(k) for k in ("last_run_at","last_run","last_run_ts")),e)
    pg.locator("input[type=checkbox]").first.click(); pg.wait_for_timeout(1500)
    check("schedule disabled",not next(p for p in pol() if p["name"]==name)["enabled"],e)
    # --- provider save
    tab(pg,"AI providers"); btn(pg,"Record a provider").click(); pg.wait_for_timeout(500)
    ins=pg.get_by_role("dialog").locator("input:not([type=checkbox])"); ins.nth(0).fill("acme-ai"); ins.nth(1).fill("Kenya"); pg.get_by_role("dialog").get_by_role("button",name="Save").click(); pg.wait_for_timeout(1500)
    pv=J(ad.get("/sec/providers")); check("provider saved","acme-ai" in str(pv),e)
    # --- policy publish by a second person
    c=cl["admin2"].post("/sec/policies",{"key":"data-use","title":"Data use policy","body":"Staff may use learner data only for teaching, support and legally required reporting."}); 
    pg,e=sec("admin","Policies"); pg.get_by_text("Data use policy").first.click(timeout=5000); pg.wait_for_timeout(1000)
    btn(pg,"Publish").click(); pg.wait_for_timeout(500)
    if pg.get_by_role("dialog").count(): pg.get_by_role("dialog").get_by_role("button").last.click()
    pg.wait_for_timeout(1500); pd=J(ad.get("/sec/policies/data-use")); check("policy published by second person",bool(pd.get("published_at")) and pd["versions"][0]["status"]=="published",e)
    b.close()
srv.shutdown()
