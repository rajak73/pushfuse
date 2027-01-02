-- A run attempt that finished holding nothing gets a reservation of its own, with no decision, so that what its
-- jobs cost reaches its budgets. A run attempt has at most one.
ALTER TABLE "reservation" ALTER COLUMN "decision_id" DROP NOT NULL;

-- DropIndex
DROP INDEX "reservation_repository_id_github_run_id_run_attempt_idx";

-- CreateIndex
CREATE UNIQUE INDEX "reservation_repository_id_github_run_id_run_attempt_key" ON "reservation"("repository_id", "github_run_id", "run_attempt");
