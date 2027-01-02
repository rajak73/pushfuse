-- CreateEnum
CREATE TYPE "AttributionConfidence" AS ENUM ('confirmed', 'likely', 'unknown');

-- CreateTable
CREATE TABLE "run_attribution" (
    "org_id" UUID NOT NULL,
    "repository_id" UUID NOT NULL,
    "github_run_id" BIGINT NOT NULL,
    "run_attempt" INTEGER NOT NULL,
    "agent" TEXT,
    "confidence" "AttributionConfidence" NOT NULL,
    "evidence" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "run_attribution_pkey" PRIMARY KEY ("repository_id","github_run_id","run_attempt")
);

-- AddForeignKey
ALTER TABLE "run_attribution" ADD CONSTRAINT "run_attribution_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "run_attribution" ADD CONSTRAINT "run_attribution_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repository"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Rules Prisma cannot say. An agent is named exactly when the answer is not unknown, and the evidence is a list.
ALTER TABLE "run_attribution" ADD CONSTRAINT "run_attribution_agent_named" CHECK (("agent" IS NULL) = ("confidence" = 'unknown'));
ALTER TABLE "run_attribution" ADD CONSTRAINT "run_attribution_evidence_list" CHECK (jsonb_typeof("evidence") = 'array');
