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

INSERT INTO "primitive_app"."schema_history" ("seq", "uuid", "snapshot_sha256", "migration_sha256", "mode") VALUES (2, '0de79114-a9a9-461d-884f-c82c56c97c7d', 'bd735b3ff7d681b4eb0a0aa9e1b52145f21df91ae141527fcdf1876d28122b21', '016573d469db058a4c540065b5e138bf89bc2393e48d6024c31d291d19a746de', 'init');
