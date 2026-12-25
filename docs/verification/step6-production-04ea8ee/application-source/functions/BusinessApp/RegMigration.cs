using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace BusinessApp;

/// <summary>reg schema (業務管理アプリ.md §2.2) and the physical schema trigger (§2.4): DDL for the change source admin, verification only for deploy. The Registry is never derived from the physical schema.</summary>
[DbContext(typeof(RegContext))]
[Migration("20261224000000_reg")]
public sealed class RegMigration : Migration
{
	protected override void Up(MigrationBuilder migration) => migration.Sql(Schema + Functions);

	private const string Schema = """
		CREATE SCHEMA IF NOT EXISTS reg;
		CREATE TABLE reg.table_registry (
			uuid uuid PRIMARY KEY, "index" integer NOT NULL, schema text NOT NULL, name text NOT NULL, label text NOT NULL, columns jsonb NOT NULL,
			app_metadata jsonb NOT NULL, origin text NOT NULL, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL);
		CREATE TABLE reg.dto_registry (
			uuid uuid PRIMARY KEY, "index" integer NOT NULL, name text NOT NULL, label text NOT NULL, main_table uuid NOT NULL, relations jsonb NOT NULL,
			search_surface jsonb NOT NULL, calendar_todo_rendering boolean NOT NULL, origin text NOT NULL, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL);
		CREATE TABLE reg.enum_registry (
			uuid uuid PRIMARY KEY, "index" integer NOT NULL, name text NOT NULL, label text NOT NULL, "values" jsonb NOT NULL, group_tags text[] NOT NULL,
			origin text NOT NULL, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL);
		CREATE TABLE reg.aggregate_registry (
			uuid uuid PRIMARY KEY, "index" integer NOT NULL, name text NOT NULL, label text NOT NULL, spec jsonb NOT NULL,
			origin text NOT NULL, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL);
		CREATE TABLE reg.deploy_state (
			uuid uuid PRIMARY KEY, status text NOT NULL, definition jsonb NOT NULL, definition_hash text NOT NULL, summary jsonb NOT NULL,
			started_at timestamptz NOT NULL, finished_at timestamptz);
		CREATE TABLE reg.registry_history (
			uuid uuid PRIMARY KEY, registry text NOT NULL, entity_uuid uuid NOT NULL, action text NOT NULL, before jsonb, after jsonb, actor text NOT NULL,
			"user" uuid, deploy uuid, created_at timestamptz NOT NULL);
		CREATE SEQUENCE reg.mutation_order AS bigint;

		""";

	// SQLSTATE RG001: a physical schema change that the current data / objects do not allow. COLUMN names the Registry column.
	private const string Functions = """
		CREATE FUNCTION reg.physical_type(kind text, element_kind text) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $fn$
		BEGIN
			IF kind = 'array' THEN RETURN reg.physical_type(element_kind, NULL) || '[]'; END IF;
			RETURN CASE kind WHEN 'uuid' THEN 'uuid' WHEN 'text' THEN 'text' WHEN 'int' THEN 'bigint' WHEN 'double' THEN 'double precision'
				WHEN 'bool' THEN 'boolean' WHEN 'date' THEN 'date' WHEN 'timestamp' THEN 'timestamp with time zone' WHEN 'enum' THEN 'text' WHEN 'json' THEN 'jsonb' END;
		END $fn$;

		CREATE FUNCTION reg.fail(column_name text, reason text) RETURNS void LANGUAGE plpgsql AS $fn$
		BEGIN
			RAISE EXCEPTION USING ERRCODE = 'RG001', MESSAGE = reason, COLUMN = column_name;
		END $fn$;

		CREATE FUNCTION reg.reason(state text) RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
			SELECT CASE state WHEN '23502' THEN 'existing rows have no value' WHEN '23505' THEN 'existing rows have duplicate values'
				WHEN '42P07' THEN 'the physical name is already used' WHEN '42701' THEN 'the physical column already exists'
				WHEN '42703' THEN 'the physical column does not exist' WHEN '42P01' THEN 'the physical table does not exist'
				ELSE 'existing values cannot be converted' END
		$fn$;

		CREATE FUNCTION reg.unique_constraint(rel regclass, column_name text) RETURNS text LANGUAGE sql STABLE AS $fn$
			SELECT c.conname::text FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attname = column_name
			WHERE c.conrelid = rel AND c.contype = 'u' AND c.conkey = ARRAY[a.attnum] LIMIT 1
		$fn$;

		CREATE FUNCTION reg.search_index(rel regclass, column_name text) RETURNS regclass LANGUAGE sql STABLE AS $fn$
			SELECT i.indexrelid::regclass FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attname = column_name
			WHERE i.indrelid = rel AND NOT i.indisunique AND i.indkey::text = a.attnum::text LIMIT 1
		$fn$;

		CREATE FUNCTION reg.set_unique(rel regclass, c jsonb, wanted boolean) RETURNS void LANGUAGE plpgsql AS $fn$
		DECLARE existing text := reg.unique_constraint(rel, c->>'name');
		BEGIN
			IF wanted AND existing IS NULL THEN
				EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I UNIQUE (%I)', rel, 'reg_uq_' || replace(c->>'uuid', '-', ''), c->>'name');
			ELSIF NOT wanted AND existing IS NOT NULL THEN
				EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', rel, existing);
			END IF;
		END $fn$;

		CREATE FUNCTION reg.set_index(rel regclass, c jsonb, wanted boolean) RETURNS void LANGUAGE plpgsql AS $fn$
		DECLARE existing regclass := reg.search_index(rel, c->>'name');
		BEGIN
			IF wanted AND existing IS NULL THEN
				EXECUTE format('CREATE INDEX %I ON %s (%I)', 'reg_ix_' || replace(c->>'uuid', '-', ''), rel, c->>'name');
			ELSIF NOT wanted AND existing IS NOT NULL THEN
				EXECUTE format('DROP INDEX %s', existing);
			END IF;
		END $fn$;

		CREATE FUNCTION reg.check_enum(rel regclass, c jsonb) RETURNS void LANGUAGE plpgsql AS $fn$
		DECLARE bad boolean;
		BEGIN
			IF c->>'enum' IS NULL THEN RETURN; END IF;
			EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s t WHERE t.%I IS NOT NULL AND NOT (%s <@ ARRAY(SELECT v->>''value'' FROM reg.enum_registry e, jsonb_array_elements(e."values") v WHERE e.uuid = $1)))',
				rel, c->>'name', CASE WHEN c->>'kind' = 'array' THEN format('t.%I', c->>'name') ELSE format('ARRAY[t.%I]', c->>'name') END) INTO bad USING (c->>'enum')::uuid;
			IF bad THEN PERFORM reg.fail(c->>'name', 'existing values are not enum values'); END IF;
		END $fn$;

		CREATE FUNCTION reg.add_column(rel regclass, c jsonb) RETURNS void LANGUAGE plpgsql AS $fn$
		BEGIN
			EXECUTE format('ALTER TABLE %s ADD COLUMN %I %s%s', rel, c->>'name', reg.physical_type(c->>'kind', c->>'element_kind'), CASE WHEN (c->>'not_null')::boolean THEN ' NOT NULL' ELSE '' END);
			PERFORM reg.set_unique(rel, c, (c->>'unique')::boolean);
			PERFORM reg.set_index(rel, c, (c->>'searchable')::boolean);
		EXCEPTION WHEN OTHERS THEN
			PERFORM reg.fail(c->>'name', reg.reason(SQLSTATE));
		END $fn$;

		CREATE FUNCTION reg.verify_table(rel regclass, columns jsonb) RETURNS void LANGUAGE plpgsql AS $fn$
		DECLARE c jsonb; a record; extra text;
		BEGIN
			IF NOT EXISTS (SELECT 1 FROM pg_constraint k JOIN pg_attribute u ON u.attrelid = k.conrelid AND u.attname = 'uuid'
				WHERE k.conrelid = rel AND k.contype = 'p' AND k.conkey = ARRAY[u.attnum] AND u.atttypid = 'uuid'::regtype) THEN
				PERFORM reg.fail('uuid', 'the existing table has no uuid primary key');
			END IF;
			FOR c IN SELECT value FROM jsonb_array_elements(columns) LOOP
				SELECT format_type(atttypid, atttypmod) AS type, attnotnull INTO a FROM pg_attribute WHERE attrelid = rel AND attname = c->>'name' AND attnum > 0 AND NOT attisdropped;
				IF NOT FOUND THEN PERFORM reg.fail(c->>'name', 'the existing table does not have the column'); END IF;
				IF a.type <> reg.physical_type(c->>'kind', c->>'element_kind') THEN PERFORM reg.fail(c->>'name', 'the existing column has another type'); END IF;
				IF a.attnotnull <> (c->>'not_null')::boolean THEN PERFORM reg.fail(c->>'name', 'the existing column has another NOT NULL constraint'); END IF;
				IF (reg.unique_constraint(rel, c->>'name') IS NOT NULL) <> (c->>'unique')::boolean THEN PERFORM reg.fail(c->>'name', 'the existing column has another UNIQUE constraint'); END IF;
				IF (reg.search_index(rel, c->>'name') IS NOT NULL) <> (c->>'searchable')::boolean THEN PERFORM reg.fail(c->>'name', 'the existing column has another search INDEX'); END IF;
			END LOOP;
			SELECT attname INTO extra FROM pg_attribute WHERE attrelid = rel AND attnum > 0 AND NOT attisdropped AND attname <> 'uuid'
				AND attname NOT IN (SELECT value->>'name' FROM jsonb_array_elements(columns)) LIMIT 1;
			IF extra IS NOT NULL THEN PERFORM reg.fail(extra, 'the existing table has a column that is not in the Registry'); END IF;
		END $fn$;

		CREATE FUNCTION reg.change_column(rel regclass, o jsonb, c jsonb) RETURNS void LANGUAGE plpgsql AS $fn$
		DECLARE before_type text := reg.physical_type(o->>'kind', o->>'element_kind'); after_type text := reg.physical_type(c->>'kind', c->>'element_kind');
		BEGIN
			IF NOT (c->>'unique')::boolean THEN PERFORM reg.set_unique(rel, c, false); END IF;
			IF before_type <> after_type THEN
				PERFORM reg.set_index(rel, c, false);
				EXECUTE format('ALTER TABLE %s ALTER COLUMN %I TYPE %s USING (%I::text)::%s', rel, c->>'name', after_type, c->>'name', after_type);
			END IF;
			IF o->>'enum' IS DISTINCT FROM c->>'enum' THEN PERFORM reg.check_enum(rel, c); END IF;
			IF (o->>'not_null')::boolean <> (c->>'not_null')::boolean THEN
				EXECUTE format('ALTER TABLE %s ALTER COLUMN %I %s NOT NULL', rel, c->>'name', CASE WHEN (c->>'not_null')::boolean THEN 'SET' ELSE 'DROP' END);
			END IF;
			PERFORM reg.set_unique(rel, c, (c->>'unique')::boolean);
			PERFORM reg.set_index(rel, c, (c->>'searchable')::boolean);
		EXCEPTION WHEN SQLSTATE 'RG001' THEN RAISE;
		WHEN OTHERS THEN
			PERFORM reg.fail(c->>'name', reg.reason(SQLSTATE));
		END $fn$;

		CREATE FUNCTION reg.apply_table_registry() RETURNS trigger LANGUAGE plpgsql AS $fn$
		DECLARE rel regclass; c jsonb; o jsonb; source text := current_setting('reg.change_source', true);
		BEGIN
			IF source = 'deploy' THEN
				-- the DDL belongs to the Core (001_init_postgresql.sql / Migration Runner): only the agreement is verified, nothing is repaired
				IF TG_OP = 'DELETE' THEN
					IF to_regclass(format('%I.%I', OLD.schema, OLD.name)) IS NOT NULL THEN PERFORM reg.fail('', 'the physical table still exists'); END IF;
					RETURN NULL;
				END IF;
				rel := to_regclass(format('%I.%I', NEW.schema, NEW.name));
				IF rel IS NULL THEN PERFORM reg.fail('', 'the physical table does not exist'); END IF;
				PERFORM reg.verify_table(rel, NEW.columns);
				RETURN NULL;
			END IF;
			IF source IS DISTINCT FROM 'admin' THEN PERFORM reg.fail('', 'reg.change_source is not declared'); END IF;
			IF TG_OP = 'DELETE' THEN
				EXECUTE format('DROP TABLE %I.%I', OLD.schema, OLD.name);
				RETURN NULL;
			END IF;
			IF TG_OP = 'INSERT' THEN
				IF to_regclass(format('%I.%I', NEW.schema, NEW.name)) IS NOT NULL THEN PERFORM reg.fail('', reg.reason('42P07')); END IF;
				EXECUTE format('CREATE SCHEMA IF NOT EXISTS %I', NEW.schema);
				EXECUTE format('CREATE TABLE %I.%I (uuid uuid PRIMARY KEY)', NEW.schema, NEW.name);
				rel := to_regclass(format('%I.%I', NEW.schema, NEW.name));
				FOR c IN SELECT value FROM jsonb_array_elements(NEW.columns) ORDER BY (value->>'index')::int LOOP
					PERFORM reg.add_column(rel, c);
				END LOOP;
				RETURN NULL;
			END IF;
			-- UPDATE: columns are matched by uuid
			BEGIN
				IF OLD.schema <> NEW.schema THEN
					EXECUTE format('CREATE SCHEMA IF NOT EXISTS %I', NEW.schema);
					EXECUTE format('ALTER TABLE %I.%I SET SCHEMA %I', OLD.schema, OLD.name, NEW.schema);
				END IF;
				IF OLD.name <> NEW.name THEN
					EXECUTE format('ALTER TABLE %I.%I RENAME TO %I', NEW.schema, OLD.name, NEW.name);
				END IF;
			EXCEPTION WHEN OTHERS THEN
				PERFORM reg.fail('', reg.reason(SQLSTATE));
			END;
			IF OLD.columns = NEW.columns THEN RETURN NULL; END IF;
			rel := to_regclass(format('%I.%I', NEW.schema, NEW.name));
			FOR o IN SELECT p.value FROM jsonb_array_elements(OLD.columns) p WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.columns) n WHERE n.value->>'uuid' = p.value->>'uuid') LOOP
				EXECUTE format('ALTER TABLE %s DROP COLUMN %I', rel, o->>'name');
			END LOOP;
			-- two steps, so that names can be exchanged
			FOR o, c IN SELECT p.value, n.value FROM jsonb_array_elements(OLD.columns) p JOIN jsonb_array_elements(NEW.columns) n ON n.value->>'uuid' = p.value->>'uuid' WHERE p.value->>'name' <> n.value->>'name' LOOP
				EXECUTE format('ALTER TABLE %s RENAME COLUMN %I TO %I', rel, o->>'name', 'reg_tmp_' || replace(c->>'uuid', '-', ''));
			END LOOP;
			FOR o, c IN SELECT p.value, n.value FROM jsonb_array_elements(OLD.columns) p JOIN jsonb_array_elements(NEW.columns) n ON n.value->>'uuid' = p.value->>'uuid' WHERE p.value->>'name' <> n.value->>'name' LOOP
				EXECUTE format('ALTER TABLE %s RENAME COLUMN %I TO %I', rel, 'reg_tmp_' || replace(c->>'uuid', '-', ''), c->>'name');
			END LOOP;
			FOR o, c IN SELECT p.value, n.value FROM jsonb_array_elements(OLD.columns) p JOIN jsonb_array_elements(NEW.columns) n ON n.value->>'uuid' = p.value->>'uuid' WHERE p.value <> n.value LOOP
				PERFORM reg.change_column(rel, o, c);
			END LOOP;
			FOR c IN SELECT n.value FROM jsonb_array_elements(NEW.columns) n WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(OLD.columns) p WHERE p.value->>'uuid' = n.value->>'uuid') ORDER BY (n.value->>'index')::int LOOP
				PERFORM reg.add_column(rel, c);
			END LOOP;
			RETURN NULL;
		END $fn$;

		CREATE TRIGGER apply_table_registry AFTER INSERT OR UPDATE OR DELETE ON reg.table_registry FOR EACH ROW EXECUTE FUNCTION reg.apply_table_registry();
		""";
}
