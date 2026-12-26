-- Primitive App Editor Schema Migration (App Editer.md 31. PostgreSQL Schema Migration)
-- from release 2 snapshot a43355cc82c30c1002e16eee54fc5e49a04e3ca7dbdfac2f77bfb30acade12d1
-- to snapshot e28fd5de436b75f44949ba2c2f64f86448322b38e93bbedd1a06ad13b5b154ab

ALTER TABLE "items"."departments" ADD COLUMN "floor" BIGINT;
