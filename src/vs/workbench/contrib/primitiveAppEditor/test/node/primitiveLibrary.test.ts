/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library / Primitive Library Registry / Conformance (function.primitive-library-registry,
 *  function.primitive-library-csharp, function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Primitive Library, 17. Primitive Library Registry,
 *  17. Primitive Library Conformance, 18. Executor Dispatch)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { readdirSync, readFileSync } from 'fs';
import { join, resolve } from '../../../../../base/common/path.js';
import { FileAccess } from '../../../../../base/common/network.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { dispatch, UnknownFunctionException } from '../../common/functionDispatcher.js';
import { functionCatalog, implementedFunctionPrimitives } from '../../common/functionPrimitive.js';
import { IPrimitiveContract, primitiveContracts } from '../../common/primitiveLibrary/contract.js';
import { primitiveLibraryResources } from '../../common/primitiveLibrary/primitiveLibraryResources.js';
import {
	IPrimitiveLibraryRegistryEntry, IPrimitiveLibraryValidateContext, ITypescriptPrimitiveModuleRef, PrimitiveLibraryResolveFailure,
	primitiveLibraryRegistry, resolvePrimitiveLibraryImplementation, validatePrimitiveLibraryRegistry,
} from '../../common/primitiveLibrary/registry.js';
import { typescriptPrimitiveModules } from '../../common/primitiveLibrary/typescriptLibrary.js';

/** primitiveLibrary/ in the source tree (the test may run from out/, where only compiled JavaScript exists). */
const libraryDir = resolve(FileAccess.asFileUri('vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary').fsPath)
	.replaceAll('\\', '/').replace('/out/vs/', '/src/vs/');

const catalogExecutors = Object.values(functionCatalog).flat();

function context(overrides: Partial<IPrimitiveLibraryValidateContext> = {}): IPrimitiveLibraryValidateContext {
	return { resources: primitiveLibraryResources, catalogExecutors, contracts: primitiveContracts, typescriptModules: typescriptPrimitiveModules, ...overrides };
}

function withEntry(executor: string, change: (entry: IPrimitiveLibraryRegistryEntry) => IPrimitiveLibraryRegistryEntry): IPrimitiveLibraryRegistryEntry[] {
	return primitiveLibraryRegistry.map(entry => entry.executor === executor ? change(entry) : entry);
}

function messages(registry: readonly IPrimitiveLibraryRegistryEntry[], overrides: Partial<IPrimitiveLibraryValidateContext> = {}): string[] {
	return validatePrimitiveLibraryRegistry(registry, context(overrides)).map(diagnostic => `${diagnostic.executor}: ${diagnostic.message}`);
}

function listSources(dir: string, extension: string): string[] {
	return readdirSync(dir, { recursive: true, withFileTypes: true })
		.filter(entry => entry.isFile() && entry.name.endsWith(extension))
		.map(entry => join(entry.parentPath, entry.name));
}

suite('Primitive App Editor - Primitive Library Registry (17. Primitive Library Registry)', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('the Registry holds the 32 Catalog executors, each with its typescript, csharp and dart implementation, and passes Registry Validate', () => {
		assert.strictEqual(primitiveLibraryRegistry.length, 32);
		assert.deepStrictEqual(primitiveLibraryRegistry.map(entry => entry.executor).sort(), [...catalogExecutors].sort());
		assert.deepStrictEqual(primitiveContracts.map(contract => contract.executor).sort(), [...catalogExecutors].sort());
		for (const entry of primitiveLibraryRegistry) {
			assert.deepStrictEqual(entry.implementations.map(implementation => implementation.language), ['typescript', 'csharp', 'dart'], entry.executor);
			assert.deepStrictEqual(entry.implementations[0].environments, ['editor', 'browser']);
			assert.deepStrictEqual(entry.implementations[1], { language: 'csharp', path: `csharp/${entry.executor}.cs`, symbol: entry.executor, environments: ['dotnet'] });
			const typescriptFile = entry.implementations[0].path.slice('typescript/'.length).replace(/\.ts$/, '');
			assert.deepStrictEqual(entry.implementations[2], { language: 'dart', path: `dart/${typescriptFile}.dart`, symbol: entry.implementations[0].symbol, environments: ['dart'] });
		}
		assert.deepStrictEqual(messages(primitiveLibraryRegistry), []);
	});

	test('Registry example: Linear -> typescript/linear.ts (editor | browser), csharp/Linear.cs (dotnet) and dart/linear.dart (dart), symbol Linear', () => {
		const linear = primitiveLibraryRegistry.find(entry => entry.executor === 'Linear')!;
		assert.deepStrictEqual(linear, {
			executor: 'Linear', category: 'math', implementations: [
				{ language: 'typescript', path: 'typescript/linear.ts', symbol: 'Linear', environments: ['editor', 'browser'] },
				{ language: 'csharp', path: 'csharp/Linear.cs', symbol: 'Linear', environments: ['dotnet'] },
				{ language: 'dart', path: 'dart/linear.dart', symbol: 'Linear', environments: ['dart'] },
			]
		});
	});

	test('Resolve (executor, language): match, unknown executor, missing implementation without a fallback to another language', () => {
		const resolved = resolvePrimitiveLibraryImplementation('Noise', 'typescript');
		assert.ok(resolved.ok);
		assert.strictEqual(resolved.implementation.path, 'typescript/noise.ts');
		assert.deepStrictEqual(resolvePrimitiveLibraryImplementation('noise', 'typescript'), { ok: false, reason: PrimitiveLibraryResolveFailure.UnknownExecutor });
		assert.deepStrictEqual(resolvePrimitiveLibraryImplementation('Median', 'typescript'), { ok: false, reason: PrimitiveLibraryResolveFailure.UnknownExecutor });
		const csharp = resolvePrimitiveLibraryImplementation('Noise', 'csharp');
		assert.ok(csharp.ok);
		assert.deepStrictEqual(csharp.implementation, { language: 'csharp', path: 'csharp/Noise.cs', symbol: 'Noise', environments: ['dotnet'] });
		const dart = resolvePrimitiveLibraryImplementation('Noise', 'dart');
		assert.ok(dart.ok);
		assert.deepStrictEqual(dart.implementation, { language: 'dart', path: 'dart/noise.dart', symbol: 'Noise', environments: ['dart'] });
		const withoutDart = withEntry('Noise', entry => ({ ...entry, implementations: entry.implementations.filter(implementation => implementation.language !== 'dart') }));
		assert.deepStrictEqual(resolvePrimitiveLibraryImplementation('Noise', 'dart', withoutDart), { ok: false, reason: PrimitiveLibraryResolveFailure.MissingImplementation });
		assert.deepStrictEqual(resolvePrimitiveLibraryImplementation('Noise', 'flutter'), { ok: false, reason: PrimitiveLibraryResolveFailure.MissingImplementation });
	});

	test('Registry Validate rejects duplicate executor, duplicate (executor, language) and duplicate path', () => {
		const linear = primitiveLibraryRegistry[0];
		assert.ok(messages([...primitiveLibraryRegistry, linear]).includes('Linear: executor is not unique in the Registry'));
		assert.ok(messages(withEntry('Sin', entry => ({ ...entry, implementations: [...entry.implementations, { ...entry.implementations[0], path: 'typescript/sin2.ts' }] })))
			.includes('Sin: (executor, language) is not unique: typescript'));
		assert.ok(messages(withEntry('Sin', entry => ({ ...entry, implementations: [{ ...entry.implementations[0], path: 'typescript/linear.ts' }] })))
			.includes('Sin: path \'typescript/linear.ts\' is not unique in the Registry'));
	});

	test('Registry Validate rejects a language outside typescript | csharp | dart and environments outside the language set', () => {
		assert.ok(messages(withEntry('Exp', entry => ({ ...entry, implementations: [...entry.implementations, { language: 'python', path: 'python/exp.py', symbol: 'Exp', environments: ['cpython'] }] })))
			.includes('Exp: language \'python\' is not one of typescript | csharp | dart'));
		assert.ok(messages(withEntry('Exp', entry => ({ ...entry, implementations: [{ ...entry.implementations[0], environments: ['editor', 'node'] }] })))
			.includes('Exp: environment \'node\' is not allowed for typescript (editor | browser)'));
		assert.ok(messages(withEntry('Exp', entry => ({ ...entry, implementations: entry.implementations.map(implementation => implementation.language === 'dart' ? { ...implementation, environments: ['dart', 'flutter'] } : implementation) })))
			.includes('Exp: environment \'flutter\' is not allowed for dart (dart)'));
		assert.ok(messages(withEntry('Exp', entry => ({ ...entry, implementations: [{ ...entry.implementations[0], environments: [] }] })))
			.includes('Exp: typescript implementation declares no environment'));
	});

	test('Registry Validate rejects a path that does not exist in the Library Resource or lies outside its language directory', () => {
		const registered = withEntry('Exp', entry => ({ ...entry, implementations: entry.implementations.map(implementation => implementation.language === 'csharp' ? { ...implementation, path: 'csharp/Exponential.cs' } : implementation) }));
		assert.ok(messages(registered).includes('Exp: path \'csharp/Exponential.cs\' does not exist in the Library Resource'));
		assert.deepStrictEqual(messages(registered, { resources: [...primitiveLibraryResources, { language: 'csharp', path: 'csharp/Exponential.cs' }] }), [], 'a csharp source present in the Resource is accepted');
		assert.ok(messages(primitiveLibraryRegistry, { resources: primitiveLibraryResources.filter(resource => resource.path !== 'csharp/Exp.cs') })
			.includes('Exp: path \'csharp/Exp.cs\' does not exist in the Library Resource'));
		assert.ok(messages(primitiveLibraryRegistry, { resources: primitiveLibraryResources.filter(resource => resource.path !== 'typescript/exp.ts') })
			.includes('Exp: path \'typescript/exp.ts\' does not exist in the Library Resource'));
		assert.ok(messages(withEntry('Exp', entry => ({ ...entry, implementations: [{ ...entry.implementations[0], path: 'csharp/exp.ts' }] })))
			.includes('Exp: path \'csharp/exp.ts\' is outside the typescript/ directory'));
	});

	test('Registry Validate requires the executor set = the 32 Catalog executors and a typescript implementation for each', () => {
		assert.ok(messages(primitiveLibraryRegistry.filter(entry => entry.executor !== 'Load')).includes('Load: Catalog executor is missing from the Registry'));
		assert.ok(messages(primitiveLibraryRegistry, { catalogExecutors: catalogExecutors.filter(executor => executor !== 'Load') }).includes('Load: executor is not a Catalog executor'));
		assert.ok(messages(withEntry('Load', entry => ({ ...entry, implementations: [{ language: 'csharp', path: 'csharp/Load.cs', symbol: 'Load', environments: ['dotnet'] }] })))
			.includes('Load: executor has no typescript implementation (Editor Preview Code Primitive)'));
	});

	test('Registry Validate rejects a Catalog executor without a csharp implementation', () => {
		const withoutCSharp = withEntry('Aggregate', entry => ({ ...entry, implementations: entry.implementations.filter(implementation => implementation.language !== 'csharp') }));
		assert.deepStrictEqual(messages(withoutCSharp), ['Aggregate: executor has no csharp implementation']);
		assert.deepStrictEqual(resolvePrimitiveLibraryImplementation('Aggregate', 'csharp', withoutCSharp), { ok: false, reason: PrimitiveLibraryResolveFailure.MissingImplementation });
		assert.ok(messages(withEntry('Aggregate', entry => ({ ...entry, implementations: entry.implementations.map(implementation => implementation.language === 'csharp' ? { ...implementation, environments: ['dotnet', 'browser'] } : implementation) })))
			.includes('Aggregate: environment \'browser\' is not allowed for csharp (dotnet)'));
	});

	test('Registry Validate rejects a Catalog executor without a dart implementation', () => {
		const withoutDart = withEntry('Aggregate', entry => ({ ...entry, implementations: entry.implementations.filter(implementation => implementation.language !== 'dart') }));
		assert.deepStrictEqual(messages(withoutDart), ['Aggregate: executor has no dart implementation']);
		assert.deepStrictEqual(resolvePrimitiveLibraryImplementation('Aggregate', 'dart', withoutDart), { ok: false, reason: PrimitiveLibraryResolveFailure.MissingImplementation });
		assert.ok(messages(primitiveLibraryRegistry, { resources: primitiveLibraryResources.filter(resource => resource.path !== 'dart/aggregate.dart') })
			.includes('Aggregate: path \'dart/aggregate.dart\' does not exist in the Library Resource'));
	});

	test('Registry Validate requires the module to export the symbol and implement the executor', () => {
		assert.ok(messages(withEntry('Set', entry => ({ ...entry, implementations: [{ ...entry.implementations[0], symbol: 'Set' }] })))
			.includes('Set: typescript module \'typescript/set.ts\' does not export \'Set\''));
		const swapped = new Map<string, ITypescriptPrimitiveModuleRef>(typescriptPrimitiveModules);
		swapped.set('typescript/add.ts', typescriptPrimitiveModules.get('typescript/clamp.ts')!);
		assert.ok(messages(primitiveLibraryRegistry, { typescriptModules: swapped }).includes('Add: typescript module \'typescript/add.ts\' implements executor \'Clamp\''));
		const missing = new Map<string, ITypescriptPrimitiveModuleRef>(typescriptPrimitiveModules);
		missing.delete('typescript/add.ts');
		assert.ok(messages(primitiveLibraryRegistry, { typescriptModules: missing }).includes('Add: typescript module \'typescript/add.ts\' is not loaded by the Library'));
	});

	test('Registry Validate requires contract.ts = the typescript Function Definition (key order free) and the same category', () => {
		const change = (executor: string, edit: (contract: IPrimitiveContract) => IPrimitiveContract) => primitiveContracts.map(contract => contract.executor === executor ? edit(contract) : contract);
		const reordered = change('Linear', contract => ({ output: contract.output, parameters: contract.parameters, constructor: contract.constructor, input: contract.input, signature: contract.signature, formula: contract.formula, name: contract.name, category: contract.category, executor: contract.executor }));
		assert.deepStrictEqual(messages(primitiveLibraryRegistry, { contracts: reordered }), []);
		for (const edit of [
			(contract: IPrimitiveContract) => ({ ...contract, parameters: [{ name: 'a', kind: 'double', default: 2 }, { name: 'b', kind: 'double', default: 0 }] }),
			(contract: IPrimitiveContract) => ({ ...contract, output: { kind: 'bool' } }),
			(contract: IPrimitiveContract) => ({ ...contract, formula: 'y = ax' }),
			(contract: IPrimitiveContract) => ({ ...contract, kindVariables: { T: ['double'] } }),
		]) {
			assert.ok(messages(primitiveLibraryRegistry, { contracts: change('Linear', edit) }).includes('Linear: contract.ts differs from the typescript Function Definition'));
		}
		assert.ok(messages(primitiveLibraryRegistry, { contracts: change('Set', contract => ({ ...contract, kindVariables: { T: ['double', 'json'] } })) })
			.includes('Set: contract.ts differs from the typescript Function Definition'));
		assert.ok(messages(primitiveLibraryRegistry, { contracts: change('Linear', contract => ({ ...contract, category: 'state' })) })
			.includes('Linear: category \'math\' differs from the contract category \'state\''));
		assert.ok(messages(primitiveLibraryRegistry, { contracts: primitiveContracts.filter(contract => contract.executor !== 'Linear') })
			.includes('Linear: executor has no Function Definition Contract in contract.ts'));
		assert.ok(messages(primitiveLibraryRegistry, { contracts: [...primitiveContracts, { ...primitiveContracts[0], executor: 'Median' }] })
			.includes('Median: contract.ts declares an executor outside the Registry'));
	});

	test('the Editor implemented primitives are the Library typescript definitions (functionPrimitive.ts keeps its exports)', () => {
		assert.deepStrictEqual(implementedFunctionPrimitives.map(definition => definition.executor).sort(), [...catalogExecutors].sort());
		for (const definition of implementedFunctionPrimitives) {
			const resolved = resolvePrimitiveLibraryImplementation(definition.executor, 'typescript');
			assert.ok(resolved.ok);
			assert.strictEqual(typescriptPrimitiveModules.get(resolved.implementation.path)!.definition, definition, definition.executor);
		}
	});
});

suite('Primitive App Editor - Primitive Library layout and Library Resource (17. Primitive Library)', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('drift check: the Library Resource equals the language directory sources (sorted, vectors / runners excluded)', () => {
		const expected: { language: string; path: string; content: string }[] = [];
		for (const [language, extension] of [['typescript', '.ts'], ['csharp', '.cs'], ['dart', '.dart']] as const) {
			let files: string[];
			try {
				files = listSources(join(libraryDir, language), extension);
			} catch {
				continue;
			}
			for (const file of files) {
				expected.push({ language, path: file.slice(libraryDir.length + 1).replaceAll('\\', '/'), content: readFileSync(file, 'utf8').replace(/\r\n/g, '\n') });
			}
		}
		expected.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
		assert.strictEqual(expected.length, 99, 'support.ts + 32 executor files, Support.cs + 32 executor files, support.dart + 32 executor files');
		assert.deepStrictEqual(primitiveLibraryResources.map(resource => ({ ...resource })), expected,
			'Library Resource drift: run node --experimental-strip-types tools/primitive-app-editor/primitive-library-resources/generate.ts');
		assert.ok(primitiveLibraryResources.every(resource => !resource.path.startsWith('vectors/')));
		const generated = readFileSync(join(libraryDir, 'primitiveLibraryResources.ts'), 'utf8');
		assert.match(generated, /GENERATED by tools\/primitive-app-editor\/primitive-library-resources\/generate\.ts/);
		assert.doesNotMatch(generated, /[^\x00-\x7f]/, 'the Resource is ASCII-only');
	});

	test('typescript/ is self-contained: relative imports inside typescript/ only, no Node-only global / DOM-only API', () => {
		const files = listSources(join(libraryDir, 'typescript'), '.ts');
		assert.strictEqual(files.length, 33);
		for (const file of files) {
			const source = readFileSync(file, 'utf8');
			const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').replace(/'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g, '\'\'');
			const modules = [...source.matchAll(/^(?:import|export)[^;]*?from '([^']+)';/gm)].map(match => match[1]);
			for (const module of modules) {
				assert.match(module, /^\.\/[a-z]+\.js$/, `${file}: ${module}`);
			}
			assert.doesNotMatch(code, /\brequire\s*\(|\bimport\s*\(/, file);
			assert.doesNotMatch(code, /\b(process|Buffer|__dirname|__filename|global|module|exports|window|document|navigator|globalThis|setTimeout|setInterval|fetch|localStorage)\b(?!\s*:)/, file);
		}
	});

	test('csharp/ declares every Registry symbol in the Library-specific namespace and depends on the .NET standard library only', () => {
		const files = listSources(join(libraryDir, 'csharp'), '.cs');
		assert.strictEqual(files.length, 33, 'Support.cs + 32 executor files');
		for (const entry of primitiveLibraryRegistry) {
			const implementation = entry.implementations.find(candidate => candidate.language === 'csharp')!;
			const resource = primitiveLibraryResources.find(candidate => candidate.path === implementation.path)!;
			assert.ok(resource, implementation.path);
			assert.match(resource.content, /^namespace PrimitiveAppEditor\.PrimitiveLibrary$/m, implementation.path);
			assert.match(resource.content, new RegExp(`^\tpublic sealed class ${implementation.symbol}$`, 'm'), implementation.path);
			assert.match(resource.content, new RegExp(`public static JsonNode\\? EvaluateArguments\\(PrimitiveArguments args, PrimitiveKindBindings kinds\\)`), implementation.path);
		}
		for (const file of files) {
			for (const using of readFileSync(file, 'utf8').split('\n').filter(line => line.startsWith('using '))) {
				assert.match(using, /^using System(\.Collections\.Generic|\.Text\.Json|\.Text\.Json\.Nodes)?;$/, file);
			}
		}
	});

	test('dart/ declares every Registry symbol and depends on the Dart standard library only (no Flutter SDK)', () => {
		const files = listSources(join(libraryDir, 'dart'), '.dart');
		assert.strictEqual(files.length, 33, 'support.dart + 32 executor files');
		for (const entry of primitiveLibraryRegistry) {
			const implementation = entry.implementations.find(candidate => candidate.language === 'dart')!;
			const resource = primitiveLibraryResources.find(candidate => candidate.path === implementation.path)!;
			assert.ok(resource, implementation.path);
			assert.match(resource.content, new RegExp(`^final class ${implementation.symbol} \\{$`, 'm'), implementation.path);
			assert.match(resource.content, /static Object\? evaluateArguments\(PrimitiveArguments args, PrimitiveKindBindings kinds\)/, implementation.path);
		}
		for (const file of files) {
			const source = readFileSync(file, 'utf8');
			for (const directive of source.split('\n').filter(line => /^\s*(import|export|part)\b/.test(line))) {
				assert.match(directive, /^import ('dart:(math|convert)'( as [a-z]+)?|'[a-z_]+\.dart');$/, file);
			}
			assert.doesNotMatch(source, /['"](package|dart:ui|dart:io|dart:html):?/, `${file}: no package / Flutter (dart:ui) / platform import`);
		}
	});

	test('every executor has a vectors file with normal, boundary and error cases; vectors are language-independent JSON', () => {
		const files = readdirSync(join(libraryDir, 'vectors')).filter(file => file.endsWith('.json')).sort();
		assert.deepStrictEqual(files, primitiveLibraryRegistry.map(entry => entry.implementations[0].path.slice('typescript/'.length).replace(/\.ts$/, '.json')).sort());
		for (const file of files) {
			const vector = JSON.parse(readFileSync(join(libraryDir, 'vectors', file), 'utf8')) as IVectorFile;
			assert.ok(primitiveLibraryRegistry.some(entry => entry.executor === vector.executor), file);
			assert.ok(vector.cases.some(item => !isErrorExpect(item.expect)), `${file}: a normal case`);
			assert.ok(vector.cases.some(item => isErrorExpect(item.expect)), `${file}: an error case`);
			assert.ok(vector.cases.length >= 3, `${file}: normal / boundary / error`);
			for (const item of vector.cases) {
				assert.deepStrictEqual(Object.keys(item).filter(key => key !== 'kinds'), ['name', 'constructor', 'input', 'parameters', 'expect'], `${file}: ${item.name}`);
				assert.deepStrictEqual(Object.keys(item.expect), [isErrorExpect(item.expect) ? 'error' : 'value'], `${file}: ${item.name}`);
			}
		}
	});
});

interface IVectorCase {
	readonly name: string;
	readonly kinds?: Readonly<Record<string, string>>;
	readonly constructor: Readonly<Record<string, unknown>>;
	readonly input: Readonly<Record<string, unknown>>;
	readonly parameters: Readonly<Record<string, unknown>>;
	readonly expect: { readonly value: unknown } | { readonly error: true };
}

function isErrorExpect(expect: IVectorCase['expect']): expect is { readonly error: true } {
	return Object.prototype.hasOwnProperty.call(expect, 'error');
}

interface IVectorFile {
	readonly executor: string;
	readonly cases: readonly IVectorCase[];
}

/** Executors whose result comes from standard library transcendental functions (|actual - expect| <= 1e-12 * max(1, |expect|)). */
const transcendental = new Set(['Sin', 'Exp', 'Logistic', 'Rotate', 'Distance']);

function conforms(actual: unknown, expected: unknown, tolerant: boolean): boolean {
	if (typeof expected === 'number') {
		return typeof actual === 'number' && Number.isFinite(actual) && (tolerant ? Math.abs(actual - expected) <= 1e-12 * Math.max(1, Math.abs(expected)) : actual === expected);
	}
	if (Array.isArray(expected)) {
		return Array.isArray(actual) && actual.length === expected.length && expected.every((item, index) => conforms(actual[index], item, tolerant));
	}
	if (expected !== null && typeof expected === 'object') {
		if (actual === null || typeof actual !== 'object' || Array.isArray(actual)) {
			return false;
		}
		const keys = Object.keys(expected).sort();
		return JSON.stringify(Object.keys(actual).sort()) === JSON.stringify(keys) && keys.every(key => conforms((actual as Record<string, unknown>)[key], (expected as Record<string, unknown>)[key], tolerant));
	}
	return actual === expected;
}

suite('Primitive App Editor - Primitive Library Conformance, typescript runner (17. Primitive Library Conformance)', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	const vectorDir = join(libraryDir, 'vectors');
	for (const file of readdirSync(vectorDir).filter(name => name.endsWith('.json')).sort()) {
		const vector = JSON.parse(readFileSync(join(vectorDir, file), 'utf8')) as IVectorFile;
		test(`${vector.executor}: every case of vectors/${file} (typescript implementation through the Registry)`, () => {
			const resolved = resolvePrimitiveLibraryImplementation(vector.executor, 'typescript');
			assert.ok(resolved.ok, vector.executor);
			const implementation = typescriptPrimitiveModules.get(resolved.implementation.path)!.implementation;
			for (const item of vector.cases) {
				// absent key = the Function Definition Contract default; null is a value, never absent.
				const args = { ...item.constructor, ...item.input, ...item.parameters };
				const where = `${vector.executor} / ${item.name}`;
				if (isErrorExpect(item.expect)) {
					assert.throws(() => implementation.evaluate(args, item.kinds ?? {}), Error, where);
					assert.throws(() => dispatch(vector.executor, args, item.kinds ?? {}), Error, `${where} (dispatch)`);
					continue;
				}
				const actual = implementation.evaluate(args, item.kinds ?? {});
				assert.ok(conforms(actual, item.expect.value, transcendental.has(vector.executor)), `${where}: ${JSON.stringify(actual)} != ${JSON.stringify(item.expect.value)}`);
				assert.deepStrictEqual(dispatch(vector.executor, args, item.kinds ?? {}), actual, `${where} (dispatch)`);
				if (actual !== null && typeof actual === 'object') {
					// json / vector outputs are detached from the input (no alias).
					for (const member of Object.values(args)) {
						assert.notStrictEqual(actual, member, `${where}: output aliases an input`);
					}
				}
			}
		});
	}

	test('the Dispatcher runs the Registry typescript implementation and keeps UnknownFunctionException for any other executor', () => {
		assert.strictEqual(dispatch('Linear', { x: 2, a: 3, b: 1 }), 7);
		for (const executor of ['linear', 'player_speed', 'Median', '']) {
			assert.throws(() => dispatch(executor, {}), (error: unknown) => error instanceof UnknownFunctionException && error.functionName === executor);
		}
	});
});
