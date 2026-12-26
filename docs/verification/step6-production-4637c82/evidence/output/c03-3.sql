-- Primitive App Editor Schema Migration (App Editer.md 31. PostgreSQL Schema Migration)
-- from release 2 snapshot a43355cc82c30c1002e16eee54fc5e49a04e3ca7dbdfac2f77bfb30acade12d1
-- to snapshot 0010153fd4a2519c3424b6edd7549d2ed5edaf5f0959da86061abdf4b509e81b

ALTER TABLE "items"."employees" ALTER COLUMN "kana" SET NOT NULL;
