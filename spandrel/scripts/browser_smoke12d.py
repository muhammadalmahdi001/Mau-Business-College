import os, sys, threading, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
"""Batch 12 workflow click-through. Usage: python scripts/browser_smoke12d.py spandrel.token"""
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
    s=x.c["staff"]; k=s.get("/ins/import/kinds")["json"]["data"]["kinds"][0]
    csv=s.get(f"/ins/import/template/{k}")["json"]["data"]["csv"]
    pg,e=page("staff"); pg.goto(U+"/imports"); pg.wait_for_timeout(1500)
    pg.locator("select").last.select_option(k); pg.locator("textarea").fill(csv); btn(pg,"Preview").click(); pg.wait_for_timeout(1000)
    check("preview",pg.get_by_text("1 rows:").count()==1,e)
    btn(pg,"Import",exact=True).click(); btn(pg,"Yes, import").click(); pg.wait_for_timeout(1500)
    check("apply",pg.get_by_text("Saved 1 records").count()==1,e)
    k0=x.c["registrar"].get("/ins/records/pending"); check("backend holds it, waiting for approval",k0["status"]==200 and k in str(k0["json"]),[])
    b.close()
srv.shutdown()
