-- Primitive App Editor Schema Migration (App Editer.md 31. PostgreSQL Schema Migration)
-- from release 1 snapshot 687171e8bc099ba607dd0ec3af3cd6521ad397851832b55d968d8ce8a68a5cc6
-- to snapshot bd735b3ff7d681b4eb0a0aa9e1b52145f21df91ae141527fcdf1876d28122b21

CREATE TABLE "items"."departments" (
	"uuid" UUID NOT NULL,
	"name" TEXT NOT NULL,
	"kind" TEXT
);

ALTER TABLE "items"."departments" ADD CONSTRAINT "pk_f18e6fbce7cb4bfcb366e5407446f755" PRIMARY KEY ("uuid");

ALTER TABLE "items"."departments" ADD CONSTRAINT "uq_6ghg7phhznf7zm3g4vahirxxkvsqxnqv2gpu7h5wbvhevc3zq6ca" UNIQUE ("name");

CREATE INDEX "idx_6ghg7phhznf7zm3g4vahirxxkvsqxnqv2gpu7h5wbvhevc3zq6ca" ON "items"."departments" ("name");

ALTER TABLE "items"."employees" ADD COLUMN "department" TEXT;
