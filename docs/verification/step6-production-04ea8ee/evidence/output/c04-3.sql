-- Primitive App Editor Schema Migration (App Editer.md 31. PostgreSQL Schema Migration)
-- from release 2 snapshot f7f1a72ad7817e8da7160f0e9107ff6ebe375a697e86eaf59d5a958c0e02f1af
-- to snapshot 9d4d9628e975e24b15ce3ca2fab4310568b244b24e6e791f23b5893dd208019c

ALTER TABLE "items"."employees" ADD COLUMN "memo" TEXT;
