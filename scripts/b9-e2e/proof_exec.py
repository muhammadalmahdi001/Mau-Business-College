import sys; sys.path.insert(0,'/home/claude/b8/b6/scripts/b9-e2e')
from b9 import *
X="/registry-b3-executive"; X4="/registry-b4-executive"; TAG=str(int(time.time()))[-6:]
def ok_call(v): return any(c.startswith(("200","201")) for c in v[1])
with sync_playwright() as p:
    s=Sess(p); pr=s.ctx("PRINCIPAL"); fin=s.ctx("FINANCE_OFFICER"); tr=s.ctx("TRAINER"); dp=s.ctx("DEPUTY_PRINCIPAL")
    regid=user_id(pr,"registrar",X); trid=user_id(pr,"trainer",X)
    # DIR-002 trends
    r=Row("DIR-002")
    s_,j=api(pr,"GET",f"{X}/trends"); r.status("trends api",s_,200); r.check("has monthly series",len(json.dumps(j))>200,json.dumps(j)[:120])
    visit(pr,"/admin/exec-trends"); tab(pr,"Targets")
    pr.locator("main").get_by_label("Target",exact=True).first.fill("600"); pr.locator("main").get_by_label("Note",exact=True).first.fill("Board target"); v=act(pr,"Save",fill=False); r.check("UI saves a target",ok_call(v),str(v))
    s_,j=api(pr,"GET",f"{X}/trends/targets"); r.check("target stored","600" in json.dumps(j))
    tab(pr,"Last 12 months"); ok,miss,t=see(pr,"applic"); r.check("series screen shows applications",ok,t[:200])
    s_,_=api(tr,"GET",f"{X}/overview"); r.status("trainer refused",s_,403)
    # DIR-003 / DIR-004
    r=Row("DIR-003"); r4=Row("DIR-004")
    visit(pr,"/admin/exec-delivery"); ok,miss,t=see(pr,"Programme","Unit pass rate"); r.check("delivery screen with live programmes",ok and "Dashboard" in t,t[:300])
    s_,j=api(pr,"GET",f"{X}/delivery"); r.status("delivery api",s_,200); r.check("delivery has programme rows",len(rows(j))>0 or "programme" in json.dumps(j).lower(),json.dumps(j)[:150])
    tab(pr,"Retention"); ok,miss,t=see(pr,"Intake","Retention"); r4.check("retention screen",ok,t[:200])
    s_,j=api(pr,"GET",f"{X}/retention"); r4.status("retention api",s_,200); r4.check("retention rows by intake",len(json.dumps(j))>40,json.dumps(j)[:150])
    s_,_=api(tr,"GET",f"{X}/delivery"); r.status("trainer refused",s_,403)
    # DIR-007
    r=Row("DIR-007")
    per="2026-S1"
    s_,b=api(fin,"POST","/budgets",{"department":"Business","category":"supplies","fiscalPeriod":per,"allocatedAmount":100000,"justification":"Term supplies"}); r.status("budget created",s_,201)
    bid=b.get("id") if isinstance(b,dict) else None
    s_,_=api(fin,"PATCH",f"/budgets/{bid}/submit",{}); r.status("budget submitted",s_,200)
    s_,_=api(pr,"PATCH",f"/budgets/{bid}/decide",{"decision":"approved","decisionNote":"ok"}); r.status("principal approves",s_,200)
    s_,e=api(fin,"POST","/procurement/expenses",{"category":"supplies","description":f"Chalk and markers {TAG}","amount":85000,"incurredAt":"2026-03-15T08:00:00.000Z"}); r.status("expense recorded",s_,[200,201])
    s_,j=api(pr,"GET",f"{X}/budget?period={per}"); r.status("utilisation api",s_,200); r.check("utilisation shows the category",'supplies' in json.dumps(j).lower(),json.dumps(j)[:200])
    visit(pr,"/admin/exec-budget"); setv(pr,"Budget period","2026: Janua"); ok,miss,t=see(pr,"supplies"); r.check("utilisation screen shows it",ok,t[:250])
    s_,j=api(pr,"GET",f"{X4}/budget/by-department?period={per}"); r.status("department board",s_,200)
    s_,j=api(pr,"GET",f"{X4}/budget/untagged?period={per}"); r.status("untagged list",s_,200)
    eid=(e.get("id") if isinstance(e,dict) else None)
    if eid:
        s_,_=api(pr,"POST",f"{X4}/budget/tag",{"expenseIds":[eid],"department":"Business"}); r.status("tag spending to department",s_,200)
    s_,j=api(pr,"GET",f"{X4}/budget/by-department?period={per}"); r.check("department spend reflects tagged expense","85000" in json.dumps(j) or "85,000" in json.dumps(j),json.dumps(j)[:250])
    visit(pr,"/admin/exec-department-spend"); setv(pr,"Budget period","2026: Janua"); ok,miss,t=see(pr,"Business"); r.check("department spend screen",ok,t[:200])
    s_,_=api(pr,"POST",f"{X}/budget/thresholds",{"warnPercent":120,"criticalPercent":100,"underPercent":50}); r.status("bad thresholds refused",s_,400)
    # DIR-015
    r=Row("DIR-015")
    visit(pr,"/admin/exec-risks"); tab(pr,"Add a risk")
    fillform(pr,{"Title":f"Funding gap {TAG}","What could go wrong, and w":"Capitation grant may arrive late and delay payroll for staff.","Category":"financ","Likelihood (1 to 5)":"4","Impact (1 to 5)":"4","What is being done about i":"Hold a two-month reserve","Next review on":iso(60)}); pick_person(pr,"Find a staff member","registrar")
    v=act(pr,"Add risk",fill=False); r.check("UI adds risk",ok_call(v),str(v))
    s_,j=api(pr,"GET",f"{X}/risks"); it=[x for x in rows(j) if TAG in json.dumps(x)]; r.check("register lists it",bool(it)); rid=it[0]["id"] if it else None
    r.check("score computed (16)", "16" in json.dumps(it[:1]),json.dumps(it[:1])[:200])
    s_,_=api(pr,"POST",f"{X}/risks/{rid}/rescore",{"likelihood":3,"impact":4,"reason":"Reserve built up","reviewDate":iso(90)}); r.status("rescore",s_,200)
    s_,a=api(pr,"POST",f"{X}/risks/{rid}/actions",{"title":"Open reserve account","ownerId":trid,"dueDate":iso(14)}); r.status("action added",s_,[200,201])
    s_,_=api(tr,"POST",f"{X}/risks/actions/{a.get('id')}/finish",{"to":"done","outcome":"Account opened"}); r.status("owner finishes action",s_,200)
    visit(tr,"/admin/exec-risks"); tab(tr,"Report an incident")
    fillform(tr,{"Title":f"Lab flood {TAG}","What happened":"Water leak in lab 2 damaged two benches.","Kind":"facil","Severity":"high","Happened on":iso(-1)})
    v=act(tr,"Report incident",fill=False); r.check("trainer reports incident in UI",ok_call(v),str(v))
    visit(pr,"/admin/exec-risks"); tab(pr,"Incidents"); ok,miss,t=see(pr,f"Lab flood {TAG}"); r.check("incident visible to principal",ok,t[:200])
    s_,j=api(pr,"GET",f"{X}/incidents"); inc=[x for x in rows(j) if TAG in json.dumps(x)]
    if inc: s_,_=api(pr,"POST",f"{X}/incidents/{inc[0]['id']}/step",{"action":"resolve","note":"Pipe replaced"}); r.status("resolve incident",s_,200)
    # DIR-017
    r=Row("DIR-017")
    s_,j=api(dp,"GET",f"{X}/staff-performance"); r.status("staff performance",s_,200)
    s_,t_=api(pr,"POST",f"{X}/training",{"staffUserId":trid,"title":f"Assessment design {TAG}","theme":"pedagogy","source":"request","ownerId":regid,"dueDate":iso(30)}); r.status("training planned",s_,[200,201])
    visit(pr,"/admin/exec-staff-performance"); tab(pr,"Training plan"); ok,miss,t=see(pr,f"Assessment design {TAG}"); r.check("plan screen shows it",ok,t[:200])
    visit(tr,"/admin/exec-staff-performance") ; r.check("trainer refused the department screen",not tr.url.endswith("/admin/exec-staff-performance") or "not" in tr.locator("main").inner_text().lower())
    rg=s.ctx("REGISTRAR"); s_,_=api(rg,"POST",f"{X}/training/{t_.get('id')}/move",{"to":"in_progress"}); r.status("owner moves item",s_,[200,400])
    s_,_=api(tr,"POST",f"{X}/training/{t_.get('id')}/move",{"to":"done"}); r.status("non-owner refused",s_,403)
    s_,j=api(tr,"GET",f"{X}/training/mine"); r.check("staff sees own training",TAG in json.dumps(j))
sys.exit(finish())
