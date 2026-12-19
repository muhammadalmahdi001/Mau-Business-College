"""Batch 27 - PA007 Scenario Management (platform level) + SX013 authoring entry points + the import path into an institution.

Platform administrators keep a shared library of scenario definitions: author a DRAFT, validate/analyse it, publish it (only if it has no structural
problems), release a new version, retire an old one. Institutions browse the PUBLISHED catalogue and import a scenario into their own register as a
DRAFT template (competency codes in the definition are matched to the institution's own competencies; unmatched codes are reported). From there the
normal template workflow applies (review -> publish by a second person -> runs), so an import never skips the institution's own approval.
Library rows are never edited once published; a change is a new version. Every step is audited.
"""

import json
from ..audit import record
from ..db import new_id, now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from ..scenarios_standard import STANDARD
from ..security import require, require_institution
from . import scenario_authoring as authoring

DOMAINS = ("ACCOUNTING", "SALES", "PROCUREMENT", "HR", "OPERATIONS", "AUDIT", "GENERAL")
DIFFICULTIES = ("EASY", "MEDIUM", "HARD")


class ScenarioLibraryService:
    def __init__(self, db, registers):
        self.db, self.reg = db, registers

    def _platform(self, actor):
        require(
            actor, "scenario.library.manage"
        )  # only holders of "*" (platform administrators) pass

    @staticmethod
    def _view(r, with_def=False):
        d = {
            k: r[k]
            for k in (
                "id",
                "key",
                "version_no",
                "title",
                "description",
                "domain",
                "difficulty",
                "status",
                "retired_reason",
                "created_at",
                "published_at",
            )
        }
        d["stages"] = len(json.loads(r["definition"]).get("stages", []))
        if with_def:
            d["definition"] = json.loads(r["definition"])
        return d

    def _row(self, key, version=None, status=None):
        q, a = "SELECT * FROM scenario_library WHERE key=?", [key]
        if version is not None:
            q, a = q + " AND version_no=?", a + [version]
        if status:
            q, a = q + " AND status=?", a + [status]
        r = self.db.one(q + " ORDER BY version_no DESC LIMIT 1", tuple(a))
        if not r:
            raise NotFound("library scenario")
        return r

    def _check(self, definition):
        if not isinstance(definition, dict):
            raise ValidationFailed("definition must be an object")
        problems = self.reg.validate_template(definition)
        return authoring.analyse(definition, problems)

    # ---- authoring (any staff: pure, nothing is stored) --------------------------------------------------------------
    def analyse_definition(self, actor, definition, seed=None):
        if (
            actor.role == "platform_admin"
        ):  # the shared library is written here: analysis stores nothing, so no institution is needed
            if getattr(actor, "limited", None):
                raise Forbidden(
                    "this session is limited to MFA enrolment; sign in again with your MFA code"
                )
        else:
            require_institution(actor)
            if actor.role not in ("institution_admin", "trainer", "assessor"):
                raise Forbidden("scenario authoring is for staff")
        out = {"analysis": self._check(definition)}
        if seed is not None and not out["analysis"]["problems"]:
            out["preview"] = authoring.preview(definition, seed)
        return out

    def preview_template(self, actor, template_id, seed):
        """Preview a template already in the institution's register with a seed."""
        t = self.reg.get(actor, template_id)
        if t["kind"] != "scenario_template":
            raise NotFound("record")
        d = t["data"]
        a = self._check(d)
        return {
            "analysis": a,
            "preview": authoring.preview(d, seed) if not a["problems"] else None,
        }

    # ---- platform side -------------------------------------------------------------------------------------------
    def create_entry(
        self,
        actor,
        key,
        title,
        description,
        domain,
        difficulty,
        definition,
        version_no=1,
    ):
        self._platform(actor)
        if (
            not isinstance(key, str)
            or not key.strip()
            or len(key) > 60
            or not all(c.isalnum() or c in "-_" for c in key.strip())
        ):
            raise ValidationFailed("key must be letters, digits, - or _")
        if domain not in DOMAINS or difficulty not in DIFFICULTIES:
            raise ValidationFailed(
                "domain or difficulty is not one of the allowed values"
            )
        if not (
            isinstance(title, str)
            and title.strip()
            and isinstance(description, str)
            and description.strip()
        ):
            raise ValidationFailed("title and description are required")
        self._check(definition)
        with self.db.tx():
            if self.db.one(
                "SELECT 1 x FROM scenario_library WHERE key=? AND version_no=?",
                (key.strip(), version_no),
            ):
                raise Conflict("that key and version already exist")
            lid = new_id()
            self.db.run(
                "INSERT INTO scenario_library(id,key,version_no,title,description,domain,difficulty,definition,status,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,'DRAFT',?,?)",
                (
                    lid,
                    key.strip(),
                    version_no,
                    title.strip(),
                    description.strip(),
                    domain,
                    difficulty,
                    json.dumps(definition, sort_keys=True),
                    actor.user_id,
                    now(),
                ),
            )
            record(
                self.db,
                actor,
                "scenario_library.create",
                "scenario_library",
                lid,
                {"key": key.strip(), "version": version_no},
            )
            return lid

    def update_entry(
        self, actor, key, version_no, definition=None, title=None, description=None
    ):
        self._platform(actor)
        r = self._row(key, version_no)
        if r["status"] != "DRAFT":
            raise Conflict("only a draft can be edited; release a new version instead")
        if definition is not None:
            self._check(definition)
        with self.db.tx():
            self.db.run(
                "UPDATE scenario_library SET definition=?,title=?,description=? WHERE id=?",
                (
                    json.dumps(definition, sort_keys=True)
                    if definition is not None
                    else r["definition"],
                    title or r["title"],
                    description or r["description"],
                    r["id"],
                ),
            )
            record(
                self.db,
                actor,
                "scenario_library.update",
                "scenario_library",
                r["id"],
                {},
            )

    def publish(self, actor, key, version_no):
        self._platform(actor)
        r = self._row(key, version_no)
        if r["status"] != "DRAFT":
            raise Conflict(f"entry is {r['status'].lower()}")
        a = self._check(json.loads(r["definition"]))
        if a["problems"]:
            raise Conflict("not publishable: " + "; ".join(a["problems"]))
        with self.db.tx():
            self.db.run(
                "UPDATE scenario_library SET status='PUBLISHED',published_at=? WHERE id=?",
                (now(), r["id"]),
            )
            record(
                self.db,
                actor,
                "scenario_library.publish",
                "scenario_library",
                r["id"],
                {"key": key, "version": version_no},
            )

    def new_version(self, actor, key):
        self._platform(actor)
        r = self._row(key)
        if r["status"] == "DRAFT":
            raise Conflict("the latest version is still a draft; edit it")
        return self.create_entry(
            actor,
            key,
            r["title"],
            r["description"],
            r["domain"],
            r["difficulty"],
            json.loads(r["definition"]),
            r["version_no"] + 1,
        )

    def retire(self, actor, key, version_no, reason):
        self._platform(actor)
        if not isinstance(reason, str) or not reason.strip():
            raise ValidationFailed("a reason is required")
        r = self._row(key, version_no)
        if r["status"] != "PUBLISHED":
            raise Conflict("only a published version can be retired")
        with self.db.tx():
            self.db.run(
                "UPDATE scenario_library SET status='RETIRED',retired_reason=? WHERE id=?",
                (reason.strip(), r["id"]),
            )
            record(
                self.db,
                actor,
                "scenario_library.retire",
                "scenario_library",
                r["id"],
                {"reason": reason.strip()},
            )

    def platform_list(self, actor, status=None):
        self._platform(actor)
        rows = self.db.all(
            "SELECT * FROM scenario_library"
            + (" WHERE status=?" if status else "")
            + " ORDER BY key, version_no",
            (status,) if status else (),
        )
        out = []
        for r in rows:
            v = self._view(r)
            v["imports"] = self.db.one(
                "SELECT COUNT(*) n FROM scenario_library_imports WHERE library_id=?",
                (r["id"],),
            )["n"]
            v["institutions"] = self.db.one(
                "SELECT COUNT(DISTINCT institution_id) n FROM scenario_library_imports WHERE library_id=?",
                (r["id"],),
            )["n"]
            out.append(v)
        return out

    def platform_overview(self, actor):
        """PA007: the whole estate - library entries, and the scenarios every institution actually has and runs."""
        self._platform(actor)
        lib = {
            r["status"]: r["n"]
            for r in self.db.all(
                "SELECT status, COUNT(*) n FROM scenario_library GROUP BY status"
            )
        }
        per = self.db.all(
            "SELECT i.id institution_id, i.name, "
            "(SELECT COUNT(*) FROM inst_records r WHERE r.institution_id=i.id AND r.kind='scenario_template') templates, "
            "(SELECT COUNT(*) FROM inst_records r WHERE r.institution_id=i.id AND r.kind='scenario_template' AND r.status='PUBLISHED') published, "
            "(SELECT COUNT(*) FROM inst_records r WHERE r.institution_id=i.id AND r.kind='scenario_run') runs, "
            "(SELECT COUNT(*) FROM inst_records r WHERE r.institution_id=i.id AND r.kind='scenario_run' AND r.status='COMPLETED') completed "
            "FROM institutions i ORDER BY i.name"
        )
        return {
            "library": {
                "DRAFT": lib.get("DRAFT", 0),
                "PUBLISHED": lib.get("PUBLISHED", 0),
                "RETIRED": lib.get("RETIRED", 0),
            },
            "imports": self.db.one("SELECT COUNT(*) n FROM scenario_library_imports")[
                "n"
            ],
            "institutions": per,
        }

    def install_standard(self, actor):
        """Loads the standard scenarios (TX013 tax audit, BM054 HR) as published library entries. Idempotent: existing key+version are left alone."""
        self._platform(actor)
        added = []
        for s in STANDARD:
            if self.db.one(
                "SELECT 1 x FROM scenario_library WHERE key=? AND version_no=1",
                (s["key"],),
            ):
                continue
            self.create_entry(
                actor,
                s["key"],
                s["title"],
                s["description"],
                s["domain"],
                s["difficulty"],
                s["definition"],
            )
            self.publish(actor, s["key"], 1)
            added.append(s["key"])
        return added

    # ---- institution side ----------------------------------------------------------------------------------------
    def catalogue(self, actor, domain=None, difficulty=None):
        require_institution(actor)
        if actor.role not in ("institution_admin", "trainer", "assessor", "qa"):
            raise Forbidden("the scenario library is for staff")
        rows = self.db.all(
            "SELECT * FROM scenario_library WHERE status='PUBLISHED' ORDER BY key, version_no"
        )
        latest = {}
        for r in rows:
            latest[r["key"]] = r
        return [
            self._view(r)
            for r in latest.values()
            if (not domain or r["domain"] == domain)
            and (not difficulty or r["difficulty"] == difficulty)
        ]

    def get_entry(self, actor, key, version=None):
        require_institution(actor)
        if actor.role not in ("institution_admin", "trainer", "assessor", "qa"):
            raise Forbidden("the scenario library is for staff")
        r = self._row(key, version, "PUBLISHED")
        return self._view(r, with_def=True)

    def import_entry(self, actor, key, version=None):
        """Creates a DRAFT scenario_template in the caller's institution. Needs the right to create templates (trainer / administrator)."""
        inst = require_institution(actor)
        r = self._row(key, version, "PUBLISHED")
        d = json.loads(r["definition"])
        codes = d.get("competencies", [])
        found, missing = [], []
        for c in codes:
            row = self.db.one(
                "SELECT id FROM competencies WHERE institution_id=? AND code=?",
                (inst, c),
            )
            (found if row else missing).append(row["id"] if row else c)
        data = {
            "title": r["title"],
            "description": r["description"],
            "domain": r["domain"],
            "difficulty": r["difficulty"],
            "variables": d.get("variables") or {},
            "stages": d["stages"],
            "competencies": found,
            "evidence_requirements": d.get("evidence_requirements", []),
            "team_mode": bool(d.get("team_mode")),
        }
        with self.db.tx():
            tid = self.reg.create(actor, "scenario_template", data)
            self.db.run(
                "INSERT INTO scenario_library_imports(id,library_id,institution_id,template_id,unmatched_competencies,imported_by,imported_at) VALUES(?,?,?,?,?,?,?)",
                (
                    new_id(),
                    r["id"],
                    inst,
                    tid,
                    json.dumps(missing),
                    actor.user_id,
                    now(),
                ),
            )
            record(
                self.db,
                actor,
                "scenario_library.import",
                "scenario_library",
                r["id"],
                {"template": tid, "unmatched": missing},
            )
        return {
            "template_id": tid,
            "library_version": r["version_no"],
            "unmatched_competency_codes": missing,
        }
