import sys, json, re, time; sys.path.insert(0,'/home/claude/e2e')
from h import *
OPEN=re.compile(r"^(Add|Start|Write|Prepare|Create|New|Record|Log|Register|Request|Schedule|Raise|Plan|Open|Draft|Set|Upload|Invite|Post|Share|Edit|Update|Log a)",re.I)
SUBMIT=re.compile(r"^(Save|Add|Create|Submit|Send|Record|Start|Register|Prepare|Request|Log|Schedule|Open|Raise|Plan|Post|Share|Update|Confirm|Apply|Invite|Upload|Publish|Issue|Finish|Set|Draft)",re.I)
ACTION=re.compile(r"^(Run|Check|Remind|Escalate|Refresh|Generate|Sweep|Send the|Pull|Mark|Export|Download|Scan|Review)",re.I)
SKIPB=re.compile(r"Sign out|All devices|Close|Cancel|Delete|Remove|Retire|Suspend|Withdraw|Revoke|Erase|Purge|Dispose",re.I)
def mainbtns(pg):
    out=[]
    for b in pg.locator("main").get_by_role("button").all():
        try:
            if b.is_visible():
                t=b.inner_text().strip().split("\n")[0]
                if t and not SKIPB.search(t): out.append(t)
        except Exception: pass
    return out
def run_action(pg, label, kind):
    pg.bad.clear(); calls=[]
    def on(r):
        if r.request.method in("POST","PUT","PATCH","DELETE") and "/api/" in r.url:
            try: body=r.text()[:110].replace("\n"," ")
            except Exception: body=""
            calls.append(f"{r.status} {r.request.method} {r.url.split('/api')[-1][:46]} {body if r.status>=400 else ''}")
    pg.on("response",on)
    before=set(mainbtns(pg)); filled=[]
    try:
        pg.locator("main").get_by_role("button",name=label,exact=True).first.click(timeout=4000); pg.wait_for_timeout(900)
        if kind=="form":
            filled=autofill(pg)
            for c in pg.locator("main input[type=checkbox]:visible").all():
                try: c.check(timeout=800)
                except Exception: pass
            for f in pg.locator("main input[type=file]").all():
                try: f.set_input_files("/tmp/ev_b8.txt")
                except Exception: pass
            new=[b for b in mainbtns(pg) if b not in before and SUBMIT.search(b)]
            cand=new or [b for b in mainbtns(pg) if SUBMIT.search(b) and b!=label]
            if not cand: res="NO SUBMIT BUTTON"
            else:
                btn=pg.locator("main").get_by_role("button",name=cand[-1],exact=True).first
                if btn.is_disabled():
                    m=pg.locator("main").inner_text(); i=m.find(cand[-1]); res="DISABLED: "+m[i:i+130].replace("\n"," | ")
                else: btn.click(timeout=4000); pg.wait_for_timeout(2200); res="clicked "+cand[-1]
        else:
            pg.wait_for_timeout(1800); res="clicked"
    except Exception as e: res="ERR "+str(e).split("\n")[0][:90]
    pg.remove_listener("response",on)
    return res, calls, filled
def crawl(sess, who, path, maxopen=6, tabs_only=None):
    pg=sess.ctx(who); visit(pg,path)
    out=[]; landed=pg.url.replace(BASE,"")
    if not landed.startswith(path): return [{"desk":path,"note":f"REDIRECTED to {landed}"}]
    tabs=[t.inner_text().strip() for t in pg.get_by_role("tab").all()] or [None]
    for tab in tabs:
        if tabs_only and tab not in tabs_only: continue
        def fresh():
            visit(pg,path,wait=700)
            if tab: pg.get_by_role("tab",name=tab,exact=True).click(); pg.wait_for_timeout(1000)
        fresh()
        btns=mainbtns(pg); opens=[b for b in dict.fromkeys(btns) if OPEN.search(b)][:maxopen]; acts=[b for b in dict.fromkeys(btns) if ACTION.search(b) and not OPEN.search(b)][:3]
        text0=pg.locator("main").inner_text()
        out.append({"desk":path,"tab":tab,"kind":"view","note":f"{len(text0)} chars, errors:{pg.errs[:1]}, badget:{pg.bad[:1]}"})
        for label,kind in [(a,"act") for a in acts]+[(o,"form") for o in opens]:
            fresh(); res,calls,filled=run_action(pg,label,kind)
            out.append({"desk":path,"tab":tab,"kind":kind,"action":label,"result":res,"calls":calls[:3],"filled":len(filled)})
    return out
def show(rs):
    for r in rs:
        if r.get("kind")=="view" or "note" in r: print(f"  [{r.get('tab')}] {r['note']}"); continue
        print(f"    - {r['action']} ({r['kind']}): {r['result'][:90]} | {r['calls']}")
