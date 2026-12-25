-- Primitive App Editor Schema Migration (App Editer.md 31. PostgreSQL Schema Migration)
-- from release 2 snapshot f7f1a72ad7817e8da7160f0e9107ff6ebe375a697e86eaf59d5a958c0e02f1af
-- to snapshot d17e73c71a27d9b34ad5613683535eb39e63a9912aaae61422e6d85c4145fa64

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
