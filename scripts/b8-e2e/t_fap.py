import json, subprocess, urllib.request, time
PW="B4-smoke-Password-2026!"; B="http://localhost:4040/api"
def sql(q): return subprocess.run(["su","postgres","-c","psql -p 5439 -d mau -At"],input=q.replace('\\"','"'),capture_output=True,text=True).stdout.strip().split("\n")[0] if q else ""
def call(method,path,body=None,tok=None):
    req=urllib.request.Request(B+path,method=method,data=json.dumps(body).encode() if body is not None else None,headers={"content-type":"application/json",**({"authorization":"Bearer "+tok} if tok else {})})
    try:
        r=urllib.request.urlopen(req); return r.status,json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e: return e.code,json.loads(e.read() or b"{}")
def login(email): return call("POST","/auth/login",{"email":email,"password":PW})[1]["token"]
row=sql('select c.id, c."unitId" from "Course" c where c."unitId" is not null limit 1'); cid,uid=row.split("|"); print("course",cid)
sid=sql("select s.id from \\\"Student\\\" s join \\\"User\\\" u on u.id=s.\\\"userId\\\" where u.email='alumnus2@b4.test'")
sql(f"delete from \\\"Enrollment\\\" where \\\"studentId\\\"='{sid}' and \\\"courseId\\\"='{cid}'")
sql(f"insert into \\\"Enrollment\\\"(id,\\\"studentId\\\",\\\"courseId\\\",\\\"unitId\\\",semester) values ('enr-fap-test','{sid}','{cid}','{uid}','S1') on conflict do nothing")
sql(f"delete from \\\"Invoice\\\" where id='inv-fap-test'")
sql(f"insert into \\\"Invoice\\\"(id,\\\"studentId\\\",semester,\\\"amountDue\\\",\\\"amountPaid\\\",\\\"dueDate\\\") values ('inv-fap-test','{sid}','S1',10000,0, now() - interval '40 days')")
reg,prin,stu=login("registrar@b4.test"),login("principal@b4.test"),login("alumnus2@b4.test")
print("1 before policy  ->",call("GET",f"/courses/{cid}",tok=stu)[0])
pol={"name":"B8 live gate","scope":"institution","scopeRef":None,"activities":["view_content"],"minPaidPercent":50,"graceDays":7,"allowPlan":False,"allowSponsored":False,"action":"block","priority":50,"effectiveFrom":time.strftime("%Y-%m-%dT00:00:00.000Z",time.gmtime(time.time()-86400)),"effectiveTo":None}
s,b=call("POST","/registry-b7-tvc/access-policy",pol,reg); print("create",s,b); pid=b.get("id")
print("submit",call("POST",f"/registry-b7-tvc/access-policy/{pid}/submit",{},reg)[0]); print("approve",call("POST",f"/registry-b7-tvc/access-policy/{pid}/decide",{"approve":True,"note":""},prin)[0])
s,b=call("GET",f"/courses/{cid}",tok=stu); print("2 unpaid, policy active ->",s,b.get("code"),str(b.get("message"))[:90])
sql("update \\\"Invoice\\\" set \\\"amountPaid\\\"=10000 where id='inv-fap-test'")
s,b=call("GET",f"/courses/{cid}",tok=stu); print("3 paid in full ->",s)
sql("update \\\"Invoice\\\" set \\\"amountPaid\\\"=0 where id='inv-fap-test'")
print("decisions logged:",sql("select outcome,count(*) from \\\"B7AccessDecision\\\" where simulated=false group by 1"))
print("4 retire policy",call("POST",f"/registry-b7-tvc/access-policy/{pid}/retire",{},prin)[0], "-> after retire:",call("GET",f"/courses/{cid}",tok=stu)[0])
