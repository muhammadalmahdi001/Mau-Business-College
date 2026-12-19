import sys, json, glob
sys.path.insert(0,'/home/claude/e2e')
from crawl import *
HAVE={"SUPER_ADMIN","BOARD_MEMBER","PRINCIPAL","DEPUTY_PRINCIPAL","REGISTRAR","FINANCE_OFFICER","HR_OFFICER","QA_OFFICER","ICT_ADMIN","ADMISSIONS_OFFICER","EXAMINATION_OFFICER","DEPARTMENT_HEAD","PROGRAMME_COORDINATOR","TRAINER","COUNSELLOR","CAREER_OFFICER","ATTACHMENT_OFFICER","STUDENT","APPLICANT","ALUMNUS","EMPLOYER","AUDITOR","REGULATORY_INSPECTOR"}
# role to use per path (first allowed that exists), overridable via argv[2] json {path: role}
want=sys.argv[1].split(",")
over=json.loads(sys.argv[2]) if len(sys.argv)>2 else {}
pages=[]
for f in glob.glob(sys.argv[3] if len(sys.argv)>3 else '/home/claude/b8/b6/docs/b3-wiring/*.json'):
    for p in json.load(open(f)).get('pages',[]):
        if p['path'] in want or want==['all']:
            roles=[r for r in p['roles'] if r in HAVE]
            pages.append((over.get(p['path'], roles[0] if roles else 'PRINCIPAL'), p['path']))
with sync_playwright() as pw:
    s=Sess(pw)
    for who,path in pages:
        print("\n##",who,path)
        try: show(crawl(s,who,path))
        except Exception as e: print("  CRAWL ERR",str(e)[:120])
