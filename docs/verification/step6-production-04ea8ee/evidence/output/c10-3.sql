-- Primitive App Editor Schema Migration (App Editer.md 31. PostgreSQL Schema Migration)
-- from release 2 snapshot f7f1a72ad7817e8da7160f0e9107ff6ebe375a697e86eaf59d5a958c0e02f1af
-- to snapshot 59f19ad6df4e06aad3f87b385d5452c8544c581aca33f4510a8dd199d7294f0a

ALTER TABLE "items"."departments" ADD COLUMN "floor" BIGINT;
