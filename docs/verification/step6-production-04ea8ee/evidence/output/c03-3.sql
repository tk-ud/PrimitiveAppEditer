-- Primitive App Editor Schema Migration (App Editer.md 31. PostgreSQL Schema Migration)
-- from release 2 snapshot f7f1a72ad7817e8da7160f0e9107ff6ebe375a697e86eaf59d5a958c0e02f1af
-- to snapshot da2fb1535883f644d91912d890b594959f402cb6687fce8d455c82c6e9832583

ALTER TABLE "items"."employees" ALTER COLUMN "kana" SET NOT NULL;
