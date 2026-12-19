import sys; sys.path.insert(0,'/home/claude/b8/b6/scripts/b9-e2e')
from b9 import *
G="/registry-b3-governance"; TAG=str(int(time.time()))[-6:]
with sync_playwright() as p:
    s=Sess(p); pr=s.ctx("PRINCIPAL"); qa=s.ctx("QA_OFFICER"); bm=s.ctx("BOARD_MEMBER"); au=s.ctx("AUDITOR")
    qid=user_id(pr,"qa_officer"); bid=user_id(pr,"board_member")
    # BRD-011 / BRD-021: draft via UI, submit, approve by a different person, library shows it
    r=Row("BRD-011"); r2=Row("BRD-021")
    visit(qa,"/admin/board-reports"); tab(qa,"New report")
    v=act(qa,"Save draft",over={"Title":f"Quality report {TAG}","Category":"quality","Period":"Term 3 2026","Summary":"Summary of quality assurance activity across the term for the board.","Link to the full report fi":"https://example.org/r.pdf"},scope="main")
    r.check("UI draft saved",v[0]=="ok" and any(c.startswith(("200","201")) for c in v[1]),str(v))
    s_,j=api(qa,"GET",f"{G}/reports"); rep=[x for x in rows(j) if TAG in str(x.get("title"))]
    r.check("draft in register",bool(rep))
    rid=rep[0]["id"] if rep else None
    s_,_=api(qa,"POST",f"{G}/reports/{rid}/submit",{}); r.status("submit",s_,200)
    s_,_=api(pr,"POST",f"{G}/reports/{rid}/decide",{"decision":"approve","note":"ok"}); r.status("principal approves",s_,200)
    s_,_=api(qa,"POST",f"{G}/reports/{rid}/decide",{"decision":"approve","note":"self"}); r.status("author cannot decide",s_,[403,409])
    s_,j=api(bm,"GET",f"{G}/reports/library"); r.check("board library lists it",TAG in json.dumps(j))
    visit(bm,"/admin/board-library"); ok,miss,_=see(bm,f"Quality report {TAG}"); r.check("board library screen shows it",ok,str(miss))
    visit(pr,"/admin/board-reports"); ok,miss,_=see(pr,f"Quality report {TAG}"); r.check("register screen shows it",ok)
    s_,j=api(qa,"POST",f"{G}/boundary/check",{"title":"Case","summary":"Student Amina Wanjiru (amina@example.org, 0712345678) failed unit MKT101 twice."})
    r2.check("boundary flags personal data",s_==200 and ("amina" in json.dumps(j).lower() or "email" in json.dumps(j).lower() or "problem" in json.dumps(j).lower() or "block" in json.dumps(j).lower()),json.dumps(j)[:150])
    s_,j=api(qa,"POST",f"{G}/boundary/check",{"title":"Admissions","summary":"Applications rose 12 percent across all programmes."}); r2.status("clean text passes",s_,200)
    s_,j=api(au,"GET",f"{G}/boundary/scans"); r2.check("scan log lists the saved report scan",s_==200 and "Quality report" in json.dumps(j),str(j)[:100])
    # BRD-016
    r=Row("BRD-016")
    visit(pr,"/admin/policy-reviews"); tab(pr,"Add a policy")
    pg_=pr; pg_.get_by_label("Policy name").fill(f"Fees policy {TAG}"); pick_person(pr,"Find a staff member","qa_officer"); pr.get_by_label("First review on").fill(iso(25))
    v=act(pr,"Add to schedule",over={},fill=False); r.check("UI schedules a review",any(c.startswith(("200","201")) for c in v[1]),str(v))
    s_,j=api(pr,"GET",f"{G}/policy-reviews"); r.check("on the board",f"Fees policy {TAG}" in json.dumps(j))
    s_,j2=api(pr,"POST",f"{G}/policy-reviews",{"policyTitle":f"Old policy {TAG}","ownerId":qid,"cycleMonths":12,"nextReviewAt":iso(-3)}); r.status("overdue review created",s_,[200,201])
    import subprocess
    env=dict(os.environ,DATABASE_URL="postgresql://postgres@localhost:5439/mau",PRISMA_PG_ADAPTER="1",JWT_SECRET="testsecret-testsecret-testsecret-1234")
    o=subprocess.run(["npx","tsx","scripts/b9-run-job.ts","gov-policy-review-service","dueReviewReminders"],cwd="/home/claude/b8/b6/backend",env=env,capture_output=True,text=True).stdout.strip().splitlines()[-1:]
    r.check("reminder job runs and sends",bool(o) and '"sent":' in o[0] and '"sent":0' not in o[0],str(o))
    s_,j=api(qa,"GET","/notifications/mine"); r.check("owner got the overdue notice",s_==200 and "Policy review overdue" in json.dumps(j),str(j)[:120])
    visit(pr,"/admin/policy-reviews"); ok,miss,_=see(pr,f"Old policy {TAG}"); r.check("schedule screen lists it",ok)
    # BRD-019 restricted
    r=Row("BRD-019")
    visit(pr,"/admin/restricted-reports"); tab(pr,"File a report")
    v=act(pr,"File report",over={"Title":f"Investigation UI {TAG}","Summary":"Findings of a confidential review.","Link to the file":"https://example.org/x.pdf"})
    r.check("UI files report",any(c.startswith(("200","201")) for c in v[1]),str(v))
    s_,j=api(pr,"POST",f"{G}/restricted",{"title":f"Investigation {TAG}","classification":"restricted","summary":"Findings of a confidential review.","fileUrl":"https://example.org/x.pdf"}); r.status("file restricted-class report",s_,[200,201])
    s_,j=api(pr,"GET",f"{G}/restricted"); it=[x for x in rows(j) if f"Investigation {TAG}"==str(x.get("title"))]; r.check("listed for principal",bool(it)); rid=it[0]["id"] if it else None
    s_,j=api(bm,"GET",f"{G}/restricted"); r.check("board member sees none before grant",f"Investigation {TAG}" not in json.dumps(j))
    s_,_=api(bm,"POST",f"{G}/restricted/{rid}/open",{}); r.status("open refused without grant",s_,[403,404])
    s_,_=api(pr,"POST",f"{G}/restricted/{rid}/grant",{"userId":bid,"reason":"Needed for the audit committee","days":7}); r.status("grant",s_,[200,201])
    s_,j=api(bm,"GET",f"{G}/restricted"); r.check("visible after grant",TAG in json.dumps(j))
    s_,_=api(bm,"POST",f"{G}/restricted/{rid}/open",{}); r.status("open after grant",s_,200)
    visit(pr,"/admin/restricted-reports"); ok,miss,_=see(pr,f"Investigation {TAG}"); r.check("screen shows it",ok)
    s_,j=api(pr,"GET",f"{G}/restricted/{rid}/readers"); r.check("readers log records the open",s_==200 and "BOARD" in json.dumps(j).upper() or "board" in json.dumps(j).lower(),str(j)[:120])
    # BRD-020
    r=Row("BRD-020")
    s_,j=api(pr,"POST","/registry-b2-governance/packs",{"title":f"Board pack {TAG}"}); pid=j.get("id") if isinstance(j,dict) else None
    api(pr,"POST",f"/registry-b2-governance/packs/{pid}/items",{"kind":"agenda","title":"Agenda","fileUrl":"https://example.org/agenda.pdf"})
    api(pr,"POST",f"/registry-b2-governance/packs/{pid}/items",{"kind":"paper","title":"Q1 report","fileUrl":"https://example.org/q1.pdf","confidential":True})
    s_,j=api(pr,"POST",f"/registry-b2-governance/packs/{pid}/publish",{}); r.status("publish",s_,200); print("publish:",s_,str(j)[:200])
    s_,j=api(bm,"GET",f"/registry-b2-governance/packs/{pid}/open"); r.status("board member opens",s_,200)
    s_,j=api(pr,"GET",f"{G}/board-access/packs/{pid}"); r.check("access summary lists the reader",s_==200 and "board" in json.dumps(j).lower(),str(j)[:160])
    visit(pr,"/admin/board-access"); ok,miss,t=see(pr,f"Board pack {TAG}"); r.check("screen lists the pack",ok,t[:200])
    # DIR-016
    r=Row("DIR-016")
    visit(pr,"/admin/regulatory-deadlines"); tab(pr,"Add a deadline")
    pr.get_by_label("Regulator").select_option(index=1); pr.get_by_label("What must be filed").fill(f"Annual return {TAG}"); pr.get_by_label("Due on").fill(iso(3)); pick_person(pr,"Find a staff member","qa_officer")
    v=act(pr,"Add deadline",fill=False); r.check("UI adds deadline",any(c.startswith(("200","201")) for c in v[1]),str(v))
    s_,j=api(pr,"GET",f"{G}/regulatory?status=open"); it=[x for x in rows(j) if TAG in json.dumps(x)]; r.check("on calendar",bool(it)); 
    s_,j=api(pr,"POST",f"{G}/regulatory/escalate",{}); r.status("escalate sweep",s_,200)
    s_,j=api(pr,"GET",f"{G}/regulatory?status=open"); r.check("band shows due-soon/overdue",any(k in json.dumps(j).lower() for k in ("soon","due_soon","overdue","band")),str(j)[:150])
    visit(pr,"/admin/regulatory-deadlines"); ok,miss,_=see(pr,f"Annual return {TAG}"); r.check("screen shows it",ok)
    if it:
        s_,_=api(pr,"POST",f"{G}/regulatory/{it[0]['id']}/close",{"to":"submitted","note":"Filed online"}); r.status("close as filed",s_,200)
        s_,j=api(pr,"GET",f"{G}/regulatory/{it[0]['id']}/history"); r.check("history kept",s_==200 and len(rows(j))>=1)
    # DIR-024
    r=Row("DIR-024")
    visit(pr,"/admin/performance-targets"); tab(pr,"Scorecard")
    s_,j=api(pr,"GET",f"{G}/performance/metrics"); ms=rows(j); r.check("metrics catalogue",s_==200 and len(ms)>0)
    s_,j=api(pr,"POST",f"{G}/performance/refresh",{"year":date.today().year}); r.status("refresh live",s_,200)
    s_,j=api(pr,"GET",f"{G}/performance?year={date.today().year}"); r.check("scorecard readable",s_==200)
    tab(pr,"Set a target")
    pick_person(pr,"Find a staff member","qa_officer")
    v=act(pr,"Save target",over={"Name":f"Pass rate {TAG}","Short code":"pr_"+TAG,"Target":"80"}); r.check("UI sets target",any(c.startswith(("200","201")) for c in v[1]),str(v))
    tab(pr,"Scorecard"); ok,miss,_=see(pr,f"Pass rate {TAG}"); r.check("scorecard shows the target",ok,str(miss))
sys.exit(finish())
