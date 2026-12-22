/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Host Conformance, host-browser-typescript as the client of a running Host (library.host-browser-typescript)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (4. Host Conformance Vectors)
 *
 *  Started by ../csharp/BrowserHostConformanceTests.cs. stdin = one command as JSON, stdout = its outcome as JSON:
 *    { base, headers, requests }            -> { results, diagnostic? }                       one batch through the endpoint
 *    { base, headers, definition, rows, frames } -> { diagnostics, frames: [{ persistence, diagnostics }], state }  explicit frames
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from 'node:fs';
import { loadBrowserHost } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/hostLibrary/web/typescript/load.js';
import { createPersistenceTransport, performPersistenceBatch } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/hostLibrary/web/typescript/persistence.js';
import { createTypescriptRuntimePrimitives } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/runtimeLibrary/runtimeLibraryPrimitives.js';
import { IRuntimeFrameInput, IRuntimePersistenceRequest } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/runtimeLibrary/typescript/frame.js';

interface ICommand {
	readonly base: string;
	readonly headers: Readonly<Record<string, string>>;
	readonly requests?: readonly IRuntimePersistenceRequest[];
	readonly definition?: unknown;
	/** row uuid -> column name -> value. */
	readonly rows?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
	readonly frames?: readonly IRuntimeFrameInput[];
}

async function run(command: ICommand): Promise<unknown> {
	const persistence = createPersistenceTransport(command.base, { headers: command.headers });
	if (command.requests) {
		return performPersistenceBatch(persistence, command.requests);
	}
	const host = await loadBrowserHost({
		definition: command.definition,
		primitives: createTypescriptRuntimePrimitives(),
		readInitialRow: async ({ row_uuid }) => command.rows![row_uuid],
		persistence,
		// Only explicit frames: node has no display.
		scheduler: { request: () => undefined, cancel: () => { } },
	});
	const diagnostics: string[] = [];
	host.onPersistenceDiagnostic(({ message }) => diagnostics.push(message));
	const frames = [];
	for (const frame of command.frames!) {
		const result = await host.step(frame);
		frames.push({ persistence: result.persistence, diagnostics: result.diagnostics });
	}
	await host.settled();
	return { diagnostics, frames, state: host.state };
}

process.stdout.write(JSON.stringify(await run(JSON.parse(readFileSync(0, 'utf8')))));
