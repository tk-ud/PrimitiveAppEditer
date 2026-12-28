-- Primitive App Editor Schema Migration (App Editer.md 31. PostgreSQL Schema Migration)
-- from release 2 snapshot bd735b3ff7d681b4eb0a0aa9e1b52145f21df91ae141527fcdf1876d28122b21
-- to snapshot 6b4f8caed1ba827602e2e4fbaf37a238e51270de7a13694bc35ecf05ecceb5ae

DO $pae_check$
DECLARE violations bigint;
BEGIN
	SELECT COUNT(*) INTO violations FROM "items"."employees" WHERE "department" IS NOT NULL AND NOT ("department" = ANY (ARRAY['a', 'b']::TEXT[]));
	IF violations > 0 THEN
		RAISE EXCEPTION 'Schema Migration: %.% has % row(s) %', 'items.employees', 'department', violations, 'with a value outside the enum value set';
	END IF;
END
$pae_check$;

DO $pae_check$
DECLARE violations bigint;
BEGIN
	SELECT COUNT(*) INTO violations FROM "items"."departments" WHERE "kind" IS NOT NULL AND NOT ("kind" = ANY (ARRAY['a', 'b']::TEXT[]));
	IF violations > 0 THEN
		RAISE EXCEPTION 'Schema Migration: %.% has % row(s) %', 'items.departments', 'kind', violations, 'with a value outside the enum value set';
	END IF;
END
$pae_check$;
