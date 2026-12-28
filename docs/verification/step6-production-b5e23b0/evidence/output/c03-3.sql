-- Primitive App Editor Schema Migration (App Editer.md 31. PostgreSQL Schema Migration)
-- from release 2 snapshot bd735b3ff7d681b4eb0a0aa9e1b52145f21df91ae141527fcdf1876d28122b21
-- to snapshot 2fb8c5772be567b2fb430d3a4b801af67e40e05bb8f7bb8d2b7d3b37f4292bb6

ALTER TABLE "items"."employees" ALTER COLUMN "kana" SET NOT NULL;
