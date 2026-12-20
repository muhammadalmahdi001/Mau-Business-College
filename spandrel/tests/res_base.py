"""Shared fixture for RES tests: users, a project with five realistic sources, helpers."""
from __future__ import annotations
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from tests.doc_base import DocBase

SOURCES = {
    "mwangi2021": ({"title": "Mobile money and SACCO lending in Kenya", "authors": ["Peter Mwangi", "Mary Otieno"], "year": "2021", "type": "journal", "container": "Journal of Finance and Economics", "doi": "10.1234/jfe.2021.11", "publisher": "Emerald Publishing"},
                   "Abstract. This study examines mobile money and SACCO lending in Kenya. Keywords: sacco, mobile money. We conducted a cross-sectional survey of 384 respondents using a structured questionnaire. Respondents were selected by stratified random sampling "
                   "using the Cochran formula. The questionnaire was pre-tested and Cronbach alpha was 0.82. The response rate was 78%. Findings show that mobile money use increased by 35% among SACCO members between 2015 and 2020. SACCO membership was positively associated with "
                   "savings (r = 0.42, p < 0.01). Regression analysis was used to control for age. One limitation is the use of self-reported data. Further research should examine rural counties. References\nKamau (2019), Otieno (2018), Wanjiru (2017), Achieng (2016), Njoroge (2015), Mutua (2014), Karanja (2013), Odhiambo (2012)."),
    "otieno2018": ({"title": "Experiences of SACCO members with mobile money", "authors": ["Mary Otieno"], "year": "2018", "type": "journal", "container": "African Journal of Business", "doi": "10.5678/ajb.2018.4"},
                   "This study explores the experiences of SACCO members in Nakuru. We conducted semi-structured interviews with 18 participants selected through purposive sampling until saturation. Interviews were audio-recorded and transcribed, and thematic analysis was used. "
                   "The researchers reported informed consent and confidentiality. Mobile money use increased by 12% among SACCO members in the sample. Members said that mobile money improved convenience. Triangulation and member checking improved credibility. "
                   "A limitation is that the findings cannot be generalised. Future research should test these findings with larger samples."),
    "kamau2023": ({"title": "Financial literacy training and household savings: a randomised trial", "authors": ["John Kamau"], "year": "2023", "type": "journal", "container": "Journal of Development Studies", "doi": "10.9999/jds.2023.7"},
                  "We conducted a randomised controlled trial in which 240 households were randomly assigned to treatment and control groups. Allocation was concealed and outcome assessors were blinded. Financial literacy training significantly improved household savings (p < 0.01). "
                  "Attrition was reported and intention-to-treat analysis was used. The sample size was justified by a power calculation. Savings increased by 22% in the treatment group. The trial was pre-registered. A limitation is the short follow-up. More research should examine long-term effects."),
    "njeri2015": ({"title": "Training programmes and savings among micro-entrepreneurs", "authors": ["Grace Njeri"], "year": "2015", "type": "journal", "container": "East African Review", "doi": "10.4321/ear.2015.2"},
                  "This cross-sectional survey of 150 respondents examined training and savings among micro-entrepreneurs in Thika. Financial literacy training did not significantly improve household savings (p = 0.21). The questionnaire was administered to a convenience sample. "
                  "Savings decreased by 5% in the training group. Regression analysis was used. A limitation is the convenience sampling. Further research should use probability samples."),
    "achieng2019": ({"title": "Digital lending and over-indebtedness in Nairobi", "authors": ["Susan Achieng", "David Kimani"], "year": "2019", "type": "journal", "container": "Journal of Consumer Finance", "doi": "10.1111/jcf.2019.5"},
                    "We used a mixed-methods design combining a survey of 300 respondents and in-depth interviews. Digital lending increased indebtedness among young borrowers in Nairobi. Mobile money use increased by 35% among borrowers. "
                    "Thematic analysis of interviews showed stress. Cronbach alpha was 0.79. A limitation is self-reported income. Future research should examine repayment behaviour."),
}


class ResBase(DocBase):
    def setUp(self):
        super().setUp()
        self.res = self.app.res
        self.s3 = None
        self.pid = None

    def project(self, who="student", title="Mobile money and SACCO savings in Kenya", **kw):
        r = self.c[who].post("/res/projects", {"title": title, "description": "Effect of mobile money on savings among SACCO members", "discipline": "finance", **kw})
        self.assertEqual(r["status"], 201, r["json"])
        return r["json"]["data"]["id"]

    def add_sources(self, pid, who="student", keys=None):
        out = {}
        for k in keys or SOURCES:
            meta, text = SOURCES[k]
            r = self.c[who].post(f"/res/projects/{pid}/sources", {"source": meta, "text": text})
            self.assertEqual(r["status"], 201, r["json"])
            out[k] = r["json"]["data"]
        return out

    def rich_project(self, who="student", analysed=True):
        pid = self.project(who)
        srcs = self.add_sources(pid, who)
        for s in srcs.values():
            self.ok(self.c[who].post(f"/res/projects/{pid}/sources/{s['id']}/evidence/extract", {}))
        if analysed:
            self.ok(self.c[who].post(f"/res/projects/{pid}/literature/analyze-all", {}))
            self.ok(self.c[who].post(f"/res/projects/{pid}/literature/themes", {"k": 2}))
        return pid, srcs


class ScholarServer:
    """Local HTTP double of the Crossref and OpenAlex JSON APIs (used to exercise the real provider code over HTTP)."""

    def __init__(self):
        outer = self
        self.requests, self.fail = [], False

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def do_GET(self):
                outer.requests.append(self.path)
                if outer.fail:
                    self.send_response(503); self.end_headers(); return
                if self.path.startswith("/works?query="):
                    body = {"message": {"items": [{"title": ["SACCO lending and household growth"], "author": [{"given": "Peter", "family": "Mwangi"}], "issued": {"date-parts": [[2022]]}, "container-title": ["Journal of Finance"], "DOI": "10.1234/jf.2022.5", "URL": "https://doi.org/10.1234/jf.2022.5",
                                                          "type": "journal-article", "is-referenced-by-count": 40, "abstract": "<jats:p>Study of SACCO lending and growth.</jats:p>"},
                                                         {"title": ["Mobile money and savings"], "author": [{"given": "Mary", "family": "Otieno"}], "issued": {"date-parts": [[2019]]}, "container-title": ["Review of Economics"], "DOI": "10.2222/re.2019.1", "type": "journal-article", "is-referenced-by-count": 5}]}}
                elif self.path.startswith("/works?search="):
                    body = {"results": [{"title": "SACCO lending and household growth", "display_name": "SACCO lending and household growth", "doi": "https://doi.org/10.1234/jf.2022.5", "publication_year": 2022, "cited_by_count": 41, "type": "article",
                                         "authorships": [{"author": {"display_name": "Peter Mwangi"}}], "primary_location": {"source": {"display_name": "Journal of Finance"}, "landing_page_url": "https://x.org/1"}, "open_access": {"is_oa": True},
                                         "abstract_inverted_index": {"SACCO": [0], "lending": [1], "improves": [2], "growth": [3]}}]}
                elif self.path.startswith("/works/10.1234"):
                    body = {"message": {"title": ["SACCO lending and household growth"]}}
                else:
                    self.send_response(404); self.end_headers(); return
                data = json.dumps(body).encode()
                self.send_response(200); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(data))); self.end_headers(); self.wfile.write(data)
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.url = f"http://127.0.0.1:{self.httpd.server_port}"
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def close(self):
        self.httpd.shutdown(); self.httpd.server_close()
