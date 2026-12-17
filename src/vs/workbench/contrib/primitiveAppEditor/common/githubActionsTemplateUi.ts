/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - GitHub Actions Template Registrar and Scaffold UI models (github-actions.template-ui)
 *  Specification SSOT: docs/primitive-app-editor/GitHub Actions Template.md (5. UI / Registrar Integration, 6. Workflow Scaffold, 8. README, 9. Validation)
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../nls.js';
import { URI } from '../../../../base/common/uri.js';
import { digestUuid } from './deployTemplateService.js';
import { GITHUB_WORKFLOWS_DIRECTORY, GitHubActionsScaffoldResult, GitHubActionsScaffoldService, gitHubActionsScaffoldLog, IGitHubActionsScaffoldDiagnostic } from './githubActionsScaffold.js';
import {
	createGitHubActionsTemplate, gitHubActionsTemplateBody, GitHubActionsTemplateOrigin, GitHubActionsTemplateValidationError, IGitHubActionsTemplate,
	IGitHubActionsTemplateRegistry, IGitHubActionsTemplateRegistryEntry
} from './githubActionsTemplate.js';

/**
 * ```text
 * Primary Side Bar / Build "GitHub Actions Templates"  (listing: builtin / user / Invalid, New, Scaffold Workflow)
 * Editor Area / GitHub Actions Template Editor          (GitHubActionsTemplateDraft: Controls from the 3.1 Schema only)
 * Editor Area / GitHub Actions Scaffold                 (GitHubActionsScaffoldSurfaceModel over GitHubActionsScaffoldService)
 * Secondary Side Bar / Inspector                       (createGitHubActionsTemplateInspectorView)
 * ```
 *
 * UI independent models; the Mutation path stays the GitHub Actions Template Service and the Scaffold Service.
 */

// #region Side Bar listing / tab identity / Selection key

export interface IGitHubActionsTemplateListing {
	readonly id: string;
	readonly origin: GitHubActionsTemplateOrigin;
	readonly valid: boolean;
	readonly label: string;
	readonly diagnostic?: string;
}

/** The Side Bar listing of the Registry (built-in first, then user; Invalid entries keep their id / storage name). */
export function listGitHubActionsTemplates(registry: IGitHubActionsTemplateRegistry): readonly IGitHubActionsTemplateListing[] {
	return Object.freeze(registry.entries.map(entry => Object.freeze({
		id: entry.id,
		origin: entry.origin,
		valid: entry.valid,
		label: entry.template?.label ?? entry.id,
		...(entry.valid ? {} : { diagnostic: entry.path ? `${entry.path}: ${entry.diagnostic ?? ''}` : entry.diagnostic }),
	})));
}

/** The Editor Area tab uuid that opens the GitHub Actions Template Editor on a blank new Template. */
export const NEW_GITHUB_ACTIONS_TEMPLATE_TAB = '00000000-0000-0000-0000-000000000004';
/** The one GitHub Actions Scaffold Surface tab of the open Project. */
export const GITHUB_ACTIONS_SCAFFOLD_TAB = '00000000-0000-0000-0000-000000000005';

/** The `origin:id` key of a Registry entry: the Selection the Inspector shows and the `data-pae-item` of Scaffold candidates. */
export function gitHubActionsTemplateKey(origin: GitHubActionsTemplateOrigin, id: string): string {
	return `${origin}:${id}`;
}

/** The Registry entry of an `origin:id` key; `undefined` when it is gone. */
export function findGitHubActionsTemplateEntry(registry: IGitHubActionsTemplateRegistry, key: string): IGitHubActionsTemplateRegistryEntry | undefined {
	return registry.entries.find(entry => gitHubActionsTemplateKey(entry.origin, entry.id) === key);
}

/**
 * The Editor Area tab uuid of one Registry entry, derived deterministically from `github-actions:<origin>:<id>` (tab
 * identity is a UUID; the prefix keeps it apart from a Deploy Template of the same origin and id).
 */
export function gitHubActionsTemplateTabUuid(origin: GitHubActionsTemplateOrigin, id: string): string {
	return digestUuid(`github-actions:${gitHubActionsTemplateKey(origin, id)}`);
}

/** The Registry entry the tab uuid names; `undefined` for {@link NEW_GITHUB_ACTIONS_TEMPLATE_TAB} or a Template that is gone. */
export function findGitHubActionsTemplateTabEntry(registry: IGitHubActionsTemplateRegistry, uuid: string): IGitHubActionsTemplateRegistryEntry | undefined {
	return registry.entries.find(entry => gitHubActionsTemplateTabUuid(entry.origin, entry.id) === uuid);
}

// #endregion

// #region Inspector

export interface IGitHubActionsTemplateInspectorView {
	readonly header: string;
	readonly valid: boolean;
	/** Label / value rows: origin / id / label / workflow_file / validity. */
	readonly rows: readonly (readonly [string, string])[];
	/** Key Path and reason of an Invalid entry. */
	readonly diagnostic?: string;
}

function originLabel(origin: GitHubActionsTemplateOrigin): string {
	return origin === GitHubActionsTemplateOrigin.Builtin ? localize('primitiveAppEditor.githubActionsTemplate.builtin', "Built-in") : localize('primitiveAppEditor.githubActionsTemplate.user', "User");
}

/** The Inspector content of the selected Template (`origin:id` key); `undefined` without a Selection or for a Template that is gone. */
export function createGitHubActionsTemplateInspectorView(registry: IGitHubActionsTemplateRegistry, key: string | undefined): IGitHubActionsTemplateInspectorView | undefined {
	const entry = key === undefined ? undefined : findGitHubActionsTemplateEntry(registry, key);
	if (!entry) {
		return undefined;
	}
	const template = entry.valid ? entry.template : undefined;
	const diagnostic = template ? undefined : `${entry.path ? `${entry.path}: ` : ''}${entry.diagnostic ?? ''}`;
	const rows: (readonly [string, string])[] = [
		[localize('primitiveAppEditor.inspector.githubActionsTemplate.origin', "Origin"), originLabel(entry.origin)],
		[localize('primitiveAppEditor.inspector.githubActionsTemplate.id', "Template ID"), entry.id],
		[localize('primitiveAppEditor.inspector.githubActionsTemplate.label', "Label"), template?.label ?? ''],
		[localize('primitiveAppEditor.inspector.githubActionsTemplate.workflowFile', "Workflow File"), template?.workflow_file ?? ''],
		[localize('primitiveAppEditor.inspector.githubActionsTemplate.validity', "Validity"), template ? localize('primitiveAppEditor.inspector.githubActionsTemplate.valid', "Valid") : localize('primitiveAppEditor.inspector.githubActionsTemplate.invalid', "Invalid: {0}", diagnostic)],
	];
	return Object.freeze({ header: template?.label ?? entry.id, valid: !!template, rows: Object.freeze(rows), ...(diagnostic === undefined ? {} : { diagnostic }) });
}

// #endregion

// #region Template Editor draft (5.2)

/** The Control kinds of the Template Editor (5.2). */
export const enum GitHubActionsTemplateControlKind {
	Text = 'text',
	/** Multi-line monospace text (`workflow` / `readme_example`); no syntax highlighting is required. */
	MultilineText = 'multiline-text',
}

export interface IGitHubActionsTemplateControl {
	/** The Schema path below `github_actions_template` (also the `data-pae-item` of the field). */
	readonly path: string;
	readonly label: string;
	readonly kind: GitHubActionsTemplateControlKind;
	readonly value: string;
	readonly required: boolean;
	/** Why the Control cannot be changed (`built-in`, `id`); `undefined` when editable. */
	readonly readonlyReason?: string;
}

const CONTROL_SPECS: readonly Omit<IGitHubActionsTemplateControl, 'value' | 'readonlyReason'>[] = [
	{ path: 'id', label: 'id', kind: GitHubActionsTemplateControlKind.Text, required: true },
	{ path: 'label', label: 'label', kind: GitHubActionsTemplateControlKind.Text, required: true },
	{ path: 'description', label: 'description', kind: GitHubActionsTemplateControlKind.Text, required: false },
	{ path: 'workflow_file', label: 'workflow_file', kind: GitHubActionsTemplateControlKind.Text, required: true },
	{ path: 'workflow', label: 'workflow', kind: GitHubActionsTemplateControlKind.MultilineText, required: true },
	{ path: 'readme_example', label: 'readme_example', kind: GitHubActionsTemplateControlKind.MultilineText, required: false },
];

/** The Workflow a new Template starts from: the minimal shape of 3.2 (`on`, `permissions`, one job). */
export const NEW_GITHUB_ACTIONS_WORKFLOW = [
	'name: Workflow',
	'on:',
	'  workflow_dispatch:',
	'permissions:',
	'  contents: read',
	'jobs:',
	'  run:',
	'    runs-on: ubuntu-latest',
	'    steps:',
	'      - run: echo "Edit this Workflow"',
	'',
].join('\n');

export function newGitHubActionsTemplateBody(): { readonly id: string; readonly label: string; readonly workflow_file: string; readonly workflow: string } {
	return { id: '', label: '', workflow_file: 'workflow.yml', workflow: NEW_GITHUB_ACTIONS_WORKFLOW };
}

export type GitHubActionsTemplateDraftValidation =
	| { readonly valid: true; readonly template: IGitHubActionsTemplate }
	| { readonly valid: false; readonly path: string; readonly reason: string };

/**
 * The draft behind the GitHub Actions Template Editor (Editor Area). Controls are derived from the 3.1 Schema only;
 * a built-in Template is read-only and the id of an existing Template is locked (a new id is a Duplicate). Save is
 * possible only for a draft that validates with the same function as every Registry document.
 */
export class GitHubActionsTemplateDraft {

	private readonly body: Record<string, string>;

	constructor(body: Record<string, unknown>, private readonly options: { readonly readOnly: boolean; readonly idLocked: boolean }) {
		this.body = {};
		for (const spec of CONTROL_SPECS) {
			const value = body[spec.path];
			if (typeof value === 'string') {
				this.body[spec.path] = value;
			}
		}
	}

	get readOnly(): boolean {
		return this.options.readOnly;
	}

	controls(): readonly IGitHubActionsTemplateControl[] {
		return CONTROL_SPECS.map(spec => {
			const readonlyReason = this.options.readOnly ? 'built-in' : spec.path === 'id' && this.options.idLocked ? 'id' : undefined;
			return Object.freeze({ ...spec, value: this.body[spec.path] ?? '', ...(readonlyReason ? { readonlyReason } : {}) });
		});
	}

	/** Sets a Control value. Rejects an unknown or non-editable path (the Editor never writes outside the Schema). */
	set(path: string, value: string): void {
		const control = this.controls().find(candidate => candidate.path === path);
		if (!control) {
			throw new GitHubActionsTemplateValidationError(`github_actions_template.${path}`, 'is not a GitHub Actions Template Schema path');
		}
		if (control.readonlyReason) {
			throw new GitHubActionsTemplateValidationError(`github_actions_template.${path}`, `is read-only (${control.readonlyReason})`);
		}
		this.body[path] = value;
	}

	/** The draft content as `github_actions_template` (optional keys omitted when empty). */
	toBody(): Record<string, string> {
		const body: Record<string, string> = {};
		for (const spec of CONTROL_SPECS) {
			const value = this.body[spec.path];
			if (value !== undefined && (spec.required || value !== '')) {
				body[spec.path] = value;
			}
		}
		return body;
	}

	/** Validates with the Registry document validation; never throws for a Validation failure. */
	validate(): GitHubActionsTemplateDraftValidation {
		try {
			return Object.freeze({ valid: true, template: createGitHubActionsTemplate({ github_actions_template: this.toBody() }) });
		} catch (error) {
			if (error instanceof GitHubActionsTemplateValidationError) {
				return Object.freeze({ valid: false, path: error.path, reason: error.reason });
			}
			throw error;
		}
	}
}

/** The draft of a Registry entry: read-only for a built-in Template; the id of an existing user Template is locked. */
export function gitHubActionsDraftForTemplate(template: IGitHubActionsTemplate, origin: GitHubActionsTemplateOrigin): GitHubActionsTemplateDraft {
	return new GitHubActionsTemplateDraft(gitHubActionsTemplateBody(template), { readOnly: origin === GitHubActionsTemplateOrigin.Builtin, idLocked: true });
}

/** The draft of a new Template. */
export function gitHubActionsDraftForNewTemplate(): GitHubActionsTemplateDraft {
	return new GitHubActionsTemplateDraft(newGitHubActionsTemplateBody(), { readOnly: false, idLocked: false });
}

// #endregion

// #region Scaffold Surface (5.1 / 6 / 8)

export interface IGitHubActionsScaffoldCandidate {
	/** `origin:id` (the `data-pae-item` of the select option). */
	readonly key: string;
	readonly id: string;
	readonly origin: GitHubActionsTemplateOrigin;
	readonly label: string;
}

/** What the Scaffold Surface shows for the current Selection. */
export interface IGitHubActionsScaffoldView {
	/** A Project is open (Working Directory resolved); without one the Surface and its action are disabled. */
	readonly projectOpen: boolean;
	/** Valid built-in + user Templates (Invalid entries are never offered). */
	readonly candidates: readonly IGitHubActionsScaffoldCandidate[];
	readonly selectedKey?: string;
	readonly fileName: string;
	/** `.github/workflows/<file name>` (Project relative). */
	readonly target: string;
	/** The read-only content the Scaffold writes (the normalized `workflow`); `''` without a Valid Template. */
	readonly content: string;
	readonly readmeExample: string;
	readonly valid: boolean;
	readonly diagnostics: readonly IGitHubActionsScaffoldDiagnostic[];
	/** The explicit Scaffold action is enabled only for a Valid Selection of an open Project. */
	readonly canScaffold: boolean;
	/** The file the last successful Scaffold created (the Open action opens it in the Code Editor). */
	readonly generated?: URI;
}

/**
 * The model of the GitHub Actions Scaffold Surface (Editor Area). The Scaffold Selection lives in the Scaffold
 * Service (in memory, dropped on Project switch / Close); this model only derives what the Surface displays and runs
 * the explicit Scaffold. It never runs git or the GitHub API and never writes a README.
 */
export class GitHubActionsScaffoldSurfaceModel {

	private generatedResource: URI | undefined;
	private generatedProject: string | undefined;

	constructor(
		private readonly service: GitHubActionsScaffoldService,
		private readonly registry: () => IGitHubActionsTemplateRegistry,
		private readonly project: () => URI | undefined,
	) { }

	candidates(): readonly IGitHubActionsScaffoldCandidate[] {
		return Object.freeze(this.registry().entries.flatMap(entry => entry.valid && entry.template
			? [Object.freeze({ key: gitHubActionsTemplateKey(entry.origin, entry.id), id: entry.id, origin: entry.origin, label: entry.template.label })]
			: []));
	}

	/** Selects a candidate (`origin:id`); the file name restarts at its `workflow_file`. An Invalid / unknown key is refused. */
	select(key: string): void {
		const candidate = this.candidates().find(entry => entry.key === key);
		if (!candidate) {
			throw new GitHubActionsTemplateValidationError('template_id', `'${key}' is not a Valid Template of the Registry`);
		}
		this.service.select(candidate.id);
	}

	setFileName(fileName: string): void {
		this.service.setFileName(fileName);
	}

	/** Scaffold Validate (6.2) of the current Selection and everything the Surface displays. */
	async view(): Promise<IGitHubActionsScaffoldView> {
		const projectOpen = this.project() !== undefined;
		const candidates = this.candidates();
		const selection = projectOpen ? this.service.selection : undefined;
		const fileName = selection?.file_name ?? '';
		const target = `${GITHUB_WORKFLOWS_DIRECTORY}/${fileName}`;
		const entry = selection ? this.registry().resolve(selection.template_id) : undefined;
		const template = entry?.valid ? entry.template : undefined;
		const selectedKey = template && entry ? gitHubActionsTemplateKey(entry.origin, entry.id) : undefined;
		let diagnostics: readonly IGitHubActionsScaffoldDiagnostic[];
		let valid = false;
		if (!projectOpen) {
			diagnostics = Object.freeze([{ path: GITHUB_WORKFLOWS_DIRECTORY, reason: localize('primitiveAppEditor.githubActionsScaffold.noProject', "no Project is open (the Working Directory is not resolved)") }]);
		} else {
			const validation = await this.service.validate();
			valid = validation.valid;
			diagnostics = validation.valid ? Object.freeze([]) : validation.diagnostics;
		}
		const generated = this.generatedProject !== undefined && this.generatedProject === this.project()?.toString() ? this.generatedResource : undefined;
		return Object.freeze({
			projectOpen, candidates, ...(selectedKey ? { selectedKey } : {}), fileName, target,
			content: template?.workflow ?? '', readmeExample: template?.readme_example ?? '',
			valid, diagnostics, canScaffold: projectOpen && valid, ...(generated ? { generated } : {}),
		});
	}

	/** The explicit Scaffold action (6.3) and the Scaffold Log lines of its result. */
	async scaffold(): Promise<{ readonly result: GitHubActionsScaffoldResult; readonly log: readonly string[] }> {
		const result = await this.service.scaffold();
		if (result.success) {
			this.generatedResource = result.resource;
			this.generatedProject = this.project()?.toString();
		}
		return Object.freeze({ result, log: gitHubActionsScaffoldLog(result) });
	}
}

// #endregion
