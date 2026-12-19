import sys; sys.path.insert(0,'/home/claude/b8/b6/scripts/b9-e2e')
from b9 import *
W="/registry-b3-workflow"; A2="/registry-b2-applicant"; TAG=str(int(time.time()))[-6:]
def okc(v): return any(c.startswith(("200","201")) for c in v[1])
with sync_playwright() as p:
    s=Sess(p); pr=s.ctx("PRINCIPAL"); dp=s.ctx("DEPUTY_PRINCIPAL"); fin=s.ctx("FINANCE_OFFICER"); rg=s.ctx("REGISTRAR"); qa=s.ctx("QA_OFFICER"); ao=s.ctx("ADMISSIONS_OFFICER")
    s_,d=api(pr,"POST","/workflows/definitions",{"name":f"B9 purchase approval {TAG}","category":"procurement","valueUnit":"KES","stages":[{"name":"Finance check","approverRole":"FINANCE_OFFICER","minAmount":0,"maxAmount":50000},{"name":"Principal sign-off","approverRole":"PRINCIPAL","minAmount":50000,"maxAmount":None}]}); did=d.get("id")
    # DIR-026
    r=Row("DIR-026")
    bands={"bands":[{"order":1,"minAmount":0,"maxAmount":80000},{"order":2,"minAmount":80000,"maxAmount":None}],"changeNote":"raise the first band"}
    s_,_=api(dp,"POST",f"/workflows/definitions/{did}/thresholds",bands); r.status("deputy refused (capability not held)",s_,403)
    s_,_=api(pr,"POST",f"/workflows/definitions/{did}/thresholds",bands); r.status("principal saves",s_,[200,201])
    s_,h=api(pr,"GET",f"{W}/thresholds/history"); r.check("history records the change",s_==200 and "raise the first band" in json.dumps(h),str(h)[:150])
    s_,j=api(pr,"GET",f"{W}/thresholds/denials"); r.check("denial of deputy logged","workflow.thresholds.edit" in json.dumps(j),str(j)[:150])
    visit(pr,"/admin/threshold-history"); ok,miss,t=see(pr,"raise the first band"); r.check("history screen shows the change",ok,t[:250])
    # DIR-027
    r=Row("DIR-027")
    s_,l=api(pr,"GET","/workflows/definitions"); live=[x for x in rows(l) if x.get("name",'').startswith(f"B9 purchase approval {TAG}") and not x.get("supersededAt")]; lid=(live or rows(l))[0]["id"]
    s_,inst=api(rg,"POST","/workflows/instances",{"definitionId":lid,"title":f"Laptops {TAG}","amount":20000}); r.status("instance started",s_,201); iid=inst.get("id")
    s_,_=api(fin,"POST",f"/workflows/instances/{iid}/act",{"action":"approve","comment":"within budget"}); r.status("finance approves",s_,200)
    s_,_=api(dp,"POST",f"/workflows/instances/{iid}/reverse",{"reason":"supplier withdrew the quote"}); r.status("deputy cannot reverse",s_,403)
    s_,j=api(pr,"POST",f"/workflows/instances/{iid}/reverse",{"reason":"supplier withdrew the quote"}); r.status("principal reverses",s_,200); print("reverse:",s_,str(j)[:200])
    s_,_=api(rg,"POST",f"{A2}/applications/x/offers",{"intakeKey":"2027-JAN","expiresAt":iso(14),"overrideReason":"Strong candidate"}); r.check("override route is gated (not 2xx)",s_ in (403,404,400,409),str(s_))
    # WFL-013 : reversal must undo the downstream record (policy) and failures surface as follow-ups
    r=Row("WFL-013")
    s_,pol=api(qa,"POST",f"{W}/policies",{"title":f"Reversal policy {TAG}","category":"financial","summary":"A policy created to prove that reversing its approval undoes it","documentUrl":"https://example.org/q.pdf","reviewEveryMonths":12}); pid=pol.get("id"); r.status("policy drafted",s_,[200,201])
    s_,wf=api(pr,"GET",f"{W}/policies/workflows"); w0=rows(wf)
    s_,sub=api(qa,"POST",f"{W}/policies/{pid}/submit",{"definitionId":w0[0]["id"]}); r.status("policy submitted",s_,200); print("submit:",str(sub)[:200])
    import subprocess
    q=lambda sql: subprocess.run(["psql","-h","localhost","-p","5439","-U","postgres","-d","mau","-Atc",sql],capture_output=True,text=True).stdout.strip()
    piid=q(f"select id from \"WorkflowInstance\" where \"entityId\"='{pid}' limit 1"); print("instance",piid,q(f"select status from \"WorkflowInstance\" where id='{piid}'"))
    for who in (fin,rg,pr,pr,fin,rg): api(who,"POST",f"/workflows/instances/{piid}/act",{"action":"approve","comment":"ok"})
    print("instance status after approvals:",q(f"select status from \"WorkflowInstance\" where id='{piid}'"))
    s_,_=api(pr,"POST",f"{W}/policies/{pid}/publish",{}); r.status("approved policy published",s_,200)
    s_,det=api(qa,"GET",f"{W}/policies/{pid}"); r.check("policy is published before reversal","publish" in json.dumps(det).lower(),str(det)[:200])
    s_,j=api(pr,"POST",f"/workflows/instances/{piid}/reverse",{"reason":"Approved on wrong version"}); r.status("principal reverses the approval",s_,200); print("rev:",str(j)[:300])
    s_,det=api(qa,"GET",f"{W}/policies/{pid}"); r.check("policy no longer published after reversal","publish" not in str(det.get("status","")).lower(),str(det)[:200])
    s_,j=api(pr,"GET",f"{W}/follow-ups?status=open"); fu=rows(j); r.status("follow-up queue",s_,200)
    visit(pr,"/admin/reversal-follow-up"); ok,miss,t=see(pr,"follow"); r.check("follow-up screen opens",ok,t[:150])
    s_,j=api(pr,"GET",f"{W}/follow-ups/summary"); r.status("summary",s_,200)
    s_,c=api(pr,"GET",f"/workflows/instances/{piid}/case"); r.check("case shows the reversal and the undo of the policy","revers" in json.dumps(c).lower() and "polic" in json.dumps(c).lower(),json.dumps(c)[:200])
    for f in fu[:1]:
        s_,_=api(pr,"POST",f"{W}/follow-ups/{f['id']}/retry",{}); r.status("retry",s_,200)
        s_,_=api(pr,"POST",f"{W}/follow-ups/{f['id']}/handled",{"note":"done by hand"}); r.status("mark handled",s_,200)
    # DIR-025
    r=Row("DIR-025")
    visit(pr,"/admin/delegation-limits"); ok,miss,t=see(pr,"limit"); r.check("screen opens",ok,t[:150])
    s_,_=api(pr,"POST",f"{W}/delegation-limits",{"scope":"default","maxAmount":100000,"maxDays":30,"blockedCategories":["procurement"],"reason":"default cap for all delegations"}); r.status("default limit set",s_,[200,201])
    s_,reg=api(pr,"GET",f"{W}/people?q=registrar"); rid=rows(reg)[0]["id"]
    s_,j=api(dp,"POST","/workflows/delegations",{"toUserId":rid,"definitionId":lid,"startsAt":iso(0)+"T00:00:00.000Z","endsAt":iso(5)+"T00:00:00.000Z","reason":"away on leave"}); r.check("delegation over a blocked category is refused",s_ in (400,403,409),f"{s_} {str(j)[:150]}")
    s_,j=api(pr,"GET",f"{W}/delegation-limits/breaches"); r.check("breach logged",s_==200 and len(rows(j))>=1,str(j)[:150])
    s_,j=api(rg,"GET",f"{W}/delegation-limits/mine"); r.status("holder sees own limit",s_,200)
    visit(pr,"/admin/delegation-limits"); ok,miss,t=see(pr,"100"); r.check("screen shows the cap",ok,t[:250])
    # DIR-018
    r=Row("DIR-018")
    visit(qa,"/admin/policy-approvals"); ok,miss,t=see(qa,"polic"); r.check("screen opens",ok,t[:150])
    s_,wf=api(pr,"GET",f"{W}/policies/workflows"); w0=rows(wf)
    s_,pol=api(qa,"POST",f"{W}/policies",{"title":f"Procurement policy {TAG}","category":"financial","summary":"How purchases are approved","documentUrl":"https://example.org/p.pdf","reviewEveryMonths":12}); r.status("policy drafted",s_,[200,201]); pid=pol.get("id"); r.status("policy drafted",s_,[200,201])
    s_,_=api(qa,"POST",f"{W}/policies/{pid}/edit",{"title":f"Procurement policy v2 {TAG}","category":"financial","summary":"How purchases are approved","documentUrl":"https://example.org/p.pdf","reviewEveryMonths":12}); r.status("edit",s_,200)
    s_,_=api(pr,"POST",f"{W}/policies/{pid}/publish",{}); r.status("cannot publish before approval",s_,[400,409])
    if w0: s_,_=api(qa,"POST",f"{W}/policies/{pid}/submit",{"definitionId":w0[0]["id"]}); r.status("submit to approval workflow",s_,200)
    else: r.check("approval workflow exists",False,str(wf)[:100])
    s_,j=api(qa,"GET",f"{W}/policies/{pid}"); r.status("detail",s_,200)
    visit(qa,"/admin/policy-approvals"); ok,miss,t=see(qa,f"Procurement policy v2 {TAG}"); r.check("screen lists the policy",ok,t[:250])
    # ROOT-030
    r=Row("ROOT-030")
    s_,_=api(pr,"POST",f"{W}/integrity/scan",{"days":30}); r.status("integrity scan",s_,200)
    s_,j=api(pr,"GET",f"{W}/integrity/summary"); r.status("summary",s_,200); s_,f=api(pr,"GET",f"{W}/integrity/findings"); r.status("findings",s_,200)
    s_,_=api(fin,"POST",f"/workflows/instances/{iid}/act",{"action":"approve"}); r.check("acting on a closed case refused",s_ in (400,403,409),str(s_))
    visit(pr,"/admin/chain-integrity"); ok,miss,t=see(pr,"integrity"); r.check("screen opens",ok,t[:150])
sys.exit(finish())
