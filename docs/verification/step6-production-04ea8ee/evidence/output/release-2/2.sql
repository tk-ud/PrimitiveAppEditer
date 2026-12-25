-- Primitive App Editor Schema Migration (App Editer.md 31. PostgreSQL Schema Migration)
-- from release 1 snapshot 687171e8bc099ba607dd0ec3af3cd6521ad397851832b55d968d8ce8a68a5cc6
-- to snapshot f7f1a72ad7817e8da7160f0e9107ff6ebe375a697e86eaf59d5a958c0e02f1af

CREATE TABLE "items"."departments" (
	"uuid" UUID NOT NULL,
	"name" TEXT NOT NULL,
	"kind" TEXT
);

ALTER TABLE "items"."departments" ADD CONSTRAINT "pk_df8a809f3d794e20a61b7597c9f3a378" PRIMARY KEY ("uuid");

ALTER TABLE "items"."departments" ADD CONSTRAINT "uq_36fibhz5pfhcbjq3owl4t45dpbljfd6eqp6enmvakzlpn66ltqea" UNIQUE ("name");

CREATE INDEX "idx_36fibhz5pfhcbjq3owl4t45dpbljfd6eqp6enmvakzlpn66ltqea" ON "items"."departments" ("name");

ALTER TABLE "items"."employees" ADD COLUMN "department" TEXT;
