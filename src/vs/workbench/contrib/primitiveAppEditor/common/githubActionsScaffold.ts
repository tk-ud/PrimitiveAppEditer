/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - GitHub Actions Workflow Scaffold Service (github-actions.template-registry)
 *  Specification SSOT: docs/primitive-app-editor/GitHub Actions Template.md (6. Workflow Scaffold, 9. Validation)
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '../../../../base/common/buffer.js';
import { generateUuid } from '../../../../base/common/uuid.js';
import { joinPath } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { FileOperationResult, IFileService, IFileStatWithPartialMetadata, toFileOperationResult } from '../../../../platform/files/common/files.js';
import { GITHUB_ACTIONS_WORKFLOW_FILE, IGitHubActionsTemplate, IGitHubActionsTemplateRegistry } from './githubActionsTemplate.js';

/**
 * ```text
 * Scaffold Selection (template_id + file name; in memory, the open Project only)
 *        -> Validate (6.2: Template, Project, file name, path, collision)
 *        -> Write (6.3: .github/workflows/<file> through a temp file, renamed only while the target is absent)
 * ```
 *
 * UI independent: the GitHub Actions Scaffold Surface (github-actions.template-ui) drives it. The Selection is not
 * written to `build.configuration.json`, `project.sqlite` or the Registry. The Scaffold writes exactly one new file
 * and never overwrites, deletes or renames an existing one; it never runs git, the GitHub API or the Workflow.
 */

/** The Scaffold Selection (6.1). */
export interface IGitHubActionsScaffoldSelection {
	readonly template_id: string;
	readonly file_name: string;
}

/** One Validation / Write diagnostic (9): Template id, Key Path or Project relative path, and the reason; never a UUID. */
export interface IGitHubActionsScaffoldDiagnostic {
	readonly path: string;
	readonly reason: string;
}

export const GITHUB_WORKFLOWS_DIRECTORY = '.github/workflows';

export type GitHubActionsScaffoldValidation =
	| { readonly valid: true; readonly template: IGitHubActionsTemplate; readonly target: string }
	| { readonly valid: false; readonly diagnostics: readonly IGitHubActionsScaffoldDiagnostic[] };

/** The Scaffold result for the Bottom Panel: the adopted Project relative path, success or the reasons. */
export type GitHubActionsScaffoldResult =
	| { readonly success: true; readonly target: string; readonly resource: URI; readonly templateId: string }
	| { readonly success: false; readonly target?: string; readonly diagnostics: readonly IGitHubActionsScaffoldDiagnostic[] };

/** `name` without its `.yml` / `.yaml` extension, lower-cased: names with the same stem collide (6.2). */
function collisionStem(name: string): string | undefined {
	const match = /^(.*)\.(yml|yaml)$/i.exec(name);
	return match ? match[1].toLowerCase() : undefined;
}

async function statOrUndefined(fileService: IFileService, resource: URI): Promise<IFileStatWithPartialMetadata | undefined> {
	try {
		return await fileService.stat(resource);
	} catch (error) {
		if (toFileOperationResult(error as Error) === FileOperationResult.FILE_NOT_FOUND) {
			return undefined;
		}
		throw error;
	}
}

export class GitHubActionsScaffoldService {

	private workingDirectory: URI | undefined;
	private current: IGitHubActionsScaffoldSelection | undefined;

	/**
	 * @param registry the current Editor-wide GitHub Actions Template Registry (read on every Validate)
	 */
	constructor(private readonly fileService: IFileService, private readonly registry: () => IGitHubActionsTemplateRegistry) { }

	/** The open Project's Working Directory; switching or closing the Project (`undefined`) drops the Selection. */
	setProject(workingDirectory: URI | undefined): void {
		if (this.workingDirectory?.toString() !== workingDirectory?.toString()) {
			this.current = undefined;
		}
		this.workingDirectory = workingDirectory;
	}

	get selection(): IGitHubActionsScaffoldSelection | undefined {
		return this.current;
	}

	/** Selects a Template; the file name starts as the Template's `workflow_file`. Requires an open Project. */
	select(templateId: string): IGitHubActionsScaffoldSelection {
		if (!this.workingDirectory) {
			throw new Error('Primitive App Editor GitHub Actions Scaffold: no Project is open');
		}
		const entry = this.registry().resolve(templateId);
		const fileName = entry?.valid && entry.template ? entry.template.workflow_file : '';
		this.current = Object.freeze({ template_id: templateId, file_name: fileName });
		return this.current;
	}

	/** Changes only the file name of the Selection (validated by {@link validate}). */
	setFileName(fileName: string): IGitHubActionsScaffoldSelection {
		if (!this.current) {
			throw new Error('Primitive App Editor GitHub Actions Scaffold: no Template is selected');
		}
		this.current = Object.freeze({ ...this.current, file_name: fileName });
		return this.current;
	}

	/** Scaffold Validate (6.2 / 9) of the current Selection. Reads the file system; never writes. */
	async validate(): Promise<GitHubActionsScaffoldValidation> {
		if (!this.current) {
			return Object.freeze({ valid: false, diagnostics: Object.freeze([{ path: 'template_id', reason: 'no Template is selected' }]) });
		}
		return this.validateSelection(this.current);
	}

	/** Scaffold Validate of an explicit Selection. */
	async validateSelection(selection: IGitHubActionsScaffoldSelection): Promise<GitHubActionsScaffoldValidation> {
		const diagnostics: IGitHubActionsScaffoldDiagnostic[] = [];
		const entry = this.registry().resolve(selection.template_id);
		let template: IGitHubActionsTemplate | undefined;
		if (!entry) {
			diagnostics.push({ path: selection.template_id || 'template_id', reason: 'Template unresolved: it is not in the Editor GitHub Actions Template Registry' });
		} else if (!entry.valid || !entry.template) {
			diagnostics.push({ path: selection.template_id, reason: `Template is Invalid: ${entry.diagnostic ?? 'validation failed'}` });
		} else {
			template = entry.template;
		}
		const workingDirectory = this.workingDirectory;
		if (!workingDirectory) {
			diagnostics.push({ path: GITHUB_WORKFLOWS_DIRECTORY, reason: 'no Project is open (the Working Directory is not resolved)' });
		}
		const target = `${GITHUB_WORKFLOWS_DIRECTORY}/${selection.file_name}`;
		if (!GITHUB_ACTIONS_WORKFLOW_FILE.test(selection.file_name)) {
			diagnostics.push({ path: target, reason: `the file name '${selection.file_name}' does not match ${GITHUB_ACTIONS_WORKFLOW_FILE.source}` });
		} else if (workingDirectory) {
			diagnostics.push(...await this.checkTarget(workingDirectory, selection.file_name));
		}
		if (diagnostics.length > 0 || !template) {
			return Object.freeze({ valid: false, diagnostics: Object.freeze(diagnostics) });
		}
		return Object.freeze({ valid: true, template, target });
	}

	/** Path containment (no symbolic link on `.github` / `.github/workflows`) and the case-insensitive stem collision. */
	private async checkTarget(workingDirectory: URI, fileName: string): Promise<IGitHubActionsScaffoldDiagnostic[]> {
		const root = await statOrUndefined(this.fileService, workingDirectory);
		if (!root?.isDirectory) {
			return [{ path: '.', reason: 'the Working Directory does not exist' }];
		}
		let parent = workingDirectory;
		for (const segment of ['.github', 'workflows']) {
			parent = joinPath(parent, segment);
			const relative = segment === '.github' ? '.github' : GITHUB_WORKFLOWS_DIRECTORY;
			const stat = await statOrUndefined(this.fileService, parent);
			if (!stat) {
				return [];
			}
			if (stat.isSymbolicLink) {
				return [{ path: relative, reason: 'is a symbolic link; the Scaffold writes only inside the Working Directory (path escape rejected)' }];
			}
			if (!stat.isDirectory) {
				return [{ path: relative, reason: 'exists and is not a directory' }];
			}
		}
		const stem = collisionStem(fileName);
		const listing = await this.fileService.resolve(parent);
		const colliding = (listing.children ?? []).map(child => child.name).filter(name => collisionStem(name) === stem).sort();
		if (colliding.length > 0) {
			return [{ path: `${GITHUB_WORKFLOWS_DIRECTORY}/${fileName}`, reason: `collides with the existing ${colliding.map(name => `${GITHUB_WORKFLOWS_DIRECTORY}/${name}`).join(', ')} (same name ignoring .yml / .yaml and case); choose another file name or edit the existing file` }];
		}
		return [];
	}

	/**
	 * The explicit Scaffold action (6.3): validates again, creates `.github/workflows` when missing, writes the normalized
	 * Workflow bytes to a temp file in the same directory and renames it only while no colliding file exists. A file
	 * that appeared after Validation aborts the Scaffold; nothing existing is overwritten. Never throws for a
	 * Validation / write failure: the result carries the diagnostics.
	 */
	async scaffold(): Promise<GitHubActionsScaffoldResult> {
		const selection = this.current;
		if (!selection) {
			return Object.freeze({ success: false, diagnostics: Object.freeze([{ path: 'template_id', reason: 'no Template is selected' }]) });
		}
		const validation = await this.validateSelection(selection);
		if (!validation.valid) {
			return Object.freeze({ success: false, target: `${GITHUB_WORKFLOWS_DIRECTORY}/${selection.file_name}`, diagnostics: validation.diagnostics });
		}
		const workingDirectory = this.workingDirectory!;
		const directory = joinPath(workingDirectory, '.github', 'workflows');
		const resource = joinPath(directory, selection.file_name);
		const temporary = joinPath(directory, `.${selection.file_name}.${generateUuid()}.tmp`);
		const failure = (reason: string) => Object.freeze({ success: false as const, target: validation.target, diagnostics: Object.freeze([{ path: validation.target, reason }]) });
		try {
			if (!await this.fileService.exists(directory)) {
				await this.fileService.createFolder(directory);
			}
			// The directories may have changed since Validation: check containment and collisions again before writing.
			const recheck = await this.validateSelection(selection);
			if (!recheck.valid) {
				return Object.freeze({ success: false, target: validation.target, diagnostics: recheck.diagnostics });
			}
			await this.fileService.writeFile(temporary, VSBuffer.fromString(validation.template.workflow));
		} catch (error) {
			await this.discard(temporary);
			return failure(`the Workflow file could not be written: ${error instanceof Error ? error.message : String(error)}`);
		}
		try {
			const collision = await this.checkTarget(workingDirectory, selection.file_name);
			if (collision.length > 0) {
				await this.discard(temporary);
				return Object.freeze({ success: false, target: validation.target, diagnostics: Object.freeze(collision) });
			}
			await this.fileService.move(temporary, resource, false);
		} catch (error) {
			await this.discard(temporary);
			if (toFileOperationResult(error as Error) === FileOperationResult.FILE_MOVE_CONFLICT) {
				return failure('a file with this name appeared after Validation; the Scaffold was aborted and nothing was overwritten');
			}
			return failure(`the Workflow file could not be written: ${error instanceof Error ? error.message : String(error)}`);
		}
		return Object.freeze({ success: true, target: validation.target, resource, templateId: validation.template.id });
	}

	private async discard(temporary: URI): Promise<void> {
		try {
			if (await this.fileService.exists(temporary)) {
				await this.fileService.del(temporary);
			}
		} catch {
			// The temp file is best-effort cleanup; the Scaffold result already reports the failure.
		}
	}
}

/**
 * The Scaffold Log lines (6.3) for the Bottom Panel: the adopted path and the outcome, then the next steps as guidance
 * only (the Editor runs no git add / commit / push and does not configure GitHub).
 */
export function gitHubActionsScaffoldLog(result: GitHubActionsScaffoldResult): readonly string[] {
	if (result.success) {
		return [
			`GitHub Actions Scaffold: '${result.templateId}' -> ${result.target} (created)`,
			`Next: review ${result.target}, then commit and push it yourself; the Editor does not run git or GitHub. Repository settings (for example allowing the Workflow to push) are configured on GitHub.`,
		];
	}
	return [
		`GitHub Actions Scaffold failed${result.target ? ` (${result.target})` : ''}; nothing was written.`,
		...result.diagnostics.map(diagnostic => `${diagnostic.path}: ${diagnostic.reason}`),
	];
}
