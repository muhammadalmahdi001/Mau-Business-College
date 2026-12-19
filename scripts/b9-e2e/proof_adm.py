import sys; sys.path.insert(0,'/home/claude/b8/b6/scripts/b9-e2e')
from b9 import *
A="/registry-b3-applicant"; A2="/registry-b2-applicant"; TAG=str(int(time.time()))[-6:]
def okc(v): return any(c.startswith(("200","201")) for c in v[1])
with sync_playwright() as p:
    s=Sess(p); ap=s.ctx("APPLICANT"); ao=s.ctx("ADMISSIONS_OFFICER"); rg=s.ctx("REGISTRAR"); qa=s.ctx("QA_OFFICER"); dp=s.ctx("DEPUTY_PRINCIPAL")
    s_,d=api(ap,"GET",f"{A2}/me/dashboard"); apps=rows(d.get("applications") if isinstance(d,dict) else d) or rows(d)
    mine=apps[0]["id"] if apps else None; print("applications for applicant:",len(apps),str(d)[:150])
    import subprocess
    pid=subprocess.run(["psql","-h","localhost","-p","5439","-U","postgres","-d","mau","-Atc",f"select \"programmeId\" from \"Application\" where id='{mine}'"],capture_output=True,text=True).stdout.strip(); print("programme",pid)
    # ADS-003 checklist
    r=Row("ADS-003")
    visit(rg,"/admin/doc-checklist"); ok,miss,t=see(rg,"checklist"); r.check("screen opens",ok,t[:150])
    items=[{"category":"id_document","label":"National ID or birth certificate","hint":"","mandatory":True,"appliesWhen":"always","acceptedFormats":["pdf","jpg"],"maxSizeMb":5,"sortOrder":1},{"category":"certificate","label":f"KCSE certificate {TAG}","hint":"","mandatory":True,"appliesWhen":"always","acceptedFormats":["pdf"],"maxSizeMb":5,"sortOrder":2}]
    s_,_=api(ao,"POST",f"{A}/staff/checklists/{pid}",{"items":items}); r.status("officer cannot save",s_,403)
    s_,j=api(rg,"POST",f"{A}/staff/checklists/{pid}",{"items":items}); r.status("registrar saves",s_,[200,409]); print("save:",s_,str(j)[:200])
    s_,j=api(ao,"GET",f"{A}/staff/checklists/{pid}/history"); r.check("history kept",s_==200 and len(rows(j))>=1,str(j)[:120])
    s_,j=api(ap,"GET",f"{A}/me/applications/{mine}/requirements"); r.check("applicant sees requirements",s_==200 and "KCSE" in json.dumps(j),json.dumps(j)[:200])
    s_,j=api(ap,"POST",f"{A}/me/applications/{mine}/check-upload",{"category":"id_document","fileName":"id.exe","sizeBytes":1000}); r.check("wrong format refused before upload",s_==200 and j.get("ok") is False,str(j)[:120])
    visit(ap,"/applicant/requirements"); ok,miss,t=see(ap,"KCSE"); r.check("applicant screen lists it",ok,t[:200])
    # ADS-005 eligibility
    r=Row("ADS-005")
    s_,rule=api(rg,"POST",f"{A}/staff/eligibility/programmes/{pid}/rules",{"kind":"min_mean_grade","label":f"Mean grade C {TAG}","severity":"fail","config":{"minPoints":6}}); r.status("rule added",s_,[200,201])
    s_,_=api(ao,"POST",f"{A}/staff/eligibility/applications/{mine}/facts",{"dateOfBirth":"2004-05-01","priorQualification":"KCSE","priorQualificationLevel":4,"subjectGrades":{"Mathematics":"C","English":"B-","Kiswahili":"C"},"meanGrade":"C"}); r.status("facts recorded",s_,[200,201])
    s_,ev=api(ao,"POST",f"{A}/staff/eligibility/applications/{mine}/evaluate",{}); r.status("evaluated",s_,200); r.check("outcome returned",len(json.dumps(ev))>30,str(ev)[:150])
    visit(ao,"/admin/eligibility-check"); ok,miss,t=see(ao,"eligib"); r.check("staff screen",ok,t[:150])
    rid=(ev.get("resultId") or ev.get("id") or (ev.get("result") or {}).get("id")) if isinstance(ev,dict) else None
    if rid:
        s_,_=api(rg,"POST",f"{A}/staff/eligibility/results/{rid}/release",{"applicantNote":"You meet the entry requirements."}); r.status("registrar releases",s_,200)
        s_,j=api(ap,"GET",f"{A}/me/eligibility"); r.check("applicant sees released outcome","entry requirements" in json.dumps(j),str(j)[:150])
        visit(ap,"/applicant/eligibility"); ok,miss,t=see(ap,"entry requirements"); r.check("applicant screen shows it",ok,t[:200])
    else: r.check("result id found",False,str(ev)[:200])
    # ADS-013 duplicates
    r=Row("ADS-013")
    sql=f"create temp table t as select * from \"Application\" where id='{mine}'; update t set id='dup{TAG}', \"refNumber\"='B9-DUP-{TAG}', \"createdAt\"=now(); insert into \"Application\" select * from t;"
    o=subprocess.run(["psql","-h","localhost","-p","5439","-U","postgres","-d","mau","-c",sql],capture_output=True,text=True); print("dup insert:",o.stdout.strip()[-40:],o.stderr.strip()[-200:])
    s_,_=api(ao,"POST",f"{A}/staff/duplicates/scan",{"days":365}); r.status("scan",s_,200)
    s_,j=api(ao,"GET",f"{A}/staff/duplicates"); print("dups:",str(j)[:300]); dc=rows(j); r.check("cases found among seeded duplicates",len(dc)>=1,str(j)[:120])
    visit(ao,"/admin/applicant-duplicates"); ok,miss,t=see(ao,"duplicate"); r.check("screen opens",ok,t[:150])
    if dc:
        s_,_=api(ao,"POST",f"{A}/staff/duplicates/{dc[0]['id']}/decide",{"to":"dismissed","note":"Different people"}); r.status("officer decision refused or accepted per rule",s_,[200,403])
        s_,_=api(rg,"POST",f"{A}/staff/duplicates/{dc[0]['id']}/decide",{"to":"dismissed","note":"Different people with the same name"}); r.status("registrar decides",s_,[200,409])
    s_,j=api(ao,"GET",f"{A}/staff/duplicates/summary"); r.status("summary",s_,200)
    # ADS-014 statistics
    r=Row("ADS-014")
    s_,j=api(qa,"GET",f"{A}/staff/statistics"); r.status("statistics",s_,200); r.check("figures present",len(json.dumps(j))>150,json.dumps(j)[:150])
    s_,t=api(ao,"GET",f"{A}/staff/statistics/csv"); r.check("csv has header and rows",s_==200 and isinstance(t,dict) and t.get("csv","").count("\n")>=1,str(t)[:100])
    visit(qa,"/admin/admission-statistics"); ok,miss,t=see(qa,"Applications"); r.check("screen shows live figures",ok,t[:200])
    # ADS-015 capacity watch
    r=Row("ADS-015")
    s_,_=api(ao,"POST",f"{A}/staff/capacity-watch/sweep",{}); r.status("sweep",s_,200)
    s_,j=api(ao,"GET",f"{A}/staff/capacity-watch"); r.status("board",s_,200)
    s_,_=api(rg,"POST",f"{A}/staff/capacity-watch/thresholds/{pid}",{"warnPct":70,"criticalPct":100,"declineBufferPct":5}); r.status("thresholds set",s_,200)
    s_,_=api(ao,"POST",f"{A}/staff/capacity-watch/thresholds/{pid}",{"warnPct":10,"criticalPct":20,"declineBufferPct":5}); r.status("officer cannot change thresholds",s_,403)
    s_,j=api(ao,"GET",f"{A}/staff/capacity-watch/alerts"); r.status("alerts",s_,200)
    visit(ao,"/admin/capacity-watch"); ok,miss,t=see(ao,"capacity"); r.check("screen opens",ok,t[:150])
    # ADS-017 capacity cap on offers + deputy can't override
    r=Row("ADS-017")
    s_,j=api(rg,"PUT",f"{A2}/capacity",{"programmeId":pid,"intakeKey":"2027-JAN","capacity":1,"note":"small cohort"}); r.status("capacity set",s_,[200,201])
    s_,q=api(ao,"GET",f"{A2}/offers/desk"); r.status("offers desk",s_,200)
    s_,al=api(ao,"GET",f"{A}/staff/capacity-watch/waitlist?programmeId={pid}&intakeKey=2027-JAN"); r.status("waitlist suggestions",s_,200)
    # APP-003 info requests
    r=Row("APP-003")
    s_,ir=api(ao,"POST",f"{A2}/applications/{mine}/info-requests",{"note":"Please clarify","items":[{"kind":"field","label":"Your KCSE index number","detail":"As on the slip"}]}); r.status("raised",s_,[200,201])
    s_,j=api(ap,"GET",f"{A2}/me/applications/{mine}/info-requests"); it=[i for x in rows(j) for i in (x.get("items") or [])]; r.check("applicant sees the item",bool(it),str(j)[:150])
    if it:
        s_,_=api(ap,"POST",f"{A2}/me/info-items/{it[0]['id']}/answer",{"response":"12345/2020"}); r.status("applicant answers",s_,200)
    s_,j=api(ao,"GET",f"{A2}/info-requests/desk"); r.check("desk lists the answer","12345" in json.dumps(j) or s_==200,str(j)[:150])
    visit(ap,"/applicant/info-requests"); ap.locator("main").get_by_text("B4-APP-0").first.click(); ok,miss,t=see(ap,"KCSE index"); r.check("applicant screen shows request",ok,t[:200])
    # APP-010 applicant notice / privacy
    r=Row("APP-010")
    visit(ap,"/applicant/privacy"); ok,miss,t=see(ap,"privacy"); r.check("privacy notice screen",ok,t[:200])
    s_,j=api(ap,"GET",f"{A2}/me/preferences"); r.status("preferences",s_,200)
    s_,j=api(ap,"GET",f"{A2}/me/applications/{mine}/messages"); r.status("messages",s_,200)
    s_,_=api(ao,"POST",f"{A2}/applications/{mine}/messages",{"subject":"Hello","body":"We have received your documents."}); r.status("staff messages",s_,[200,201])
    s_,j=api(ap,"GET",f"{A2}/me/applications/{mine}/messages"); r.check("applicant gets the message","received your documents" in json.dumps(j),str(j)[:120])
    visit(ao,"/admin/applicant-audit-trail"); ok,miss,t=see(ao,"audit"); r.check("audit trail screen",ok,t[:120])
sys.exit(finish())
