/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime Host Storage Operation of Persistence Requests (editor.inspector-runtime-persistence-binding,
 *  runtime.persistence-host-conformance)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (22. Persistence Request, 22. Persistence Result Reflection,
 *  32. Save / Load Operation, 31. Persistence Host: Storage Operation / Persistence Scope)
 *  Boundary: App Editer.md (32. Runtime Save Data, 32. Save Identity, 32. Transaction / Integrity, 32. Application Responsibility)
 *--------------------------------------------------------------------------------------------*/

import { generateUuid as generateRandomUuid } from '../../../../base/common/uuid.js';
import { PersistenceOperation } from './functionPrimitive.js';
import { createSaveEvent, SaveDataJson } from './persistenceBoundary.js';
import { insertSaveEvent, IProjectSqliteDatabase, loadSaveDataCurrent, upsertSaveDataCurrentRow } from './projectSqlite.js';
import {
	IRuntimeFrameInput,
	IRuntimeFrameResult,
	IRuntimePersistenceRequest,
	IRuntimePersistenceResult,
	RuntimeLoop,
	RuntimePersistenceStatus,
} from './runtimeLoop.js';

/**
 * ```text
 * Runtime Host
 *   -> Persistence Request (Frame Result, Execution Plan order)
 *   -> Storage Operation (registry.current / logs.savedata, transaction)
 *   -> Persistence Result { binding_uuid, operation, key, status, value? }
 *   -> next frame Input Capture
 * ```
 *
 * The Runtime Host owns the Storage access the Runtime Loop never has. It decides nothing about what /
 * when to save or load: it only performs the Requests the Application's Save / Load bindings issued, in
 * Request Order. One Save = one Save Event (`logs.savedata`) + one `registry.current` UPSERT on `key`, in
 * one transaction (ROLLBACK on failure -> status failed). A Load reads `registry.current.data` of `key`
 * (no row -> not_found). There is no Automatic Persistence Policy and no Every Frame Persistence.
 */

// #region Persistence Scope (31. Persistence Host)

export const enum PersistenceScopeMode {
	/** One Save Data space for the whole Application: stored key = the Binding's key (default). */
	Application = 'application',
	/** The Application decides a scope per Request: stored key = scope + '/' + the Binding's key. */
	Named = 'named',
}

/**
 * The Persistence Scope of a Storage Operation. In `named` mode `scope` is what the Application's scope provider
 * returned (null / undefined when it returned none); Core never infers it.
 */
export type IPersistenceScope =
	| { readonly mode: PersistenceScopeMode.Application | 'application' }
	| { readonly mode: PersistenceScopeMode.Named | 'named'; readonly scope: string | null | undefined };

export const applicationPersistenceScope: IPersistenceScope = Object.freeze({ mode: PersistenceScopeMode.Application });

/** A named scope: `[A-Za-z0-9_.-]{1,64}` (never contains '/'). */
export const persistenceScopePattern = /^[A-Za-z0-9_.-]{1,64}$/;

export function isValidPersistenceScope(scope: unknown): scope is string {
	return typeof scope === 'string' && persistenceScopePattern.test(scope);
}

/**
 * The `registry.current.key` a Request is stored under: the Binding's key in `application` mode,
 * `scope + '/' + key` in `named` mode. `undefined` when `named` mode has no valid scope: the Request is refused
 * without a Storage Operation and never falls back to the application scope.
 */
export function resolvePersistenceStoredKey(scope: IPersistenceScope, key: string): string | undefined {
	if (scope.mode === PersistenceScopeMode.Application) {
		return key;
	}
	if (scope.mode === PersistenceScopeMode.Named) {
		return isValidPersistenceScope(scope.scope) ? `${scope.scope}/${key}` : undefined;
	}
	return undefined;
}

// #endregion

export interface IRuntimePersistenceHostOptions {
	/** Save Identity (`logs.savedata.uuid`) and new `registry.current.uuid` generator. */
	readonly generateUuid?: () => string;
	/** Save Event timestamp. */
	readonly now?: () => Date;
	/** Persistence Scope of the Requests (default: application). */
	readonly scope?: IPersistenceScope;
	/** Diagnostics of Requests refused without a Storage Operation (named mode without a valid scope). */
	readonly onDiagnostic?: (request: IRuntimePersistenceRequest, message: string) => void;
}

/** Storage Operation of the Persistence Requests of one committed frame, in Request Order. */
export async function performPersistenceRequests(
	database: Pick<IProjectSqliteDatabase, 'transaction'>,
	requests: readonly IRuntimePersistenceRequest[],
	options: IRuntimePersistenceHostOptions = {},
): Promise<readonly IRuntimePersistenceResult[]> {
	const generateUuid = options.generateUuid ?? generateRandomUuid;
	const now = options.now ?? (() => new Date());
	const scope = options.scope ?? applicationPersistenceScope;
	const results: IRuntimePersistenceResult[] = [];
	for (const request of requests) {
		// The Result names the Binding's key; the Storage Operation uses the stored key of the Persistence Scope.
		const base = { binding_uuid: request.binding_uuid, operation: request.operation, key: request.key };
		const storedKey = resolvePersistenceStoredKey(scope, request.key);
		if (storedKey === undefined) {
			options.onDiagnostic?.(request, `Persistence Scope: named mode has no valid scope for '${request.key}'; the ${request.operation} was refused without a Storage Operation`);
			results.push(Object.freeze({ ...base, status: RuntimePersistenceStatus.Failed }));
		} else if (request.operation === PersistenceOperation.Save) {
			try {
				await database.transaction(async statements => {
					const saveEvent = createSaveEvent(generateUuid(), now());
					await insertSaveEvent(statements, saveEvent);
					await upsertSaveDataCurrentRow(statements, saveEvent, { key: storedKey, data: request.data as SaveDataJson }, generateUuid);
				});
				results.push(Object.freeze({ ...base, status: RuntimePersistenceStatus.Ok }));
			} catch {
				// The transaction was rolled back: neither the Save Event nor the current is written.
				results.push(Object.freeze({ ...base, status: RuntimePersistenceStatus.Failed }));
			}
		} else if (request.operation === PersistenceOperation.Load) {
			try {
				const current = await database.transaction(statements => loadSaveDataCurrent(statements, storedKey));
				results.push(Object.freeze(current ? { ...base, status: RuntimePersistenceStatus.Ok, value: current.data } : { ...base, status: RuntimePersistenceStatus.NotFound }));
			} catch {
				results.push(Object.freeze({ ...base, status: RuntimePersistenceStatus.Failed }));
			}
		} else {
			results.push(Object.freeze({ ...base, status: RuntimePersistenceStatus.Failed }));
		}
	}
	return Object.freeze(results);
}

/**
 * Drives a Runtime Loop as its Runtime Host: each frame receives the Persistence Results of the previous
 * committed frame, and the Requests of a committed frame are performed after it. A rejected frame issues
 * no Request and consumes no Result (the frame is atomic), so the pending Results reach the next frame.
 * The Editor Preview Host always runs in the application Persistence Scope (keys are stored as they are).
 */
export class RuntimePersistenceHost {

	private pending: readonly IRuntimePersistenceResult[] = Object.freeze([]);

	constructor(
		readonly loop: RuntimeLoop,
		private readonly database: Pick<IProjectSqliteDatabase, 'transaction'>,
		private readonly options: Omit<IRuntimePersistenceHostOptions, 'scope'> = {},
	) { }

	/** Persistence Results waiting for the next frame's Input Capture. */
	get pendingResults(): readonly IRuntimePersistenceResult[] {
		return this.pending;
	}

	async step(frame: Omit<IRuntimeFrameInput, 'persistence'>): Promise<IRuntimeFrameResult> {
		const result = this.loop.step({ ...frame, persistence: this.pending });
		this.pending = await performPersistenceRequests(this.database, result.persistence, { ...this.options, scope: applicationPersistenceScope });
		return result;
	}
}
