/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - browser Host Library, TypeScript: Frontend Persistence Host client (library.host-browser-typescript)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (4. Host Contract: Persistence Host, remote persistence)
 *  Boundary: App Editer.md (22. Persistence Request, 22. Persistence Result Reflection, 31. Persistence Host: Frontend Persistence Host)
 *  Imports only this directory and the typescript Runtime Library.
 *--------------------------------------------------------------------------------------------*/

import { IRuntimePersistenceRequest, IRuntimePersistenceResult } from '../../../runtimeLibrary/typescript/frame.js';
import { detach, hasOwn, isRecord, messageOf } from '../../../runtimeLibrary/typescript/support.js';

/**
 * ```text
 * Frontend Persistence Host (one batch = the Persistence Requests of one committed frame, Request Order)
 *   transport.send(requests)  = POST /api/runtime/persistence { requests } -> 200 { results }
 *   ok response               -> the Results, one per Request in Request order (binding_uuid / operation / key of the Request)
 *   transport failure / 4xx / 5xx / a response that is not one Result per Request
 *                             -> every Request of the batch status failed + a Diagnostic
 *                                (a Save whose commit is unknown is failed too; the Application confirms with a Load)
 * ```
 *
 * The Storage operation is that of the Host behind the endpoint. A batch is sent once: a repeated Save would write another Save Event.
 */

/** Sends one batch to the Persistence endpoint and resolves with the response's `results`; rejects on transport failure / 4xx / 5xx. */
export interface IRuntimePersistenceTransport {
	send(requests: readonly IRuntimePersistenceRequest[]): Promise<unknown>;
}

/** The outcome of one batch: the Results (Request order) and, when the batch failed as a whole, the Diagnostic message. */
export interface IRuntimePersistenceBatchOutcome {
	readonly results: readonly IRuntimePersistenceResult[];
	readonly diagnostic?: string;
}

const statuses: ReadonlySet<string> = new Set(['ok', 'failed', 'not_found']);

/** The reason `results` is not one Result per Request (Request order, same binding_uuid / operation / key), else undefined. */
function invalidResults(requests: readonly IRuntimePersistenceRequest[], results: unknown): string | undefined {
	if (!Array.isArray(results) || results.length !== requests.length) {
		return `the response has no Result list of ${requests.length} item(s)`;
	}
	for (const [index, result] of results.entries()) {
		const request = requests[index];
		if (!isRecord(result) || result.binding_uuid !== request.binding_uuid || result.operation !== request.operation || result.key !== request.key) {
			return `results[${index}] does not name the binding_uuid / operation / key of requests[${index}]`;
		}
		if (typeof result.status !== 'string' || !statuses.has(result.status)) {
			return `results[${index}].status must be ok | failed | not_found`;
		}
		if (request.operation === 'save' && result.status === 'not_found') {
			return `results[${index}]: a save Result is ok | failed`;
		}
		if (request.operation === 'load' && result.status === 'ok' && !hasOwn(result, 'value')) {
			return `results[${index}]: a load ok Result has a value`;
		}
	}
	return undefined;
}

/** Every Request of the batch as status failed. */
export function failedPersistenceResults(requests: readonly IRuntimePersistenceRequest[]): readonly IRuntimePersistenceResult[] {
	return Object.freeze(requests.map(request => Object.freeze({ binding_uuid: request.binding_uuid, operation: request.operation, key: request.key, status: 'failed' })));
}

/** Sends one batch through `transport` and returns its Results, or every Request failed with a Diagnostic. Never rejects. */
export async function performPersistenceBatch(transport: IRuntimePersistenceTransport, requests: readonly IRuntimePersistenceRequest[]): Promise<IRuntimePersistenceBatchOutcome> {
	let results: unknown;
	try {
		results = await transport.send(requests);
	} catch (error) {
		return Object.freeze({ results: failedPersistenceResults(requests), diagnostic: `Persistence endpoint: ${messageOf(error)}; the batch is failed` });
	}
	const invalid = invalidResults(requests, results);
	if (invalid !== undefined) {
		return Object.freeze({ results: failedPersistenceResults(requests), diagnostic: `Persistence endpoint: ${invalid}; the batch is failed` });
	}
	return Object.freeze({
		results: Object.freeze((results as Record<string, unknown>[]).map(result => Object.freeze({
			binding_uuid: result.binding_uuid as string,
			operation: result.operation as string,
			key: result.key as string,
			status: result.status as string,
			// Only a load ok Result carries a value (22. Persistence Result Reflection).
			...(result.operation === 'load' && result.status === 'ok' ? { value: detach(result.value) } : {}),
		}))),
	});
}

/** The Persistence endpoint (31. Persistence Host), relative to the address of the API. */
export const PERSISTENCE_ENDPOINT = '/api/runtime/persistence';

/**
 * The transport of the browser: POST {base}/api/runtime/persistence with the Application's request options (its credentials /
 * authorization headers). The Persistence Scope is decided by the server; the browser names none.
 */
export function createPersistenceTransport(base: string, init?: RequestInit): IRuntimePersistenceTransport {
	return Object.freeze({
		async send(requests: readonly IRuntimePersistenceRequest[]): Promise<unknown> {
			const headers = new Headers(init?.headers);
			headers.set('content-type', 'application/json');
			const response = await fetch(`${base}${PERSISTENCE_ENDPOINT}`, { cache: 'no-store', ...init, method: 'POST', headers, body: JSON.stringify({ requests }) });
			if (!response.ok) {
				const problem: unknown = await response.json().catch(() => undefined);
				const reason = isRecord(problem) ? [problem.detail, problem.title].find(text => typeof text === 'string') : undefined;
				throw new Error(`POST ${PERSISTENCE_ENDPOINT} failed: ${[response.status, reason ?? response.statusText].filter(Boolean).join(' ')}`);
			}
			const body: unknown = await response.json();
			return isRecord(body) ? body.results : undefined;
		},
	});
}
