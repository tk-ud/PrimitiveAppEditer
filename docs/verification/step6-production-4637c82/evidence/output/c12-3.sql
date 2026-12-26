-- Primitive App Editor Schema Migration (App Editer.md 31. PostgreSQL Schema Migration)
-- from release 2 snapshot a43355cc82c30c1002e16eee54fc5e49a04e3ca7dbdfac2f77bfb30acade12d1
-- to snapshot bd00a4d4e6eb64bb2d2bcd683e59aa90d143eb48a92cbd17f0e1b0602595adba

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
