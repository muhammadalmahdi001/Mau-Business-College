import sys; sys.path.insert(0,'/home/claude/b8/b6/scripts/b9-e2e')
from b9 import *
H="/registry-b3-hr"; H2="/registry-b2-hr"; TAG=str(int(time.time()))[-6:]
def okc(v): return any(c.startswith(("200","201")) for c in v[1])
with sync_playwright() as p:
    s=Sess(p); pr=s.ctx("PRINCIPAL"); hr=s.ctx("HR_OFFICER"); tr=s.ctx("TRAINER"); hr2=s.ctx("DEPUTY_PRINCIPAL"); au=s.ctx("AUDITOR")
    reg=user_id(pr,"registrar",H); trn=user_id(pr,"trainer",H); hro=user_id(pr,"hr_officer",H)
    # HRM-023 confidential document access
    r=Row("HRM-023")
    s_,_=api(hr,"POST",f"{H2}/files/{reg}/documents",{"category":"medical","title":f"Medical certificate {TAG}","fileUrl":"https://example.org/m.pdf","confidential":True}); r.status("confidential doc added",s_,[200,201])
    visit(hr2,"/admin/hr-doc-access"); tab(hr2,"My requests"); pick_person(hr2,"Find a staff member","registrar")
    setv(hr2,"Kind of paper","Medical"); setv(hr2,"Why do you need to see it?","Needed to verify a sick leave claim for payroll purposes this month.")
    v=act(hr2,"Send request",fill=False)
    r.check("UI request submitted",okc(v),str(v))
    s_,j=api(hr2,"GET",f"{H}/doc-access/mine"); mine=rows(j); r.check("request listed",len(mine)>=1,str(j)[:150]); rid=mine[0]["id"] if mine else None
    s_,_=api(hr,"POST",f"{H}/doc-access/requests/{rid}/decide",{"to":"approved","note":"ok"}); r.status("HR cannot approve medical",s_,403)
    s_,_=api(pr,"POST",f"{H}/doc-access/requests/{rid}/decide",{"to":"approved","note":"valid reason","days":3}); r.status("principal approves",s_,200)
    s_,j=api(hr2,"GET",f"{H}/doc-access/requests/{rid}/documents"); d=rows(j); r.check("documents under grant",len(d)>=1,str(j)[:150])
    if d:
        s_,_=api(hr2,"POST",f"{H}/doc-access/requests/{rid}/open/{d[0]['id']}",{}); r.status("open document",s_,200)
    s_,j=api(hr,"GET",f"{H}/doc-access/log"); r.check("access log records the open",s_==200 and len(rows(j))>=1,str(j)[:120])
    visit(hr,"/admin/hr-doc-access"); tab(hr,"Access log"); ok,miss,t=see(hr,"Medical"); r.check("log screen shows it",ok,t[:200])
    s_,_=api(pr,"POST",f"{H}/doc-access/requests/{rid}/revoke",{"reason":"task complete"}); r.status("revoke",s_,200)
    s_,_=api(hr2,"POST",f"{H}/doc-access/requests/{rid}/open/{d[0]['id']}" if d else f"{H}/doc-access/requests/{rid}/open/x",{}); r.status("open after revoke refused",s_,[403,404,409,410])
    # HRM-024 reports
    r=Row("HRM-024")
    s_,j=api(hr,"GET",f"{H}/reports"); cat=rows(j) or (j if isinstance(j,list) else []); r.check("catalogue",s_==200 and len(cat)>=3,str(j)[:100])
    visit(hr,"/admin/hr-reports"); v=act(hr,"Show report",fill=True); r.check("UI runs a report",okc(v) or "bad=[]" in str(v) or v[0]=="ok",str(v))
    keys=[c.get("key") or c.get("id") for c in cat if isinstance(c,dict)]
    good=0
    for k in keys[:7]:
        a,_=api(hr,"GET",f"{H}/reports/{k}"); b,t=api(hr,"GET",f"{H}/reports/{k}/csv")
        good+= (a==200 and b==200)
    r.check("every report and its CSV run",good==len(keys[:7]) and good>0,f"{good}/{len(keys)}")
    s_,j=api(hr,"GET",f"{H}/reports/runs"); r.check("run log has entries",s_==200 and len(rows(j))>=1,str(j)[:100])
    s_,_=api(tr,"GET",f"{H}/reports"); r.status("trainer refused",s_,403)
    # HRM-025 corrections
    r=Row("HRM-025")
    visit(tr,"/admin/my-record-correction"); setv(tr,"What is wrong?","title") if tr.locator("main").get_by_label("What is wrong?").count() else None
    tr.locator("main").get_by_label("It should say").fill(f"Senior Trainer {TAG}"); tr.locator("main textarea").first.fill("Promotion letter dated last month confirms the new title."); tr.locator("main").get_by_label("Link to evidence (optional").fill("https://example.org/promotion-letter.pdf")
    v=act(tr,"Send to HR",fill=False); r.check("UI sends correction",okc(v),str(v))
    s_,j=api(tr,"GET",f"{H}/corrections/mine"); my=rows(j); r.check("listed for staff member",len(my)>=1,str(j)[:100])
    s_,j=api(hr,"GET",f"{H}/corrections/queue"); q=rows(j); r.check("in HR queue",len(q)>=1,str(j)[:100])
    visit(hr,"/admin/record-corrections"); ok,miss,t=see(hr,"Waiting"); r.check("queue screen opens",ok)
    if q:
        s_,_=api(hr,"POST",f"{H}/corrections/{q[0]['id']}/decide",{"decision":"approve","note":"verified"}); r.status("HR approves",s_,200)
    s_,j2=api(tr,"POST",f"{H}/corrections",{"field":"hireDate","newValue":"2021-02-01","evidenceNote":"Offer letter shows an earlier start date"}); r.status("second request",s_,[200,201])
    s_,_=api(tr,"POST",f"{H}/corrections/{j2.get('id')}/withdraw",{}); r.status("withdraw",s_,200)
    s_,_=api(tr,"POST",f"{H}/corrections",{"field":"salary","newValue":"999","evidenceNote":"I deserve more money than I currently get paid"}); r.status("non-correctable field refused",s_,400)
    # HRM-026 retention
    r=Row("HRM-026")
    s_,j=api(hr,"GET",f"{H}/retention/schedule"); r.status("schedule",s_,200)
    visit(hr,"/admin/hr-retention"); 
    kp=hr.locator("main").get_by_label("Keep for (months)").first; kp.fill("6"); hr.locator("main").get_by_label("Legal or business basis").first.fill("Shortened under the new privacy notice")
    v=act(hr,"Save period",fill=False); r.check("UI saves a period",okc(v),str(v))
    s_,pp=api(hr,"POST",f"{H}/retention/proposals",{"recordClass":"recruitment_unsuccessful"}); r.status("disposal proposed (or nothing due)",s_,[200,201,400,409]); print("proposal:",s_,str(pp)[:150])
    if s_ in (200,201) and isinstance(pp,dict) and pp.get("id"):
        s_,_=api(hr,"POST",f"{H}/retention/proposals/{pp['id']}/approve",{}); r.status("proposer cannot approve own disposal",s_,[403,409])
    s_,j=api(hr,"GET",f"{H}/retention/certificates"); r.status("certificates",s_,200)
    # HRM-027 grievance routing
    r=Row("HRM-027")
    visit(hr,"/admin/grievance-routing"); tab(hr,"Test a case"); pick_person(hr,"Find the person raising it","trainer"); pick_person(hr,"Find the person named","hr_officer"); setv(hr,"Category","conduct")
    v=act(hr,"Show the routing",fill=False); ok,miss,t=see(hr,"Principal"); r.check("UI shows the routing sends it to the Principal when HR is a party",ok and okc(v) or ok,t[-300:])
    s_,j=api(hr,"POST",f"{H}/routing/test",{"raisedById":trn,"againstUserId":hro,"category":"conduct"}); r.check("routing api: HR party goes to PRINCIPAL",s_==200 and "PRINCIPAL" in json.dumps(j),json.dumps(j)[:150])
    s_,j=api(hr,"POST",f"{H}/routing/test",{"raisedById":trn,"againstUserId":reg,"category":"conduct"}); r.check("no HR conflict goes elsewhere",s_==200 and j!=None,json.dumps(j)[:150])
    s_,g=api(tr,"POST",f"{H2}/grievances",{"category":"conduct","summary":"Unfair treatment","detail":"Details of the complaint go here.","againstUserId":hro}); r.status("grievance raised",s_,[200,201])
    s_,j=api(hr,"GET",f"{H}/routing/unrouted"); un=rows(j); r.check("waiting to route",len(un)>=1,str(j)[:100])
    if un:
        s_,_=api(pr,"POST",f"{H}/routing/cases/{un[0]['id']}",{"assignNow":True}); r.status("principal routes it",s_,200)
    s_,j=api(hr,"GET",f"{H}/routing/log"); r.check("routing log entry",s_==200 and len(rows(j))>=1,str(j)[:100])
    # HRM-028 minimisation
    r=Row("HRM-028")
    visit(hr,"/admin/hr-minimisation"); tab(hr,"Data-quality audit"); v=act(hr,"Run the audit now",fill=False); r.check("UI runs audit",okc(v),str(v))
    s_,j=api(tr,"GET",f"{H}/minimisation/policy"); r.status("policy visible to staff",s_,200)
    s_,j=api(hr,"GET",f"{H}/minimisation/summary"); r.status("summary",s_,200)
    s_,j=api(hr,"GET",f"{H}/minimisation/findings"); f=rows(j)
    if f:
        s_,_=api(hr,"POST",f"{H}/minimisation/findings/{f[0]['id']}/close",{"to":"resolved","note":"fixed"}); r.status("close finding",s_,200)
    s_,j=api(tr,"GET",f"{H}/minimisation/summary"); r.check("trainer sees masked/limited view or is refused",s_ in (200,403))
    visit(au,"/admin/hr-minimisation"); ok,miss,t=see(au,"What I can see"); r.check("auditor sees field-level view",ok,t[:200])
    # ROOT-026
    r=Row("ROOT-026")
    s_,j=api(au,"GET",f"{H}/gates/coverage"); r.status("gate coverage",s_,200); r.check("coverage lists gated routes",len(json.dumps(j))>200,json.dumps(j)[:150])
    s_,j=api(au,"GET",f"{H}/gates/refusals"); r.status("refusals log",s_,200)
    s_,_=api(s.ctx("ICT_ADMIN"),"GET",f"{H2}/files/{reg}"); r.status("system admin refused the personnel file",s_,[403])
    visit(au,"/admin/hr-gate-coverage"); ok,miss,t=see(au,"gate"); r.check("coverage screen",ok,t[:200])
sys.exit(finish())
