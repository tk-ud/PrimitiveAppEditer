/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Function / Program Scan (function.program-scan)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (30. Function / Program Scan)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { VSBuffer } from '../../../../../base/common/buffer.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { joinPath } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { FileOperationError, FileOperationResult, IFileService } from '../../../../../platform/files/common/files.js';
import { FileService } from '../../../../../platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '../../../../../platform/files/common/inMemoryFilesystemProvider.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import {
	classifyFunctionDeclarations,
	createFunctionScanStep,
	discoverFunctionPrograms,
	FunctionDeclarationHistories,
	FunctionDeclarationHistory,
	FunctionDeclarationRejectReason,
	IFunctionDeclaration,
	IFunctionDeclarationDiagnostic,
	isFunctionDeclarationDiagnostic,
	isFunctionDeclarationProgram,
	parseFunctionDeclaration,
	resolveFunctionExecutors,
	scanFunctions,
	validateFunctionDeclarations,
} from '../../common/functionProgramScan.js';
import { createFunctionRegistryEntry, IFunctionRegistryEntry } from '../../common/functionRegistry.js';
import { createFunctionPrimitiveExecutorCatalog, linearDefinition, toFunctionRegistryEntryInput } from '../../common/functionPrimitive.js';
import { openProjectDirectory, ProjectOpenPhase, ProjectOpenStatus } from '../../common/projectDirectory.js';

const F = '00000000-0000-4000-8000-0000000000f1';
const now = () => new Date('2026-10-15T00:00:00Z');
const linearEntry = () => createFunctionRegistryEntry({ ...toFunctionRegistryEntryInput(linearDefinition, 0), uuid: F }, undefined, now);
const missingEntry = () => createFunctionRegistryEntry({ ...toFunctionRegistryEntryInput({ ...linearDefinition, name: 'ghost', executor: 'Ghost' }, 1), uuid: '00000000-0000-4000-8000-0000000000f2' }, undefined, now);

suite('Primitive App Editor - Function / Program Scan (30. Function / Program Scan)', () => {
	const disposables = new DisposableStore();
	teardown(() => disposables.clear());

	ensureNoDisposablesAreLeakedInTestSuite();

	const root = URI.from({ scheme: 'mem', path: '/project' });

	function createFileService(): FileService {
		const fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('mem', disposables.add(new InMemoryFileSystemProvider())));
		return fileService;
	}

	test('Program Discovery lists files under functions/ recursively in path order', async () => {
		const fileService = createFileService();
		const functions = joinPath(root, 'functions');
		await fileService.writeFile(joinPath(functions, 'b.js'), VSBuffer.fromString(''));
		await fileService.writeFile(joinPath(functions, 'sub', 'a.js'), VSBuffer.fromString(''));
		await fileService.writeFile(joinPath(functions, 'a.js'), VSBuffer.fromString(''));
		const programs = await discoverFunctionPrograms(fileService, functions);
		assert.deepStrictEqual(programs.map(program => program.path), ['a.js', 'b.js', 'sub/a.js']);
	});

	test('missing functions/ discovers nothing and is not created; a file named functions is rejected', async () => {
		const fileService = createFileService();
		const functions = joinPath(root, 'functions');
		assert.deepStrictEqual(await discoverFunctionPrograms(fileService, functions), []);
		assert.strictEqual(await fileService.exists(functions), false);
		await fileService.writeFile(functions, VSBuffer.fromString(''));
		await assert.rejects(() => discoverFunctionPrograms(fileService, functions), /not a directory/);
	});

	test('non-NotFound resolve failures reject instead of discovering nothing', async () => {
		const fileService = createFileService();
		const denied = Object.create(fileService) as IFileService;
		denied.resolve = async () => { throw new FileOperationError('denied', FileOperationResult.FILE_PERMISSION_DENIED); };
		await assert.rejects(() => discoverFunctionPrograms(denied, joinPath(root, 'functions')), /denied/);

		const steps = {
			createStorage: async () => { }, openStorage: async () => { }, editorDdlScan: async () => { }, schemaVersionResolve: async () => { }, migrationApply: async () => { }, registryLoad: async () => { }, assetScan: async () => { },
			functionScan: createFunctionScanStep(denied, createFunctionPrimitiveExecutorCatalog(), async () => [linearEntry()]),
		};
		const openFs = createFileService();
		openFs.resolve = denied.resolve;
		await assert.rejects(() => openProjectDirectory(openFs, root, steps), /denied/);
	});

	test('duplicate function UUIDs reject in Scan and Open (function_registry Validate)', async () => {
		const catalog = createFunctionPrimitiveExecutorCatalog();
		const duplicate = () => [linearEntry(), createFunctionRegistryEntry({ ...toFunctionRegistryEntryInput(linearDefinition, 1), name: 'linear2', uuid: F }, undefined, now)];
		assert.throws(() => resolveFunctionExecutors(duplicate(), catalog), /duplicate function uuid/);
		await assert.rejects(() => scanFunctions(createFileService(), joinPath(root, 'functions'), duplicate(), catalog), /duplicate function uuid/);

		const fileService = createFileService();
		const noop = async () => { };
		await assert.rejects(() => openProjectDirectory(fileService, root, {
			createStorage: noop, openStorage: noop, editorDdlScan: noop, schemaVersionResolve: noop, migrationApply: noop, registryLoad: noop, assetScan: noop,
			functionScan: createFunctionScanStep(fileService, catalog, async () => duplicate()),
		}), /duplicate function uuid/);
	});

	test('Executor Resolve maps Registry executor to a Code Primitive', () => {
		const resolutions = resolveFunctionExecutors([linearEntry()], createFunctionPrimitiveExecutorCatalog());
		assert.deepStrictEqual(resolutions.map(resolution => [resolution.entry.name, resolution.executor]), [['linear', 'Linear']]);
	});

	test('Missing executor rejects', async () => {
		const catalog = createFunctionPrimitiveExecutorCatalog();
		assert.throws(() => resolveFunctionExecutors([linearEntry(), missingEntry()], catalog), /Ghost/);
		await assert.rejects(() => scanFunctions(createFileService(), joinPath(root, 'functions'), [missingEntry()], catalog), /Ghost/);
	});

	test('scanFunctions returns programs and resolutions', async () => {
		const fileService = createFileService();
		const functions = joinPath(root, 'functions');
		await fileService.writeFile(joinPath(functions, 'x.js'), VSBuffer.fromString(''));
		const result = await scanFunctions(fileService, functions, [linearEntry()], createFunctionPrimitiveExecutorCatalog());
		assert.strictEqual(result.programs.length, 1);
		assert.strictEqual(result.resolutions.length, 1);
	});

	test('functionScan open step plugs into Open: Ready with valid executors, rejects before Editor Ready otherwise', async () => {
		const noop = async () => { };
		const catalog = createFunctionPrimitiveExecutorCatalog();
		const stepsFor = (fileService: FileService, entries: () => ReturnType<typeof linearEntry>[]) => ({
			createStorage: noop, openStorage: noop, editorDdlScan: noop, schemaVersionResolve: noop, migrationApply: noop, registryLoad: noop, assetScan: noop,
			functionScan: createFunctionScanStep(fileService, catalog, async () => entries()),
		});

		const okFs = createFileService();
		const ready = await openProjectDirectory(okFs, root, stepsFor(okFs, () => [linearEntry()]));
		assert.strictEqual(ready.status, ProjectOpenStatus.Ready);
		assert.ok(ready.phases.includes(ProjectOpenPhase.FunctionScan));

		const badFs = createFileService();
		await assert.rejects(() => openProjectDirectory(badFs, root, stepsFor(badFs, () => [missingEntry()])), /Ghost/);
	});
	test('only functions/**/*.function.json is a Function Definition Declaration', () => {
		assert.deepStrictEqual(['speed.function.json', 'sub/save.function.json', '.function.json', 'speed.json', 'app/Inventory.cs', 'function.json.bak'].map(path => isFunctionDeclarationProgram({ path })), [true, true, false, false, false, false]);
	});

	test('Declaration Parse accepts the function_registry human fields and rejects invalid JSON / required fields / identity fields', () => {
		const parsed = parseFunctionDeclaration('functions/speed.function.json', JSON.stringify({ name: 'speed', label: 'Speed', executor: 'Linear', input: [{ name: 'x', kind: 'float' }], parameters: [{ name: 'a', kind: 'float', default: 1 }], output: { kind: 'float' } }));
		assert.deepStrictEqual(parsed, { source: 'functions/speed.function.json', name: 'speed', label: 'Speed', executor: 'Linear', input: [{ name: 'x', kind: 'float' }], constructor: [], parameters: [{ name: 'a', kind: 'float', default: 1 }], output: { kind: 'float' } });
		const unlabeled = parseFunctionDeclaration('functions/a.function.json', JSON.stringify({ name: 'a', executor: 'Linear', output: { kind: 'float' } }));
		assert.ok(!isFunctionDeclarationDiagnostic(unlabeled) && unlabeled.label === undefined && unlabeled.constructor.length === 0);

		const reject = (text: string) => {
			const result = parseFunctionDeclaration('functions/x.function.json', text);
			assert.ok(isFunctionDeclarationDiagnostic(result), text);
			assert.strictEqual(result.reason, FunctionDeclarationRejectReason.Invalid);
			return result.message;
		};
		assert.match(reject('{'), /not JSON/);
		assert.match(reject('[]'), /JSON object/);
		assert.match(reject('{"executor":"Linear","output":{"kind":"float"}}'), /name is required/);
		assert.match(reject('{"name":"a","output":{"kind":"float"}}'), /executor is required/);
		assert.match(reject('{"name":"a","executor":"Linear"}'), /output must be an object/);
		assert.match(reject('{"name":"a","executor":"Linear","output":{"kind":"float"},"uuid":"00000000-0000-4000-8000-000000000001"}'), /unknown field 'uuid'/);
		assert.match(reject('{"name":"a","executor":"Linear","output":{"kind":"float"},"source":"x"}'), /unknown field 'source'/);
		assert.match(reject('{"name":"a","label":3,"executor":"Linear","output":{"kind":"float"}}'), /label must be text/);
		assert.match(reject('{"name":"a","executor":"Linear","output":{"kind":"float"},"input":[{"name":"x","kind":"float","default":1}]}'), /input has no default/);
		assert.match(reject('{"name":"a","executor":"Linear","output":{"kind":"float"},"constructor":{}}'), /constructor must be a list/);
	});

	test('Declaration validate rejects Missing executor and duplicate path + name, keeping the other Declarations', () => {
		const declaration = (source: string, name: string, executor = 'Linear'): IFunctionDeclaration => ({ source, name, executor, input: linearDefinition.input, constructor: linearDefinition.constructor, parameters: linearDefinition.parameters, output: linearDefinition.output });
		const invalid: IFunctionDeclarationDiagnostic = { source: 'functions/bad.function.json', reason: FunctionDeclarationRejectReason.Invalid, message: 'bad' };
		const validation = validateFunctionDeclarations([
			declaration('functions/a.function.json', 'a'),
			invalid,
			declaration('functions/ghost.function.json', 'ghost', 'Ghost'),
			declaration('functions/dup.function.json', 'dup'),
			declaration('functions/dup.function.json', 'dup'),
			declaration('functions/other.function.json', 'dup'),
		], createFunctionPrimitiveExecutorCatalog());
		assert.deepStrictEqual(validation.declarations.map(item => [item.source, item.name]), [['functions/a.function.json', 'a'], ['functions/other.function.json', 'dup']]);
		assert.deepStrictEqual(validation.diagnostics.map(item => [item.source, item.reason]), [
			['functions/bad.function.json', FunctionDeclarationRejectReason.Invalid],
			['functions/ghost.function.json', FunctionDeclarationRejectReason.MissingExecutor],
			['functions/dup.function.json', FunctionDeclarationRejectReason.Duplicate],
			['functions/dup.function.json', FunctionDeclarationRejectReason.Duplicate],
		]);
	});

	test('scanFunctions registers valid Declarations before function_registry Validate and never fails on a rejected Declaration', async () => {
		const fileService = createFileService();
		const functions = joinPath(root, 'functions');
		await fileService.writeFile(joinPath(functions, 'speed.function.json'), VSBuffer.fromString(JSON.stringify({ name: 'linear', executor: 'Linear', input: [{ name: 'x', kind: 'double' }], constructor: [{ name: 'subtract_b', kind: 'bool' }], parameters: [{ name: 'a', kind: 'double', default: 1 }, { name: 'b', kind: 'double', default: 0 }], output: { kind: 'double' } })));
		await fileService.writeFile(joinPath(functions, 'ghost.function.json'), VSBuffer.fromString(JSON.stringify({ name: 'ghost', executor: 'Ghost', output: { kind: 'float' } })));
		await fileService.writeFile(joinPath(functions, 'app.cs'), VSBuffer.fromString('class App {}'));
		const order: string[] = [];
		let registered: readonly IFunctionDeclaration[] = [];
		const result = await scanFunctions(fileService, functions, async () => { order.push('load'); return [linearEntry()]; }, createFunctionPrimitiveExecutorCatalog(), async declarations => {
			order.push('register');
			registered = declarations;
			return { registered: [linearEntry()], updated: [], unchanged: [], diagnostics: [] };
		});
		assert.deepStrictEqual(order, ['register', 'load']);
		assert.deepStrictEqual(registered.map(declaration => [declaration.source, declaration.name]), [['functions/speed.function.json', 'linear']]);
		assert.deepStrictEqual(result.programs.map(program => program.path), ['app.cs', 'ghost.function.json', 'speed.function.json']);
		assert.deepStrictEqual(result.declarations.map(declaration => declaration.name), ['linear']);
		assert.deepStrictEqual(result.diagnostics.map(diagnostic => diagnostic.reason), [FunctionDeclarationRejectReason.MissingExecutor]);
		assert.strictEqual(result.registration?.registered.length, 1);

		const unregistered = await scanFunctions(fileService, functions, [linearEntry()], createFunctionPrimitiveExecutorCatalog());
		assert.strictEqual(unregistered.registration, undefined);
		assert.deepStrictEqual(unregistered.declarations.map(declaration => declaration.name), ['linear']);
	});

	test('a newly created empty Declaration is one notice; every other invalid Declaration stays a diagnostic (function.declaration-new-file-notice)', async () => {
		const fileService = createFileService();
		const functions = joinPath(root, 'functions');
		const write = (name: string, content: string) => fileService.writeFile(joinPath(functions, name), VSBuffer.fromString(content));
		let histories: FunctionDeclarationHistories | undefined;
		let entries: IFunctionRegistryEntry[] = [];
		const scan = async () => {
			const result = await scanFunctions(fileService, functions, entries, createFunctionPrimitiveExecutorCatalog(), undefined, histories);
			histories = result.histories;
			return { notices: result.notices.map(notice => notice.source), rejected: result.diagnostics.map(diagnostic => diagnostic.source), valid: result.declarations.map(declaration => declaration.source) };
		};
		const valid = JSON.stringify({
			name: 'speed', executor: 'Linear', input: [{ name: 'x', kind: 'double' }], constructor: [{ name: 'subtract_b', kind: 'bool' }],
			parameters: [{ name: 'a', kind: 'double' }, { name: 'b', kind: 'double' }], output: { kind: 'double' },
		});

		await write('open.function.json', '');
		assert.deepStrictEqual(await scan(), { notices: [], rejected: ['functions/open.function.json'], valid: [] }, 'empty at Project Open');

		await write('new.function.json', '');
		await write('sub/other.function.json', '');
		await write('blank.function.json', ' \n');
		await write('partial.function.json', '{ "name": ');
		await write('app.ts', '');
		const warned = ['functions/blank.function.json', 'functions/open.function.json', 'functions/partial.function.json'];
		assert.deepStrictEqual(await scan(), { notices: ['functions/new.function.json', 'functions/sub/other.function.json'], rejected: warned, valid: [] });
		assert.deepStrictEqual(await scan(), { notices: [], rejected: warned, valid: [] }, 'the notice is given once and never becomes a warning');

		// Content saved afterwards: the normal scan registers or rejects it.
		await write('new.function.json', valid);
		await write('sub/other.function.json', '{');
		assert.deepStrictEqual(await scan(), { notices: [], rejected: [...warned, 'functions/sub/other.function.json'], valid: ['functions/new.function.json'] });

		// Emptied after it had content.
		await write('new.function.json', '');
		await write('blank.function.json', '');
		assert.deepStrictEqual((await scan()).notices, []);
		assert.deepStrictEqual((await scan()).rejected, ['functions/blank.function.json', 'functions/new.function.json', 'functions/open.function.json', 'functions/partial.function.json', 'functions/sub/other.function.json']);

		// A file of Project Open stays one when it is deleted and created again; a later file starts over.
		for (const name of ['open', 'new', 'blank', 'partial', 'sub/other']) {
			await fileService.del(joinPath(functions, `${name}.function.json`));
		}
		assert.deepStrictEqual(await scan(), { notices: [], rejected: [], valid: [] });
		await write('open.function.json', '');
		await write('new.function.json', '');
		assert.deepStrictEqual(await scan(), { notices: ['functions/new.function.json'], rejected: ['functions/open.function.json'], valid: [] });

		// function_registry has an entry of the source.
		entries = [createFunctionRegistryEntry({ ...linearEntry(), source: 'functions/registered.function.json' })];
		await write('registered.function.json', '');
		assert.deepStrictEqual(await scan(), { notices: [], rejected: ['functions/open.function.json', 'functions/registered.function.json'], valid: [] });
	});

	test('an unreadable new Declaration stays a diagnostic and does not use up its notice', () => {
		const source = 'functions/new.function.json';
		const diagnostic = (noContent: 'empty' | 'unreadable'): IFunctionDeclarationDiagnostic => ({ source, reason: FunctionDeclarationRejectReason.Invalid, message: noContent, noContent });
		const unreadable = classifyFunctionDeclarations([source], [diagnostic('unreadable')], new Set(), new Map());
		assert.deepStrictEqual([unreadable.diagnostics.length, unreadable.notices.length], [1, 0]);
		const empty = classifyFunctionDeclarations([source], [diagnostic('empty')], new Set(), unreadable.histories);
		assert.deepStrictEqual([empty.diagnostics.length, empty.notices], [0, [{ source }]]);
		const again = classifyFunctionDeclarations([source], [diagnostic('unreadable')], new Set(), empty.histories);
		assert.deepStrictEqual([again.diagnostics.length, again.histories.get(source)], [1, FunctionDeclarationHistory.Noticed]);
	});
});
