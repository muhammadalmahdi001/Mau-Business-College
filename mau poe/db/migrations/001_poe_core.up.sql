-- MEASUR PoE subsystem - migration 001 (UP). PostgreSQL. ADDITIVE ONLY: creates poe_* objects; touches no existing table.
-- ASSUMPTION: host IDs (users, students, programmes, units) are referenced by value without FKs here because the host schema was not supplied.
--             Apply 002_host_foreign_keys.template.sql after adapting table names. NOT executed against a real database in Batch 1.
BEGIN;
CREATE SCHEMA IF NOT EXISTS poe;

CREATE TABLE poe.portfolio (
  id               text PRIMARY KEY,                         -- POE-CORE-003 format
  learner_id       text NOT NULL,
  registration_no  text NOT NULL,
  programme_id     text NOT NULL,
  qualification_id text NOT NULL,
  level            text,
  curriculum_version text NOT NULL,
  template_id      text, template_version text,
  state            text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','active','submitted','under_review','returned','verified','archived','withdrawn')),
  assessor_id      text,
  assembly_version integer NOT NULL DEFAULT 1,
  reopen_count     integer NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  row_version      integer NOT NULL DEFAULT 1                 -- optimistic concurrency
);
CREATE INDEX poe_portfolio_learner_idx ON poe.portfolio (learner_id);
CREATE INDEX poe_portfolio_queue_idx ON poe.portfolio (state, assessor_id) WHERE state IN ('submitted','under_review');
CREATE UNIQUE INDEX poe_portfolio_one_active_per_programme ON poe.portfolio (learner_id, programme_id, qualification_id) WHERE state NOT IN ('archived','withdrawn'); -- relax for POE-CORE-002 programmes

CREATE TABLE poe.portfolio_unit (portfolio_id text NOT NULL REFERENCES poe.portfolio(id), unit_id text NOT NULL, PRIMARY KEY (portfolio_id, unit_id));

CREATE TABLE poe.evidence (
  id text PRIMARY KEY, portfolio_id text NOT NULL REFERENCES poe.portfolio(id), learner_id text NOT NULL,
  title text NOT NULL, kind text NOT NULL, source text NOT NULL, simulated boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','staged','submitted','accepted','returned','rejected','withdrawn','superseded','expired')),
  collected_at timestamptz NOT NULL, submitted_at timestamptz, valid_until timestamptz,
  individual boolean, contribution_statement text, alt_text text, current_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX poe_evidence_portfolio_idx ON poe.evidence (portfolio_id, status);
CREATE TABLE poe.evidence_tag (evidence_id text REFERENCES poe.evidence(id), tag text, PRIMARY KEY (evidence_id, tag));

CREATE TABLE poe.evidence_version (
  evidence_id text NOT NULL REFERENCES poe.evidence(id), version_no integer NOT NULL, supersedes_version integer,
  storage_key text NOT NULL, mime text NOT NULL, size_bytes bigint NOT NULL CHECK (size_bytes > 0), sha256 char(64) NOT NULL,
  uploaded_by text NOT NULL, uploaded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (evidence_id, version_no)
);
CREATE INDEX poe_evidence_version_hash_idx ON poe.evidence_version (sha256);   -- duplicate detection (POE-QUAL-009)

CREATE TABLE poe.criterion_mapping (
  evidence_id text NOT NULL REFERENCES poe.evidence(id), criterion_id text NOT NULL,
  valid_from timestamptz NOT NULL DEFAULT now(), valid_to timestamptz, approved_by text,
  PRIMARY KEY (evidence_id, criterion_id, valid_from)
);
CREATE UNIQUE INDEX poe_mapping_open_uq ON poe.criterion_mapping (evidence_id, criterion_id) WHERE valid_to IS NULL;
CREATE INDEX poe_mapping_criterion_idx ON poe.criterion_mapping (criterion_id) WHERE valid_to IS NULL;

CREATE TABLE poe.submission_snapshot (
  portfolio_id text NOT NULL REFERENCES poe.portfolio(id), submission_no integer NOT NULL, content_sha256 char(64) NOT NULL,
  manifest jsonb NOT NULL, frozen_at timestamptz NOT NULL, submitted_by text NOT NULL, receipt_no text NOT NULL UNIQUE,
  PRIMARY KEY (portfolio_id, submission_no)
);

CREATE TABLE poe.decision (            -- append-only: corrections are new rows (POE-VER-024)
  id text PRIMARY KEY, portfolio_id text NOT NULL REFERENCES poe.portfolio(id), unit_id text, criterion_id text,
  outcome text NOT NULL, status text NOT NULL CHECK (status IN ('recommended','final','corrected')),
  decided_by text NOT NULL, decided_at timestamptz NOT NULL DEFAULT now(), tool_id text, tool_version integer,
  rationale text, evidence_ids text[] NOT NULL DEFAULT '{}', corrects_id text REFERENCES poe.decision(id)
);
CREATE INDEX poe_decision_portfolio_idx ON poe.decision (portfolio_id, decided_at);

CREATE TABLE poe.audit_log (           -- hash chained, append-only (POE-DEC-012 / POE-AUD-018)
  seq bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), actor text NOT NULL, action text NOT NULL,
  entity text NOT NULL, entity_id text NOT NULL, data jsonb, prev_hash char(64) NOT NULL, hash char(64) NOT NULL
);
CREATE INDEX poe_audit_entity_idx ON poe.audit_log (entity, entity_id);

CREATE TABLE poe.idempotency_ledger (key text PRIMARY KEY, payload_sha256 char(64) NOT NULL, result_ref text, created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE poe.standard_entry (      -- standards registry (spec section 3); content is supplied by humans
  id text PRIMARY KEY, authority text NOT NULL, document_title text NOT NULL, version text NOT NULL, source_reference text NOT NULL,
  effective_date date NOT NULL, publication_date date, jurisdiction text NOT NULL, qualification_scope text NOT NULL,
  requirement_id text NOT NULL, obligation text NOT NULL CHECK (obligation IN ('mandatory','institutional_policy','recommended','optional')),
  implementation_mapping text[] NOT NULL DEFAULT '{}', verification_status text NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified','verified','disputed')),
  last_reviewed_on date, reviewer text, superseded_by text REFERENCES poe.standard_entry(id),
  UNIQUE (authority, requirement_id, version)
);

-- Append-only enforcement
CREATE FUNCTION poe.forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'poe: % is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER poe_decision_no_update BEFORE UPDATE OR DELETE ON poe.decision FOR EACH ROW EXECUTE FUNCTION poe.forbid_mutation();
CREATE TRIGGER poe_audit_no_update    BEFORE UPDATE OR DELETE ON poe.audit_log FOR EACH ROW EXECUTE FUNCTION poe.forbid_mutation();
CREATE TRIGGER poe_snapshot_no_update BEFORE UPDATE OR DELETE ON poe.submission_snapshot FOR EACH ROW EXECUTE FUNCTION poe.forbid_mutation();
CREATE TRIGGER poe_evver_no_update    BEFORE UPDATE OR DELETE ON poe.evidence_version FOR EACH ROW EXECUTE FUNCTION poe.forbid_mutation();
COMMIT;
