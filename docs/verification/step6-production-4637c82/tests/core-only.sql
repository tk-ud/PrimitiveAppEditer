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

INSERT INTO "primitive_app"."schema_history" ("seq", "uuid", "snapshot_sha256", "migration_sha256", "mode") VALUES (2, 'b52158ab-d59a-4421-903d-c57fcc2da80e', 'a43355cc82c30c1002e16eee54fc5e49a04e3ca7dbdfac2f77bfb30acade12d1', '7d43470fbce01662b47182e5f578dd2d5a65adb6205517306c54c5c65263957e', 'init');
