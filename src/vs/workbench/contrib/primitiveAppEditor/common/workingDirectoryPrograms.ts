/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - App Explorer Working Directory Programs (workbench.app-explorer-programs)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (39. Side Bar / 3. Project Working Directory)
 *--------------------------------------------------------------------------------------------*/

import { RunOnceScheduler } from '../../../../base/common/async.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { isEqualOrParent } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { discoverFunctionPrograms, IFunctionProgram } from './functionProgramScan.js';

/** The Program directories of the Working Directory (3. Program = `functions/` / `scripts/`). */
export interface IWorkingDirectoryProgramPaths {
	readonly functions: URI;
	readonly scripts: URI;
}

/** The Programs the App Explorer lists; each `path` is relative to its own directory, `/` separated. */
export interface IWorkingDirectoryProgramListing {
	readonly functions: readonly IFunctionProgram[];
	readonly scripts: readonly IFunctionProgram[];
}

const EMPTY_LISTING: IWorkingDirectoryProgramListing = Object.freeze({ functions: Object.freeze([]), scripts: Object.freeze([]) });

/**
 * App Explorer Program listing (39. Side Bar): discovers the files of `functions/` and `scripts/` and re-discovers them
 * after a file create / delete / rename in either directory (file watcher change or a Workbench file operation), so the
 * App Explorer follows the Working Directory without a Window Reload. It only reads: creating / editing a Program stays
 * with the Code OSS Explorer / Code Editor.
 */
export class WorkingDirectoryPrograms extends Disposable {

	private readonly _onDidChange = this._register(new Emitter<IWorkingDirectoryProgramListing>());
	readonly onDidChange: Event<IWorkingDirectoryProgramListing> = this._onDidChange.event;

	private readonly _onDidFail = this._register(new Emitter<Error>());
	/** A discovery failure (other than a missing directory); the previous listing is kept. */
	readonly onDidFail: Event<Error> = this._onDidFail.event;

	private _listing: IWorkingDirectoryProgramListing;
	private readonly scheduler: RunOnceScheduler;
	private version = 0;

	constructor(
		private readonly fileService: IFileService,
		private readonly paths: IWorkingDirectoryProgramPaths,
		initial: Partial<IWorkingDirectoryProgramListing> = {},
		debounce = 100,
	) {
		super();
		this._listing = Object.freeze({ functions: initial.functions ?? EMPTY_LISTING.functions, scripts: initial.scripts ?? EMPTY_LISTING.scripts });
		this.scheduler = this._register(new RunOnceScheduler(() => { void this.refresh(); }, debounce));
		for (const directory of [paths.functions, paths.scripts]) {
			this._register(fileService.watch(directory, { recursive: true, excludes: [] }));
		}
		this._register(fileService.onDidFilesChange(event => {
			if (event.affects(paths.functions) || event.affects(paths.scripts)) {
				this.scheduler.schedule();
			}
		}));
		this._register(fileService.onDidRunOperation(event => {
			if (this.isProgramResource(event.resource) || (event.target && this.isProgramResource(event.target.resource))) {
				this.scheduler.schedule();
			}
		}));
	}

	get listing(): IWorkingDirectoryProgramListing {
		return this._listing;
	}

	private isProgramResource(resource: URI): boolean {
		return isEqualOrParent(resource, this.paths.functions) || isEqualOrParent(resource, this.paths.scripts)
			// Creating / deleting / renaming a Program directory itself (e.g. the Working Directory root) also changes the listing.
			|| isEqualOrParent(this.paths.functions, resource) || isEqualOrParent(this.paths.scripts, resource);
	}

	/** Re-discovers both directories; fires `onDidChange` when the listing differs. A stale (superseded) result is dropped. */
	async refresh(): Promise<IWorkingDirectoryProgramListing> {
		const version = ++this.version;
		try {
			const [functions, scripts] = await Promise.all([
				discoverFunctionPrograms(this.fileService, this.paths.functions),
				discoverFunctionPrograms(this.fileService, this.paths.scripts),
			]);
			if (version !== this.version || this._store.isDisposed) {
				return this._listing;
			}
			const next: IWorkingDirectoryProgramListing = Object.freeze({ functions, scripts });
			if (!sameListing(this._listing, next)) {
				this._listing = next;
				this._onDidChange.fire(next);
			}
		} catch (error) {
			if (version === this.version && !this._store.isDisposed) {
				this._onDidFail.fire(error instanceof Error ? error : new Error(String(error)));
			}
		}
		return this._listing;
	}
}

function samePrograms(a: readonly IFunctionProgram[], b: readonly IFunctionProgram[]): boolean {
	return a.length === b.length && a.every((program, index) => program.path === b[index].path);
}

function sameListing(a: IWorkingDirectoryProgramListing, b: IWorkingDirectoryProgramListing): boolean {
	return samePrograms(a.functions, b.functions) && samePrograms(a.scripts, b.scripts);
}
