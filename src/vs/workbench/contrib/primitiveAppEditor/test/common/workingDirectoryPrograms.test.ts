/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - App Explorer Working Directory Programs (workbench.app-explorer-programs)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (39. Side Bar)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { Event } from '../../../../../base/common/event.js';
import { VSBuffer } from '../../../../../base/common/buffer.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { joinPath } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { runWithFakedTimers } from '../../../../../base/test/common/timeTravelScheduler.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { FileService } from '../../../../../platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '../../../../../platform/files/common/inMemoryFilesystemProvider.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { ActivityBarItem, createSideBarTree, ISideBarNode } from '../../common/workbenchViews.js';
import { IWorkingDirectoryProgramListing, WorkingDirectoryPrograms } from '../../common/workingDirectoryPrograms.js';

const root = URI.from({ scheme: 'pae-programs', path: '/game' });
const paths = { functions: joinPath(root, 'functions'), scripts: joinPath(root, 'scripts') };

function listed(listing: IWorkingDirectoryProgramListing): { functions: string[]; scripts: string[] } {
	return { functions: listing.functions.map(program => program.path), scripts: listing.scripts.map(program => program.path) };
}

function flatten(nodes: readonly ISideBarNode[]): ISideBarNode[] {
	return nodes.flatMap(entry => [entry, ...flatten(entry.children)]);
}

suite('Primitive App Editor - App Explorer Working Directory Programs (workbench.app-explorer-programs)', () => {
	const disposables = new DisposableStore();
	teardown(() => disposables.clear());
	ensureNoDisposablesAreLeakedInTestSuite();

	async function setup(): Promise<FileService> {
		const fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider(root.scheme, disposables.add(new InMemoryFileSystemProvider())));
		await fileService.createFolder(root);
		await fileService.writeFile(joinPath(paths.functions, 'player.cs'), VSBuffer.fromString('class Player {}'));
		return fileService;
	}

	test('discovers functions/ and scripts/ files; a missing scripts/ lists nothing', async () => {
		const fileService = await setup();
		const programs = disposables.add(new WorkingDirectoryPrograms(fileService, paths));
		assert.deepStrictEqual(listed(await programs.refresh()), { functions: ['player.cs'], scripts: [] });
	});

	test('file create / rename / delete in functions/ and scripts/ refresh the listing without a reload', () => runWithFakedTimers({ useFakeTimers: true }, async () => {
		const fileService = await setup();
		const programs = disposables.add(new WorkingDirectoryPrograms(fileService, paths, {}, 10));
		await programs.refresh();
		const changed = () => Event.toPromise(programs.onDidChange);

		let next = changed();
		await fileService.writeFile(joinPath(paths.scripts, 'tools/build.sh'), VSBuffer.fromString('echo build'));
		assert.deepStrictEqual(listed(await next), { functions: ['player.cs'], scripts: ['tools/build.sh'] });

		next = changed();
		await fileService.move(joinPath(paths.functions, 'player.cs'), joinPath(paths.functions, 'hero.cs'));
		assert.deepStrictEqual(listed(await next), { functions: ['hero.cs'], scripts: ['tools/build.sh'] });

		next = changed();
		await fileService.del(joinPath(paths.scripts, 'tools'), { recursive: true });
		assert.deepStrictEqual(listed(await next), { functions: ['hero.cs'], scripts: [] });
		assert.deepStrictEqual(listed(programs.listing), { functions: ['hero.cs'], scripts: [] });
	}));

	test('a change outside functions/ and scripts/ does not change the listing', () => runWithFakedTimers({ useFakeTimers: true }, async () => {
		const fileService = await setup();
		const programs = disposables.add(new WorkingDirectoryPrograms(fileService, paths, {}, 10));
		const initial = await programs.refresh();
		let fired = 0;
		disposables.add(programs.onDidChange(() => fired++));
		await fileService.writeFile(joinPath(root, 'assets/image/hero.png'), VSBuffer.fromString('png'));
		await new Promise(resolve => setTimeout(resolve, 50));
		assert.strictEqual(fired, 0);
		assert.strictEqual(programs.listing, initial);
	}));

	test('the listing feeds the App Explorer tree: both directories under the Working Directory node, files open the Code Editor', async () => {
		const fileService = await setup();
		await fileService.writeFile(joinPath(paths.scripts, 'seed.py'), VSBuffer.fromString('print(1)'));
		const programs = disposables.add(new WorkingDirectoryPrograms(fileService, paths));
		const listing = await programs.refresh();
		const tree = createSideBarTree(ActivityBarItem.Explorer, { registry: { tables: [], relations: [], enums: [], functions: [], renderers: [], rendererBindings: [] } as never, functionBindings: [], assets: [], programs: listing.functions, scripts: listing.scripts, rootName: 'game' });
		assert.deepStrictEqual(tree[0].children.map(entry => entry.label), ['functions', 'scripts']);
		assert.deepStrictEqual(flatten(tree).filter(entry => entry.open?.kind === 'file').map(entry => entry.open), [{ kind: 'file', path: 'functions/player.cs' }, { kind: 'file', path: 'scripts/seed.py' }]);
	});
});
