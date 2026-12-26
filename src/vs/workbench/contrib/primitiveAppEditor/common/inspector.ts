/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Registry Driven Inspector (editor.inspector)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (39. Inspector, 23. Runtime Addressing / Editor)
 *  Boundary: Editor UI.md (4, 5, 7, 8, 11, 12 implementation; 6, 15 boundary)
 *--------------------------------------------------------------------------------------------*/

import { getLocalTimeZone } from './timestampTimeZone.js';
import { hasKey } from '../../../../base/common/types.js';
import { functionGraphTabUuid } from './functionGraph.js';
import { assertBoundaryFlow, BoundaryNode, compositions, isComposition } from './authority.js';
import {
	DataEditorSelection, DataEditorTabs, DataEditorTarget, IDataEditorTab,
} from './dataEditor.js';
import {
	createDynamicUpdateAction, DynamicResolver, DynamicSurface, dispatchDynamicAction, IDynamicBinding,
	IDynamicInspector, IDynamicProperty, IDynamicResolveContext, IDynamicSelection,
} from './dynamicResolve.js';
import { IEditorControl, validateEditorValue, validateUniqueValue } from './editorControls.js';
import {
	createInspectorPropertiesSaveState, createInspectorPropertyState, IInspectorPropertiesSaveState, IInspectorPropertyDraft,
	IInspectorPropertyState, InspectorPropertyInput, parseInspectorPropertyInput,
} from './inspectorProperty.js';
import {
	createFunctionBindingEntry, createFunctionBindingExecutionContexts, FunctionBindingSource, functionBindingExecutionContexts, functionBindingExecutionKinds, functionBindingSources, IFunctionBindingAddress,
	IFunctionBindingArgument, IFunctionBindingEntry, IFunctionBindingExecution, isFunctionBindingExecutionKind, sameFunctionBindingExecutionContexts, isFunctionBindingKeySource, isFunctionBindingSource, normalizeFunctionBindingKey,
	resolveFunctionBindingAddressDisplay, validateFunctionBindingAgainstRegistry,
} from './functionBinding.js';
import { functionPrimitiveConstructorValuesOf, functionPrimitiveDefaultOf, requireValueOfKind } from './functionPrimitive.js';
import { IFunctionRegistryArgument, IFunctionRegistryEntry } from './functionRegistry.js';
import { createRegistryDefinitionAlterRequest, findRegistryColumn, formatRegistryDefinitionSaveRejection, RegistryDefinitionTargetKind, validateRegistryColumnEdits, validateRegistryDefinitionEdits, validateRegistryDefinitionProperty } from './registryDefinitionProperty.js';
import { getRegistryDisplayText, normalizeRegistryUuid } from './registryIdentity.js';
import { describeRegistrySaveRejection, registrySaveRejectionOf, unnamedRegistrySaveRejection } from './registrySaveRejection.js';
import { IAppEditorApi } from './resolver.js';
import { compareTableRegistryOrder, ITableRegistryColumn } from './tableRegistry.js';

/**
 * Registry Driven Inspector (Editor UI 4). There is exactly one Inspector concept: it resolves the
 * Shared Selection Context (UUID) through {@link DynamicResolver} and presents
 *
 * ```text
 * Header (name / label + Context Actions)
 * Properties Section   (Registry-driven Components, compact scalar editing)
 * Binding Section      (SELECT candidate -> Save = INSERT, Existing -> Delete = DELETE)
 * Navigation / Open    (Editor Area tab of the detailed editor)
 * ```
 *
 * Authority stays with the Resolver / Registry: this model is Derived, holds no Table / Function /
 * Renderer name, never persists UI state and reads UUIDs only as identity (labels are display). Every
 * Mutation is a request for a generic Resolver Primitive (`update` / `insert` / `delete`), always
 * followed by a reload of the Registry / Binding snapshot so the view cannot diverge from the DB. With
 * no valid Selection the Inspector is neutral and has no Mutation Target; the target is always taken
 * from the Selection resolved at call time, never from stale UI state.
 *
 * Actions are Icon Buttons ({@link IInspectorAction}) carrying a Tooltip / Accessible Label; the
 * Semantics belong to the bound {@link InspectorCommand}, not to the icon.
 */

export class InspectorError extends Error {
	constructor(message: string) {
		super(`Primitive App Editor inspector: ${message}`);
		this.name = 'InspectorError';
	}
}

// #region View model

/** Commands an Inspector Icon Button is bound to (Editor UI 8). */
export const enum InspectorCommand {
	Add = 'add',
	Save = 'save',
	Delete = 'delete',
	Open = 'open',
	/** Reset to Default of one `function_binding.constructor` element: delete its key (absent). */
	Reset = 'reset',
}

/** Icon Button: stable icon + human readable Tooltip / Accessible Label; the Command is the Semantics. */
export interface IInspectorAction {
	readonly command: InspectorCommand;
	/** Codicon id. */
	readonly icon: string;
	/** Tooltip and Accessible Label. */
	readonly tooltip: string;
	/** Destructive Actions are distinguished from Select / Save by the presentation. */
	readonly destructive: boolean;
	/** The Action cannot run in the current state (e.g. Save while a property is invalid). */
	readonly disabled?: boolean;
}

const icons: Readonly<Record<InspectorCommand, string>> = Object.freeze({
	[InspectorCommand.Add]: 'add',
	[InspectorCommand.Save]: 'save',
	[InspectorCommand.Delete]: 'trash',
	[InspectorCommand.Open]: 'go-to-file',
	[InspectorCommand.Reset]: 'discard',
});

function action(command: InspectorCommand, tooltip: string, disabled = false): IInspectorAction {
	return Object.freeze({ command, icon: icons[command], tooltip, destructive: command === InspectorCommand.Delete, ...(disabled ? { disabled } : {}) });
}

export interface IInspectorPropertyComponent {
	readonly control: IEditorControl;
	/** Edit Value state: draft / stored value, Inline Message and invalid state (editor.registry-ui-surface). */
	readonly state: IInspectorPropertyState;
	/** Save Icon Button; disabled while the draft is invalid. */
	readonly save: IInspectorAction;
}

export interface IInspectorBindingEntry {
	readonly binding: IDynamicBinding;
	readonly remove: IInspectorAction;
}

/** A selectable candidate displayed by name / label. */
export interface IInspectorCandidate {
	readonly uuid: string;
	readonly label: string;
}

/** A Function candidate with the Registry schema its Initial Binding Definition binds (Function Graph 7). */
export interface IInspectorFunctionCandidate extends IInspectorCandidate {
	/** `function_registry.input`: every input must be bound. */
	readonly inputs: readonly { readonly name: string; readonly kind: string }[];
	/** `function_registry.parameters`: a parameter without `default` must be bound. */
	readonly parameters: readonly { readonly name: string; readonly kind: string; readonly default?: unknown }[];
}

/** A Renderer candidate with its `renderer_registry.inputs` (every binding is optional). */
export interface IInspectorRendererCandidate extends IInspectorCandidate {
	readonly inputs: readonly { readonly name: string; readonly kind: string }[];
}

/** Candidates of the Binding Section, all derived from the Registry / Persistent Model. */
export interface IInspectorBindingCandidates {
	readonly functions: readonly IInspectorFunctionCandidate[];
	readonly renderers: readonly IInspectorRendererCandidate[];
	readonly assets: readonly IInspectorCandidate[];
	/** Existing Function Bindings, the producers a `source: function_output` argument can name. */
	readonly producers: readonly IInspectorCandidate[];
	/** Row Selection only: the columns of the Selected Row's table (Persistent Address `column_uuid`). */
	readonly columns: readonly (IInspectorCandidate & { readonly writable: boolean })[];
	readonly executionKinds: readonly string[];
	/** Options of `execution.contexts` (`frontend | backend`). */
	readonly executionContexts: readonly string[];
	readonly sources: readonly string[];
	readonly merges: readonly string[];
}

/** Control of a `constructor` element, dispatched by its kind (Editor UI 6 Component Dispatch). */
export const enum InspectorConstructorControl {
	Checkbox = 'checkbox',
	Number = 'number',
	Text = 'text',
	/** A text element whose values the Code Primitive enumerates: a select of exactly those values. */
	Select = 'select',
	/** vector / quaternion / json: JSON text. */
	Json = 'json',
}

/** Presented state of a `constructor` element: a stored key (explicit) or the absent key's effective value (default). */
export const enum InspectorConstructorState {
	Explicit = 'explicit',
	Default = 'default',
}

/**
 * One element of the bound `function_registry.constructor` (1 element = 1 Control). `explicit`: the key is in
 * `function_binding.constructor` (or edited into it) and `value` is that value; `default`: the key is absent and
 * `value` is the effective value (Registry default, else Code Primitive default), presented only, never stored.
 */
export interface IInspectorConstructorElement {
	readonly name: string;
	readonly kind: string;
	readonly control: InspectorConstructorControl;
	/** `select`: the Code Primitive enumeration (the only selectable values). */
	readonly options?: readonly string[];
	readonly state: InspectorConstructorState;
	/** The explicit value, or the effective default; absent when the key is absent and there is no effective default. */
	readonly value?: unknown;
	/** Whether an effective default exists (Registry default, else Code Primitive default). */
	readonly hasDefault: boolean;
	/** Reset to Default: disabled while the key is absent, and for an element without an effective default. */
	readonly reset: IInspectorAction;
	/** Inline Message of an invalid edit of this element. */
	readonly message?: string;
}

/** Presented state of `execution.contexts` (Editor UI 11 Execution Context). */
export const enum InspectorExecutionContextsState {
	/** The binding stores contexts (or they are edited). */
	Specified = 'specified',
	/** No contexts stored (Issue #286 earlier binding): presented as unspecified, never written implicitly. */
	Unspecified = 'unspecified',
}

/**
 * `execution.contexts` multi-select (Editor UI 11 Execution Context): the selectable `frontend | backend` and the selected
 * values (the edited draft over the stored ones). Unspecified presents no selection and the Build reject notice.
 */
export interface IInspectorExecutionContexts {
	readonly values: readonly string[];
	readonly options: readonly string[];
	readonly state: InspectorExecutionContextsState;
	/** Inline Message of an invalid edit (empty set / unknown value / duplicate): Save is disabled. */
	readonly message?: string;
	/** Unspecified only: the Build rejects this binding until contexts are specified (Preview still runs it). */
	readonly notice?: string;
}

/** Inline notice of an unspecified `execution.contexts` (App Editer.md 19 Execution Context, Build Validation). */
export const executionContextsUnspecifiedNotice = 'Execution context unspecified: Build rejects this binding (execution context undefined). Preview still runs it.';

/** Compact Source / Target / Runtime settings of a Selected Function Binding (UPDATE function_binding). */
export interface IInspectorFunctionBindingComponent {
	readonly execution: { readonly kind: string; readonly options: readonly string[]; readonly contexts: IInspectorExecutionContexts };
	/** The elements of the bound Function Definition's `constructor` (Registry-driven Components). */
	readonly constructorElements: readonly IInspectorConstructorElement[];
	readonly inputs: readonly IInspectorArgument[];
	readonly parameters: readonly IInspectorArgument[];
	/** `Table > Column` of the write target; never a UUID. */
	readonly target: string | undefined;
	readonly merge: { readonly kind: string; readonly options: readonly string[] };
	/** Existing Function Bindings (other than this one) a `source: function_output` argument can name. */
	readonly producers: readonly IInspectorCandidate[];
	/** The Edit Values differ from the stored binding and would be saved. */
	readonly dirty: boolean;
	/** The edited binding does not validate against the Function Binding model / Registry: Save is disabled. */
	readonly invalid: boolean;
	/** Inline Message of an invalid edit. */
	readonly message?: string;
	readonly save: IInspectorAction;
}

export interface IInspectorArgument {
	readonly name: string;
	readonly source: string;
	readonly options: readonly string[];
	/** `source: constant`: the concrete value. */
	readonly value?: unknown;
	/** `source: state`: `Table > Column` of the Persistent Address; `source: function_output`: the producer label. Never a UUID. */
	readonly detail?: string;
	/** `source: function_output`: the producer `function_binding.uuid` (Item Identity of the select, never displayed). */
	readonly producer?: string;
	/** `source: input | event`: the Application-defined input / event name (edited here, listed by Input Discovery). */
	readonly key?: string;
}

export interface IInspectorViewContent {
	readonly inspector: IDynamicInspector;
	/** Data Grid Row Draft (Editor UI 6): an unsaved Row not in Raw Data yet; Save INSERTs it. */
	readonly draft?: true;
	readonly header: { readonly label: string; readonly actions: readonly IInspectorAction[] };
	readonly properties?: {
		readonly surface: DynamicSurface | string;
		readonly components: readonly IInspectorPropertyComponent[];
		readonly definition: readonly IDynamicProperty[];
		/** Aggregate edit state the Inspector Save action consumes (Save disabled while a property is invalid). */
		readonly save: IInspectorPropertiesSaveState;
		readonly functionBinding?: IInspectorFunctionBindingComponent;
	};
	readonly binding?: {
		readonly surface: DynamicSurface | string;
		readonly entries: readonly IInspectorBindingEntry[];
		readonly candidates: IInspectorBindingCandidates;
		readonly add: IInspectorAction;
	};
	readonly navigation?: {
		readonly surface: DynamicSurface | string;
		/** Only Open Actions that have an Editor Area target. */
		readonly open: readonly { readonly action: IInspectorAction; readonly target: DataEditorTarget; readonly uuid: string }[];
	};
}

/** No Selection: neutral state, no Mutation Target. */
export interface IInspectorEmptyView {
	readonly empty: true;
}

export type IInspectorView = IInspectorViewContent | IInspectorEmptyView;

export function isInspectorEmpty(view: IInspectorView): view is IInspectorEmptyView {
	return hasKey(view, { empty: true });
}

// #endregion

// #region Authoring requests

/** Initial Binding Definition of a new `function_binding` (only fields of the Function Binding model). */
export interface IFunctionBindingInitial {
	/** Function Definition UUID; defaults to the Selected Function. */
	readonly functionUuid?: string;
	/** Write target column of the Selected Row. Required unless `target` is given. */
	readonly columnUuid?: string;
	/** Explicit Persistent Address (used when the Selection is not a Row). */
	readonly target?: IFunctionBindingAddress;
	readonly execution?: string;
	/**
	 * `execution.contexts` selected in the creation form (Editor UI 11 Execution Context). Absent or no selection creates
	 * the binding unspecified: no default is assigned and an empty set is never stored.
	 */
	readonly contexts?: readonly string[];
	readonly merge?: string;
	readonly inputs?: Readonly<Record<string, IFunctionBindingArgument>>;
	readonly parameters?: Readonly<Record<string, IFunctionBindingArgument>>;
	readonly constructor_?: Readonly<Record<string, unknown>>;
}

/** One value of a new `renderer_binding`: a column of the Selected Row, an explicit Address or an Asset. */
export type IRendererBindingInitialValue =
	| { readonly column_uuid: string }
	| { readonly address: IFunctionBindingAddress }
	| { readonly asset_uuid: string };

export interface IRendererBindingInitial {
	/** Renderer Definition UUID; defaults to the Selected Renderer. */
	readonly rendererUuid?: string;
	/** Keyed by `renderer_registry.inputs[].name`. */
	readonly bindings?: Readonly<Record<string, IRendererBindingInitialValue>>;
}

/**
 * Edit of one `inputs` / `parameters` element: the `source`, plus the member that source needs when it is
 * edited here (`value` of `constant`, the producer of `function_output`, the `key` of `input` / `event`). A bare
 * string is the `source` only.
 * A `state` address is kept from the stored element; it is not authored by the compact component.
 */
export type IFunctionBindingArgumentPatch = string | {
	readonly source: string;
	readonly value?: unknown;
	readonly function_binding_uuid?: string;
	readonly key?: string;
};

/**
 * Edit of one `function_binding.constructor` element: `value` stores the value as an explicit key (also when it
 * equals the default); `reset` deletes the key (Reset to Default, absent).
 */
export type IFunctionBindingConstructorEdit = { readonly value: unknown } | { readonly reset: true };

/** Patch of the compact Function Binding component. */
export interface IFunctionBindingComponentPatch {
	/**
	 * `function_binding.constructor` edits keyed by `function_registry.constructor[].name`. Named `constructor_` (as in
	 * {@link IFunctionBindingInitial}) because every object inherits `Object.prototype.constructor`.
	 */
	readonly constructor_?: Readonly<Record<string, IFunctionBindingConstructorEdit>>;
	readonly execution?: string;
	/**
	 * `execution.contexts`: the whole selected set of the multi-select (replaces the edited set). An empty set is an
	 * invalid Edit Value (there is no return to unspecified).
	 */
	readonly contexts?: readonly string[];
	readonly inputs?: Readonly<Record<string, IFunctionBindingArgumentPatch>>;
	readonly parameters?: Readonly<Record<string, IFunctionBindingArgumentPatch>>;
	readonly merge?: string;
}

/**
 * Presentation input of a `constant` value: JSON when the text is JSON (`0.1`, `true`, `"a"`, `[1]`), else
 * the text itself. Empty text is no value (`source: constant` then requires one).
 */
export function parseFunctionBindingConstantInput(text: string): unknown {
	if (text.trim() === '') {
		return undefined;
	}
	try {
		return JSON.parse(text);
	} catch {
		return text;
	}
}

/** The presentation text of a `constant` value (inverse of {@link parseFunctionBindingConstantInput}). */
export function formatFunctionBindingConstantInput(value: unknown): string {
	if (value === undefined) {
		return '';
	}
	return typeof value === 'string' && parseFunctionBindingConstantInput(value) === value ? value : JSON.stringify(value);
}

function mergePatch(base: IFunctionBindingComponentPatch | undefined, next: IFunctionBindingComponentPatch): IFunctionBindingComponentPatch {
	if (!base) {
		return next;
	}
	return {
		...base,
		...next,
		...(base.inputs || next.inputs ? { inputs: { ...base.inputs, ...next.inputs } } : {}),
		...(base.parameters || next.parameters ? { parameters: { ...base.parameters, ...next.parameters } } : {}),
		...(base.constructor_ || next.constructor_ ? { constructor_: { ...base.constructor_, ...next.constructor_ } } : {}),
	};
}

const constructorField: string = 'constructor';

const isConstructorReset = (edit: IFunctionBindingConstructorEdit): edit is { readonly reset: true } => Object.prototype.hasOwnProperty.call(edit, 'reset');

/**
 * `function_binding.constructor` after the edits: a `value` edit sets the key (an explicit value, kept even when it
 * equals the default), a `reset` deletes only that key. Deleting the last key leaves `{}`.
 */
function applyConstructorEdits(stored: Readonly<Record<string, unknown>>, edits: Readonly<Record<string, IFunctionBindingConstructorEdit>> | undefined): Record<string, unknown> {
	const next: Record<string, unknown> = { ...stored };
	for (const [name, edit] of Object.entries(edits ?? {})) {
		if (isConstructorReset(edit)) {
			delete next[name];
		} else {
			next[name] = edit.value;
		}
	}
	return next;
}

function sameJsonValue(a: unknown, b: unknown): boolean {
	if (Array.isArray(a) || Array.isArray(b)) {
		return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, index) => sameJsonValue(item, b[index]));
	}
	if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object') {
		const keys = Object.keys(a);
		return keys.length === Object.keys(b).length && keys.every(key => Object.prototype.hasOwnProperty.call(b, key) && sameJsonValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
	}
	return Object.is(a, b);
}

/** The effective value of an absent `constructor` key: the Registry default, else the Code Primitive default (15. Registry Conformance). */
function constructorDefaultOf(definition: IFunctionRegistryEntry, item: IFunctionRegistryArgument): unknown {
	return item.default !== undefined ? item.default : functionPrimitiveDefaultOf(definition.executor, 'constructor', item.name);
}

const valueKinds: readonly string[] = Object.freeze(['double', 'vector', 'quaternion', 'bool', 'text', 'json']);

/**
 * Inline Validation of the edited `constructor` elements against the bound Function Definition (Editor UI 6, using the
 * existing rules): the name is a `function_registry.constructor` element, the value is a value of its kind, and a text
 * value the Code Primitive enumerates is one of those values. Keyed by element name; empty when every edit is valid.
 */
function constructorEditErrors(definition: IFunctionRegistryEntry | undefined, edits: Readonly<Record<string, IFunctionBindingConstructorEdit>> | undefined): ReadonlyMap<string, string> {
	const errors = new Map<string, string>();
	for (const [name, edit] of Object.entries(edits ?? {})) {
		const item = definition?.constructor.find(candidate => candidate.name === name);
		if (!definition || !item) {
			errors.set(name, `function '${definition?.name ?? 'unresolved'}' has no constructor '${name}'`);
			continue;
		}
		if (isConstructorReset(edit)) {
			continue;
		}
		try {
			// A kind that is not a value kind (a Kind Variable) is checked as a JSON value only.
			requireValueOfKind(valueKinds.includes(item.kind) ? item.kind : 'json', edit.value, `constructor '${name}'`);
		} catch (error) {
			errors.set(name, inlineMessage(error));
			continue;
		}
		const values = functionPrimitiveConstructorValuesOf(definition.executor, name);
		if (values && !values.includes(edit.value as string)) {
			errors.set(name, `constructor '${name}' must be one of ${values.join(' | ')}`);
		}
	}
	return errors;
}

/** Inline Validation of an edited `execution.contexts` set (Function Binding Validate); `undefined` when valid or not edited. */
function contextsEditError(contexts: readonly string[] | undefined): string | undefined {
	if (contexts === undefined) {
		return undefined;
	}
	try {
		createFunctionBindingExecutionContexts(contexts, 'execution.contexts');
		return undefined;
	} catch (error) {
		return inlineMessage(error).replace(/^execution\.contexts:\s*/, '');
	}
}

/** Component Dispatch of a `constructor` element by kind (an enumerated text value is a select of exactly those values). */
function constructorControlOf(definition: IFunctionRegistryEntry, item: IFunctionRegistryArgument): { readonly control: InspectorConstructorControl; readonly options?: readonly string[] } {
	switch (item.kind) {
		case 'bool': return { control: InspectorConstructorControl.Checkbox };
		case 'double': return { control: InspectorConstructorControl.Number };
		case 'text': {
			const options = functionPrimitiveConstructorValuesOf(definition.executor, item.name);
			return options ? { control: InspectorConstructorControl.Select, options } : { control: InspectorConstructorControl.Text };
		}
		default: return { control: InspectorConstructorControl.Json };
	}
}

/**
 * The `UPDATE function_binding` payload of a component patch, and the binding it would produce. Only
 * the fields of the Function Binding model change; a `state` address is kept from the stored element.
 */
function applyFunctionBindingPatch(entry: IFunctionBindingEntry, patch: IFunctionBindingComponentPatch): { readonly payload: Record<string, unknown>; readonly next: IFunctionBindingEntry } {
	const payload: Record<string, unknown> = {};
	let constructorValues: Record<string, unknown> | undefined;
	if (patch.constructor_ !== undefined) {
		const edited = applyConstructorEdits(entry.constructor, patch.constructor_);
		if (!sameJsonValue(edited, entry.constructor)) {
			constructorValues = edited;
			// Index access: `payload.constructor` is typed as the inherited `Object.prototype.constructor`.
			payload[constructorField] = edited;
		}
	}
	if (patch.execution !== undefined) {
		if (!isFunctionBindingExecutionKind(patch.execution)) {
			throw new InspectorError(`execution.kind must be one of ${functionBindingExecutionKinds.join(' | ')}`);
		}
		if (patch.execution !== entry.execution.kind) {
			payload.execution = { kind: patch.execution };
		}
	}
	let contexts: IFunctionBindingExecution['contexts'];
	if (patch.contexts !== undefined) {
		// Function Binding Validate (empty / unknown / duplicate reject). A set equal to the stored one is no change.
		contexts = createFunctionBindingExecutionContexts(patch.contexts, 'execution.contexts');
		if (!sameFunctionBindingExecutionContexts(contexts, entry.execution.contexts)) {
			payload.execution = { ...(payload.execution as object | undefined), contexts };
		} else {
			contexts = undefined;
		}
	}
	for (const group of ['inputs', 'parameters'] as const) {
		const changes = patch[group];
		if (changes === undefined) {
			continue;
		}
		const merged: Record<string, IFunctionBindingArgument> = { ...entry[group] };
		let changed = false;
		for (const [name, change] of Object.entries(changes)) {
			if (!Object.prototype.hasOwnProperty.call(merged, name)) {
				throw new InspectorError(`Function Binding has no ${group.slice(0, -1)} '${name}'`);
			}
			const edit = typeof change === 'string' ? { source: change } : change;
			if (!isFunctionBindingSource(edit.source)) {
				throw new InspectorError(`source must be one of ${functionBindingSources.join(' | ')}`);
			}
			const stored = merged[name];
			let next: IFunctionBindingArgument;
			if (edit.source === FunctionBindingSource.Constant) {
				// An edited value (also an emptied one) replaces the stored one; a bare source change keeps a stored constant.
				const value = Object.prototype.hasOwnProperty.call(edit, 'value') ? edit.value : stored.source === FunctionBindingSource.Constant ? stored.value : undefined;
				next = value === undefined ? { source: edit.source } : { source: edit.source, value };
			} else if (edit.source === FunctionBindingSource.FunctionOutput) {
				const producer = edit.function_binding_uuid ?? (stored.source === FunctionBindingSource.FunctionOutput ? stored.function_binding_uuid : undefined);
				next = producer === undefined ? { source: edit.source } : { source: edit.source, function_binding_uuid: normalizeRegistryUuid(producer) };
			} else if (isFunctionBindingKeySource(edit.source)) {
				// An edited key (also an emptied one) replaces the stored one; a bare source change keeps the stored key of the same source.
				// The model's Key Normalization applies to the patch too, so ' jump' over a stored 'jump' is no change.
				const raw = Object.prototype.hasOwnProperty.call(edit, 'key') ? edit.key : stored.source === edit.source ? stored.key : undefined;
				const key = typeof raw === 'string' ? normalizeFunctionBindingKey(raw) : raw;
				next = key === undefined || key === '' ? { source: edit.source } : { source: edit.source, key };
			} else {
				// `source` only: a source's own member that is not edited here (a `state` address) is kept when the source is unchanged.
				next = stored.source === edit.source ? stored : { source: edit.source };
			}
			if (JSON.stringify(next) !== JSON.stringify(stored)) {
				merged[name] = next;
				changed = true;
			}
		}
		if (changed) {
			payload[group] = merged;
		}
	}
	if (patch.merge !== undefined) {
		if (!isComposition(patch.merge)) {
			throw new InspectorError(`merge.kind must be one of ${compositions.join(' | ')}`);
		}
		if (patch.merge !== entry.target.merge.kind) {
			payload.target = { address: entry.target.address, merge: { kind: patch.merge } };
		}
	}
	const nextContexts = contexts ?? entry.execution.contexts;
	const next = createFunctionBindingEntry({
		uuid: entry.uuid, index: entry.index, function: entry.function, created_at: entry.created_at,
		constructor: constructorValues ?? entry.constructor,
		execution: {
			kind: (payload.execution as { readonly kind?: string } | undefined)?.kind ?? entry.execution.kind,
			...(nextContexts === undefined ? {} : { contexts: nextContexts }),
		},
		inputs: (payload.inputs as IFunctionBindingEntry['inputs'] | undefined) ?? entry.inputs,
		parameters: (payload.parameters as IFunctionBindingEntry['parameters'] | undefined) ?? entry.parameters,
		target: (payload.target as IFunctionBindingEntry['target'] | undefined) ?? entry.target,
	});
	return { payload, next };
}

const uuidText = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Inline Message text of a validation error: no error-class prefix, no binding UUID, no UUID at all (Primary UI). */
function inlineMessage(error: unknown): string {
	const text = error instanceof Error ? error.message : String(error);
	return text
		.replace(/^Primitive App Editor [\w ]+: /, '')
		.replace(/^binding '[^']*'\s*:?\s*/, '')
		.replace(uuidText, 'an unresolved item')
		.trim();
}

/** `Function → Table > Column` of a Function Binding (the Registry name / label; never a UUID). */
function functionBindingCandidateLabel(entry: IFunctionBindingEntry, context: IDynamicResolveContext): string {
	const definition = context.functions.find(candidate => candidate.uuid === entry.function.uuid);
	const name = definition ? getRegistryDisplayText(definition) : 'Unresolved Function';
	const target = resolveFunctionBindingAddressDisplay(entry.target.address, context.tables);
	return target ? `${name} → ${target.table} > ${target.column}` : name;
}

// #endregion

type InspectorApi = Pick<IAppEditorApi, 'select' | 'insert' | 'update' | 'delete'> & Partial<Pick<IAppEditorApi, 'alter'>>;

/** Registry-driven Inspector of the Shared Selection Context. */
export class RegistryDrivenInspector {

	private current: IInspectorView = Object.freeze({ empty: true });
	private context: IDynamicResolveContext | undefined;
	private generation = 0;
	/** Unsaved Edit Values of the Selected Row, keyed by column UUID. UI state only; never persisted. */
	private readonly drafts = new Map<string, IInspectorPropertyDraft>();
	/** The Selection the drafts belong to (its UUID; a Row Draft and the saved Row are different owners). */
	private draftOwner: string | undefined;
	/**
	 * Values of the `unique: true` columns held by the other Raw Data rows of the Selected Row's table (8. Unique),
	 * keyed by column UUID: a duplicated Edit Value is an Inline Message before Save. Re-read on every refresh.
	 */
	private uniqueHeld: ReadonlyMap<string, readonly unknown[]> = new Map();
	/** Unsaved Edit Values of the Selected Function Binding component. UI state only; never persisted. */
	private functionBindingDraft: IFunctionBindingComponentPatch | undefined;
	private readonly unsubscribe: () => void;
	/**
	 * Display time zone (IANA name) of the `timestamp` Components (Editor UI 6 Date / Timestamp Input): a datetime
	 * picker input is read in it and saved as UTC. Set by the Workbench from its setting; default the OS local time zone.
	 */
	timeZone: string = getLocalTimeZone();

	constructor(
		private readonly api: InspectorApi,
		private readonly loadContext: () => Promise<IDynamicResolveContext>,
		private readonly selection: DataEditorSelection,
		private readonly tabs: DataEditorTabs,
		private readonly resolver: DynamicResolver = new DynamicResolver(),
	) {
		this.unsubscribe = selection.onDidChange(() => { void this.refresh().catch(() => { }); });
	}

	dispose(): void {
		this.unsubscribe();
	}

	get view(): IInspectorView {
		return this.current;
	}

	/** The Selection this Inspector resolves (a Row Draft Save replaces the Draft by the INSERTed Row). */
	get selected(): IDynamicSelection | undefined {
		return this.selection.selection;
	}

	/**
	 * Re-read the Registry / Binding snapshot and resolve the current Selection. A Selection that no
	 * longer resolves (stale, missing, ambiguous) is rejected, and the view returns to the neutral state.
	 */
	async refresh(): Promise<IInspectorView> {
		assertBoundaryFlow(BoundaryNode.Registry, BoundaryNode.PhysicalSchema);
		const generation = ++this.generation;
		const selected = this.selection.selection;
		const owner = selected === undefined ? undefined : `${selected.draft ? 'draft:' : ''}${selected.uuid}`;
		if (owner !== this.draftOwner) {
			// A draft belongs to the Selection it was edited on: a new Selection never inherits it (a Row Draft is discarded).
			this.drafts.clear();
			this.functionBindingDraft = undefined;
			this.draftOwner = owner;
		}
		if (selected === undefined) {
			this.context = undefined;
			this.current = Object.freeze({ empty: true });
			return this.current;
		}
		try {
			const context = await this.loadContext();
			const resolved = await this.resolver.resolve(selected, context, this.api);
			const uniqueHeld = hasKey(resolved, { empty: true }) ? new Map() : await this.loadUniqueHeld(resolved, context);
			if (generation !== this.generation) {
				return this.current;
			}
			this.context = context;
			this.uniqueHeld = uniqueHeld;
			this.current = hasKey(resolved, { empty: true }) ? Object.freeze({ empty: true }) : this.present(resolved, context);
		} catch (error) {
			if (generation === this.generation) {
				this.context = undefined;
				this.current = Object.freeze({ empty: true });
			}
			throw error;
		}
		return this.current;
	}

	/** The values the other rows of the Selected Row's table hold in its `unique: true` columns (none for a definition). */
	private async loadUniqueHeld(inspector: IDynamicInspector, context: IDynamicResolveContext): Promise<ReadonlyMap<string, readonly unknown[]>> {
		const address = inspector.address;
		const table = address && context.tables.find(candidate => candidate.uuid === address.tableUuid);
		const unique = table?.columns.filter(column => column.unique) ?? [];
		if (!address || !table || unique.length === 0) {
			return new Map();
		}
		const selected = await this.api.select({ target: { kind: 'raw', uuid: table.uuid }, payload: {} });
		const rows = (selected.result as readonly { readonly uuid: string; readonly values: Readonly<Record<string, unknown>> }[])
			.filter(row => normalizeRegistryUuid(row.uuid) !== normalizeRegistryUuid(address.rowUuid));
		return new Map(unique.map(column => [column.uuid, Object.freeze(rows.map(row => row.values[column.uuid] ?? null))]));
	}

	/** Raw Data Edit Value validation: the Registry check of the Resolver (Kind / not_null / enum / elements) and 8. Unique. */
	private validateRowValue(column: ITableRegistryColumn, value: unknown, context: IDynamicResolveContext): string | undefined {
		return validateEditorValue(column, value, context.enums) ?? validateUniqueValue(column, value, this.uniqueHeld.get(column.uuid) ?? []);
	}

	/**
	 * Re-validate every draft of a Selected Registry definition (Editor UI 6 Inline Validation): the property rule of
	 * each draft, the column rules that tie kind / element_kind / enum / unique together, and the Registry Service
	 * Save rules (name rule, physical name collision, unique enum value) with the other drafts applied: an edit of
	 * one property can fix or break another draft. A draft the Registry Service rejected on Save keeps its rejection
	 * message until it is edited again, unless a rule checked before Save now applies to it.
	 */
	private revalidateDefinitionDrafts(inspector: IDynamicInspector, context: IDynamicResolveContext): void {
		const target = inspector.definition;
		if (!target) {
			return;
		}
		const edits = new Map([...this.drafts].filter(([, draft]) => !draft.unparsed).map(([key, draft]) => [key, draft.value]));
		const found = target.kind === RegistryDefinitionTargetKind.Column ? findRegistryColumn(context.tables, target.uuid) : undefined;
		const joint = found ? validateRegistryColumnEdits(found.column, edits) : new Map<string, string>();
		const service = validateRegistryDefinitionEdits(target, context, edits);
		for (const [key, draft] of this.drafts) {
			const control = inspector.properties?.components.find(candidate => candidate.columnUuid === key);
			if (!control || draft.unparsed) {
				continue;
			}
			const checked = validateRegistryDefinitionProperty(control, draft.value) ?? joint.get(key) ?? service.get(key);
			const message = checked ?? (draft.rejected ? draft.message : undefined);
			this.drafts.set(key, Object.freeze({ value: draft.value, ...(message === undefined ? {} : { message }), ...(checked === undefined && draft.rejected ? { rejected: true } : {}) }));
		}
	}

	// #region Presentation

	private present(inspector: IDynamicInspector, context: IDynamicResolveContext): IInspectorViewContent {
		const isBinding = inspector.kind === 'function_binding' || inspector.kind === 'renderer_binding';
		const known = new Set(inspector.properties?.components.map(control => control.columnUuid) ?? []);
		for (const columnUuid of [...this.drafts.keys()]) {
			if (!known.has(columnUuid)) {
				this.drafts.delete(columnUuid);
			}
		}
		const components = inspector.properties ? inspector.properties.components.map((control): IInspectorPropertyComponent => {
			const state = createInspectorPropertyState(control, this.drafts.get(control.columnUuid));
			return Object.freeze({
				control,
				state,
				save: action(InspectorCommand.Save, `Save ${control.label}`, state.invalid),
			});
		}) : [];
		const functionBinding = inspector.properties && inspector.kind === 'function_binding' ? this.functionBindingComponent(inspector, context) : undefined;
		const properties = inspector.properties && Object.freeze({
			surface: inspector.properties.surface,
			components: Object.freeze(components),
			definition: inspector.properties.definition,
			save: inspector.draft ? rowDraftSaveState(components) : createInspectorPropertiesSaveState(components.map(component => component.state)),
			...(functionBinding ? { functionBinding } : {}),
		});
		const binding = inspector.binding && Object.freeze({
			surface: inspector.binding.surface,
			entries: Object.freeze(inspector.binding.entries.map((entry): IInspectorBindingEntry => Object.freeze({
				binding: entry,
				remove: action(InspectorCommand.Delete, entry.remove.label),
			}))),
			candidates: this.candidates(inspector, context),
			add: action(InspectorCommand.Add, 'Add Binding'),
		});
		const navigation = inspector.navigation && Object.freeze({
			surface: inspector.navigation.surface,
			open: Object.freeze(inspector.navigation.actions.flatMap(candidate => {
				const target = openTarget(inspector);
				return target ? [Object.freeze({ action: action(InspectorCommand.Open, candidate.label), target: target.target, uuid: target.uuid })] : [];
			})),
		});
		if (inspector.draft) {
			// Row Draft: Save (INSERT) is the only Context Action; it has no Row to delete, bind or open yet.
			const save = properties!.save;
			return Object.freeze({
				inspector,
				draft: true,
				header: Object.freeze({
					label: inspector.label,
					actions: Object.freeze([action(InspectorCommand.Save, save.invalid ? 'Save Row (correct the invalid value first)' : 'Save Row', !save.enabled)]),
				}),
				properties: properties!,
			});
		}
		return Object.freeze({
			inspector,
			header: Object.freeze({
				label: inspector.label,
				actions: Object.freeze([
					...(components.length > 0 || functionBinding ? [this.saveAction(properties?.save, functionBinding)] : []),
					...(isBinding ? [action(InspectorCommand.Delete, `Delete ${inspector.label}`)] : []),
				]),
			}),
			...(properties ? { properties } : {}),
			...(binding ? { binding } : {}),
			...(navigation ? { navigation } : {}),
		});
	}

	/**
	 * Header Context Action Save: saves the Edit Values of the Selection (properties and the Function Binding
	 * component). Disabled while an Edit Value is invalid, and while nothing is edited.
	 */
	private saveAction(properties: IInspectorPropertiesSaveState | undefined, functionBinding: IInspectorFunctionBindingComponent | undefined): IInspectorAction {
		const invalid = (properties?.invalid ?? false) || (functionBinding?.dirty === true && functionBinding.invalid);
		const dirty = (properties?.dirty ?? false) || (functionBinding?.dirty ?? false);
		return action(InspectorCommand.Save, invalid ? 'Save (correct the invalid value first)' : 'Save', invalid || !dirty);
	}

	private candidates(inspector: IDynamicInspector, context: IDynamicResolveContext): IInspectorBindingCandidates {
		const named = (entries: readonly { readonly uuid: string; readonly name: string; readonly label?: string }[]) => Object.freeze(entries.map((entry): IInspectorCandidate => Object.freeze({ uuid: entry.uuid, label: getRegistryDisplayText(entry) })));
		const table = inspector.address && context.tables.find(candidate => candidate.uuid === inspector.address!.tableUuid);
		const schema = (entries: readonly { readonly name: string; readonly kind: string; readonly default?: unknown }[]) => Object.freeze(entries.map(entry => Object.freeze({ name: entry.name, kind: entry.kind, ...(entry.default === undefined ? {} : { default: entry.default }) })));
		return Object.freeze({
			functions: Object.freeze(context.functions.map((entry): IInspectorFunctionCandidate => Object.freeze({ uuid: entry.uuid, label: getRegistryDisplayText(entry), inputs: schema(entry.input), parameters: schema(entry.parameters) }))),
			renderers: Object.freeze(context.renderers.map((entry): IInspectorRendererCandidate => Object.freeze({ uuid: entry.uuid, label: getRegistryDisplayText(entry), inputs: schema(entry.inputs) }))),
			assets: named(context.assets),
			producers: Object.freeze(context.functionBindings.map(entry => Object.freeze({ uuid: entry.uuid, label: functionBindingCandidateLabel(entry, context) }))),
			columns: Object.freeze(table ? [...table.columns].sort(compareTableRegistryOrder).map(column => Object.freeze({ uuid: column.uuid, label: getRegistryDisplayText(column), writable: column.writable })) : []),
			executionKinds: functionBindingExecutionKinds,
			executionContexts: functionBindingExecutionContexts,
			sources: functionBindingSources,
			merges: compositions,
		});
	}

	private functionBindingComponent(inspector: IDynamicInspector, context: IDynamicResolveContext): IInspectorFunctionBindingComponent | undefined {
		const stored = context.functionBindings.find(candidate => candidate.uuid === inspector.uuid);
		if (!stored) {
			return undefined;
		}
		let entry = stored;
		let dirty = false;
		let message: string | undefined;
		const definition = context.functions.find(candidate => candidate.uuid === stored.function.uuid);
		const constructorErrors = constructorEditErrors(definition, this.functionBindingDraft?.constructor_);
		if (this.functionBindingDraft) {
			try {
				const applied = applyFunctionBindingPatch(stored, this.functionBindingDraft);
				dirty = Object.keys(applied.payload).length > 0;
				const [constructorError] = constructorErrors.values();
				if (constructorError !== undefined) {
					throw new InspectorError(constructorError);
				}
				validateFunctionBindingAgainstRegistry(applied.next, context.functions, context.tables, context.functionBindings);
				entry = applied.next;
			} catch (error) {
				dirty = true;
				message = inlineMessage(error);
			}
		}
		const producers = Object.freeze(context.functionBindings.filter(candidate => candidate.uuid !== stored.uuid).map(candidate => Object.freeze({ uuid: candidate.uuid, label: functionBindingCandidateLabel(candidate, context) })));
		const argument = (group: 'inputs' | 'parameters') => ([name, value]: [string, IFunctionBindingArgument]): IInspectorArgument => {
			// An invalid draft is presented over the stored element so the edited source / value stays visible.
			const edit = message !== undefined ? this.functionBindingDraft?.[group]?.[name] : undefined;
			const edited: { readonly source: string; readonly value?: unknown; readonly function_binding_uuid?: string; readonly key?: string } = edit === undefined ? value : typeof edit === 'string' ? { source: edit } : edit;
			const source = String(edited.source);
			const constant = source !== FunctionBindingSource.Constant ? undefined : Object.prototype.hasOwnProperty.call(edited, 'value') ? edited.value : value.source === FunctionBindingSource.Constant ? value.value : undefined;
			const producer = source === FunctionBindingSource.FunctionOutput ? (edited.function_binding_uuid ?? (value.source === FunctionBindingSource.FunctionOutput ? value.function_binding_uuid : undefined)) : undefined;
			const key = isFunctionBindingKeySource(source) ? (Object.prototype.hasOwnProperty.call(edited, 'key') ? edited.key : value.source === source ? value.key : undefined) : undefined;
			const address = source === FunctionBindingSource.State ? (value.source === FunctionBindingSource.State ? value.address : undefined) : undefined;
			const display = address && resolveFunctionBindingAddressDisplay(address, context.tables);
			const detail = display ? `${display.table} > ${display.column}` : producer !== undefined ? producers.find(candidate => candidate.uuid === producer)?.label : undefined;
			return Object.freeze({
				name, source, options: functionBindingSources,
				...(constant === undefined ? {} : { value: constant }),
				...(detail === undefined ? {} : { detail }),
				...(producer === undefined ? {} : { producer }),
				...(key === undefined ? {} : { key }),
			});
		};
		const target = resolveFunctionBindingAddressDisplay(entry.target.address, context.tables);
		const draft = message !== undefined ? this.functionBindingDraft : undefined;
		// The edited constructor (also an invalid draft, so the edited value stays presented): a key present is explicit,
		// an absent key presents the effective default only.
		const constructorValues = applyConstructorEdits(stored.constructor, this.functionBindingDraft?.constructor_);
		const constructorElements = Object.freeze((definition?.constructor ?? []).map((item): IInspectorConstructorElement => {
			const explicit = Object.prototype.hasOwnProperty.call(constructorValues, item.name);
			const fallback = constructorDefaultOf(definition!, item);
			const hasDefault = fallback !== undefined;
			const value = explicit ? constructorValues[item.name] : fallback;
			const elementMessage = constructorErrors.get(item.name);
			return Object.freeze({
				name: item.name,
				kind: item.kind,
				...constructorControlOf(definition!, item),
				state: explicit ? InspectorConstructorState.Explicit : InspectorConstructorState.Default,
				...(value === undefined ? {} : { value }),
				hasDefault,
				reset: action(InspectorCommand.Reset, hasDefault ? `Reset ${item.name} to Default` : `${item.name} has no default`, !explicit || !hasDefault),
				...(elementMessage === undefined ? {} : { message: elementMessage }),
			});
		}));
		// execution.contexts: the edited set (also an invalid one, so it stays presented) over the stored set.
		const editedContexts = this.functionBindingDraft?.contexts;
		const contextsMessage = contextsEditError(editedContexts);
		const presentedContexts = editedContexts ?? stored.execution.contexts;
		const contexts: IInspectorExecutionContexts = Object.freeze({
			values: Object.freeze([...(presentedContexts ?? [])]),
			options: functionBindingExecutionContexts,
			state: presentedContexts === undefined ? InspectorExecutionContextsState.Unspecified : InspectorExecutionContextsState.Specified,
			...(contextsMessage === undefined ? {} : { message: contextsMessage }),
			...(presentedContexts === undefined ? { notice: executionContextsUnspecifiedNotice } : {}),
		});
		return Object.freeze({
				execution: Object.freeze({ kind: draft?.execution ?? entry.execution.kind, options: functionBindingExecutionKinds, contexts }),
				constructorElements,
				inputs: Object.freeze(Object.entries(entry.inputs).map(argument('inputs'))),
				parameters: Object.freeze(Object.entries(entry.parameters).map(argument('parameters'))),
				target: target ? `${target.table} > ${target.column}` : undefined,
				merge: Object.freeze({ kind: draft?.merge ?? entry.target.merge.kind, options: compositions }),
				producers,
				dirty,
				invalid: message !== undefined,
				...(message === undefined ? {} : { message }),
				save: action(InspectorCommand.Save, 'Save Function Binding', message !== undefined || !dirty),
		});
	}

	// #endregion

	// #region Mutation (always against the Selection resolved now)

	/** Re-resolve and return the content the Mutation targets. No Selection: no Mutation Target. */
	private async target(): Promise<{ readonly content: IInspectorViewContent; readonly context: IDynamicResolveContext }> {
		const view = await this.refresh();
		if (isInspectorEmpty(view) || !this.context) {
			throw new InspectorError('there is no Selection: no Mutation Target');
		}
		return { content: view, context: this.context };
	}

	/**
	 * Edit Value of one property Component of the current view (no Mutation): the presentation input is
	 * read by the Component type Kind Dispatch chose and validated against the Registry column. An invalid
	 * value becomes the Inline Message and disables Save; Raw Data is unchanged until Save.
	 */
	editProperty(columnUuid: string, input: InspectorPropertyInput): IInspectorView {
		const view = this.current;
		if (isInspectorEmpty(view) || !this.context) {
			throw new InspectorError('there is no Selection: no Mutation Target');
		}
		const inspector = view.inspector;
		const component = view.properties?.components.find(candidate => candidate.control.columnUuid === columnUuid.toLowerCase());
		if ((!inspector.address && !inspector.definition) || !component) {
			throw new InspectorError(`'${inspector.label}' has no property component '${columnUuid}'`);
		}
		const control = component.control;
		const parsed = parseInspectorPropertyInput(control, input, this.timeZone);
		let draft: IInspectorPropertyDraft;
		if (hasKey(parsed, { message: true })) {
			draft = Object.freeze({ value: input, message: parsed.message, unparsed: true });
		} else if (inspector.definition) {
			// A Registry definition property: the Edit Value is checked inline; the Registry Service validates the definition on Save.
			const message = validateRegistryDefinitionProperty(control, parsed.value);
			draft = Object.freeze({ value: parsed.value, ...(message === undefined ? {} : { message }) });
		} else {
			const column = this.context.tables.find(candidate => candidate.uuid === inspector.address!.tableUuid)?.columns.find(candidate => candidate.uuid === control.columnUuid);
			const message = column ? this.validateRowValue(column, parsed.value, this.context) : `column '${control.label}' is not in the Registry`;
			draft = Object.freeze({ value: parsed.value, ...(message === undefined ? {} : { message }) });
		}
		this.drafts.set(control.columnUuid, draft);
		if (inspector.definition) {
			this.revalidateDefinitionDrafts(inspector, this.context);
		}
		this.current = this.present(inspector, this.context);
		return this.current;
	}

	/** Discard the unsaved Edit Values; the view presents the stored Raw Data / binding again. */
	discardPropertyEdits(): IInspectorView {
		this.drafts.clear();
		this.functionBindingDraft = undefined;
		if (!isInspectorEmpty(this.current) && this.context) {
			this.current = this.present(this.current.inspector, this.context);
		}
		return this.current;
	}

	/**
	 * Properties Section Save of every edited property (the Save action consumes the exposed save state):
	 * rejected while a property is invalid or nothing is edited, else one generic `update` per column.
	 */
	async saveProperties(): Promise<void> {
		if (isInspectorEmpty(this.current)) {
			throw new InspectorError('there is no Selection: no Mutation Target');
		}
		const save = this.current.properties?.save;
		if (save?.invalid) {
			throw new InspectorError('a property is invalid: correct it before Save');
		}
		const edited = (this.current.properties?.components ?? []).filter(component => component.state.dirty);
		if (!save?.enabled || edited.length === 0) {
			throw new InspectorError('nothing to save');
		}
		if (this.current.inspector.definition) {
			// One Registry Mutation of the definition for every edited property.
			await this.saveDefinitionProperties(new Map(edited.map(component => [component.control.columnUuid, component.state.value])));
			return;
		}
		for (const component of edited) {
			await this.saveProperty(component.control.columnUuid, component.state.value);
		}
	}

	/**
	 * Save of the Selected Row Draft (Editor UI 6): every column is validated with the Registry (Kind Validate,
	 * `not_null`; no default is filled in), then one generic `insert` of the Row with the Draft's Row identity.
	 * The Selection then becomes the INSERTed Row. Rejected while a value is invalid; nothing is written then.
	 */
	async insertRowDraft(): Promise<string> {
		const { content, context } = await this.target();
		const inspector = content.inspector;
		if (!content.draft || !inspector.address) {
			throw new InspectorError(`'${inspector.label}' is not a Row Draft`);
		}
		const { tableUuid, rowUuid } = inspector.address;
		const table = context.tables.find(candidate => candidate.uuid === tableUuid);
		if (!table) {
			throw new InspectorError(`table of '${inspector.label}' is not in the Registry`);
		}
		const values: Record<string, unknown> = {};
		for (const component of content.properties?.components ?? []) {
			const control = component.control;
			const column = table.columns.find(candidate => candidate.uuid === control.columnUuid);
			const value = component.state.value ?? null;
			const message = component.state.message ?? (column ? this.validateRowValue(column, value, context) : `column '${control.label}' is not in the Registry`);
			if (message !== undefined) {
				throw new InspectorError(`property '${control.label}': ${message}`);
			}
			if (value !== null) {
				values[control.columnUuid] = value;
			}
		}
		const inserted = await this.api.insert({ target: { kind: 'raw', uuid: tableUuid }, address: { row_uuid: rowUuid }, payload: values });
		const uuid = normalizeRegistryUuid((inserted.result as { readonly uuid: string }).uuid);
		this.drafts.clear();
		this.selection.select(Object.freeze({ uuid, table_uuid: tableUuid }));
		await this.refresh();
		return uuid;
	}

	/**
	 * Properties Section Save of a Selected Registry definition: one generic `alter` of the definition with the
	 * edited individual properties (name / label, column kind / not_null / ..., enum value texts). The structure
	 * is not changed here (Registry Editor Tab); the Registry Service validates and executes the Mutation.
	 */
	private async saveDefinitionProperties(edits: ReadonlyMap<string, unknown>): Promise<void> {
		const { content, context } = await this.target();
		const inspector = content.inspector;
		const target = inspector.definition;
		if (!target) {
			throw new InspectorError(`'${inspector.label}' is not a Registry definition`);
		}
		for (const [key, value] of edits) {
			const control = inspector.properties?.components.find(candidate => candidate.columnUuid === key);
			if (!control) {
				throw new InspectorError(`'${inspector.label}' has no property component '${key}'`);
			}
			const message = validateRegistryDefinitionProperty(control, value);
			if (message !== undefined) {
				throw new InspectorError(`property '${control.label}': ${message}`);
			}
		}
		const column = target.kind === RegistryDefinitionTargetKind.Column ? findRegistryColumn(context.tables, target.uuid) : undefined;
		const joint = column ? validateRegistryColumnEdits(column.column, edits) : new Map<string, string>();
		const [violation] = joint.size > 0 ? joint : validateRegistryDefinitionEdits(target, context, edits);
		if (violation) {
			const control = inspector.properties?.components.find(candidate => candidate.columnUuid === violation[0]);
			throw new InspectorError(`property '${control?.label ?? violation[0]}': ${violation[1]}`);
		}
		if (!this.api.alter) {
			throw new InspectorError('the Inspector has no Registry Definition operation (alter)');
		}
		let request;
		try {
			request = createRegistryDefinitionAlterRequest(target, context, edits);
		} catch (error) {
			throw new InspectorError(inlineMessage(error));
		}
		try {
			await this.api.alter(request);
		} catch (error) {
			// A rule not checkable before Save (e.g. a physical table outside the Registry, Raw Data a migration
			// cannot convert): the reason is the Inline Message of every edited property, whose Edit Value stays an
			// unsaved draft (dirty, never presented as stored) until it is edited again or discarded.
			const rejection = registrySaveRejectionOf(error);
			const message = formatRegistryDefinitionSaveRejection(error, rejection && unnamedRegistrySaveRejection(rejection));
			if (this.context && !isInspectorEmpty(this.current)) {
				for (const [key, value] of edits) {
					this.drafts.set(key, Object.freeze({ value, message, rejected: true }));
				}
				this.current = this.present(this.current.inspector, this.context);
			}
			if (!rejection) {
				throw new InspectorError(message);
			}
			// Existing Raw Data caused it: the draft is already kept, then its message names the Table / Row / Column.
			const named = formatRegistryDefinitionSaveRejection(error, await describeRegistrySaveRejection(rejection, this.api, this.loadContext));
			this.replaceRejectionMessage(edits.keys(), message, named);
			throw new InspectorError(named);
		}
		for (const key of edits.keys()) {
			this.drafts.delete(key);
		}
		await this.refresh();
	}

	/** Replaces the message of the drafts that still carry this rejection: one edited, discarded or left meanwhile is not touched. */
	private replaceRejectionMessage(keys: Iterable<string>, message: string, next: string): void {
		for (const key of keys) {
			const draft = this.drafts.get(key);
			if (draft?.rejected && draft.message === message) {
				this.drafts.set(key, Object.freeze({ ...draft, message: next }));
			}
		}
		if (this.context && !isInspectorEmpty(this.current)) {
			this.current = this.present(this.current.inspector, this.context);
		}
	}

	/** Properties Section Save: the generic `update` of one column of the Selected Row (`alter` of a Selected Registry definition). */
	async saveProperty(columnUuid: string, value: unknown): Promise<void> {
		const { content, context } = await this.target();
		const inspector = content.inspector;
		if (inspector.definition) {
			await this.saveDefinitionProperties(new Map([[columnUuid.toLowerCase(), value]]));
			return;
		}
		if (!inspector.address) {
			throw new InspectorError(`'${inspector.label}' is not a Raw Data Row: its properties have no Mutation Target`);
		}
		if (content.draft) {
			throw new InspectorError(`'${inspector.label}' is not in Raw Data yet: Save the Row Draft (INSERT) instead`);
		}
		const control = inspector.properties?.components.find(candidate => candidate.columnUuid === columnUuid.toLowerCase());
		if (!control) {
			throw new InspectorError(`'${inspector.label}' has no property component '${columnUuid}'`);
		}
		const column = context.tables.find(candidate => candidate.uuid === inspector.address!.tableUuid)?.columns.find(candidate => candidate.uuid === control.columnUuid);
		const message = column ? this.validateRowValue(column, value, context) : `column '${control.label}' is not in the Registry`;
		if (message !== undefined) {
			throw new InspectorError(`property '${control.label}': ${message}`);
		}
		await dispatchDynamicAction(this.api as IAppEditorApi, createDynamicUpdateAction(inspector, control.columnUuid, value));
		this.drafts.delete(control.columnUuid);
		await this.refresh();
	}

	/** Binding Section Save: INSERT `function_binding` from the Initial Binding Definition. Only Function Binding model fields are written. */
	async insertFunctionBinding(initial: IFunctionBindingInitial): Promise<string> {
		const { content, context } = await this.target();
		const inspector = content.inspector;
		if (!content.binding) {
			throw new InspectorError(`'${inspector.label}' has no Binding Section`);
		}
		const functionUuid = initial.functionUuid ?? (inspector.kind === 'function' ? inspector.uuid : undefined);
		if (functionUuid === undefined) {
			throw new InspectorError('select the Function of the Binding (the Selection does not imply one)');
		}
		const definition = context.functions.find(candidate => candidate.uuid === normalizeRegistryUuid(functionUuid));
		if (!definition) {
			throw new InspectorError(`Function '${functionUuid}' is not in the Registry`);
		}
		let address = initial.target;
		if (address === undefined && initial.columnUuid !== undefined && inspector.address) {
			const table = context.tables.find(candidate => candidate.uuid === inspector.address!.tableUuid);
			if (!table?.columns.some(column => column.uuid === initial.columnUuid!.toLowerCase())) {
				throw new InspectorError(`column '${initial.columnUuid}' is not a column of the Selected Row's table`);
			}
			address = { table_uuid: inspector.address.tableUuid, row_uuid: inspector.address.rowUuid, column_uuid: initial.columnUuid.toLowerCase() };
		}
		if (address === undefined) {
			throw new InspectorError('the write target is not defined: select a Row column or give a Persistent Address (a Selection is not an owner)');
		}
		const execution = initial.execution ?? 'tick';
		if (!isFunctionBindingExecutionKind(execution)) {
			throw new InspectorError(`execution.kind must be one of ${functionBindingExecutionKinds.join(' | ')}`);
		}
		const parameters = initial.parameters ?? Object.fromEntries(definition.parameters.filter(parameter => parameter.default !== undefined).map(parameter => [parameter.name, { source: 'constant', value: parameter.default }]));
		const nextIndex = context.functionBindings.reduce((max, binding) => Math.max(max, binding.index), -1) + 1;
		const payload = {
			index: nextIndex,
			function: { uuid: definition.uuid },
			constructor: initial.constructor_ ?? {},
			execution: initial.contexts?.length ? { kind: execution, contexts: initial.contexts } : { kind: execution },
			inputs: initial.inputs ?? {},
			parameters,
			target: { address, merge: { kind: initial.merge ?? 'overwrite' } },
		};
		try {
			// The same model / Registry validation as the INSERT (e.g. an empty Save / Load key), before any request.
			validateFunctionBindingAgainstRegistry(createFunctionBindingEntry(payload), context.functions, context.tables, context.functionBindings);
		} catch (error) {
			throw new InspectorError(inlineMessage(error));
		}
		const inserted = await this.api.insert({ target: { kind: 'function_binding' }, payload });
		await this.refresh();
		return (inserted.result as { readonly uuid: string }).uuid;
	}

	/** Binding Section Save: INSERT `renderer_binding` (Renderer / Asset Binding uses the same Interaction Model). */
	async insertRendererBinding(initial: IRendererBindingInitial): Promise<string> {
		const { content, context } = await this.target();
		const inspector = content.inspector;
		if (!content.binding) {
			throw new InspectorError(`'${inspector.label}' has no Binding Section`);
		}
		const rendererUuid = initial.rendererUuid ?? (inspector.kind === 'renderer' ? inspector.uuid : undefined);
		if (rendererUuid === undefined) {
			throw new InspectorError('select the Renderer of the Binding (the Selection does not imply one)');
		}
		const bindings: Record<string, unknown> = {};
		for (const [name, value] of Object.entries(initial.bindings ?? {})) {
			if (hasKey(value, { column_uuid: true })) {
				if (!inspector.address) {
					throw new InspectorError(`binding '${name}': a column can only be chosen on a Row Selection`);
				}
				const table = context.tables.find(candidate => candidate.uuid === inspector.address!.tableUuid);
				if (!table?.columns.some(column => column.uuid === value.column_uuid.toLowerCase())) {
					throw new InspectorError(`binding '${name}': column '${value.column_uuid}' is not a column of the Selected Row's table`);
				}
				bindings[name] = { address: { table_uuid: inspector.address.tableUuid, row_uuid: inspector.address.rowUuid, column_uuid: value.column_uuid.toLowerCase() } };
			} else {
				bindings[name] = value;
			}
		}
		const inserted = await this.api.insert({ target: { kind: 'renderer_binding' }, payload: { renderer: { uuid: rendererUuid }, bindings } });
		await this.refresh();
		return (inserted.result as { readonly uuid: string }).uuid;
	}

	/** Binding Section Delete: DELETE of one Binding that composes the Selection (a Binding the Selection does not show is not deleted). */
	async deleteBinding(bindingUuid: string): Promise<void> {
		const { content } = await this.target();
		const entry = content.binding?.entries.find(candidate => candidate.binding.uuid === bindingUuid.toLowerCase());
		if (!entry) {
			throw new InspectorError(`Binding '${bindingUuid}' is not in the Binding Section of the Selection`);
		}
		await dispatchDynamicAction(this.api as IAppEditorApi, entry.binding.remove);
		await this.refresh();
	}

	/** Context Action Delete of a Selected Binding; the Selection then becomes empty (the deleted UUID is stale). */
	async deleteSelectedBinding(): Promise<void> {
		const { content } = await this.target();
		const inspector = content.inspector;
		if (inspector.kind !== 'function_binding' && inspector.kind !== 'renderer_binding') {
			throw new InspectorError(`'${inspector.label}' is not a Binding`);
		}
		await this.api.delete({ target: { kind: inspector.kind, uuid: inspector.uuid } });
		this.selection.select(undefined);
		await this.refresh();
	}

	/**
	 * Edit Value of the compact component of the Selected Function Binding (no Mutation): the patch is merged
	 * into the draft and validated against the Function Binding model and the Registry. An invalid draft is
	 * the component's Inline Message and disables Save; the stored binding is unchanged until Save.
	 */
	editFunctionBinding(patch: IFunctionBindingComponentPatch): IInspectorView {
		const view = this.current;
		if (isInspectorEmpty(view) || !this.context) {
			throw new InspectorError('there is no Selection: no Mutation Target');
		}
		if (view.inspector.kind !== 'function_binding' || !view.properties?.functionBinding) {
			throw new InspectorError(`'${view.inspector.label}' is not a Function Binding`);
		}
		const entry = this.context.functionBindings.find(candidate => candidate.uuid === view.inspector.uuid);
		for (const group of ['inputs', 'parameters'] as const) {
			for (const name of Object.keys(patch[group] ?? {})) {
				if (!entry || !Object.prototype.hasOwnProperty.call(entry[group], name)) {
					// Not an Edit Value of this binding: the component only presents the binding's own elements.
					throw new InspectorError(`Function Binding has no ${group.slice(0, -1)} '${name}'`);
				}
			}
		}
		this.functionBindingDraft = mergePatch(this.functionBindingDraft, patch);
		this.current = this.present(view.inspector, this.context);
		return this.current;
	}

	/**
	 * Header Context Action Save of the Selection: the edited properties (`update` of the Selected Row) and
	 * the edited Function Binding component (`UPDATE function_binding`). Rejected while an Edit Value is
	 * invalid or when nothing is edited.
	 */
	async save(): Promise<void> {
		const view = this.current;
		if (isInspectorEmpty(view)) {
			throw new InspectorError('there is no Selection: no Mutation Target');
		}
		const save = view.header.actions.find(candidate => candidate.command === InspectorCommand.Save);
		const functionBinding = view.properties?.functionBinding;
		if (view.properties?.save.invalid || (functionBinding?.dirty && functionBinding.invalid)) {
			throw new InspectorError('a value is invalid: correct it before Save');
		}
		if (!save || save.disabled) {
			throw new InspectorError('nothing to save');
		}
		if (view.draft) {
			await this.insertRowDraft();
			return;
		}
		if (functionBinding?.dirty && this.functionBindingDraft) {
			await this.saveFunctionBinding(this.functionBindingDraft);
		}
		if (view.properties?.save.dirty) {
			await this.saveProperties();
		}
	}

	/**
	 * Compact component of the Selected Function Binding: `UPDATE function_binding` of constructor values (explicit keys /
	 * Reset to Default deletes a key), execution.kind,
	 * argument `source` (with the `constant` value / `function_output` producer / `input` | `event` key) and merge. The Persistence
	 * timing / policy is not decided here; a `state` address is kept and edited by the detailed Component.
	 */
	async saveFunctionBinding(patch: IFunctionBindingComponentPatch): Promise<void> {
		const { content, context } = await this.target();
		const inspector = content.inspector;
		const entry: IFunctionBindingEntry | undefined = inspector.kind === 'function_binding' ? context.functionBindings.find(candidate => candidate.uuid === inspector.uuid) : undefined;
		if (!entry) {
			throw new InspectorError(`'${inspector.label}' is not a Function Binding`);
		}
		let applied: ReturnType<typeof applyFunctionBindingPatch>;
		try {
			applied = applyFunctionBindingPatch(entry, patch);
		} catch (error) {
			throw error instanceof InspectorError ? error : new InspectorError(inlineMessage(error));
		}
		const [constructorError] = constructorEditErrors(context.functions.find(candidate => candidate.uuid === entry.function.uuid), patch.constructor_).values();
		if (constructorError !== undefined) {
			throw new InspectorError(constructorError);
		}
		if (Object.keys(applied.payload).length === 0) {
			throw new InspectorError('nothing to save');
		}
		try {
			validateFunctionBindingAgainstRegistry(applied.next, context.functions, context.tables, context.functionBindings);
		} catch (error) {
			throw new InspectorError(inlineMessage(error));
		}
		await this.api.update({ target: { kind: 'function_binding', uuid: entry.uuid }, payload: applied.payload });
		this.functionBindingDraft = undefined;
		await this.refresh();
	}

	// #endregion

	// #region Navigation

	/** Open Action: open (or reuse) the Editor Area tab of the Selection's detailed editor. Does not change the Selection. */
	async open(): Promise<{ readonly tab: IDataEditorTab; readonly reused: boolean }> {
		const { content } = await this.target();
		const open = content.navigation?.open[0];
		if (!open) {
			throw new InspectorError(`'${content.inspector.label}' has no Editor Area target`);
		}
		return this.tabs.open(open.target, open.uuid);
	}

	// #endregion
}

/**
 * Save state of a Row Draft: the whole Row is unsaved, so Save does not wait for an edit; it is enabled only when
 * every column value (edited or empty) validates against the Registry, `not_null` included.
 */
function rowDraftSaveState(components: readonly IInspectorPropertyComponent[]): IInspectorPropertiesSaveState {
	const invalid = components.some(component => component.state.invalid);
	return Object.freeze({ dirty: true, invalid, enabled: !invalid });
}

/** Editor Area target of a resolved Selection, if the detailed editor exists. No target is guessed. */
function openTarget(inspector: IDynamicInspector): { readonly target: DataEditorTarget; readonly uuid: string } | undefined {
	switch (inspector.kind) {
		case 'row': return inspector.address ? { target: DataEditorTarget.DataGrid, uuid: inspector.address.tableUuid } : undefined;
		case 'table': return { target: DataEditorTarget.PhysicalTable, uuid: inspector.uuid };
		case 'relation': return { target: DataEditorTarget.RelationGraph, uuid: inspector.uuid };
		case 'function_binding': return { target: DataEditorTarget.FunctionGraph, uuid: functionGraphTabUuid };
		case 'column': return inspector.definition?.tableUuid ? { target: DataEditorTarget.RegistryEditor, uuid: inspector.definition.tableUuid } : undefined;
		default: return undefined;
	}
}
