/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Storage Library, storage-contract (library.host-storage-contract)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (5. Storage Contract, 6.2 Storage capability, 6.3 Reserved)
 *  Boundary: App Editer.md (31. Persistence Host: Storage Operation, 32. Runtime Save Data)
 *  Self-contained data: no import, so every language implementation and runner can read the same contract.
 *--------------------------------------------------------------------------------------------*/

export const enum StorageCapability {
	/** savedata.save / savedata.load, including the atomic save. */
	SaveDataSaveLoad = 'savedata.save_load',
	/** state.initial_read. */
	StateInitialRead = 'state.initial_read',
}

/** The capability names a Storage Library may declare (6.2). */
export const storageCapabilities: readonly string[] = Object.freeze([StorageCapability.SaveDataSaveLoad, StorageCapability.StateInitialRead]);

/** Names reserved without a definition (6.3): no Library declares or requires them. */
export const reservedStorageCapabilities: readonly string[] = Object.freeze(['table.crud']);

export interface IStorageOperationContract {
	readonly operation: string;
	readonly capability: string;
	readonly input: readonly string[];
	readonly results: readonly string[];
	/** What the operation does to the Storage. */
	readonly effect: string;
	/** False: every call has its own effect, so nobody repeats a call whose outcome is failed or unknown. */
	readonly idempotent: boolean;
}

/** The operations of 5.1. They address one stored key or a set of addresses; there is no range, join or query operation. */
export const storageOperations: readonly IStorageOperationContract[] = Object.freeze([
	Object.freeze({
		operation: 'savedata.save',
		capability: StorageCapability.SaveDataSaveLoad,
		input: Object.freeze(['stored_key', 'data']),
		results: Object.freeze(['ok', 'failed']),
		effect: 'one atomic unit: one new Save Event and the current row of the key (new key: new uuid; existing key: uuid kept, saveId and data updated); failed leaves neither',
		idempotent: false,
	}),
	Object.freeze({
		operation: 'savedata.load',
		capability: StorageCapability.SaveDataSaveLoad,
		input: Object.freeze(['stored_key']),
		results: Object.freeze(['ok', 'not_found', 'failed']),
		effect: 'none; ok carries the data of the current row',
		idempotent: true,
	}),
	Object.freeze({
		operation: 'state.initial_read',
		capability: StorageCapability.StateInitialRead,
		input: Object.freeze(['addresses']),
		results: Object.freeze(['ok', 'not_found', 'failed']),
		effect: 'none; ok carries the value of every address, not_found the addresses that do not exist',
		idempotent: true,
	}),
]);

/** Length of a stored key in code points. A key outside the range is failed, never cut or completed. */
export const storedKeyLength: { readonly min: number; readonly max: number } = Object.freeze({ min: 1, max: 512 });

/** An address of state.initial_read. */
export const stateAddressMembers: readonly string[] = Object.freeze(['table', 'row', 'column']);

/** Rules every Storage Library keeps (5.1). */
export const storageContractRules: Readonly<Record<string, string>> = Object.freeze({
	value: 'data and values are JSON values; reading returns the same JSON value (object key order has no meaning, numbers are binary64, text is a code point list)',
	stored_key: 'opaque text: never split, normalized, case-folded or interpreted as a scope',
	scope: 'stored keys are completely separate; there is no listing or reading by key prefix, and the Host builds scoped keys',
	failure: 'Storage errors become failed with diagnostics naming the Storage and the reason, without connection information or secrets',
	partial: 'failed never leaves a partial write; a Storage without an atomic save does not declare savedata.save_load',
	completion: 'a value is never completed or truncated to return ok',
	retry: 'neither Host nor Storage repeats a failed or unconfirmed save; one Request creates at most one Save Event',
});
