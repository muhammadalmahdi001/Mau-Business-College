"""Shared seeding for batch 49 tests: a competency with a two-criterion rubric and a submitted attempt by a given student."""


def seed_attempt(h, tag, student=None):
    v, w = h.v, h.w
    prog = v.platform.create_programme(w["admin"], "P" + tag, "Programme " + tag)
    unit = v.platform.create_unit(w["admin"], prog, "U" + tag, "Unit " + tag)
    comp = v.competency.create_competency(
        w["admin"], unit, "C" + tag, "Competency " + tag
    )
    v.assessment.create_rubric(
        w["admin"],
        comp,
        "R",
        [
            {"id": "d", "description": "Differences"},
            {"id": "a", "description": "Adjustments"},
        ],
        max_attempts=3,
    )
    s = student or w["student"]
    ev = v.competency.capture_evidence(
        s,
        comp,
        "Work " + tag,
        "Matched the cashbook to the statement " + tag,
        "SCENARIO_ACTIVITY",
        "scenario:t49/" + tag,
    )
    att = v.assessment.submit(s, ev)
    return comp, (att["id"] if isinstance(att, dict) else att), ev
