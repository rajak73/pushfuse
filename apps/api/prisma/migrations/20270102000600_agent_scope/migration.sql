-- Postgres lets a transaction use a new value of an enum only once the one that added it has committed, so the
-- value is added on its own, before the migration that uses it.

-- AlterEnum
ALTER TYPE "BudgetScope" ADD VALUE 'agent';
