"""B9: open every page in the given wiring jsons in Chromium as its first allowed role; report failures."""
import sys, json, glob
sys.path.insert(0,'/home/claude/e2e')
from h import *
files = sys.argv[1:] or glob.glob('/home/claude/b8/b6/docs/b3-wiring/*.json')
pages=[]
for f in files:
    d=json.load(open(f))
    for p in d.get('pages',[]):
        pages.append((p.get('roles') or ['PRINCIPAL'], p['path'], p.get('label','')))
HAVE={"SUPER_ADMIN","BOARD_MEMBER","PRINCIPAL","DEPUTY_PRINCIPAL","REGISTRAR","FINANCE_OFFICER","HR_OFFICER","QA_OFFICER","ICT_ADMIN","ADMISSIONS_OFFICER","EXAMINATION_OFFICER","DEPARTMENT_HEAD","PROGRAMME_COORDINATOR","TRAINER","COUNSELLOR","CAREER_OFFICER","ATTACHMENT_OFFICER","STUDENT","APPLICANT","ALUMNUS","EMPLOYER","AUDITOR","REGULATORY_INSPECTOR"}
with sync_playwright() as pw:
    s=Sess(pw); ctxs={}
    for roles,path,label in pages:
        res=None
        for role in [r for r in roles if r in HAVE]:
            if role not in ctxs: ctxs[role]=s.ctx(role)
            pg=ctxs[role]
            try: t=visit(pg,path,None,900)
            except Exception as e: res=("ERR",role,str(e)[:80]); continue
            ok = pg.url.endswith(path.split('?')[0]) and not pg.bad and not pg.errs
            res=("OK  " if ok else "FAIL",role,f"len {len(t)} bad {pg.bad[:3]} errs {pg.errs[:2]}"+("" if pg.url.endswith(path) else " redirected "+pg.url.replace(BASE,"")))
            if ok: break
        print(res[0],path,res[1],res[2] if res else "")
