/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime Library, typescript Executor Resolve table (runtime.library-typescript)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Generated Function Runtime: Function Execute resolves the
 *  executor through the Primitive Library); boundary: 17. Primitive Library Registry (Resolve (executor, typescript))
 *--------------------------------------------------------------------------------------------*/

import { PrimitiveLibraryLanguage, primitiveLibraryRegistry, resolvePrimitiveLibraryImplementation } from '../primitiveLibrary/registry.js';
import { typescriptPrimitiveModules } from '../primitiveLibrary/typescriptLibrary.js';
import { IRuntimePrimitive, RuntimePrimitiveTable } from './typescript/load.js';

/**
 * The `executor -> implementation` table the typescript Runtime Library Loads with: every Primitive Library Registry
 * executor resolved by Resolve (executor, typescript) -> path -> the typescript implementation module. An executor
 * without a typescript implementation is absent, so the Runtime rejects it at Load (no fallback to another language).
 */
export function createTypescriptRuntimePrimitives(): RuntimePrimitiveTable {
	const table = new Map<string, IRuntimePrimitive>();
	for (const entry of primitiveLibraryRegistry) {
		const resolved = resolvePrimitiveLibraryImplementation(entry.executor, PrimitiveLibraryLanguage.TypeScript);
		const module = resolved.ok ? typescriptPrimitiveModules.get(resolved.implementation.path) : undefined;
		if (module) {
			table.set(entry.executor, module.implementation);
		}
	}
	return table;
}
