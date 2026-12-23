/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Library Release drift check and self-containment (library.release-registry)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (4. Library Release Registry / Release Ledger, 5.2 determinism)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { readdirSync, readFileSync } from 'fs';
import { FileAccess } from '../../../../../base/common/network.js';
import { join, resolve } from '../../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { releaseContractSources, releaseLedgerSource } from '../../common/libraryRelease/libraryReleaseResources.js';
import { primitiveContracts } from '../../common/primitiveLibrary/contract.js';
import { hostCapabilities, hostContract } from '../../common/hostLibrary/contract.js';
import { rendererCanvas, rendererContractErrors, rendererContracts } from '../../common/rendererLibrary/contract.js';
import { stateAddressMembers, storageCapabilities, storageContractRules, storageOperations, storedKeyLength } from '../../common/storageLibrary/contract.js';

/** common/ in the source tree (the test may run from out/, where only compiled JavaScript exists). */
const common = resolve(FileAccess.asFileUri('vs/workbench/contrib/primitiveAppEditor/common').fsPath).replaceAll('\\', '/').replace('/out/vs/', '/src/vs/');
const read = (path: string) => readFileSync(join(common, path), 'utf8').replace(/\r\n/g, '\n');
const regenerate = 'run node --experimental-strip-types tools/primitive-app-editor/library-release-resources/generate.ts';

suite('Primitive App Editor - Library Release: drift check', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('contract.json equals contract.ts', () => {
		const checked: readonly (readonly [string, unknown])[] = [
			['primitiveLibrary/contract.json', { executors: primitiveContracts }],
			['rendererLibrary/contract.json', { canvas: rendererCanvas, errors: rendererContractErrors, executors: rendererContracts }],
			['hostLibrary/contract.json', { capabilities: Object.entries(hostCapabilities).map(([capability, meaning]) => ({ capability, meaning })), ...hostContract }],
			['storageLibrary/contract.json', { capabilities: storageCapabilities.map(capability => ({ capability })), operations: storageOperations, storedKeyLength, stateAddressMembers, rules: storageContractRules }],
		];
		for (const [path, expected] of checked) {
			const text = read(path);
			const value = JSON.parse(text);
			assert.deepStrictEqual(value, JSON.parse(JSON.stringify(expected)), `${path} drift: ${regenerate}`);
			assert.strictEqual(text, `${JSON.stringify(value, null, 2)}\n`, `${path} format: ${regenerate}`);
		}
	});

	test('the embedded Contract data and Ledger equal the files', () => {
		const paths = [
			'primitiveLibrary/contract.json', 'rendererLibrary/contract.json', 'hostLibrary/contract.json', 'storageLibrary/contract.json',
			...['primitiveLibrary/vectors', 'runtimeLibrary/vectors', 'runtimeLibrary/persistence-vectors', 'rendererLibrary/vectors', 'hostLibrary/vectors', 'storageLibrary/vectors'].flatMap(directory => readdirSync(join(common, directory)).map(file => `${directory}/${file}`)),
		].sort();
		assert.deepStrictEqual(releaseContractSources.map(source => ({ ...source })), paths.map(path => ({ path, content: read(path) })), regenerate);
		assert.strictEqual(releaseLedgerSource, read('libraryRelease/ledger.json'), regenerate);
	});

	test('support / artifact / bump / lock are self-contained', () => {
		const modules = ['support', 'artifact', 'bump', 'lock'];
		for (const module of modules) {
			const source = read(`libraryRelease/${module}.ts`);
			for (const [, specifier] of source.matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)) {
				assert.ok(modules.some(name => specifier === `./${name}.js`), `${module}.ts imports ${specifier}`);
			}
			assert.doesNotMatch(source, /\b(?:process|require|Buffer|__dirname|window|document)\b[.([]/, module);
		}
	});
});
