-- CreateEnum
CREATE TYPE "BudgetScope" AS ENUM ('org', 'repository', 'branch');

-- CreateEnum
CREATE TYPE "BudgetPeriod" AS ENUM ('hour', 'day', 'month');

-- CreateEnum
CREATE TYPE "OnExceed" AS ENUM ('warn', 'block');

-- CreateEnum
CREATE TYPE "Verdict" AS ENUM ('allow', 'warn', 'block', 'require-approval');

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('held', 'committed', 'released');

-- CreateTable
CREATE TABLE "budget" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "org_id" UUID NOT NULL,
    "repository_id" UUID,
    "scope" "BudgetScope" NOT NULL,
    "period" "BudgetPeriod" NOT NULL,
    "on_exceed" "OnExceed" NOT NULL,
    "limit_usd_micros" BIGINT,
    "limit_pushes" INTEGER,
    "disabled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "budget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "budget_window" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "org_id" UUID NOT NULL,
    "budget_id" UUID NOT NULL,
    "branch" TEXT NOT NULL DEFAULT '',
    "window_start" TIMESTAMPTZ(3) NOT NULL,
    "used_usd_micros" BIGINT NOT NULL DEFAULT 0,
    "pushes" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "budget_window_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "window_push" (
    "org_id" UUID NOT NULL,
    "window_id" UUID NOT NULL,
    "push" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "window_push_pkey" PRIMARY KEY ("window_id","push")
);

-- CreateTable
CREATE TABLE "decision" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "repository_id" UUID NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "github_run_id" BIGINT NOT NULL,
    "run_attempt" INTEGER NOT NULL,
    "subject" JSONB NOT NULL,
    "inputs_hash" TEXT NOT NULL,
    "verdict" "Verdict" NOT NULL,
    "rule" TEXT,
    "explanation" TEXT NOT NULL,
    "response" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "decision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reservation" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "repository_id" UUID NOT NULL,
    "decision_id" UUID NOT NULL,
    "github_run_id" BIGINT NOT NULL,
    "run_attempt" INTEGER NOT NULL,
    "usd_micros" BIGINT NOT NULL,
    "estimate_usd_micros" BIGINT NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'held',
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "measured_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reservation_window" (
    "org_id" UUID NOT NULL,
    "reservation_id" UUID NOT NULL,
    "window_id" UUID NOT NULL,
    "usd_micros" BIGINT NOT NULL,
    "push" TEXT NOT NULL,
    "counts_push" BOOLEAN NOT NULL,

    CONSTRAINT "reservation_window_pkey" PRIMARY KEY ("reservation_id","window_id")
);

-- CreateIndex
CREATE INDEX "budget_org_id_idx" ON "budget"("org_id");

-- CreateIndex
CREATE UNIQUE INDEX "budget_window_budget_id_branch_window_start_key" ON "budget_window"("budget_id", "branch", "window_start");

-- CreateIndex
CREATE UNIQUE INDEX "decision_repository_id_idempotency_key_key" ON "decision"("repository_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "decision_repository_id_github_run_id_run_attempt_key" ON "decision"("repository_id", "github_run_id", "run_attempt");

-- CreateIndex
CREATE UNIQUE INDEX "reservation_decision_id_key" ON "reservation"("decision_id");

-- CreateIndex
CREATE INDEX "reservation_status_expires_at_idx" ON "reservation"("status", "expires_at");

-- CreateIndex
CREATE INDEX "reservation_repository_id_github_run_id_run_attempt_idx" ON "reservation"("repository_id", "github_run_id", "run_attempt");

-- CreateIndex
CREATE INDEX "reservation_window_window_id_push_idx" ON "reservation_window"("window_id", "push");

-- AddForeignKey
ALTER TABLE "budget" ADD CONSTRAINT "budget_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget" ADD CONSTRAINT "budget_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repository"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_window" ADD CONSTRAINT "budget_window_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_window" ADD CONSTRAINT "budget_window_budget_id_fkey" FOREIGN KEY ("budget_id") REFERENCES "budget"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "window_push" ADD CONSTRAINT "window_push_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "window_push" ADD CONSTRAINT "window_push_window_id_fkey" FOREIGN KEY ("window_id") REFERENCES "budget_window"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decision" ADD CONSTRAINT "decision_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decision" ADD CONSTRAINT "decision_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repository"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservation" ADD CONSTRAINT "reservation_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservation" ADD CONSTRAINT "reservation_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repository"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservation" ADD CONSTRAINT "reservation_decision_id_fkey" FOREIGN KEY ("decision_id") REFERENCES "decision"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservation_window" ADD CONSTRAINT "reservation_window_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservation_window" ADD CONSTRAINT "reservation_window_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservation_window" ADD CONSTRAINT "reservation_window_window_id_fkey" FOREIGN KEY ("window_id") REFERENCES "budget_window"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Rules Prisma cannot say. Every budget limits something, and no limit, counter or amount is ever below zero.
ALTER TABLE "budget" ADD CONSTRAINT "budget_limits_something" CHECK ("limit_usd_micros" IS NOT NULL OR "limit_pushes" IS NOT NULL);
ALTER TABLE "budget" ADD CONSTRAINT "budget_limits_not_negative" CHECK ("limit_usd_micros" >= 0 AND "limit_pushes" >= 0);
-- An org budget names no repository; the others name one.
ALTER TABLE "budget" ADD CONSTRAINT "budget_scope_repository" CHECK (("scope" = 'org') = ("repository_id" IS NULL));
ALTER TABLE "budget_window" ADD CONSTRAINT "budget_window_not_negative" CHECK ("used_usd_micros" >= 0 AND "pushes" >= 0);
ALTER TABLE "reservation" ADD CONSTRAINT "reservation_not_negative" CHECK ("usd_micros" >= 0 AND "estimate_usd_micros" >= 0);
ALTER TABLE "reservation_window" ADD CONSTRAINT "reservation_window_not_negative" CHECK ("usd_micros" >= 0);
