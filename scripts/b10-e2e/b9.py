"""B9 proof helpers: API calls from inside the logged-in Chromium page, result log, text assertions."""
import sys, json, os, re, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from h import *  # Sess, visit, act, autofill, rep, BASE
from datetime import date, timedelta

RESULTS = {}          # code -> {"ok": bool, "notes": [..]}
OUT = os.environ.get('B10_ROOT','/home/claude/b9/b6') + '/docs/b10-proof'
os.makedirs(OUT, exist_ok=True)

def iso(d=0):
    return (date.today() + timedelta(days=d)).isoformat()

def api(pg, method, path, body=None, headers=None):
    """fetch /api<path> from inside the page. The access token lives in memory only (B12 IAM-035), so it is obtained with the refresh cookie."""
    js = """async ([m,p,b,h])=>{
      const rt=async()=>{const r=await fetch('/api/auth/refresh',{method:'POST',headers:{'X-Requested-With':'mau'}});if(!r.ok)return null;const j=await r.json();window.__t=j.token;return j.token};
      const go=async(t)=>fetch('/api'+p,{method:m,headers:Object.assign({'content-type':'application/json',authorization:'Bearer '+t},h||{}),body:b===null?undefined:JSON.stringify(b)});
      let t=window.__t||await rt(); let r=await go(t);
      if(r.status===401){t=await rt(); if(t) r=await go(t);}
      const x=await r.text(); let j=x; try{j=JSON.parse(x)}catch(e){} return [r.status,j,r.headers.get('x-export-truncated'),r.headers.get('x-export-rows')]}"""
    s, j, tr, nr = pg.evaluate(js, [method, path, body, headers or {}])
    pg.last_headers = {'truncated': tr, 'rows': nr}
    return s, j

def rows(b):
    if isinstance(b, list): return b
    if isinstance(b, dict):
        for k in ('rows', 'items', 'data', 'list', 'results'):
            if isinstance(b.get(k), list): return b[k]
    return []

def user_id(pg, q, base='/registry-b3-governance'):
    s, j = api(pg, 'GET', f'{base}/people?q={q}')
    r = rows(j)
    return r[0]['id'] if r else None

class Row:
    """collects checks for one register code"""
    def __init__(self, code):
        self.code = code; self.notes = []; self.ok = True
        RESULTS[code] = self
    def check(self, name, cond, detail=''):
        self.notes.append(('PASS ' if cond else 'FAIL ') + name + (f' [{detail}]' if (detail and not cond) else ''))
        if not cond: self.ok = False
        return cond
    def status(self, name, got, want):
        want = want if isinstance(want, (list, tuple, set)) else [want]
        return self.check(name, got in want, f'got {got}, want {sorted(want)}')

def see(pg, *texts, wait=900):
    pg.wait_for_timeout(wait)
    t = pg.locator('main').inner_text()
    miss = [x for x in texts if x.lower() not in t.lower()]
    return not miss, miss, t

def clean_page(pg):
    pg.bad.clear(); pg.errs.clear()

def tab(pg, name):
    pg.get_by_role('tab', name=name, exact=True).click(); pg.wait_for_timeout(900)

def finish(extra=None):
    out = {c: {'ok': r.ok, 'notes': r.notes} for c, r in RESULTS.items()}
    n_ok = sum(1 for r in RESULTS.values() if r.ok)
    for c, r in sorted(RESULTS.items()):
        print(('OK   ' if r.ok else 'FAIL ') + c)
        for n in r.notes:
            if n.startswith('FAIL') or os.environ.get('V'): print('      ' + n)
    print(f'\n{n_ok}/{len(RESULTS)} rows passed')
    name = os.environ.get('PROOF_NAME', 'proof')
    path = f'{OUT}/{name}.json'
    old = {}
    if os.path.exists(path):
        try: old = json.load(open(path))
        except Exception: pass
    old.update(out)
    json.dump(old, open(path, 'w'), indent=1)
    return 0 if n_ok == len(RESULTS) else 1

def pick_person(pg, label, query):
    """drive the PersonPicker: type in the labelled box, click the matching person"""
    pg.get_by_label(label).first.fill(query); pg.wait_for_timeout(400)
    pg.locator("main ul li button").filter(has_text=query).first.click(); pg.wait_for_timeout(300)

def setv(pg, label, val, scope="main"):
    """set a labelled control whatever it is: select (by visible text containing val, else value), checkbox, or text"""
    el = pg.locator(scope).get_by_label(label).first
    tag = el.evaluate("e=>e.tagName+':'+(e.type||'')")
    if tag.startswith("SELECT"):
        opts = el.locator("option").all_inner_texts()
        m = [i for i, o in enumerate(opts) if str(val).lower() in o.lower()]
        if m: el.select_option(index=m[0])
        else: el.select_option(value=str(val))
    elif tag.endswith("checkbox"):
        el.set_checked(bool(val))
    else:
        el.fill(str(val))

def fillform(pg, mapping, scope="main"):
    for k, v in mapping.items(): setv(pg, k, v, scope)
