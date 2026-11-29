/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime Host Storage Operation of Persistence Requests (editor.inspector-runtime-persistence-binding)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (22. Persistence Request, 22. Persistence Result Reflection,
 *  32. Save / Load Operation)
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

export interface IRuntimePersistenceHostOptions {
	/** Save Identity (`logs.savedata.uuid`) and new `registry.current.uuid` generator. */
	readonly generateUuid?: () => string;
	/** Save Event timestamp. */
	readonly now?: () => Date;
}

/** Storage Operation of the Persistence Requests of one committed frame, in Request Order. */
export async function performPersistenceRequests(
	database: Pick<IProjectSqliteDatabase, 'transaction'>,
	requests: readonly IRuntimePersistenceRequest[],
	options: IRuntimePersistenceHostOptions = {},
): Promise<readonly IRuntimePersistenceResult[]> {
	const generateUuid = options.generateUuid ?? generateRandomUuid;
	const now = options.now ?? (() => new Date());
	const results: IRuntimePersistenceResult[] = [];
	for (const request of requests) {
		const base = { binding_uuid: request.binding_uuid, operation: request.operation, key: request.key };
		if (request.operation === PersistenceOperation.Save) {
			try {
				await database.transaction(async statements => {
					const saveEvent = createSaveEvent(generateUuid(), now());
					await insertSaveEvent(statements, saveEvent);
					await upsertSaveDataCurrentRow(statements, saveEvent, { key: request.key, data: request.data as SaveDataJson }, generateUuid);
				});
				results.push(Object.freeze({ ...base, status: RuntimePersistenceStatus.Ok }));
			} catch {
				// The transaction was rolled back: neither the Save Event nor the current is written.
				results.push(Object.freeze({ ...base, status: RuntimePersistenceStatus.Failed }));
			}
		} else if (request.operation === PersistenceOperation.Load) {
			try {
				const current = await database.transaction(statements => loadSaveDataCurrent(statements, request.key));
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
 */
export class RuntimePersistenceHost {

	private pending: readonly IRuntimePersistenceResult[] = Object.freeze([]);

	constructor(
		readonly loop: RuntimeLoop,
		private readonly database: Pick<IProjectSqliteDatabase, 'transaction'>,
		private readonly options: IRuntimePersistenceHostOptions = {},
	) { }

	/** Persistence Results waiting for the next frame's Input Capture. */
	get pendingResults(): readonly IRuntimePersistenceResult[] {
		return this.pending;
	}

	async step(frame: Omit<IRuntimeFrameInput, 'persistence'>): Promise<IRuntimeFrameResult> {
		const result = this.loop.step({ ...frame, persistence: this.pending });
		this.pending = await performPersistenceRequests(this.database, result.persistence, this.options);
		return result;
	}
}
