-- Primitive App Editor Schema Migration (App Editer.md 31. PostgreSQL Schema Migration)
-- from release 2 snapshot bd735b3ff7d681b4eb0a0aa9e1b52145f21df91ae141527fcdf1876d28122b21
-- to snapshot 468876eb5a01fa0accc80af1322f707e523b8ffb0e2ad3462695b64503ec3090

ALTER TABLE "items"."employees" ADD COLUMN "memo" TEXT;
