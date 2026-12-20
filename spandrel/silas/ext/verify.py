"""WEB020 External Information Verification - checks a claim against what retrieved sources actually say.

Method (lexical, transparent, no model involved in the verdict):
  1. the claim is reduced to its checkable parts: content words, numbers with units, dates, and polarity (negations);
  2. every sentence of every source is matched against the claim by weighted content-word overlap;
  3. a matching sentence *supports* the claim when its figures/dates agree and polarity agrees, *contradicts* it when it discusses the same thing with a different figure/date or
     the opposite polarity, and is *related* otherwise;
  4. stances are weighted by source reliability and freshness and by independence (several pages from one domain count as one voice);
  5. the verdict - supported, contradicted, mixed or insufficient - and its confidence follow from those weights, with the evidence quoted.

It cannot understand paraphrase it has no words for, nor detect claims that are wrong in the same way on every page it saw.  ``insufficient`` is the honest answer when evidence is thin.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

from .assess import NUM, SCALE, _norm_unit
from .common import clamp, registrable_domain, split_sentences, tokens

NEGATION = re.compile(r"(?i)\b(?:not|no|never|none|cannot|can't|won't|isn't|aren't|wasn't|weren't|doesn't|don't|didn't|without|neither|nor|hakuna|si)\b")
DEBUNK = re.compile(r"(?i)\b(?:false|untrue|myth|hoax|debunked|incorrect|misleading|fake|rumou?r|not\s+true|no\s+evidence)\b")
SUPPORT_CUES = re.compile(r"(?i)\b(?:confirmed|announced|stated|according to|approved|effective|official|gazetted|published)\b")


@dataclass
class ClaimParts:
    text: str
    words: set
    numbers: list
    negated: bool

    def to_dict(self) -> dict:
        return {"content_words": sorted(self.words), "numbers": [{"value": v, "unit": u} for v, u in self.numbers], "negated": self.negated}


def parse_claim(claim: str) -> ClaimParts:
    nums = []
    for m in NUM.finditer(claim):
        raw = m.group("num")
        val = float(raw.replace(",", ""))
        if re.fullmatch(r"(?:19|20)\d{2}", raw) and not m.group("unit") and not m.group("cur"):
            nums.append((val, "year"))
            continue
        unit_raw = (m.group("unit") or "").lower().replace(" ", "")
        nums.append((val * SCALE.get(unit_raw, 1), _norm_unit(m.group("cur"), m.group("unit"))))
    words = {t for t in tokens(claim) if not t.isdigit()}
    return ClaimParts(claim, words, nums, bool(NEGATION.search(claim)))


def _sentence_numbers(s: str) -> list[tuple[float, str]]:
    out = []
    for m in NUM.finditer(s):
        raw = m.group("num")
        val = float(raw.replace(",", ""))
        if re.fullmatch(r"(?:19|20)\d{2}", raw) and not m.group("unit") and not m.group("cur"):
            out.append((val, "year"))
            continue
        unit_raw = (m.group("unit") or "").lower().replace(" ", "")
        out.append((val * SCALE.get(unit_raw, 1), _norm_unit(m.group("cur"), m.group("unit"))))
    return out


def judge_sentence(parts: ClaimParts, sent: str) -> dict | None:
    st = set(tokens(sent))
    if not parts.words:
        return None
    overlap = len(parts.words & st) / len(parts.words)
    if overlap < 0.5 or len(parts.words & st) < 2:
        return None
    s_nums = _sentence_numbers(sent)
    stance, why = "related", "discusses the same subject"
    if parts.numbers:
        matched, clash = 0, 0
        for v, u in parts.numbers:
            same_unit = [x for x, uu in s_nums if uu == u or (not u and not uu)]
            if any(abs(x - v) <= 0.005 * max(abs(v), 1e-9) for x in same_unit):
                matched += 1
            elif same_unit:
                clash += 1
        if matched == len(parts.numbers):
            stance, why = "supports", "states the same figure(s)"
        elif clash:
            stance, why = "contradicts", "gives a different figure for the same thing"
    else:
        stance = "supports" if overlap >= 0.75 else "related"
        why = "states the same thing" if stance == "supports" else why
    neg_sent = bool(NEGATION.search(sent))
    if stance in ("supports", "related") and not parts.numbers and neg_sent != parts.negated and overlap >= 0.6:
        stance, why = "contradicts", "opposite polarity (one says 'not', the other does not)"
    if DEBUNK.search(sent) and overlap >= 0.6:
        stance, why = "contradicts", "the page describes this claim as false or misleading"
    return {"stance": stance, "overlap": round(overlap, 3), "sentence": sent[:260], "reason": why}


def verify_claim(claim: str, sources: list[dict]) -> dict:
    """``sources``: dicts with url, title, text and optional reliability, freshness (0-1), published_at."""
    parts = parse_claim(claim)
    evidence, by_domain = [], {}
    for s in sources:
        dom = registrable_domain((re.sub(r"^https?://", "", s.get("url", "")).split("/")[0]) or s.get("url", ""))
        weight = clamp(0.65 * float(s.get("reliability", 0.5)) + 0.35 * float(s.get("freshness", 0.5)))
        best: dict[str, dict] = {}
        for sent in split_sentences(s.get("text", ""), 20):
            j = judge_sentence(parts, sent)
            if j and (j["stance"] not in best or j["overlap"] > best[j["stance"]]["overlap"]):
                best[j["stance"]] = j
        for stance, j in best.items():
            ev = {"url": s.get("url"), "title": s.get("title"), "domain": dom, "published_at": s.get("published_at"), "weight": round(weight, 3), **j}
            evidence.append(ev)
        if best:
            top = "contradicts" if "contradicts" in best and (best["contradicts"]["overlap"] >= best.get("supports", {"overlap": 0})["overlap"] or "supports" not in best) else "supports" if "supports" in best else "related"
            cur = by_domain.get(dom)
            if cur is None or weight > cur[1]:
                by_domain[dom] = (top, weight)
    sup = sum(w for st, w in by_domain.values() if st == "supports")
    con = sum(w for st, w in by_domain.values() if st == "contradicts")
    n_sup = sum(1 for st, _ in by_domain.values() if st == "supports")
    n_con = sum(1 for st, _ in by_domain.values() if st == "contradicts")
    if sup == 0 and con == 0:
        verdict, conf, why = "insufficient", 0.0, "no retrieved source states or denies this claim in terms that could be matched"
    elif con == 0:
        verdict = "supported"
        conf = clamp(0.35 + 0.3 * sup + 0.1 * (n_sup - 1))
        why = f"{n_sup} independent source(s) state it"
        if n_sup == 1:
            conf = min(conf, 0.6)
            why += "; a single source is not corroboration"
    elif sup == 0:
        verdict = "contradicted"
        conf = clamp(0.35 + 0.3 * con + 0.1 * (n_con - 1))
        why = f"{n_con} independent source(s) give a different figure or deny it"
    else:
        verdict = "mixed"
        conf = clamp(0.3 + 0.2 * abs(sup - con))
        why = f"{n_sup} source(s) support and {n_con} contradict; check dates and the primary document"
        if sup > 1.6 * con and n_sup >= 2:
            verdict, why, conf = "mostly_supported", why + " (supporting sources outweigh)", clamp(0.3 + 0.2 * (sup - con))
        elif con > 1.6 * sup and n_con >= 2:
            verdict, why, conf = "mostly_contradicted", why + " (contradicting sources outweigh)", clamp(0.3 + 0.2 * (con - sup))
    evidence.sort(key=lambda e: (e["stance"] == "related", -e["weight"], -e["overlap"]))
    return {"claim": claim, "verdict": verdict, "confidence": round(conf, 3), "explanation": why, "parts": parts.to_dict(), "independent_sources": {"supporting": n_sup, "contradicting": n_con, "domains_considered": len(by_domain)},
            "evidence": evidence[:12], "limitations": "Lexical matching: paraphrases that share few words with the claim are missed, and sources that all repeat one error agree with each other. A 'supported' verdict means "
                                                      "retrieved sources say so, not that it is true."}
