/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Persistence Host Conformance Vectors through the generated endpoint (build.persistence-host-frontend)
 *  Specification: App Editer.md 31. Persistence Host (Verification: Persistence Host Conformance Vectors, Frontend Persistence Host).
 *  The typescript runner: every case of runtimeLibrary/persistence-vectors/*.json is executed by the Frontend Persistence Host of the
 *  typescript Runtime Library (performPersistenceBatch, the batch the generated ui/lib/runtime/ sends) through POST
 *  /api/runtime/persistence of the generated api/ project on a real PostgreSQL. No case is rewritten or skipped and there is no
 *  Host-specific expectation:
 *    - each case runs on a fresh Storage (registry.current / logs.savedata emptied, then the case's initial rows inserted);
 *    - the generated Definition holds the frontend Save / Load Bindings the Requests name (the endpoint accepts only Definition
 *      Bindings with their parameters.key), built by the Build from the persistence fixture; parameters.key is a constant of the
 *      Binding, so when a later batch names a binding_uuid with another key the API is restarted with that batch's Definition
 *      (the Storage is kept: only the Definition the endpoint validates against changes);
 *    - application scope -> the generated API as is; named scope -> the API with the Application Module IPersistenceScopeProvider
 *      (the Application's own `user` query parameter; a null scope sends none, so the provider gives no scope -> 403);
 *    - Results are compared per batch and the Storage after the last batch with persistenceHostConformance.ts.
 *--------------------------------------------------------------------------------------------*/

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

type Check = (name: string, ok: boolean, detail?: string) => void;

const PERSISTENCE = '/api/runtime/persistence';

export interface IVectorApi {
	/** Starts the generated API (application or named mode) with `definition` as its application.definition.json; returns the base URL and a stop function. */
	start(mode: 'application' | 'named', definition: string): Promise<{ readonly base: string; stop(): void }>;
}

/** The vector files (schema-checked) and every case. */
export function readPersistenceVectors(root: string, fixture: any): { readonly files: any[]; readonly errors: readonly string[] } {
	const dir = join(root, 'src/vs/workbench/contrib/primitiveAppEditor/common/runtimeLibrary/persistence-vectors');
	const files = readdirSync(dir).filter(file => file.endsWith('.json')).sort().map(file => ({ file, raw: JSON.parse(readFileSync(join(dir, file), 'utf8')) }));
	const errors = files.flatMap(({ file, raw }) => fixture.checkPersistenceHostConformanceVectorFile(raw, file) as string[]);
	return { files: files.map(({ raw }) => raw), errors };
}

interface IVectorBinding { binding_uuid: string; operation: 'save' | 'load'; key: string }

/**
 * Groups the case's batches into Definitions: consecutive batches share one Definition while every binding_uuid keeps one operation
 * / key; a batch naming a binding_uuid with another key starts the next Definition. A conflict inside one batch is reported.
 */
function definitionsOf(entry: any): { readonly groups: { bindings: IVectorBinding[]; batches: number[] }[]; readonly conflict?: string } {
	const groups: { bindings: IVectorBinding[]; batches: number[] }[] = [];
	let current = new Map<string, IVectorBinding>();
	for (const [index, batch] of entry.batches.entries()) {
		const own = new Map<string, IVectorBinding>();
		for (const request of batch.requests) {
			const known = own.get(request.binding_uuid);
			if (known && (known.key !== request.key || known.operation !== request.operation)) {
				return { groups: [], conflict: `batch ${index}: binding ${request.binding_uuid} is used as ${known.operation} '${known.key}' and ${request.operation} '${request.key}'` };
			}
			own.set(request.binding_uuid, { binding_uuid: request.binding_uuid, operation: request.operation, key: request.key });
		}
		const fits = groups.length > 0 && [...own.values()].every(binding => { const known = current.get(binding.binding_uuid); return !known || (known.key === binding.key && known.operation === binding.operation); });
		if (!fits) {
			current = new Map();
			groups.push({ bindings: [], batches: [] });
		}
		for (const binding of own.values()) {
			current.set(binding.binding_uuid, binding);
		}
		const group = groups[groups.length - 1];
		group.bindings = [...current.values()].sort((a, b) => a.binding_uuid < b.binding_uuid ? -1 : 1);
		group.batches.push(index);
	}
	return { groups };
}

const sql = (value: string) => `'${value.replaceAll('\'', '\'\'')}'`;

/** Empties the Save Data Storage and inserts the case's initial rows. */
function seed(psql: (args: string[]) => string, initial: any): void {
	const statements = ['TRUNCATE "registry"."current", "logs"."savedata";'];
	for (const event of initial.savedata) {
		statements.push(`INSERT INTO "logs"."savedata" ("uuid", "timestamptz") VALUES (${sql(event.uuid)}, ${sql(event.timestamptz)});`);
	}
	for (const row of initial.current) {
		statements.push(`INSERT INTO "registry"."current" ("uuid", "saveId", "key", "data") VALUES (${sql(row.uuid)}, ${sql(row.saveId)}, ${sql(row.key)}, ${sql(JSON.stringify(row.data))}::jsonb);`);
	}
	psql(['-c', statements.join('\n')]);
}

/** The Storage as the conformance comparison reads it (uuids as lower-case text). */
function readStorage(psql: (args: string[]) => string): { savedata: { uuid: string; timestamptz: string }[]; current: { uuid: string; saveId: string; key: string; data: unknown }[] } {
	const savedata = JSON.parse(psql(['-At', '-c', `SELECT coalesce(json_agg(json_build_object('uuid', "uuid"::text, 'timestamptz', "timestamptz") ORDER BY "uuid"), '[]'::json) FROM "logs"."savedata"`]).trim());
	const current = JSON.parse(psql(['-At', '-c', `SELECT coalesce(json_agg(json_build_object('uuid', "uuid"::text, 'saveId', "saveId"::text, 'key', "key", 'data', "data") ORDER BY "key"), '[]'::json) FROM "registry"."current"`]).trim());
	return { savedata, current };
}

/**
 * The Frontend Persistence Host transport of the runner: the request the generated ui/lib/function-runtime.ts sends (POST of
 * `{ requests }`, a non-2xx rejects), plus the Application's own `user` query parameter in named mode.
 */
function transport(base: string, scope: string | null | undefined) {
	const query = typeof scope === 'string' ? `?user=${encodeURIComponent(scope)}` : '';
	return {
		async send(requests: readonly unknown[]): Promise<unknown> {
			const response = await fetch(`${base}${PERSISTENCE}${query}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requests }) });
			if (!response.ok) {
				throw new Error(`POST ${PERSISTENCE} failed: ${response.status}`);
			}
			return ((await response.json()) as { results?: unknown }).results;
		},
	};
}

/** Runs every case of every vector file through the endpoint. Returns the number of cases executed. */
export async function checkPersistenceVectorsThroughEndpoint(root: string, fixture: any, psql: (args: string[]) => string, api: IVectorApi, check: Check, name: string): Promise<number> {
	const { files, errors } = readPersistenceVectors(root, fixture);
	check(`${name}: the vector files conform to the vector schema`, errors.length === 0, errors.join('; '));
	const uncovered: string[] = fixture.uncoveredPersistenceHostConformanceCases(files);
	check(`${name}: every required case id is covered`, uncovered.length === 0, uncovered.join(', '));
	let executed = 0;
	for (const file of files) {
		for (const entry of file.cases) {
			const label = `${name}: ${file.group} / ${entry.name}`;
			const { groups, conflict } = definitionsOf(entry);
			if (conflict) {
				check(`${label}: each batch names one Definition Binding per binding_uuid`, false, conflict);
				continue;
			}
			seed(psql, entry.initial);
			const failures: string[] = [];
			for (const group of groups) {
				const definition: string = fixture.buildPersistenceFiles(group.bindings)['application.definition.json'];
				const server = await api.start(entry.scope.mode, definition);
				try {
					const send = transport(server.base, entry.scope.mode === 'named' ? entry.scope.scope : undefined);
					for (const i of group.batches) {
						const batch = entry.batches[i];
						const outcome = await fixture.performPersistenceBatch(send, batch.requests);
						failures.push(...(fixture.comparePersistenceHostConformanceResults(outcome.results, batch.results) as string[]).map(error => `batch ${i}: ${error}${outcome.diagnostic ? ` (${outcome.diagnostic})` : ''}`));
					}
				} finally {
					server.stop();
				}
			}
			failures.push(...fixture.comparePersistenceHostConformanceStorage(readStorage(psql), entry.initial, entry.expect) as string[]);
			executed++;
			check(`${label} (${entry.covers.join(', ')})`, failures.length === 0, failures.join('; '));
		}
	}
	const total = files.reduce((count, file) => count + file.cases.length, 0);
	check(`${name}: every case was executed (${executed} / ${total}, none skipped)`, executed === total && total > 0);
	return executed;
}
