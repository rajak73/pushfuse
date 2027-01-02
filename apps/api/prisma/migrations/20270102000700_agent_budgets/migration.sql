-- AlterTable
ALTER TABLE "budget" ADD COLUMN "agent" TEXT;

-- AlterTable
ALTER TABLE "budget_window" ADD COLUMN "agent" TEXT NOT NULL DEFAULT '';

-- DropIndex
DROP INDEX "budget_window_budget_id_branch_window_start_key";

-- CreateIndex
CREATE UNIQUE INDEX "budget_window_budget_id_branch_agent_window_start_key" ON "budget_window"("budget_id", "branch", "agent", "window_start");

-- Rules Prisma cannot express. An agent budget may count one repository or every one; only an agent budget names
-- an agent, and it names it as parseAgentId gives it.
ALTER TABLE "budget" DROP CONSTRAINT "budget_scope_repository";
ALTER TABLE "budget" ADD CONSTRAINT "budget_scope_repository" CHECK ("scope" = 'agent' OR ("scope" = 'org') = ("repository_id" IS NULL));
ALTER TABLE "budget" ADD CONSTRAINT "budget_agent_scope" CHECK ("agent" IS NULL OR "scope" = 'agent');
ALTER TABLE "budget" ADD CONSTRAINT "budget_agent_id" CHECK ("agent" ~ '^[a-z0-9][a-z0-9._-]{0,38}(\[bot\])?$');
