-- When the installation webhook that set an installation's or a repository's state reached the server, so that
-- an earlier webhook that is applied later, as one that failed and is tried again, cannot undo it.
ALTER TABLE "installation" ADD COLUMN "synced_at" TIMESTAMPTZ(3);

ALTER TABLE "repository" ADD COLUMN "synced_at" TIMESTAMPTZ(3);
