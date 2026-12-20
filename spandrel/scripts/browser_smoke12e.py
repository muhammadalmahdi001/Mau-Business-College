import os, sys, threading, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
"""Batch 12 workflow click-through. Usage: python scripts/browser_smoke12e.py spandrel.token"""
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
    a=x.c["admin"]; m=lambda: {r["portal_role"]:r for r in a.get("/intg/role-map")["json"]["data"]["mappings"]}
    pg,e=page("admin"); pg.goto(U+"/role-map"); pg.wait_for_timeout(1500)
    pg.get_by_label("Portal role").fill("lecturer"); pg.get_by_label("Role here").select_option("trainer"); btn(pg,"Save match").click(); btn(pg,"Yes, save").click(); pg.wait_for_timeout(1200)
    check("add match",m().get("lecturer",{}).get("silas_role")=="trainer",e)
    btn(pg,"Turn off").first.click(); btn(pg,"Yes, save").click(); pg.wait_for_timeout(1200)
    check("turn off",any(not r["enabled"] for r in m().values()),e)
    pg,e=page("admin"); pg.goto(U+"/role-changes"); pg.wait_for_timeout(1500)
    check("changes screen loads",pg.get_by_text("Role changes").count()>0 and pg.locator(".alert").count()==0,e)
    b.close()
srv.shutdown()
