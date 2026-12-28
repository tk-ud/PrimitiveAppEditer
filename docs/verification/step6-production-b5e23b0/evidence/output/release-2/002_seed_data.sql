INSERT INTO "items"."employees" ("uuid", "user", "name", "kana", "others", "current_status", "created_at", "department") VALUES
	('64759b5f-ed28-4ea3-8996-1a5d43549fc9', NULL, 'Seed Employee', NULL, NULL, 'active', '2026-12-25T00:00:00Z', NULL);

INSERT INTO "items"."stock_config" ("uuid", "product_id", "name", "details", "current", "individual_tracking", "audit_archive", "current_status", "created_at") VALUES
	('0d0934ee-66c3-48a9-aa24-2936cca92eba', 'SEED-001', 'Seed Product', NULL, 10, FALSE, FALSE, 'active', '2026-12-25T00:00:00Z');
