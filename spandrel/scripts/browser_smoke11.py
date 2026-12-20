import os, sys, threading
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
"""Batch 11 click-through. Usage: python scripts/browser_smoke11.py spandrel.token"""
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
    # staff adds a record via the editor (glossary example), sends for approval
    pg,e=page(T); pg.goto(U+"/office"); pg.wait_for_timeout(1500)
    btn(pg,"Add a record").click(); pg.wait_for_timeout(400); fill(pg,"Key","fee-balance"); fill(pg,"Title","Fee balance")
    btn(pg,"Save and send for approval").click(); pg.wait_for_timeout(900)
    pend=x.c[A].get("/ins/records/pending")["json"]["data"]["pending"]; check("staff submits record",len(pend)==1,e)
    # registrar approves in Approvals tab
    pg,e=page(R); pg.goto(U+"/office"); pg.wait_for_timeout(1500)
    pg.get_by_role("tab",name="Approvals").click(); pg.wait_for_timeout(600)
    btn(pg,"Approve",exact=True).click(); pg.wait_for_timeout(400); btn(pg,"Approve").last.click(); pg.wait_for_timeout(900)
    recs=x.c[A].get("/ins/records")["json"]["data"]["records"]; check("registrar approves record",recs and recs[0]["status"]=="approved",e)
    # staff creates new version
    pg,e=page(T); pg.goto(U+"/office"); pg.wait_for_timeout(1500)
    btn(pg,"New version").first.click(); pg.wait_for_timeout(600); btn(pg,"Save and send for approval").click(); pg.wait_for_timeout(900)
    check("new version submitted",len(x.c[A].get("/ins/records/pending")["json"]["data"]["pending"])==1,e)
    # FAQ draft from record source
    pg,e=page(T); pg.goto(U+"/office"); pg.wait_for_timeout(1200); pg.get_by_role("tab",name="FAQ").click(); pg.wait_for_timeout(600)
    btn(pg,"Write one").click(); pg.wait_for_timeout(400); fill(pg,"Question","What is a supplementary exam?"); fill(pg,"Answer","A second chance to sit an exam you narrowly failed.")
    pg.locator("select").last.select_option(index=1) if pg.locator("select").count() else None
    btn(pg,"Save draft").click(); pg.wait_for_timeout(900)
    f=x.c[A].get("/ins/faq")["json"]["data"]["faqs"]; check("faq drafted",len(f)==1,e)
    # registrar publishes FAQ
    pg,e=page(R); pg.goto(U+"/office"); pg.wait_for_timeout(1200); pg.get_by_role("tab",name="FAQ").click(); pg.wait_for_timeout(600)
    btn(pg,"Publish").first.click(); pg.wait_for_timeout(900)
    f=x.c[A].get("/ins/faq")["json"]["data"]["faqs"]; check("faq published",f and f[0]["status"]=="published",e)
    # announcement: staff drafts, registrar approves
    pg,e=page(T); pg.goto(U+"/office"); pg.wait_for_timeout(1200); pg.get_by_role("tab",name="Announcements").click(); pg.wait_for_timeout(500)
    fill(pg,"Title","Exam week"); fill(pg,"Message","Exams begin on Monday. Please check your timetable carefully.")
    btn(pg,"Save draft").click(); pg.wait_for_timeout(900)
    check("staff drafts notice",len(x.c[T].get("/ins/announcements/pending")["json"]["data"]["pending"])==1,e)
    pg,e=page(R); pg.goto(U+"/office"); pg.wait_for_timeout(1200); pg.get_by_role("tab",name="Announcements").click(); pg.wait_for_timeout(700)
    btn(pg,"Approve and publish").click(); pg.wait_for_timeout(900)
    check("registrar publishes notice",len(x.c[S].get("/ins/announcements")["json"]["data"]["announcements"])==1,e)
    pg,e=page(S); pg.goto(U+"/desk"); pg.wait_for_timeout(1200); pg.get_by_role("tab",name="Announcements").click(); pg.wait_for_timeout(600)
    pg.get_by_text("Exam week").first.click(); pg.wait_for_timeout(700); btn(pg,"I have read this").click(); pg.wait_for_timeout(800)
    a=x.c[S].get("/ins/announcements")["json"]["data"]["announcements"][0]; check("student acknowledges",a["acknowledged"],e)
    # agent build as staff
    pg,e=page(T); pg.goto(U+"/agents"); pg.wait_for_timeout(1500); pg.get_by_role("tab",name="Build").click(); pg.wait_for_timeout(600)
    btn(pg,"Build an agent").click(); pg.wait_for_timeout(600); fill(pg,"Name","Fee helper"); fill(pg,"Instructions","You help students understand their fee statements clearly and kindly.")
    btn(pg,"Check").click(); pg.wait_for_timeout(700); btn(pg,"Create agent").click(); pg.wait_for_timeout(1000)
    ag=x.c[T].get("/agt/agents")["json"]["data"]["items"]; check("agent created",any(a["name"]=="Fee helper" for a in ag),e)
    pg.get_by_role("button",name="Edit").first.click(); pg.wait_for_timeout(700); fill(pg,"Instructions","You help students understand fee statements in plain, warm language and never guess amounts."); fill(pg,"What changed","Softer tone"); btn(pg,"Save new version").click(); pg.wait_for_timeout(900)
    ag=x.c[T].get("/agt/agents")["json"]["data"]["items"]; check("agent new version",any(a["name"]=="Fee helper" and (a.get("version") or a.get("current_version"))==2 for a in ag),e)
    b.close()
srv.shutdown(); x.tearDown()
