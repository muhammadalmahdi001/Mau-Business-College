import json, re, sys, os, time
from playwright.sync_api import sync_playwright
BASE=os.environ.get("B10_WEB","http://127.0.0.1:5173")
PW="B4-smoke-Password-2026!"
class Sess:
    def __init__(s, p):
        s.b=p.chromium.launch(args=["--no-sandbox"])
    def ctx(s, role_or_email):
        email = role_or_email if "@" in role_or_email else f"{role_or_email.lower()}@b4.test"
        c=s.b.new_context(viewport={"width":1280,"height":900})
        pg=c.new_page(); pg.set_default_timeout(6000); pg.on("dialog",lambda d: d.accept())
        pg.errs=[]; pg.bad=[]
        pg.on("console", lambda m: pg.errs.append(m.text[:200]) if m.type=="error" and "fonts.g" not in m.text and "ERR_" not in m.text and "Failed to load resource" not in m.text else None)
        pg.on("response", lambda r: pg.bad.append(f"{r.status} {r.request.method} {r.url.split('/api')[-1][:90]}") if "/api/" in r.url and r.status>=400 and r.status!=401 else None)
        pg.goto(BASE+"/login",timeout=40000); 
        tok=pg.evaluate("""async ([e,p])=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:e,password:p})});const j=await r.json();if(j.token){localStorage.setItem('kvbdtc_token',j.token);}return j.token?'ok':JSON.stringify(j).slice(0,120)}""",[email,PW])
        assert tok=="ok", f"login {email}: {tok}"
        pg.bad.clear(); pg.errs.clear()
        return pg
def visit(pg, path, name=None, wait=1500):
    pg.bad.clear(); pg.errs.clear()
    pg.goto(BASE+path, wait_until="networkidle", timeout=40000); pg.wait_for_timeout(wait)
    txt=pg.inner_text("body")
    if name: pg.screenshot(path=f"/tmp/shots/{name}.png", full_page=False)
    return txt

from datetime import date, timedelta
def autofill(pg, scope="main", skip=(), over=None):
    over=over or {}
    filled=[]
    for l in pg.locator(f"{scope} label").all():
        if not l.is_visible(): continue
        name=l.inner_text().split("\n")[0].strip()
        if not name or name in skip or name in ("Show","Only mine"): continue
        ctl=pg.locator(f"{scope}").get_by_label(name,exact=True).first
        try:
            tag=ctl.evaluate("e=>e.tagName+':'+(e.type||'')")
        except Exception: continue
        v=None
        if re.search(r"phone|mobile|tel\b",name,re.I) and tag.startswith("INPUT"): v="0712345678"
        if re.search(r"e-?mail",name,re.I) and tag.startswith("INPUT"): v="b8test@example.com"
        for k,val in over.items():
            if k.lower() in name.lower(): v=val
        try:
            if tag.startswith("SELECT"):
                opts=ctl.locator("option").all_inner_texts()
                idx=1
                if isinstance(v,str):
                    m=[i for i,o in enumerate(opts) if v.lower() in o.lower()]; idx=m[0] if m else 1
                ctl.select_option(index=idx); filled.append(f"{name}={opts[idx][:20]}")
            elif tag.endswith("date"):
                past=re.search(r"from|start|held|happen|receiv|sign|issu|registered on|occur|incident|date of|raised|born|completed|began",name,re.I)
                ctl.fill(v or ((date.today()-timedelta(days=3)) if past else (date.today()+timedelta(days=21))).isoformat()); filled.append(name)
            elif tag.endswith("time"): ctl.fill(v or "10:00"); filled.append(name)
            elif tag.endswith("number"): ctl.fill(str(v or (45 if re.search("minute|hour|day",name,re.I) else 5))); filled.append(name)
            elif tag.endswith("email"): ctl.fill(v or "b8test@example.com"); filled.append(name)
            elif tag.endswith("tel"): ctl.fill(v or "0712345678"); filled.append(name)
            elif tag.endswith("url"): ctl.fill(v or "https://example.com/b8"); filled.append(name)
            elif tag.endswith("checkbox") or tag.endswith("radio"): pass
            elif tag.startswith(("INPUT","TEXTAREA")): ctl.fill(v or f"B8 browser test {name[:20]} with enough text to satisfy any minimum length rule here."); filled.append(name)
        except Exception as e: filled.append(f"{name}!ERR")
    return filled
def submit(pg, name, wait=2500):
    pg.bad.clear()
    b=pg.get_by_role("button",name=name).first
    if b.is_disabled():
        m=pg.locator("main").inner_text(); return "DISABLED", m[m.find(name):][:200].replace("\n"," | ")
    b.click(); pg.wait_for_timeout(wait)
    return "bad="+str(pg.bad[:2]), ""

def act(pg, button, over=None, tab=None, scope="main", tick=True, files=True, wait=2300, fill=True, label=None, exact=False):
    """fill the visible form, click `button`, return (verdict, api calls, new text)"""
    calls=[]
    def on(r):
        if r.request.method in("POST","PUT","PATCH","DELETE") and "/api/" in r.url:
            try: b=r.text()[:120].replace("\n"," ")
            except Exception: b=""
            calls.append(f"{r.status} {r.request.method} {r.url.split('/api')[-1][:44]}"+(f" {b}" if r.status>=400 else ""))
    pg.on("response",on)
    if tab: pg.get_by_role("tab",name=tab,exact=True).click(); pg.wait_for_timeout(900)
    before=set(pg.locator("main").inner_text().split("\n"))
    if fill: autofill(pg,scope,over=over); blind_fill(pg,scope)
    if tick:
        for c in pg.locator(f"{scope} input[type=checkbox]:visible").all():
            try:
                if not c.is_checked() and not (over or {}).get("_notick"): c.check(timeout=600)
            except Exception: pass
    seen=set()
    for r_ in pg.locator(f"{scope} input[type=radio]").all():
        try:
            nm=r_.get_attribute("name")
            if nm not in seen: seen.add(nm); r_.check(force=True,timeout=600)
        except Exception: pass
    if files:
        for f in pg.locator(f"{scope} input[type=file]").all():
            try: f.set_input_files("/tmp/ev_b8.txt")
            except Exception: pass
    b=pg.locator(scope).get_by_role("button",name=button,exact=exact).first
    verdict=""
    try:
        if b.is_disabled():
            m=pg.locator(scope).inner_text(); i=m.find(button if isinstance(button,str) else button.pattern.strip("^$")); verdict="DISABLED: "+m[i:i+150].replace("\n"," | ")
        else:
            b.click(timeout=4000); pg.wait_for_timeout(wait); verdict="ok"
    except Exception as e: verdict="ERR "+str(e).split("\n")[0][:80]
    pg.remove_listener("response",on)
    new=[l for l in pg.locator("main").inner_text().split("\n") if l not in before and l.strip()]
    return verdict,calls,new[:3]
def rep(row,r): print(f"{row:9} {r[0][:70]:70} | {r[1]} | new: {' / '.join(r[2])[:110]}")


def blind_fill(pg, scope="main"):
    """fill inputs/selects/textareas that have no label text or were left empty"""
    n=0
    for el in pg.locator(f"{scope} textarea:visible, {scope} input:visible, {scope} select:visible").all():
        try:
            tag=el.evaluate("e=>e.tagName+':'+(e.type||'')")
            if tag.startswith("SELECT"):
                if el.input_value()=="" or el.evaluate("e=>e.selectedIndex")==0:
                    if el.locator("option").count()>1: el.select_option(index=1); n+=1
            elif tag.startswith("TEXTAREA") or tag.endswith("text"):
                if not el.input_value(): el.fill("B8 browser test text, long enough to meet any minimum length rule."); n+=1
            elif tag.endswith("email") and not el.input_value(): el.fill("b8test@example.com"); n+=1
            elif tag.endswith("date") and not el.input_value(): el.fill((date.today()+timedelta(days=21)).isoformat()); n+=1
        except Exception: pass
    return n
