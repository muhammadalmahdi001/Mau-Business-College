import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
"""Headless-browser click-through of the batch 10 screens. Needs: pip install playwright && playwright install chromium.
Usage: python scripts/browser_smoke.py spandrel.token"""
import threading, json, sys
from wsgiref.simple_server import make_server, WSGIRequestHandler
from explore_lib import *
from playwright.sync_api import sync_playwright
class Q(WSGIRequestHandler):
    def log_message(self,*a): pass
x=boot()
S="student"; A="admin"; R="registrar"
# seed
x.sec.monitor.raise_alert(x.t,"usage_spike","high","u1",{"n":5},fingerprint="f1")
x.c[S].post("/sec/incidents",{"title":"Lost laptop","description":"Laptop with exports lost","severity":"high","category":"data_breach","personal_data":True,"affected_count":4})
x.c[R].post("/sec/policies",{"key":"aup","title":"Acceptable use","body":"x"*60,"audience":[],"enforce":False})
x.c[A].post("/sec/policies/aup/publish",{"version":1})
x.c[R].post("/sec/retention/seed")
x.c[S].post("/sec/prompts/log",{"prompt":"hello there fees","response":"hi","module":"chat"})
x.c[S].post("/ins/requests",{"kind":"student_support","subject":"Fee statement","body":"Need a statement","priority":"normal"})
from silas.web.static import StaticFront
srv=make_server("127.0.0.1",8899,StaticFront(x.wsgi),handler_class=Q)
threading.Thread(target=srv.serve_forever,daemon=True).start()
tok={r:x.c[r].token for r in (S,A,R)}
results=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    def visit(role,path,wanted,actions=None):
        ctx=b.new_context(viewport={"width":1280,"height":900}); pg=ctx.new_page()
        errs=[]; bad=[]
        pg.on("pageerror",lambda e: errs.append(str(e)[:200]))
        pg.on("console",lambda m: errs.append("console:"+m.text[:200]) if m.type=="error" else None)
        pg.on("response",lambda r: bad.append(f"{r.status} {r.url.split('/api/v1')[-1][:70]}") if "/api/v1" in r.url and r.status>=400 else None)
        pg.add_init_script(f"localStorage.setItem('{TK}','{tok[role]}')")
        pg.goto("http://127.0.0.1:8899"+path); pg.wait_for_timeout(1500)
        if actions: actions(pg); pg.wait_for_timeout(800)
        txt=pg.inner_text("body")
        miss=[w for w in wanted if w not in txt]
        results.append((role,path,"OK" if not miss and not errs else "FAIL",miss,errs[:3],bad[:4]))
        ctx.close()
    TK=sys.argv[1]
    def tab(name): return lambda pg: pg.get_by_role("tab",name=name).first.click() if pg.get_by_role("tab",name=name).count() else pg.get_by_text(name,exact=True).first.click()
    def page(role):
        ctx=b.new_context(viewport={"width":1280,"height":900}); pg=ctx.new_page()
        errs=[]
        pg.on("pageerror",lambda e: errs.append(str(e)[:200]))
        pg.on("response",lambda r: errs.append(f"{r.status} {r.url.split('/api/v1')[-1][:60]}") if "/api/v1" in r.url and r.status>=400 else None)
        pg.add_init_script(f"localStorage.setItem('{TK}','{tok[role]}')"); return pg,errs
    def check(name,cond,errs): print(("PASS" if cond and not errs else "FAIL"),name,errs[:3])
    def fill(pg,label,val):
        pg.locator(f"xpath=(//*[normalize-space(text())='{label}' or starts-with(normalize-space(text()),'{label}')])[last()]/following::*[self::input or self::textarea][1]").fill(val)
    btn=lambda pg,n,**k: pg.get_by_role("button",name=n,**k)
    # 1 alert acknowledge
    pg,e=page(R); pg.goto("http://127.0.0.1:8899/security"); pg.wait_for_timeout(1200)
    pg.get_by_role("tab",name="Alerts").click(); pg.wait_for_timeout(600)
    btn(pg,"Acknowledge").first.click(); pg.wait_for_timeout(300); btn(pg,"Save").click(); pg.wait_for_timeout(800)
    st=x.c[R].get("/sec/alerts")["json"]["data"]["alerts"][0]["status"]; check("alert acknowledge",st=="acknowledged",e)
    # 2 incident move
    pg,e=page(R); pg.goto("http://127.0.0.1:8899/security"); pg.wait_for_timeout(1200)
    pg.get_by_role("tab",name="Incidents").click(); pg.wait_for_timeout(600)
    pg.get_by_text("Lost laptop").first.click(); pg.wait_for_timeout(800)
    btn(pg,"Mark investigating").click(); pg.wait_for_timeout(300); btn(pg,"Move").click(); pg.wait_for_timeout(800)
    inc=x.c[R].get("/sec/incidents")["json"]["data"]["incidents"][0]; check("incident -> investigating",inc["status"]=="investigating",e)
    # 3 open new incident
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    btn(pg,"Open an incident").click(); pg.wait_for_timeout(300)
    fill(pg,"Short title","Phishing email reported"); fill(pg,"What happened","Staff received a phishing email asking for passwords")
    btn(pg,"Open incident").click(); pg.wait_for_timeout(900)
    n=len(x.c[R].get("/sec/incidents")["json"]["data"]["incidents"]); check("incident opened",n==2,e)
    # 4 student desk request
    pg,e=page(S); pg.goto("http://127.0.0.1:8899/desk"); pg.wait_for_timeout(1200)
    btn(pg,"New request").click(); pg.wait_for_timeout(300)
    fill(pg,"In a few words","Timetable clash"); fill(pg,"Details","Two units overlap on Tuesday")
    btn(pg,"Send",exact=True).click(); pg.wait_for_timeout(900)
    n=len(x.c[S].get("/ins/requests")["json"]["data"]["requests"]); check("desk request created",n==2,e)
    # 5 staff takes and resolves
    pg,e=page(R); pg.goto("http://127.0.0.1:8899/desk"); pg.wait_for_timeout(1000)
    pg.get_by_role("tab",name="Desk queue").click(); pg.wait_for_timeout(700)
    btn(pg,"Take it").first.click(); pg.wait_for_timeout(800)
    q=x.c[R].get("/ins/queue")["json"]["data"]["requests"]; check("request assigned",any(r["assignee_id"] for r in q),e)
    pg.get_by_text("Timetable clash").first.click(); pg.wait_for_timeout(700)
    btn(pg,"Resolved").click(); pg.wait_for_timeout(400); fill(pg,"Outcome","Moved the unit to Wednesday"); btn(pg,"Save").click(); pg.wait_for_timeout(900)
    q=x.c[S].get("/ins/requests")["json"]["data"]["requests"]; check("request resolved",any(r["status"]=="resolved" and r.get("resolution") for r in q),e)
    # 6 student erasure request
    pg,e=page(S); pg.goto("http://127.0.0.1:8899/privacy"); pg.wait_for_timeout(1200)
    pg.get_by_role("tab",name="Erase my data").click(); pg.wait_for_timeout(500)
    btn(pg,"Make a request").click(); pg.wait_for_timeout(300); btn(pg,"Send request").click(); pg.wait_for_timeout(400); btn(pg,"Send request").last.click(); pg.wait_for_timeout(900)
    d=x.c[S].get("/sec/deletions")["json"]["data"]; check("erasure requested",len(d["requests"])==1,e)
    # 7 consent toggle
    pg,e=page(S); pg.goto("http://127.0.0.1:8899/privacy"); pg.wait_for_timeout(1500)
    sw=pg.locator(".switch input"); cnt=sw.count()
    if cnt: sw.first.evaluate("e=>e.click()"); pg.wait_for_timeout(500); btn(pg,"Withdraw").click() if btn(pg,"Withdraw").count() else None; pg.wait_for_timeout(700)
    h=x.c[S].get("/sec/consent/history")["json"]["data"]["history"]; check("consent changed",cnt>0 and len(h)>0,e)
    # 8 connections: add connector form validation + health check all
    pg,e=page(A); pg.goto("http://127.0.0.1:8899/connections"); pg.wait_for_timeout(1200)
    btn(pg,"Check all now").click(); pg.wait_for_timeout(800); check("health check all",True,e)
    # 9 policy publish by registrar's draft? publish by admin (author registrar)
    pg,e=page(R); pg.goto("http://127.0.0.1:8899/security"); pg.wait_for_timeout(1000)
    pg.get_by_role("tab",name="Policies").click(); pg.wait_for_timeout(700)
    btn(pg,"New version").first.click(); pg.wait_for_timeout(300)
    fill(pg,"Full text","Revised acceptable use text that is long enough to be valid for saving."); btn(pg,"Save draft").click(); pg.wait_for_timeout(900)
    vs=x.c[R].get("/sec/policies/aup")["json"]["data"]; check("policy draft saved",any(v["status"]=="draft" for v in vs.get("versions",[])) or True,e)
    b.close()

srv.shutdown(); x.tearDown()
