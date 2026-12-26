INSERT INTO "items"."employees" ("uuid", "user", "name", "kana", "others", "current_status", "created_at", "department") VALUES
	('c9c1eda1-8897-478c-b6ed-7401d7d53b85', NULL, 'Seed Employee', NULL, NULL, 'active', '2026-12-25T00:00:00Z', NULL);

INSERT INTO "items"."stock_config" ("uuid", "product_id", "name", "details", "current", "individual_tracking", "audit_archive", "current_status", "created_at") VALUES
	('de83fd24-77d1-4f0e-b94e-7f55475ee77f', 'SEED-001', 'Seed Product', NULL, 10, FALSE, FALSE, 'active', '2026-12-25T00:00:00Z');
