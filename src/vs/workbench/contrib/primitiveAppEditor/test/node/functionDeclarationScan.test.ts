/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Function Definition Declaration registration (function.declaration-scan-registration)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (30. Function Definition Declaration, 14. function_registry)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { join } from '../../../../../base/common/path.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { FileService } from '../../../../../platform/files/common/fileService.js';
import { DiskFileSystemProvider } from '../../../../../platform/files/node/diskFileSystemProvider.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { EditorDdlMigrator } from '../../common/editorDdl.js';
import { editorDdlResources } from '../../common/editorDdlResources.js';
import { FunctionDeclarationRejectReason, IFunctionDeclaration, IFunctionScanResult } from '../../common/functionProgramScan.js';
import { createFunctionPrimitiveExecutorCatalog } from '../../common/functionPrimitive.js';
import { functionRegistryPhysicalTable, readFunctionRegistry } from '../../common/functionRegistry.js';
import { openProjectDirectory } from '../../common/projectDirectory.js';
import { ProjectOpenSession, ProjectOpenState } from '../../common/projectOpenSession.js';
import { ProjectSqliteStorage } from '../../common/projectSqlite.js';
import { RegistryService } from '../../common/registryService.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';

const linearDeclaration = {
	name: 'speed',
	label: 'Speed',
	executor: 'Linear',
	input: [{ name: 'x', kind: 'double' }],
	constructor: [{ name: 'subtract_b', kind: 'bool' }],
	parameters: [{ name: 'a', kind: 'double', default: 1 }, { name: 'b', kind: 'double', default: 0 }],
	output: { kind: 'double' },
};

suite('Primitive App Editor - Function Definition Declaration registration (30. Function Definition Declaration)', () => {
	const disposables = new DisposableStore();
	const catalog = createFunctionPrimitiveExecutorCatalog();
	let fileService: FileService;
	let tempRoot: string;
	let root: URI;
	let session: ProjectOpenSession;

	setup(async () => {
		fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-fdecl-'));
		root = URI.file(join(tempRoot, 'game'));
		session = new ProjectOpenSession(fileService, new ProjectSqliteDatabaseFactory(), editorDdlResources, catalog);
	});

	teardown(async () => {
		await session.close();
		disposables.clear();
		await fs.rm(tempRoot, { recursive: true, force: true });
	});

	ensureNoDisposablesAreLeakedInTestSuite();

	const functionsPath = (...segments: string[]) => join(tempRoot, 'game', 'functions', ...segments);
	async function writeProgram(path: string, content: unknown): Promise<void> {
		await fs.mkdir(join(functionsPath(), ...path.split('/').slice(0, -1)), { recursive: true });
		await fs.writeFile(functionsPath(...path.split('/')), typeof content === 'string' ? content : JSON.stringify(content, undefined, '\t'));
	}

	test('a new Project registers its Declarations on Open; invalid Declarations are reported per Declaration and Open stays Ready', async () => {
		await writeProgram('speed.function.json', linearDeclaration);
		await writeProgram('persistence/save.function.json', { name: 'save', executor: 'Save', input: [{ name: 'data', kind: 'json' }], parameters: [{ name: 'key', kind: 'text' }], output: { kind: 'bool' } });
		await writeProgram('broken.function.json', '{ "name": ');
		await writeProgram('nameless.function.json', { executor: 'Linear', output: { kind: 'float' } });
		await writeProgram('ghost.function.json', { name: 'ghost', executor: 'Ghost', output: { kind: 'float' } });
		await writeProgram('identity.function.json', { ...linearDeclaration, name: 'identity', uuid: '00000000-0000-4000-8000-000000000001' });
		await writeProgram('app/Inventory.cs', 'class Inventory {}');
		const before = await fs.readFile(functionsPath('speed.function.json'), 'utf8');

		const state = await session.open(root);
		assert.strictEqual(state.state, ProjectOpenState.Ready, 'rejected Declarations never fail Project Open');

		const functions = await readFunctionRegistry(session.database!, catalog);
		assert.deepStrictEqual(functions.map(entry => [entry.index, entry.name, entry.executor, entry.source]), [
			[0, 'save', 'Save', 'functions/persistence/save.function.json'],
			[1, 'speed', 'Linear', 'functions/speed.function.json'],
		]);
		const speed = functions[1];
		assert.strictEqual(speed.label, 'Speed');
		assert.deepStrictEqual(speed.parameters, linearDeclaration.parameters);
		assert.deepStrictEqual(state.registry?.functions, functions, 'the Registry snapshot (Function Binding candidates) includes the registered functions');
		assert.deepStrictEqual(state.functionScan?.resolutions.map(resolution => resolution.entry.name), ['save', 'speed']);
		assert.deepStrictEqual(state.functionScan?.registration?.registered.map(entry => entry.name), ['save', 'speed']);

		// Program Discovery still lists every Program; only *.function.json is a Declaration.
		assert.ok(state.functionScan?.programs.some(program => program.path === 'app/Inventory.cs'));
		assert.ok(!functions.some(entry => entry.source?.endsWith('.cs')));

		assert.deepStrictEqual(state.functionScan?.diagnostics.map(diagnostic => [diagnostic.source, diagnostic.reason]), [
			['functions/broken.function.json', FunctionDeclarationRejectReason.Invalid],
			['functions/ghost.function.json', FunctionDeclarationRejectReason.MissingExecutor],
			['functions/identity.function.json', FunctionDeclarationRejectReason.Invalid],
			['functions/nameless.function.json', FunctionDeclarationRejectReason.Invalid],
		]);
		assert.match(state.functionScan!.diagnostics[1].message, /executor 'Ghost'/);
		assert.match(state.functionScan!.diagnostics[2].message, /unknown field 'uuid'/);
		assert.strictEqual(await fs.readFile(functionsPath('speed.function.json'), 'utf8'), before, 'the Declaration is never written back');
	});

	test('reopen keeps the UUID of a matched entry; a changed Declaration updates it in place; entries without a Declaration are kept', async () => {
		await writeProgram('speed.function.json', linearDeclaration);
		await session.open(root);
		const [registered] = await readFunctionRegistry(session.database!, catalog);
		await session.close();

		const reopened = await session.open(root);
		assert.deepStrictEqual(reopened.functionScan?.registration?.unchanged.map(entry => entry.uuid), [registered.uuid]);
		assert.deepStrictEqual(reopened.functionScan?.registration?.registered, []);
		assert.deepStrictEqual(reopened.functionScan?.registration?.updated, []);
		await session.close();

		await writeProgram('speed.function.json', { ...linearDeclaration, label: 'Velocity', parameters: [{ name: 'a', kind: 'double', default: 2 }, { name: 'b', kind: 'double' }] });
		const updated = await session.open(root);
		const [entry] = await readFunctionRegistry(session.database!, catalog);
		assert.strictEqual(entry.uuid, registered.uuid, 'UUID kept on match (7. Rename)');
		assert.strictEqual(entry.created_at, registered.created_at);
		assert.strictEqual(entry.index, registered.index);
		assert.strictEqual(entry.label, 'Velocity');
		assert.deepStrictEqual(entry.parameters, [{ name: 'a', kind: 'double', default: 2 }, { name: 'b', kind: 'double' }]);
		assert.deepStrictEqual(updated.functionScan?.registration?.updated.map(candidate => candidate.uuid), [registered.uuid]);
		await session.close();

		// A renamed function is a new identity (source + name); the old entry and a removed Declaration's entry are not deleted.
		await writeProgram('speed.function.json', { ...linearDeclaration, name: 'velocity' });
		await session.open(root);
		const renamed = await readFunctionRegistry(session.database!, catalog);
		assert.deepStrictEqual(renamed.map(candidate => [candidate.name, candidate.uuid === registered.uuid]), [['speed', true], ['velocity', false]]);
		await session.close();

		await fs.rm(functionsPath('speed.function.json'));
		await session.open(root);
		assert.deepStrictEqual((await readFunctionRegistry(session.database!, catalog)).map(candidate => candidate.name), ['speed', 'velocity']);
	});

	test('rescanFunctions registers a Declaration added to the open Project without a Project Open state change', async () => {
		assert.strictEqual(await session.rescanFunctions(), undefined, 'no Ready Project: nothing is scanned');
		await session.open(root);
		assert.strictEqual(session.state.registry?.functions.length, 0);
		const seen: ProjectOpenState[] = [];
		const listener = session.onDidChangeState(state => seen.push(state.state));

		await writeProgram('speed.function.json', linearDeclaration);
		const scan = await session.rescanFunctions();
		assert.deepStrictEqual(scan?.registration?.registered.map(entry => entry.name), ['speed']);
		assert.deepStrictEqual(session.state.registry?.functions.map(entry => entry.name), ['speed']);
		assert.strictEqual(session.state.functionScan, scan);
		assert.deepStrictEqual(seen, []);

		await writeProgram('speed.function.json', '{');
		const rejected = await session.rescanFunctions();
		assert.deepStrictEqual(rejected?.diagnostics.map(diagnostic => diagnostic.reason), [FunctionDeclarationRejectReason.Invalid]);
		assert.deepStrictEqual(session.state.registry?.functions.map(entry => entry.label), ['Speed'], 'an invalid Declaration does not update its entry');
		listener.dispose();
	});

	test('rescanFunctions gives one notice for a Declaration created empty, then registers its content; a reopened Project starts over (function.declaration-new-file-notice)', async () => {
		const outcome = (scan: IFunctionScanResult | undefined) => [scan?.notices.map(notice => notice.source), scan?.diagnostics.map(diagnostic => diagnostic.source)];
		const source = 'functions/speed.function.json';
		await session.open(root);
		await writeProgram('speed.function.json', '');
		assert.deepStrictEqual(outcome(await session.rescanFunctions()), [[source], []]);
		assert.deepStrictEqual(outcome(await session.rescanFunctions()), [[], []]);
		assert.deepStrictEqual(await readFunctionRegistry(session.database!, catalog), [], 'an empty Declaration is not registered');

		await session.close();
		assert.deepStrictEqual(outcome((await session.open(root)).functionScan), [[], [source]], 'empty at Project Open');
		await fs.rm(functionsPath('speed.function.json'));
		await session.close();
		await session.open(root);

		await writeProgram('speed.function.json', '');
		assert.deepStrictEqual(outcome(await session.rescanFunctions()), [[source], []]);
		await writeProgram('speed.function.json', linearDeclaration);
		assert.deepStrictEqual((await session.rescanFunctions())?.registration?.registered.map(entry => entry.name), ['speed']);

		// Removed while its entry stays registered, then created empty again.
		await fs.rm(functionsPath('speed.function.json'));
		await session.rescanFunctions();
		await writeProgram('speed.function.json', '');
		assert.deepStrictEqual(outcome(await session.rescanFunctions()), [[], [source]]);
		assert.deepStrictEqual(session.state.registry?.functions.map(entry => entry.name), ['speed']);
	});

	test('function_registry.source is added by migration: an existing entry stays (source null) and is not matched by a Declaration', async () => {
		// A Project created by an Editor before 010_function_registry_source.sql, holding one entry.
		const storage = new ProjectSqliteStorage(new ProjectSqliteDatabaseFactory());
		const migrator = new EditorDdlMigrator(storage, editorDdlResources.slice(0, 9));
		const done = async () => { };
		await openProjectDirectory(fileService, root, {
			createStorage: context => storage.createStorage(context), openStorage: context => storage.openStorage(context),
			editorDdlScan: context => migrator.editorDdlScan(context), schemaVersionResolve: context => migrator.schemaVersionResolve(context), migrationApply: context => migrator.migrationApply(context),
			registryLoad: done, functionScan: done, assetScan: done,
		});
		await storage.database.run(
			`INSERT INTO "${functionRegistryPhysicalTable}" ("uuid", "index", "name", "label", "executor", "input", "constructor", "parameters", "output", "created_at") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			['00000000-0000-4000-8000-0000000000f1', 0, 'speed', '', 'Linear', '[]', '[]', '[]', '{"kind":"float"}', '2026-01-01T00:00:00.000Z'],
		);
		await storage.close();

		await writeProgram('speed.function.json', linearDeclaration);
		const state = await session.open(root);
		assert.strictEqual(state.state, ProjectOpenState.Ready);
		const functions = await readFunctionRegistry(session.database!, catalog);
		assert.deepStrictEqual(functions.map(entry => [entry.uuid === '00000000-0000-4000-8000-0000000000f1', entry.name, entry.source]), [
			[true, 'speed', undefined],
			[false, 'speed', 'functions/speed.function.json'],
		]);
	});

	test('Register runs in one transaction: a failing Declaration rolls back every write; ambiguous existing matches are reported', async () => {
		await session.open(root);
		const service = new RegistryService(session.database!);
		const declaration: IFunctionDeclaration = { source: 'functions/speed.function.json', name: 'speed', executor: 'Linear', input: [], constructor: [], parameters: [], output: { kind: 'float' } };
		await assert.rejects(service.registerFunctionDeclarations([declaration, { ...declaration, name: 'ghost', executor: 'Ghost' }], catalog), /executor 'Ghost' does not exist in Code/);
		assert.deepStrictEqual(await readFunctionRegistry(session.database!, catalog), [], 'ROLLBACK: nothing of the scan is committed');

		await service.registerFunctionDeclarations([declaration], catalog);
		const [first] = await readFunctionRegistry(session.database!, catalog);
		await session.database!.run(
			`INSERT INTO "${functionRegistryPhysicalTable}" ("uuid", "index", "name", "label", "executor", "input", "constructor", "parameters", "output", "source", "created_at") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			['00000000-0000-4000-8000-0000000000f9', 5, 'speed', '', 'Linear', '[]', '[]', '[]', '{"kind":"float"}', 'functions/speed.function.json', '2026-01-01T00:00:00.000Z'],
		);
		const result = await service.registerFunctionDeclarations([{ ...declaration, label: 'Changed' }], catalog);
		assert.deepStrictEqual(result.diagnostics.map(diagnostic => [diagnostic.source, diagnostic.name, diagnostic.reason]), [['functions/speed.function.json', 'speed', FunctionDeclarationRejectReason.Duplicate]]);
		assert.deepStrictEqual([result.registered, result.updated], [[], []]);
		assert.ok((await readFunctionRegistry(session.database!, catalog)).every(entry => entry.label === undefined), 'an ambiguous Declaration updates nothing');
		assert.ok(first);
	});
});
