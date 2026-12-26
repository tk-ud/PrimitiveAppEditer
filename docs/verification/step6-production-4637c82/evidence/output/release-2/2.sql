-- Primitive App Editor Schema Migration (App Editer.md 31. PostgreSQL Schema Migration)
-- from release 1 snapshot 687171e8bc099ba607dd0ec3af3cd6521ad397851832b55d968d8ce8a68a5cc6
-- to snapshot a43355cc82c30c1002e16eee54fc5e49a04e3ca7dbdfac2f77bfb30acade12d1

CREATE TABLE "items"."departments" (
	"uuid" UUID NOT NULL,
	"name" TEXT NOT NULL,
	"kind" TEXT
);

ALTER TABLE "items"."departments" ADD CONSTRAINT "pk_f6d02516abf14f8692048d61f33a8732" PRIMARY KEY ("uuid");

ALTER TABLE "items"."departments" ADD CONSTRAINT "uq_63ickfvl6fhyneqervq7gouhgisjzqefq7juquuqg6gehvpjpsqa" UNIQUE ("name");

CREATE INDEX "idx_63ickfvl6fhyneqervq7gouhgisjzqefq7juquuqg6gehvpjpsqa" ON "items"."departments" ("name");

ALTER TABLE "items"."employees" ADD COLUMN "department" TEXT;
