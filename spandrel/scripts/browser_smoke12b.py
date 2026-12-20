import os, sys, threading, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
"""Batch 12 workflow click-through. Usage: python scripts/browser_smoke12b.py spandrel.token"""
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
    for n in ("Alpha","Beta"): x.c[T].post("/agt/agents",{"name":n+" helper","description":"helps with things","config":{"system_prompt":"Answer the question briefly."},"activate":True})
    pg,e=page(T); pg.goto(U+"/agents"); pg.wait_for_timeout(1500); pg.get_by_role("tab",name="Teams").click(); pg.wait_for_timeout(900)
    pg.get_by_label("Team name").fill("team one"); pg.get_by_label("Alpha helper").check(); pg.get_by_label("Beta helper").check(); btn(pg,"Create team").click(); pg.wait_for_timeout(900)
    check("team create",len(x.c[T].get("/agt/teams")["json"]["data"]["teams"])==1,e)
    pg.get_by_label("Goal to give a team").fill("say hello"); btn(pg,"Run team").click(); btn(pg,"Yes, run").click(); pg.wait_for_timeout(1200)
    check("team run recorded","team one" in str(x.c[T].get("/agt/runs")["json"]["data"]),e)
    pg,e=page(T); pg.goto(U+"/agents"); pg.wait_for_timeout(1500); pg.get_by_role("tab",name="Tests").click(); pg.wait_for_timeout(900)
    a=x.c[T].get("/agt/agents")["json"]["data"]["items"][0]["id"]
    pg.locator("select").last.select_option(a); pg.wait_for_timeout(700); pg.get_by_label("Test set name").fill("basics"); pg.locator("textarea").fill("say hello => hello"); btn(pg,"Save tests").click(); pg.wait_for_timeout(900)
    check("tests saved",len(x.c[T].get(f"/agt/agents/{a}/evals")["json"]["data"]["suites"])==1,e)
    btn(pg,"Run tests").click(); pg.wait_for_timeout(1500); check("tests run and history",pg.get_by_text("0 of 1 passed").count()==1,e)
    b.close()
srv.shutdown()
