/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - GitHub Actions Template Service and file store (github-actions.template-registry)
 *  Specification SSOT: docs/primitive-app-editor/GitHub Actions Template.md (4. Editor-wide GitHub Actions Template Registry, 9. Validation)
 *--------------------------------------------------------------------------------------------*/

import { joinPath } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { DeployTemplateFileStore } from './deployTemplateFileStore.js';
import {
	BUILTIN_GITHUB_ACTIONS_TEMPLATE_IDS, createGitHubActionsTemplate, createGitHubActionsTemplateRegistry, gitHubActionsTemplateBody, GitHubActionsTemplateOrigin,
	GitHubActionsTemplateValidationError, IGitHubActionsTemplate, IGitHubActionsTemplateDocument, IGitHubActionsTemplateRegistry, parseGitHubActionsTemplate,
	readGitHubActionsTemplateDocumentId, serializeGitHubActionsTemplate
} from './githubActionsTemplate.js';

/**
 * ```text
 * GitHub Actions Template UI (github-actions.template-ui)
 *        -> GitHubActionsTemplateService (create / update / duplicate / delete, serialized)
 *        -> Validate (3 / 9) -> IGitHubActionsTemplateStore (temp file + move)
 * ```
 *
 * The only Mutation path of the Editor-wide GitHub Actions Template Registry. Built-in Templates are read-only and
 * never written to the store; a failed store write leaves the Registry unchanged. Editing or deleting a Template does
 * not touch already scaffolded Workflow files (the Editor does not track them) and there is no persisted Selection.
 */

/** The storage of user Template documents. */
export interface IGitHubActionsTemplateStore {
	/** Every stored document; `source` is the storage name (the Template id for documents the Service wrote). */
	list(): Promise<readonly IGitHubActionsTemplateDocument[]>;
	/** Writes the document of `source` atomically: a reader sees the previous or the new text, never a partial one. */
	write(source: string, text: string): Promise<void>;
	/** Removes the document of `source`; removing a missing document is not an error. */
	delete(source: string): Promise<void>;
}

/** The store directory below the Editor global storage (`IUserDataProfilesService.defaultProfile.globalStorageHome`). */
export function gitHubActionsTemplateDirectory(globalStorageHome: URI): URI {
	return joinPath(globalStorageHome, 'primitive-app-editor', 'github-actions-templates');
}

/**
 * The file store: `<globalStorageHome>/primitive-app-editor/github-actions-templates/<id>.yml`. It reuses the Deploy
 * Template store mechanism (YAML documents, temp file + move, unsafe names refused) over its own directory; it shares
 * neither the directory nor the id space with `deploy-templates/`.
 */
export function createGitHubActionsTemplateFileStore(fileService: IFileService, globalStorageHome: URI): IGitHubActionsTemplateStore {
	return new DeployTemplateFileStore(fileService, gitHubActionsTemplateDirectory(globalStorageHome), 'GitHub Actions Template');
}

/** An in-memory store (tests, and a fallback when nothing else is wired). */
export class InMemoryGitHubActionsTemplateStore implements IGitHubActionsTemplateStore {

	private readonly documents = new Map<string, string>();

	constructor(initial: readonly IGitHubActionsTemplateDocument[] = []) {
		for (const document of initial) {
			this.documents.set(document.source, document.text);
		}
	}

	async list(): Promise<readonly IGitHubActionsTemplateDocument[]> {
		return [...this.documents].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([source, text]) => ({ source, text }));
	}

	async write(source: string, text: string): Promise<void> {
		this.documents.set(source, text);
	}

	async delete(source: string): Promise<void> {
		this.documents.delete(source);
	}
}

const ID_PATH = 'github_actions_template.id';

function fail(path: string, reason: string): never {
	throw new GitHubActionsTemplateValidationError(path, reason);
}

function duplicateLabel(label: string): string {
	const suffix = ' (copy)';
	return `${label.slice(0, 128 - suffix.length)}${suffix}`;
}

export class GitHubActionsTemplateService {

	private documents: readonly IGitHubActionsTemplateDocument[] = [];
	private current: IGitHubActionsTemplateRegistry = createGitHubActionsTemplateRegistry();
	private queue: Promise<unknown> = Promise.resolve();
	private readonly listeners = new Set<() => void>();

	constructor(private readonly store: IGitHubActionsTemplateStore = new InMemoryGitHubActionsTemplateStore()) { }

	/** The Registry as of the last load / Mutation. Replaced (never mutated) on change. */
	get registry(): IGitHubActionsTemplateRegistry {
		return this.current;
	}

	onDidChange(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => { this.listeners.delete(listener); };
	}

	/** Reads the stored documents into the Registry. */
	load(): Promise<void> {
		return this.serialize(async () => {
			this.apply(await this.store.list());
		});
	}

	/** Registers a new user Template; `body` is the content of `github_actions_template`. Built-in ids are reserved, ids are unique. */
	create(body: unknown): Promise<IGitHubActionsTemplate> {
		return this.serialize(async () => {
			const template = this.validate(body);
			this.requireNewId(template.id);
			await this.commit(template.id, template);
			return template;
		});
	}

	/** Replaces the user Template `id`. The id is immutable (a new id is a duplicate); built-in Templates are read-only. */
	update(id: string, body: unknown): Promise<IGitHubActionsTemplate> {
		return this.serialize(async () => {
			const source = this.userSource(id, { valid: true });
			const template = this.validate(body);
			if (template.id !== id) {
				fail(ID_PATH, `the id of '${id}' cannot be changed; duplicate the Template to create one with a new id`);
			}
			await this.commit(source, template);
			return template;
		});
	}

	/** Creates the user Template `newId` from any Valid Template (built-in or user). */
	duplicate(sourceId: string, newId: string, label?: string): Promise<IGitHubActionsTemplate> {
		return this.serialize(async () => {
			const entry = this.current.entries.find(candidate => candidate.valid && candidate.id === sourceId);
			if (!entry?.template) {
				fail(ID_PATH, `Template '${sourceId}' is not a Valid Template in the Registry`);
			}
			const template = this.validate({ ...gitHubActionsTemplateBody(entry.template), id: newId, label: label ?? duplicateLabel(entry.template.label) });
			this.requireNewId(template.id);
			await this.commit(template.id, template);
			return template;
		});
	}

	/** Deletes the user Template `id` (also an Invalid one, for which delete is the only operation). Built-in Templates are read-only. */
	delete(id: string): Promise<void> {
		return this.serialize(async () => {
			const source = this.userSource(id, { valid: false });
			await this.store.delete(source);
			this.apply(this.documents.filter(document => document.source !== source));
		});
	}

	private requireNewId(id: string): void {
		if (BUILTIN_GITHUB_ACTIONS_TEMPLATE_IDS.includes(id)) {
			fail(ID_PATH, `'${id}' is a reserved built-in id`);
		}
		if (this.current.entries.some(entry => entry.id === id) || this.documents.some(document => document.source === id)) {
			fail(ID_PATH, `'${id}' is already registered (ids are unique)`);
		}
	}

	/**
	 * The storage name of the user Template `id`. `valid: true` requires a Valid entry (editing an Invalid entry is not
	 * possible; it can only be deleted).
	 */
	private userSource(id: string, options: { readonly valid: boolean }): string {
		if (BUILTIN_GITHUB_ACTIONS_TEMPLATE_IDS.includes(id) && !this.current.entries.some(entry => entry.origin === GitHubActionsTemplateOrigin.User && entry.id === id)) {
			fail(ID_PATH, `'${id}' is a built-in Template and is read-only; duplicate it to change it`);
		}
		const entry = this.current.entries.find(candidate => candidate.origin === GitHubActionsTemplateOrigin.User && candidate.id === id && (!options.valid || candidate.valid));
		if (!entry) {
			fail(ID_PATH, options.valid && this.current.entries.some(candidate => candidate.id === id && !candidate.valid) ? `Template '${id}' is Invalid; it can only be deleted` : `Template '${id}' is not registered`);
		}
		const document = this.documents.find(candidate => candidate.source === id)
			?? this.documents.find(candidate => readGitHubActionsTemplateDocumentId(candidate.text) === id);
		if (!document) {
			fail(ID_PATH, `Template '${id}' has no stored document`);
		}
		return document.source;
	}

	/** Validates the content of `github_actions_template` with the same function that validates every Registry document. */
	private validate(body: unknown): IGitHubActionsTemplate {
		return createGitHubActionsTemplate({ github_actions_template: body });
	}

	/** Writes the canonical document (validated again from the written text) and reloads the Registry; a failed write changes nothing. */
	private async commit(source: string, template: IGitHubActionsTemplate): Promise<void> {
		const text = serializeGitHubActionsTemplate(template);
		parseGitHubActionsTemplate(text);
		await this.store.write(source, text);
		this.apply([...this.documents.filter(document => document.source !== source), { source, text }]);
	}

	private apply(documents: readonly IGitHubActionsTemplateDocument[]): void {
		this.documents = documents;
		this.current = createGitHubActionsTemplateRegistry(documents);
		for (const listener of [...this.listeners]) {
			listener();
		}
	}

	/** One Mutation at a time; a failed one does not block the next and leaves the Registry as it was. */
	private serialize<T>(operation: () => Promise<T>): Promise<T> {
		const result = this.queue.then(operation);
		this.queue = result.catch(() => undefined);
		return result;
	}
}
