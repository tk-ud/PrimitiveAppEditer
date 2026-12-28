-- Primitive App Editor Schema Migration (App Editer.md 31. PostgreSQL Schema Migration)
-- from release 2 snapshot bd735b3ff7d681b4eb0a0aa9e1b52145f21df91ae141527fcdf1876d28122b21
-- to snapshot 12ca12838b819b965fc1f1ab0971a97321d4fda466480c5a0e735ee8020f6007

ALTER TABLE "items"."departments" ADD COLUMN "floor" BIGINT;
