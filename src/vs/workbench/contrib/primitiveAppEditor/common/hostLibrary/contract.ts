/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Host Library, host-contract (library.host-storage-contract)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (4. Host Contract, 6.1 Host capability)
 *  Boundary: App Editer.md (22. Runtime Contract, 31. Generated Function Runtime, 31. Persistence Host)
 *  Self-contained data: no import, so every language implementation and runner can read the same contract.
 *--------------------------------------------------------------------------------------------*/

export const enum HostCapability {
	RuntimeFrameLoop = 'runtime.frame_loop',
	RuntimeHttp = 'runtime.http',
	RuntimeInProcess = 'runtime.in_process',
	PersistenceHost = 'persistence.host',
	PersistenceRemote = 'persistence.remote',
	PersistenceEndpoint = 'persistence.endpoint',
	PersistenceScopeNamed = 'persistence.scope.named',
}

/** The capability names a Host Library may declare (6.1), with their meaning. */
export const hostCapabilities: Readonly<Record<string, string>> = Object.freeze({
	[HostCapability.RuntimeFrameLoop]: 'one frame per display frame',
	[HostCapability.RuntimeHttp]: 'POST /api/runtime/frame and GET /api/runtime/state',
	[HostCapability.RuntimeInProcess]: 'explicit frames through ExecuteFrame / step',
	[HostCapability.PersistenceHost]: 'performs Persistence Requests through the Storage Port',
	[HostCapability.PersistenceRemote]: 'client of POST /api/runtime/persistence',
	[HostCapability.PersistenceEndpoint]: 'server of POST /api/runtime/persistence: validation, scope and Application authorization policy',
	[HostCapability.PersistenceScopeNamed]: 'named Persistence Scope through IPersistenceScopeProvider',
});

/** One way a frame enters the Host. Frames of one Instance are serialized whatever the entry is. */
export interface IHostFrameEntry {
	readonly capability: string;
	readonly environments: readonly string[];
	readonly entry: string;
}

export const hostContract = Object.freeze({
	load: Object.freeze({
		plan: 'the Execution Plan of the Context is built from application.definition.json',
		initialState: 'read once: Storage state.initial_read (backend) or the loader given by the Application (frontend)',
		reject: 'a Load reject or a missing required capability does not start the Runtime: startup fails, no endpoint is published, the Application is told',
	}),
	frame: Object.freeze({
		entries: Object.freeze([
			Object.freeze({ capability: HostCapability.RuntimeFrameLoop, environments: Object.freeze(['browser']), entry: 'one frame per display frame' }),
			Object.freeze({ capability: HostCapability.RuntimeHttp, environments: Object.freeze(['dotnet']), entry: 'POST /api/runtime/frame, GET /api/runtime/state' }),
			Object.freeze({ capability: HostCapability.RuntimeInProcess, environments: Object.freeze(['browser', 'dotnet']), entry: 'ExecuteFrame(frameInput) / step(frameInput)' }),
		]) as readonly IHostFrameEntry[],
		order: 'frames of one Instance are serialized',
		reject: 'a frame reject keeps the Runtime State and discards its Requests',
	}),
	persistenceHost: Object.freeze({
		order: 'after the frame commit, Requests run in Request Order through the Storage Port save / load',
		result: 'Results are given to the Input Capture of the next frame',
		scope: 'the Host builds the stored key of the Persistence Scope (application / named); the Storage treats it as opaque',
		remote: 'a browser Host calls POST /api/runtime/persistence as a client',
	}),
	lifecycle: Object.freeze({
		state: 'the Runtime State is transient and never written back to the Storage by the Host',
	}),
});
