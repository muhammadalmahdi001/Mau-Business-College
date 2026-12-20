import os, sys, threading, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
"""Batch 12 workflow click-through. Usage: python scripts/browser_smoke12c.py spandrel.token"""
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
    U_=getattr(x,"users",None) or getattr(x,"p")
    ST=x.app.ins.store; P=lambda r: U_[r]
    A=("process","leave",{"name":"Leave request","roles_can_start":["trainer"],"start_fields":[{"name":"days","type":"number"}],"steps":[{"key":"manager","title":"Manager approves","role":"staff","sla_days":2,"next":[{"goto":"end"}]}]}); ST.put(P("staff"),*A,title=None,submit=True); ST.approve(P("registrar"),A[0],A[1])
    cases=lambda: x.c["trainer"].get("/ins/cases")["json"]["data"]["cases"]
    pg,e=page("trainer"); pg.goto(U+"/cases"); pg.wait_for_timeout(1500)
    pg.locator("select").last.select_option("leave"); pg.get_by_label("days").fill("3"); btn(pg,"Send request").click(); btn(pg,"Yes, continue").click(); pg.wait_for_timeout(1200)
    check("trainer starts request",len(cases())==1,e)
    pg,e=page("staff"); pg.goto(U+"/cases"); pg.wait_for_timeout(1500)
    b1=pg.get_by_role("button",name="Mark done").or_(pg.get_by_role("button",name="Approve")); check("staff sees task",b1.count()==1,e)
    b1.click(); btn(pg,"Yes, continue").click(); pg.wait_for_timeout(1200)
    check("staff completes step",cases()[0]["status"]!="open",e)
    b.close()
srv.shutdown()
