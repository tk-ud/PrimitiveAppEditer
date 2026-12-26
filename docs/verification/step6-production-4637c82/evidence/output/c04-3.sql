-- Primitive App Editor Schema Migration (App Editer.md 31. PostgreSQL Schema Migration)
-- from release 2 snapshot a43355cc82c30c1002e16eee54fc5e49a04e3ca7dbdfac2f77bfb30acade12d1
-- to snapshot 271a028c6b6cde1ba18c61d56c2fb3f4d9ed7cb294d94e68905b130456ebe4d4

ALTER TABLE "items"."employees" ADD COLUMN "memo" TEXT;
