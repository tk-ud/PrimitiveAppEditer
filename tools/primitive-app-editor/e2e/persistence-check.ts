/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Backend Persistence Host / Persistence endpoint checks (build.persistence-host-backend)
 *  Specification: App Editer.md 31. Persistence Host (Backend Persistence Host, Frontend Persistence Host endpoint,
 *  Persistence Scope); boundary 31. Application Code Integration (authorization), 22. Persistence Result Reflection.
 *  Runs against the generated api/ project of fixture.buildPersistenceFiles() on a real PostgreSQL (contract.ts):
 *    - POST /api/runtime/frame: Requests of frame N performed after the commit (persistenceResults), reflected in frame N+1,
 *      body persistence -> 400, frame reject performs nothing
 *    - POST /api/runtime/persistence: every 400 case leaves the Storage unchanged, a valid batch returns the Results in order,
 *      a body / header scope is ignored
 *    - named mode (Application Module IPersistenceScopeProvider): stored key = scope + '/' + key, no scope -> 403 / failed
 *    - Application authorization policy: 401 / 403 with the Storage unchanged
 *--------------------------------------------------------------------------------------------*/

type Check = (name: string, ok: boolean, detail?: string) => void;
type Request = (base: string, method: string, path: string, headers?: Record<string, string>, body?: unknown) => Promise<{ status: number; headers: Headers; text: string }>;

export interface IStorageSnapshot {
	readonly events: number;
	readonly current: readonly { readonly uuid: string; readonly saveId: string; readonly key: string; readonly data: unknown }[];
}

/** Reads logs.savedata / registry.current through psql (sorted by key). */
export function readStorage(psql: (args: string[]) => string): IStorageSnapshot {
	const events = Number(psql(['-At', '-c', 'SELECT count(*) FROM "logs"."savedata"']).trim());
	const rows = psql(['-At', '-c', `SELECT coalesce(json_agg(json_build_object('uuid', "uuid", 'saveId', "saveId", 'key', "key", 'data', "data") ORDER BY "key"), '[]'::json) FROM "registry"."current"`]).trim();
	return { events, current: JSON.parse(rows) };
}

const PERSISTENCE = '/api/runtime/persistence';
/** JSON text with object keys sorted (JSONB does not keep the key order; JSON object key order has no meaning). */
const canonical = (value: unknown): string => JSON.stringify(value, (_key, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : v);
const isProblem = (headers: Headers) => (headers.get('content-type') ?? '').includes('application/problem+json');

/** Application Module (test-only): named Persistence Scope from the Application's own query parameter `user` (null when absent). */
export const NAMED_SCOPE_MODULE_CS = `namespace PrimitiveApplication.Api.Application;

public sealed class ContractScopeModule : IApplicationModule
{
	public void ConfigureServices(IServiceCollection services, IConfiguration configuration)
	{
		services.AddSingleton<IPersistenceScopeProvider, QueryUserScope>();
	}
}

/// <summary>The Application decides the scope (here: its own 'user' query parameter); Core never reads one itself.</summary>
public sealed class QueryUserScope : IPersistenceScopeProvider
{
	public string? GetScope(HttpContext context) => context.Request.Query.TryGetValue("user", out var user) ? user.ToString() : null;
}
`;

/**
 * Application Module (test-only): framework BearerToken authentication and an Authorization FallbackPolicy requiring the claim
 * 'persistence' = 'write'. /api/application/token?claim=1 issues a token with the claim, without it a token lacking it.
 */
export const POLICY_MODULE_CS = `using System.Security.Claims;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.AspNetCore.Authorization;

namespace PrimitiveApplication.Api.Application;

public sealed class ContractPolicyModule : IApplicationModule
{
	public void ConfigureServices(IServiceCollection services, IConfiguration configuration)
	{
		services.AddAuthentication(BearerTokenDefaults.AuthenticationScheme).AddBearerToken();
		services.AddAuthorization(options => options.FallbackPolicy = new AuthorizationPolicyBuilder().RequireAuthenticatedUser().RequireClaim("persistence", "write").Build());
	}

	public void MapEndpoints(IEndpointRouteBuilder endpoints)
	{
		endpoints.MapPost("/api/application/token", (HttpRequest request) =>
		{
			var claims = new List<Claim> { new(ClaimTypes.Name, "contract") };
			if (request.Query.ContainsKey("claim")) { claims.Add(new Claim("persistence", "write")); }
			return Results.SignIn(new ClaimsPrincipal(new ClaimsIdentity(claims, BearerTokenDefaults.AuthenticationScheme)), authenticationScheme: BearerTokenDefaults.AuthenticationScheme);
		}).AllowAnonymous();
	}
}
`;

/** The generated files of the Persistence integration (static checks of the Output). */
export function checkPersistenceOutput(files: Record<string, string>, check: Check) {
	const program = files['api/Program.cs'] ?? '';
	const host = files['api/PrimitiveHost/PrimitiveHost.cs'] ?? '';
	check('Persistence Host: the Host Library, the Storage Port and the PostgreSQL Storage Library are in the Output',
		['api/PrimitiveHost/StoragePersistenceHost.cs', 'api/PrimitiveHost/RuntimePersistence.cs', 'api/PrimitiveStorage/Port/StoragePort.cs', 'api/PrimitiveStorage/PostgreSql/PostgreSqlStorage.cs'].every(path => files[path] !== undefined));
	check('Persistence Host: api/Program.cs registers one Storage and maps the Host',
		program.includes('builder.Services.AddPrimitivePostgreSqlStorage();') && program.includes('app.MapPrimitiveHost();'));
	check('Persistence Host: POST /api/runtime/persistence is mapped without AllowAnonymous / authorization metadata',
		host.includes(`MapPost("${PERSISTENCE}"`) && !/\.AllowAnonymous\(|\.RequireAuthorization\(|\[Authorize/.test(host + program));
}

/** Output condition: the Libraries the backend Host depends on are output, whichever Context has the Save / Load Bindings (Issue #371). */
export function checkBackendHostLibraries(files: Record<string, string>, check: Check, name: string) {
	const missing = ['api/RuntimeCore/RuntimeInstance.cs', 'api/PrimitiveLibrary/Support.cs', 'api/PrimitiveHost/PrimitiveHost.cs'].filter(path => files[path] === undefined);
	check(`${name}: api/RuntimeCore/, api/PrimitiveLibrary/Support.cs and api/PrimitiveHost/ are in the Output`, missing.length === 0, `missing: ${missing.join(', ')}`);
}

/**
 * Publication condition (Issue #371): frame / state only with a backend Binding (`runtime`), persistence only with a frontend Save /
 * Load (`persistence`). An invalid body tells a published endpoint (400) from an absent one (404) and changes nothing.
 */
export async function checkPublishedEndpoints(base: string, request: Request, published: { readonly runtime: boolean; readonly persistence: boolean }, check: Check, name: string) {
	for (const [method, path, body, status] of [
		['POST', '/api/runtime/frame', [], published.runtime ? 400 : 404],
		['GET', '/api/runtime/state', undefined, published.runtime ? 200 : 404],
		['POST', PERSISTENCE, {}, published.persistence ? 400 : 404],
	] as const) {
		const r = await request(base, method, path, {}, body);
		check(`${name}: ${method} ${path} is ${status === 404 ? 'not published' : 'published'} -> ${status}`, r.status === status, `${r.status} ${r.text.slice(0, 200)}`);
	}
}

/** Backend Persistence Host through POST /api/runtime/frame (application mode). */
export async function checkBackendPersistence(base: string, request: Request, psql: (args: string[]) => string, fixture: any, check: Check, name: string) {
	const frame = async (body: unknown) => {
		const r = await request(base, 'POST', '/api/runtime/frame', {}, body);
		return { status: r.status, json: r.status === 200 ? JSON.parse(r.text) : undefined, headers: r.headers, text: r.text };
	};
	const property = async (column: string) => {
		const state = JSON.parse((await request(base, 'GET', '/api/runtime/state')).text);
		return state.entities.find((entity: any) => entity.row_uuid === fixture.PERSISTENCE_ROW)?.properties?.[column];
	};
	const before = readStorage(psql);
	check(`${name}: Storage starts without Save Data (no Seed / project.sqlite Save Data in PostgreSQL)`, before.events === 0 && before.current.length === 0, JSON.stringify(before));

	const external = await frame({ input: { save: true }, persistence: [] });
	check(`${name}: a frame request carrying persistence -> 400 ProblemDetails, nothing performed`, external.status === 400 && isProblem(external.headers) && readStorage(psql).events === 0, `${external.status} ${external.text.slice(0, 200)}`);

	const rejected = await frame({ input: { save: true }, progress: 'not-a-number' });
	check(`${name}: a rejected frame (422) performs no Request`, rejected.status === 422 && readStorage(psql).events === 0, `${rejected.status} ${rejected.text.slice(0, 200)}`);

	const save = await frame({ input: { save: true } });
	const saveRequest = { binding_uuid: fixture.PERSISTENCE_BACKEND_SAVE, operation: 'save', key: fixture.PERSISTENCE_BACKEND_KEY, data: fixture.PERSISTENCE_SEED_DATA };
	check(`${name}: frame N returns its Requests (persistence) and the Results performed after the commit (persistenceResults)`,
		save.status === 200 && canonical(save.json.persistence) === canonical([saveRequest])
		&& JSON.stringify(save.json.persistenceResults) === JSON.stringify([{ binding_uuid: fixture.PERSISTENCE_BACKEND_SAVE, operation: 'save', key: fixture.PERSISTENCE_BACKEND_KEY, status: 'ok' }]),
		save.text.slice(0, 600));
	const stored = readStorage(psql);
	check(`${name}: the Save wrote one Save Event and registry.current '${fixture.PERSISTENCE_BACKEND_KEY}' (application scope: stored key = Binding key)`,
		stored.events === 1 && stored.current.length === 1 && stored.current[0].key === fixture.PERSISTENCE_BACKEND_KEY && canonical(stored.current[0].data) === canonical(fixture.PERSISTENCE_SEED_DATA)
		&& stored.current[0].saveId !== undefined, JSON.stringify(stored));
	check(`${name}: the Save target is unchanged in the Request frame`, (await property('00000000-0000-4000-8000-0000000005c2')) === false);

	const reflect = await frame({ events: [{ key: 'load' }] });
	check(`${name}: frame N+1 reflects the Save Result (target true) and issues the Load`,
		reflect.status === 200 && reflect.json.targets.some((t: any) => t.column_uuid === '00000000-0000-4000-8000-0000000005c2' && t.value === true)
		&& canonical(reflect.json.persistenceResults) === canonical([{ binding_uuid: fixture.PERSISTENCE_BACKEND_LOAD, operation: 'load', key: fixture.PERSISTENCE_BACKEND_KEY, status: 'ok', value: fixture.PERSISTENCE_SEED_DATA }]),
		reflect.text.slice(0, 600));
	const loaded = await frame({});
	check(`${name}: frame N+2 reflects the Load value into the target`, loaded.status === 200 && canonical(await property('00000000-0000-4000-8000-0000000005c3')) === canonical(fixture.PERSISTENCE_SEED_DATA), loaded.text.slice(0, 400));

	const again = await frame({ input: { save: true } });
	const after = readStorage(psql);
	check(`${name}: a same-key re-Save keeps registry.current uuid with a new saveId and a second Save Event`,
		again.status === 200 && after.events === 2 && after.current.length === 1 && after.current[0].uuid === stored.current[0].uuid && after.current[0].saveId !== stored.current[0].saveId, JSON.stringify(after));
	await frame({});
}

/** Frontend Persistence Host endpoint (application mode, no authorization registration). */
export async function checkPersistenceEndpoint(base: string, request: Request, psql: (args: string[]) => string, fixture: any, check: Check, name: string) {
	const save = { binding_uuid: fixture.PERSISTENCE_FRONTEND_SAVE, operation: 'save', key: fixture.PERSISTENCE_FRONTEND_KEY, data: { from: 'frontend', n: 1 } };
	const load = { binding_uuid: fixture.PERSISTENCE_FRONTEND_LOAD, operation: 'load', key: fixture.PERSISTENCE_FRONTEND_KEY };
	const invalid: { readonly name: string; readonly body: unknown; readonly raw?: string }[] = [
		{ name: 'body that is not JSON', body: undefined, raw: '{not json' },
		{ name: 'body that is not an object', body: [save] },
		{ name: 'requests missing', body: {} },
		{ name: 'requests not a list', body: { requests: save } },
		{ name: 'a Request that is not an object', body: { requests: [save, 'x'] } },
		{ name: 'binding_uuid that is not a Binding', body: { requests: [{ ...save, binding_uuid: '00000000-0000-4000-8000-0000000005ff' }] } },
		{ name: 'a backend-only Save / Load Binding', body: { requests: [{ binding_uuid: fixture.PERSISTENCE_BACKEND_SAVE, operation: 'save', key: fixture.PERSISTENCE_BACKEND_KEY, data: 1 }] } },
		{ name: 'operation not matching the executor', body: { requests: [{ ...load, binding_uuid: fixture.PERSISTENCE_FRONTEND_SAVE }] } },
		{ name: 'key not the Binding parameters.key', body: { requests: [{ ...save, key: 'other' }] } },
		{ name: 'a save without data', body: { requests: [{ binding_uuid: save.binding_uuid, operation: 'save', key: save.key }] } },
		{ name: 'a load with data', body: { requests: [{ ...load, data: 1 }] } },
		{ name: 'a valid Save followed by an invalid Request (whole batch refused)', body: { requests: [save, { ...load, key: 'other' }] } },
	];
	for (const c of invalid) {
		const before = readStorage(psql);
		const r = c.raw !== undefined
			? await fetch(`${base}${PERSISTENCE}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: c.raw }).then(async response => ({ status: response.status, headers: response.headers, text: await response.text() }))
			: await request(base, 'POST', PERSISTENCE, {}, c.body);
		check(`${name}: ${c.name} -> 400 ProblemDetails, Storage unchanged`, r.status === 400 && isProblem(r.headers) && JSON.stringify(readStorage(psql)) === JSON.stringify(before), `${r.status} ${r.text.slice(0, 200)}`);
	}
	const before = readStorage(psql);
	const ok = await request(base, 'POST', PERSISTENCE, { 'X-Persistence-Scope': 'mallory' }, { scope: 'mallory', requests: [load, save, load] });
	const after = readStorage(psql);
	check(`${name}: a valid batch returns the Results in Request order (load not_found -> save ok -> load ok)`,
		ok.status === 200 && canonical(JSON.parse(ok.text)) === canonical({ results: [
			{ binding_uuid: load.binding_uuid, operation: 'load', key: load.key, status: 'not_found' },
			{ binding_uuid: save.binding_uuid, operation: 'save', key: save.key, status: 'ok' },
			{ binding_uuid: load.binding_uuid, operation: 'load', key: load.key, status: 'ok', value: save.data },
		] }), `${ok.status} ${ok.text.slice(0, 600)}`);
	check(`${name}: a body / header scope is ignored (application mode stores the Binding key)`,
		after.events === before.events + 1 && after.current.some(row => row.key === fixture.PERSISTENCE_FRONTEND_KEY) && !after.current.some(row => row.key.includes('mallory')), JSON.stringify(after));
}

/** Named mode: the Application Module's IPersistenceScopeProvider decides the scope. */
export async function checkNamedPersistence(base: string, request: Request, psql: (args: string[]) => string, fixture: any, check: Check, name: string) {
	const save = { binding_uuid: fixture.PERSISTENCE_FRONTEND_SAVE, operation: 'save', key: fixture.PERSISTENCE_FRONTEND_KEY, data: 'alice-data' };
	const load = { binding_uuid: fixture.PERSISTENCE_FRONTEND_LOAD, operation: 'load', key: fixture.PERSISTENCE_FRONTEND_KEY };
	const before = readStorage(psql);
	const refused = await request(base, 'POST', PERSISTENCE, { 'X-Persistence-Scope': 'alice' }, { scope: 'alice', requests: [save] });
	check(`${name}: no scope from the provider -> 403 ProblemDetails even with a body / header scope, Storage unchanged`,
		refused.status === 403 && isProblem(refused.headers) && JSON.stringify(readStorage(psql)) === JSON.stringify(before), `${refused.status} ${refused.text.slice(0, 200)}`);
	const invalidScope = await request(base, 'POST', `${PERSISTENCE}?user=${encodeURIComponent('bob/x')}`, {}, { requests: [save] });
	check(`${name}: an invalid scope from the provider ('/' inside) -> 403, Storage unchanged`, invalidScope.status === 403 && JSON.stringify(readStorage(psql)) === JSON.stringify(before), `${invalidScope.status}`);
	const alice = await request(base, 'POST', `${PERSISTENCE}?user=alice`, {}, { requests: [save, load] });
	const bob = await request(base, 'POST', `${PERSISTENCE}?user=bob`, {}, { requests: [load] });
	const after = readStorage(psql);
	check(`${name}: stored key = scope + '/' + key; another scope does not see it`,
		alice.status === 200 && JSON.parse(alice.text).results[1].value === 'alice-data' && bob.status === 200 && JSON.parse(bob.text).results[0].status === 'not_found'
		&& after.current.some(row => row.key === `alice/${fixture.PERSISTENCE_FRONTEND_KEY}`) && !after.current.some(row => row.key === fixture.PERSISTENCE_FRONTEND_KEY && row.data === 'alice-data'),
		`${alice.text} ${bob.text} ${JSON.stringify(after)}`);
	// The default backend Instance has no scope in named mode: its Save / Load are failed + diagnostics, nothing is stored.
	const events = readStorage(psql).events;
	const frame = await request(base, 'POST', '/api/runtime/frame', {}, { input: { save: true } });
	const json = frame.status === 200 ? JSON.parse(frame.text) : undefined;
	check(`${name}: the default backend Instance (no scope) -> Save failed + diagnostics, no Storage Operation`,
		json !== undefined && json.persistenceResults.length === 1 && json.persistenceResults[0].status === 'failed'
		&& json.diagnostics.some((d: any) => d.binding_uuid === fixture.PERSISTENCE_BACKEND_SAVE && /named mode has no valid scope/.test(d.message)) && readStorage(psql).events === events,
		frame.text.slice(0, 600));
}

/** Application authorization policy (FallbackPolicy with a required claim): 401 / 403, Storage unchanged; authorized -> 200. */
export async function checkPersistenceAuthorization(base: string, request: Request, psql: (args: string[]) => string, fixture: any, check: Check, name: string) {
	const body = { requests: [{ binding_uuid: fixture.PERSISTENCE_FRONTEND_SAVE, operation: 'save', key: fixture.PERSISTENCE_FRONTEND_KEY, data: 'policy' }] };
	const token = async (claim: boolean): Promise<Record<string, string>> => {
		const r = await request(base, 'POST', `/api/application/token${claim ? '?claim=1' : ''}`);
		return r.status === 200 ? { Authorization: `Bearer ${JSON.parse(r.text).accessToken}` } : {};
	};
	const before = readStorage(psql);
	const anonymous = await request(base, 'POST', PERSISTENCE, {}, body);
	check(`${name}: unauthenticated POST ${PERSISTENCE} -> 401, Storage unchanged`, anonymous.status === 401 && JSON.stringify(readStorage(psql)) === JSON.stringify(before), String(anonymous.status));
	const anonymousFrame = await request(base, 'POST', '/api/runtime/frame', {}, { input: { save: true } });
	check(`${name}: unauthenticated POST /api/runtime/frame -> 401, Storage unchanged`, anonymousFrame.status === 401 && JSON.stringify(readStorage(psql)) === JSON.stringify(before), String(anonymousFrame.status));
	const forbidden = await request(base, 'POST', PERSISTENCE, await token(false), body);
	check(`${name}: authenticated without the policy claim -> 403, Storage unchanged`, forbidden.status === 403 && JSON.stringify(readStorage(psql)) === JSON.stringify(before), String(forbidden.status));
	const allowed = await request(base, 'POST', PERSISTENCE, await token(true), body);
	check(`${name}: authorized by the Application policy -> 200, the Save is stored`, allowed.status === 200 && readStorage(psql).events === before.events + 1, `${allowed.status} ${allowed.text.slice(0, 200)}`);
}
