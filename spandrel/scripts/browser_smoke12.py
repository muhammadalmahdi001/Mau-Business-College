import os, sys, threading, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
"""Batch 12 workflow click-through. Usage: python scripts/browser_smoke12.py spandrel.token"""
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
    d={"inputs":{"type":"object","properties":{}},"steps":[{"id":"a","type":"tool","tool":"web.search","input":{"query":"fees"}}]}
    r=x.c[T].post("/agt/workflows",{"name":"flow one","description":"flow one","definition":d}); w=r["json"]["data"]["id"]
    get=lambda: x.c[T].get(f"/agt/workflows/{w}")["json"]["data"]
    pg,e=page(T); pg.goto(U+"/agents"); pg.wait_for_timeout(1500); pg.get_by_role("tab",name="Workflows").click(); pg.wait_for_timeout(700)
    pg.get_by_text("flow one").first.click(); pg.wait_for_timeout(900)
    def go(n):
        btn(pg,n,exact=True).click(); pg.wait_for_timeout(400); btn(pg,"Yes, continue").click(); pg.wait_for_timeout(1000)
    btn(pg,"Check").click(); pg.wait_for_timeout(600); check("validate",pg.get_by_text("Looks fine").count()==1,e)
    btn(pg,"Trial run").click(); pg.wait_for_timeout(600); check("dry run",pg.get_by_text("Trial run passed").count()==1,e)
    go("Publish"); check("publish",get()["published_version"]==1,e)
    go("Unpublish"); check("unpublish",get()["published_version"] is None,e)
    d["steps"][0]["input"]={"query":"exams"}; pg.locator("textarea").first.fill(json.dumps(d)); btn(pg,"Save",exact=True).click(); pg.wait_for_timeout(1200); check("save new version",get()["current_version"]==2,e)
    go("Go back to this"); check("rollback",get()["current_version"]!=2,e)
    go("Publish"); go("Run"); n=x.c[T].get("/agt/runs")["json"]["data"]; check("run recorded",w in str(n),e)
    b.close()
srv.shutdown()
