/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Renderer Conformance, react runner: Library Resource materialization (renderer.library-react)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (27. Renderer Library: Library Resource, 27. Renderer Conformance)
 *
 *  Writes every source of the embedded Library Resource (rendererLibraryResources.ts: projection/typescript/ and
 *  presentation/react/) to .library/<path>, the same copy the Build integrates into a generated Next.js UI. The runner then
 *  type checks and renders exactly those sources with this package's react / react-dom (the Library sources live under
 *  src/, where no react package resolves). The Resource equals the directory sources (drift check test).
 *--------------------------------------------------------------------------------------------*/

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rendererLibraryResources } from '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/rendererLibrary/rendererLibraryResources.js';

const target = join(dirname(fileURLToPath(import.meta.url)), '..', '.library');
rmSync(target, { recursive: true, force: true });
for (const resource of rendererLibraryResources) {
	if (!/^(projection\/typescript|presentation\/react)\/[a-z]+\.tsx?$/.test(resource.path)) {
		throw new Error(`unexpected Library Resource path '${resource.path}'`);
	}
	const file = join(target, ...resource.path.split('/'));
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, resource.content);
}
console.log(`materialized ${rendererLibraryResources.length} Library Resource sources into .library/`);
