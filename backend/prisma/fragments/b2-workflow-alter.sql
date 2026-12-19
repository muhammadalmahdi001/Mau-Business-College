-- B2 workflow engine: columns added to the existing Workflow* tables (all nullable or defaulted, so existing rows stay valid).
ALTER TABLE "WorkflowDefinition" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "WorkflowDefinition" ADD COLUMN "versionGroupId" TEXT;
ALTER TABLE "WorkflowDefinition" ADD COLUMN "supersededAt" TIMESTAMP(3);
ALTER TABLE "WorkflowDefinition" ADD COLUMN "changeNote" TEXT;
ALTER TABLE "WorkflowDefinition" ADD COLUMN "valueUnit" TEXT;

ALTER TABLE "WorkflowStage" ADD COLUMN "minAmount" DECIMAL(14,2);
ALTER TABLE "WorkflowStage" ADD COLUMN "maxAmount" DECIMAL(14,2);
ALTER TABLE "WorkflowStage" ADD COLUMN "requiredEvidence" JSONB;
ALTER TABLE "WorkflowStage" ADD COLUMN "dueInHours" INTEGER;
ALTER TABLE "WorkflowStage" ADD COLUMN "escalateAfterHours" INTEGER;
ALTER TABLE "WorkflowStage" ADD COLUMN "escalateToRole" "Role";
ALTER TABLE "WorkflowStage" ADD COLUMN "allowResubmit" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "WorkflowStage" ADD COLUMN "requireDistinctActor" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "WorkflowInstance" ADD COLUMN "amount" DECIMAL(14,2);
ALTER TABLE "WorkflowInstance" ADD COLUMN "stageEnteredAt" TIMESTAMP(3);
ALTER TABLE "WorkflowInstance" ADD COLUMN "dueAt" TIMESTAMP(3);
ALTER TABLE "WorkflowInstance" ADD COLUMN "overdueAt" TIMESTAMP(3);
ALTER TABLE "WorkflowInstance" ADD COLUMN "escalatedAt" TIMESTAMP(3);
ALTER TABLE "WorkflowInstance" ADD COLUMN "escalationLevel" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "WorkflowInstance" ADD COLUMN "resubmitCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "WorkflowInstance" ADD COLUMN "cancelledAt" TIMESTAMP(3);
ALTER TABLE "WorkflowInstance" ADD COLUMN "cancelledById" TEXT;
ALTER TABLE "WorkflowInstance" ADD COLUMN "cancelReason" TEXT;
ALTER TABLE "WorkflowInstance" ADD COLUMN "reversedAt" TIMESTAMP(3);
ALTER TABLE "WorkflowInstance" ADD COLUMN "reversedById" TEXT;
ALTER TABLE "WorkflowInstance" ADD COLUMN "reverseReason" TEXT;

ALTER TABLE "WorkflowStageAction" ADD COLUMN "seq" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "WorkflowStageAction" ADD COLUMN "hash" TEXT;
ALTER TABLE "WorkflowStageAction" ADD COLUMN "prevHash" TEXT;
ALTER TABLE "WorkflowStageAction" ADD COLUMN "onBehalfOfId" TEXT;

-- WFL-010: decision history is append-only. Rows can be inserted but never changed or removed.
CREATE OR REPLACE FUNCTION wf_stage_action_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'WorkflowStageAction rows are append-only (%).', TG_OP USING ERRCODE = 'integrity_constraint_violation';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "WorkflowStageAction_append_only" BEFORE UPDATE OR DELETE ON "WorkflowStageAction"
  FOR EACH ROW EXECUTE FUNCTION wf_stage_action_immutable();
