-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('pending', 'done', 'failed');

-- CreateEnum
CREATE TYPE "CostSource" AS ENUM ('estimated', 'measured', 'invoiced');

-- CreateTable
CREATE TABLE "webhook_delivery" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "delivery_id" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "action" TEXT,
    "github_installation_id" BIGINT,
    "payload" JSONB NOT NULL,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(3),
    "error" TEXT,

    CONSTRAINT "webhook_delivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_run" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "org_id" UUID NOT NULL,
    "repository_id" UUID NOT NULL,
    "github_run_id" BIGINT NOT NULL,
    "run_attempt" INTEGER NOT NULL,
    "workflow_path" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "head_branch" TEXT,
    "head_repository" TEXT,
    "head_sha" TEXT NOT NULL,
    "actor" TEXT,
    "triggering_actor" TEXT,
    "status" TEXT NOT NULL,
    "conclusion" TEXT,
    "started_at" TIMESTAMPTZ(3),
    "github_updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_run_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "org_id" UUID NOT NULL,
    "repository_id" UUID NOT NULL,
    "github_job_id" BIGINT NOT NULL,
    "github_run_id" BIGINT NOT NULL,
    "run_attempt" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "labels" TEXT[],
    "runner_group" TEXT,
    "status" TEXT NOT NULL,
    "conclusion" TEXT,
    "started_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cost_entry" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "org_id" UUID NOT NULL,
    "repository_id" UUID NOT NULL,
    "branch" TEXT,
    "source" "CostSource" NOT NULL,
    "minutes" INTEGER NOT NULL,
    "usd_micros" BIGINT NOT NULL,
    "price_version" TEXT,
    "github_run_id" BIGINT,
    "run_attempt" INTEGER,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "reference" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cost_entry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "webhook_delivery_delivery_id_key" ON "webhook_delivery"("delivery_id");

-- CreateIndex
CREATE INDEX "webhook_delivery_status_next_attempt_at_idx" ON "webhook_delivery"("status", "next_attempt_at");

-- CreateIndex
CREATE INDEX "workflow_run_repository_id_workflow_path_idx" ON "workflow_run"("repository_id", "workflow_path");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_run_github_run_id_run_attempt_key" ON "workflow_run"("github_run_id", "run_attempt");

-- CreateIndex
CREATE UNIQUE INDEX "job_github_job_id_key" ON "job"("github_job_id");

-- CreateIndex
CREATE INDEX "job_github_run_id_run_attempt_idx" ON "job"("github_run_id", "run_attempt");

-- CreateIndex
CREATE INDEX "cost_entry_github_run_id_run_attempt_idx" ON "cost_entry"("github_run_id", "run_attempt");

-- CreateIndex
CREATE INDEX "cost_entry_org_id_occurred_at_idx" ON "cost_entry"("org_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "cost_entry_source_reference_key" ON "cost_entry"("source", "reference");

-- AddForeignKey
ALTER TABLE "workflow_run" ADD CONSTRAINT "workflow_run_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_run" ADD CONSTRAINT "workflow_run_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repository"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job" ADD CONSTRAINT "job_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job" ADD CONSTRAINT "job_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repository"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cost_entry" ADD CONSTRAINT "cost_entry_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cost_entry" ADD CONSTRAINT "cost_entry_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repository"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- The cost ledger is append-only: a figure, once recorded, is never changed. A correction is an entry of its own.
-- Deleting stays possible, so that an account's data can be removed with it.
CREATE FUNCTION "cost_entry_is_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'cost_entry rows are never changed; record a new entry instead';
END;
$$;

CREATE TRIGGER "cost_entry_append_only" BEFORE UPDATE ON "cost_entry" FOR EACH ROW EXECUTE FUNCTION "cost_entry_is_append_only"();
