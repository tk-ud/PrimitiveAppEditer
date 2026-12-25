CREATE SCHEMA IF NOT EXISTS "items";

CREATE SCHEMA IF NOT EXISTS "logs";

-- Save Data Storage (App Editer.md 31. Persistence Host): Core owned, written by the Persistence Host.
CREATE SCHEMA IF NOT EXISTS "registry";
CREATE SCHEMA IF NOT EXISTS "logs";
CREATE TABLE "logs"."savedata" (
	"uuid" UUID NOT NULL,
	"timestamptz" TIMESTAMPTZ NOT NULL,
	CONSTRAINT "pk_core_savedata" PRIMARY KEY ("uuid")
);
CREATE TABLE "registry"."current" (
	"uuid" UUID NOT NULL,
	"saveId" UUID NOT NULL,
	"key" TEXT NOT NULL,
	"data" JSONB NOT NULL,
	CONSTRAINT "pk_core_current" PRIMARY KEY ("uuid"),
	CONSTRAINT "uq_core_current_key" UNIQUE ("key")
);

-- Schema History (App Editer.md 31. PostgreSQL Schema Migration): the release this database was created from.
CREATE SCHEMA IF NOT EXISTS "primitive_app";

CREATE TABLE IF NOT EXISTS "primitive_app"."schema_history" (
	"seq" INTEGER PRIMARY KEY,
	"uuid" UUID NOT NULL,
	"snapshot_sha256" TEXT NOT NULL,
	"migration_sha256" TEXT NOT NULL,
	"mode" TEXT NOT NULL CHECK ("mode" IN ('init', 'migrate', 'adopt')),
	"applied_at" TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO "primitive_app"."schema_history" ("seq", "uuid", "snapshot_sha256", "migration_sha256", "mode") VALUES (2, 'd26dd56a-90cd-4594-a5b5-c7a8dc1e91e5', 'f7f1a72ad7817e8da7160f0e9107ff6ebe375a697e86eaf59d5a958c0e02f1af', '5a1200bc6ee8f2ac77f2f1b708da9befb09803b170705a5f14761288c43a708a', 'init');
