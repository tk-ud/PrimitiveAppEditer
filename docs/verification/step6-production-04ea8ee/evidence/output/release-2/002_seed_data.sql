INSERT INTO "items"."employees" ("uuid", "user", "name", "kana", "others", "current_status", "created_at", "department") VALUES
	('682bddc8-0e32-4958-973e-f54d79506ffa', NULL, 'Seed Employee', 'initial', NULL, 'active', '2026-12-25T00:00:00Z', NULL);

INSERT INTO "items"."stock_config" ("uuid", "product_id", "name", "details", "current", "individual_tracking", "audit_archive", "current_status", "created_at") VALUES
	('45259f6b-66ce-4c44-a8b7-316a22e16b9d', 'SEED-001', 'Seed Product', NULL, 10, FALSE, FALSE, 'active', '2026-12-25T00:00:00Z');
