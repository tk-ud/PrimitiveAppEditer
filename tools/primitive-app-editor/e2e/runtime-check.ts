/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Generated Function Runtime checks (build.generated-runtime-integration)
 *  Specification: App Editer.md 31. Generated Function Runtime, Deploy Configuration.md 7.2 E2E step 10.
 *  Shared by contract.ts (generated api/ against a throwaway PostgreSQL) and run.ts (Docker Compose deployment).
 *  The expected results come from the Editor Runtime (runtime.execution-plan + runtime.loop) via fixture.editorRuntimeFrames,
 *  over the same Definition, the same Initial State (the rows read through the generated Table read API) and the same Frame
 *  Input sequence. The harness never computes a Plan / Source / Merge itself.
 *--------------------------------------------------------------------------------------------*/

export type Check = (name: string, ok: boolean, detail?: string) => void;

interface IResponse { readonly status: number; readonly type: string; readonly body: any }

async function call(base: string, method: string, path: string, body?: unknown, raw?: string): Promise<IResponse> {
	const response = await fetch(`${base}${path}`, {
		method,
		headers: body === undefined && raw === undefined ? {} : { 'content-type': 'application/json' },
		body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
	});
	const text = await response.text();
	let parsed: any;
	try { parsed = JSON.parse(text); } catch { parsed = text; }
	return { status: response.status, type: response.headers.get('content-type') ?? '', body: parsed };
}

/** JSON text with object keys sorted (object key order has no meaning). */
export const canonical = (value: unknown): string => JSON.stringify(value, (_key, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : v);

/** Every row of every Definition table through the generated Table read API: table uuid -> rows (keyed by column name). */
export async function readRows(base: string, definition: any): Promise<Record<string, Record<string, unknown>[]>> {
	const rows: Record<string, Record<string, unknown>[]> = {};
	for (const table of definition.tables) {
		const r = await call(base, 'GET', `/api/tables/${encodeURIComponent(table.schema)}/${encodeURIComponent(table.name)}`);
		if (r.status !== 200) { throw new Error(`GET rows of ${table.name}: ${r.status}`); }
		rows[table.uuid] = r.body;
	}
	return rows;
}

/**
 * Backend Runtime Host (Editor stopped): POST /api/runtime/frame for the fixture's Frame Input sequence equals the Editor Runtime
 * over the backend Context Plan; invalid bodies are 400, a frame reject is 422 and leaves the state unchanged, GET /api/runtime/state
 * holds the Next State, /api/functions/{binding} changes no Runtime State and the Runtime State is never written to PostgreSQL.
 * Returns the Runtime State after the frames.
 */
export async function checkBackendRuntime(base: string, fixture: any, vectors: any, definition: any, check: Check, label: string): Promise<any> {
	const rows = await readRows(base, definition);
	const initialState = await call(base, 'GET', '/api/runtime/state');
	check(`${label}: GET /api/runtime/state returns the Loaded Runtime State`, initialState.status === 200 && Array.isArray(initialState.body?.entities), `${initialState.status} ${JSON.stringify(initialState.body).slice(0, 300)}`);
	const frames: any[] = fixture.RUNTIME_FRAMES.map((frame: any) => ({ progress: frame.progress, input: frame.input, events: frame.events }));
	const observed: any[] = [];
	const replayed: any[] = [];
	let time = 0;
	for (const body of frames) {
		const r = await call(base, 'POST', '/api/runtime/frame', body);
		const state = await call(base, 'GET', '/api/runtime/state');
		if (r.status === 200) {
			time = state.body.time;
			observed.push(fixture.comparableFrame(true, r.body, state.body));
		} else {
			check(`${label}: a frame reject is 422 ProblemDetails (bindings + a reason naming the binding)`, r.status === 422 && r.type.includes('application/problem+json') && Array.isArray(r.body?.bindings) && String(r.body.detail).includes(fixture.RUNTIME_INPUT), `${r.status} ${r.type} ${JSON.stringify(r.body)}`);
			observed.push(fixture.comparableFrame(false, undefined, state.body));
		}
		replayed.push({ time, progress: body.progress, input: body.input, events: body.events });
	}
	const expected = fixture.editorRuntimeFrames(vectors, 'backend', rows, replayed);
	check(`${label}: the Loaded Runtime State equals the Editor Runtime Initial State`, canonical(fixture.comparableFrame(false, undefined, initialState.body).state) === canonical(expected.initial), `${canonical(initialState.body.entities).slice(0, 400)} vs ${canonical(expected.initial.entities).slice(0, 400)}`);
	expected.frames.forEach((frame: any, i: number) => {
		check(`${label}: POST /api/runtime/frame #${i + 1} (${frame.ok ? 'committed' : 'rejected'}) equals the Editor Runtime (Frame Result + Next State)`, canonical(observed[i]) === canonical(frame), `${canonical(observed[i]).slice(0, 600)}\n  vs ${canonical(frame).slice(0, 600)}`);
	});
	const chain = observed[0]?.result?.executed ?? [];
	check(`${label}: the chain runs producer before consumer (function_output) with overwrite / overlay targets`, chain.indexOf(fixture.RUNTIME_CHAIN) >= 0 && chain.indexOf(fixture.RUNTIME_CHAIN) < chain.indexOf(fixture.RUNTIME_ACCUM_BINDING), chain.join(','));

	const before = await call(base, 'GET', '/api/runtime/state');
	for (const [name, raw] of [['a JSON array', '[]'], ['not JSON', '{'], ['time given by the request', '{"time":1}'], ['persistence in the body', '{"persistence":[]}'], ['input that is not an object', '{"input":5}'], ['events that are not a list', '{"events":{}}'], ['an unknown member', '{"frame":1}']] as const) {
		const r = await call(base, 'POST', '/api/runtime/frame', undefined, raw);
		check(`${label}: invalid frame body (${name}) -> 400 ProblemDetails`, r.status === 400 && r.type.includes('application/problem+json'), `${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
	}
	const single = await call(base, 'POST', `/api/functions/${fixture.RUNTIME_CHAIN}`, { x: 7 });
	const after = await call(base, 'GET', '/api/runtime/state');
	check(`${label}: invalid frame requests and /api/functions/{binding} (Single Binding Invocation) leave the Runtime State unchanged`, single.status === 200 && typeof single.body === 'number' && canonical(after.body) === canonical(before.body), `${single.status} ${JSON.stringify(single.body)}`);
	const stored = await readRows(base, definition);
	check(`${label}: the Runtime State is never written back to PostgreSQL`, canonical(stored[fixture.RUNTIME_CHECK]) === canonical(rows[fixture.RUNTIME_CHECK]), canonical(stored[fixture.RUNTIME_CHECK]));
	return after.body;
}

/**
 * Frontend Runtime Host results reported by the Application page /runtime-check (step and start / stop in the browser), compared
 * with the Editor Runtime over the frontend Context Plan for the same Frame Input sequence (the loop frames' inputs as the Host
 * captured them).
 */
export function checkFrontendRuntime(page: any, rows: Record<string, Record<string, unknown>[]>, fixture: any, vectors: any, check: Check, label: string): void {
	check(`${label}: /runtime-check Loaded the frontend Runtime in the browser`, page && !page.error && Array.isArray(page.stepped) && Array.isArray(page.looped), JSON.stringify(page).slice(0, 400));
	if (!page || page.error) { return; }
	const inputs = [...page.stepped.map((frame: any) => frame.input), ...page.looped.map((frame: any) => frame.input)];
	const expected = fixture.editorRuntimeFrames(vectors, 'frontend', rows, inputs);
	check(`${label}: the Loaded Runtime State equals the Editor Runtime Initial State`, canonical(fixture.comparableFrame(false, undefined, page.initial).state) === canonical(expected.initial), canonical(page.initial).slice(0, 400));
	[...page.stepped, ...page.looped].forEach((frame: any, i: number) => {
		const kind = i < page.stepped.length ? `step #${i + 1}` : `start loop frame #${i + 1 - page.stepped.length}`;
		const actual = fixture.comparableFrame(frame.ok, frame.result, frame.state);
		check(`${label}: ${kind} (${expected.frames[i].ok ? 'committed' : 'rejected'}) equals the Editor Runtime (Frame Result + Next State)`, canonical(actual) === canonical(expected.frames[i]), `${canonical(actual).slice(0, 600)}\n  vs ${canonical(expected.frames[i]).slice(0, 600)}`);
	});
	check(`${label}: the loop frames carry the Host time (monotonic) and the Application's progress / input`, page.looped.every((frame: any, i: number) => frame.input.progress === 0.5 && (i === 0 || frame.input.time >= page.looped[i - 1].input.time)) && page.looped[0].input.input.boost === 4 && page.looped[1].input.input.boost === undefined, JSON.stringify(page.looped.map((frame: any) => frame.input)));
	check(`${label}: no HTTP request after Load (frames never request the API)`, page.requestsAfterFrames === page.requestsAfterLoad, `${page.requestsAfterLoad} -> ${page.requestsAfterFrames}`);
}
