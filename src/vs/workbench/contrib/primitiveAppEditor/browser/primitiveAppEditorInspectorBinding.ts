/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Inspector shell: Context Actions, Binding Section and Function Binding component (editor.inspector-surface)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (4. Registry Driven Inspector, 5. Binding Section,
 *  7. Inspector Layout, 8. Icon Button Regulation, 11. Binding Section Authoring)
 *  Boundary: Editor UI.md (2, 6, 11, 12, 15, 16, 19), App Editer.md (19, 21, 28, 39), Function Graph.md (6, 7, 10)
 *--------------------------------------------------------------------------------------------*/

import { $, append, clearNode } from '../../../../base/browser/dom.js';
import { localize } from '../../../../nls.js';
import {
	formatFunctionBindingConstantInput, IFunctionBindingArgumentPatch, IFunctionBindingComponentPatch, IFunctionBindingInitial, IInspectorAction, IInspectorArgument,
	IInspectorBindingCandidates, IInspectorConstructorElement, IInspectorExecutionContexts, IInspectorFunctionBindingComponent, InspectorConstructorControl, InspectorConstructorState, InspectorExecutionContextsState, IInspectorFunctionCandidate, IInspectorRendererCandidate,
	IInspectorView, IInspectorViewContent, InspectorCommand, IRendererBindingInitial, IRendererBindingInitialValue, isInspectorEmpty,
	parseFunctionBindingConstantInput,
} from '../common/inspector.js';
import { FunctionBindingSource, IFunctionBindingArgument, isFunctionBindingKeySource } from '../common/functionBinding.js';

/** UI Markers of the Inspector shell (Editor UI 19). Binding / candidate UUIDs are Item Identity only, never displayed. */
export const INSPECTOR_ACTION_SAVE_MARKER = 'inspector.action.save';
export const INSPECTOR_ACTION_DELETE_MARKER = 'inspector.action.delete';
/** Data Grid Row Draft state of the Inspector (an unsaved Row; Editor UI 6). */
export const INSPECTOR_DRAFT_MARKER = 'inspector.draft';
export const INSPECTOR_BINDING_MARKER = 'inspector.binding';
export const INSPECTOR_BINDING_ADD_MARKER = 'inspector.binding.add';
export const INSPECTOR_BINDING_CANDIDATE_MARKER = 'inspector.binding.candidate';
export const INSPECTOR_BINDING_SAVE_MARKER = 'inspector.binding.save';
export const INSPECTOR_BINDING_DELETE_MARKER = 'inspector.binding.delete';
/**
 * `execution.contexts` multi-select of the creation form (Editor UI 11 Execution Context): `data-pae-state` = specified |
 * unspecified on the group, Item = the context value (`frontend` / `backend`, not a UUID) on each option checkbox.
 */
export const INSPECTOR_BINDING_CONTEXTS_MARKER = 'inspector.binding.contexts';
export const INSPECTOR_BINDING_CONTEXT_MARKER = 'inspector.binding.context';
export const INSPECTOR_FUNCTION_BINDING_EXECUTION_MARKER = 'inspector.function-binding.execution';
/**
 * `execution.contexts` multi-select (Editor UI 11 Execution Context): the group carries `data-pae-state` = specified |
 * unspecified; each option checkbox carries Item = the context value (`frontend` / `backend`, not a UUID).
 */
export const INSPECTOR_FUNCTION_BINDING_CONTEXTS_MARKER = 'inspector.function-binding.contexts';
export const INSPECTOR_FUNCTION_BINDING_CONTEXT_MARKER = 'inspector.function-binding.context';
export const INSPECTOR_FUNCTION_BINDING_SOURCE_MARKER = 'inspector.function-binding.source';
export const INSPECTOR_FUNCTION_BINDING_PARAMETER_MARKER = 'inspector.function-binding.parameter';
export const INSPECTOR_FUNCTION_BINDING_MERGE_MARKER = 'inspector.function-binding.merge';
/**
 * `function_binding.constructor` element Control (one per element of the bound `function_registry.constructor`): Item
 * = the constructor name (not a UUID), `data-pae-state` = explicit | default. Reset to Default carries the same Item.
 */
export const INSPECTOR_FUNCTION_BINDING_CONSTRUCTOR_MARKER = 'inspector.function-binding.constructor';
export const INSPECTOR_FUNCTION_BINDING_CONSTRUCTOR_RESET_MARKER = 'inspector.function-binding.constructor.reset';
/** `source: input | event` key Control; the argument is identified by its label text (input / parameter name). */
export const INSPECTOR_FUNCTION_BINDING_KEY_MARKER = 'inspector.function-binding.key';

/** The Inspector operations the shell binds its Controls to (all are {@link RegistryDrivenInspector} requests). */
export interface IInspectorShellModel {
	/** The view the model presents now (after a rejected Save: the drafts carrying the reject reason). */
	readonly view: IInspectorView;
	save(): Promise<void>;
	deleteSelectedBinding(): Promise<void>;
	deleteBinding(bindingUuid: string): Promise<void>;
	insertFunctionBinding(initial: IFunctionBindingInitial): Promise<string>;
	insertRendererBinding(initial: IRendererBindingInitial): Promise<string>;
	editFunctionBinding(patch: IFunctionBindingComponentPatch): IInspectorView;
}

/** Workbench callbacks of the shell. */
export interface IInspectorShellHost {
	/** Render the current Selection again (after a Mutation, or an Edit Value of the component). */
	refresh(): void;
	/** Render a view the model already resolved (an Edit Value; no reload). */
	render(view: IInspectorView): void;
	/** The Selected Binding was deleted: the Shared Selection Context no longer has a target. */
	clearSelection(): void;
}

let controlId = 0;
const nextId = (part: string) => `pae-inspector-${part}-${++controlId}`;

/**
 * Icon Button of an {@link IInspectorAction}: the codicon is presentation only, the Tooltip / Accessible Label
 * give the meaning and the bound Command is the Semantics. A destructive Action is visually distinguished.
 */
export function createInspectorIconButton(action: IInspectorAction, marker: string, item?: string): HTMLButtonElement {
	const button = $(`button.pae-icon-button.codicon.codicon-${action.icon}${action.destructive ? '.pae-destructive' : ''}`, {
		type: 'button', title: action.tooltip, 'aria-label': action.tooltip, 'data-pae-marker': marker,
		...(item === undefined ? {} : { 'data-pae-item': item }),
	}) as HTMLButtonElement;
	button.disabled = action.disabled === true;
	return button;
}

function errorText(error: unknown): string {
	const text = error instanceof Error ? error.message : String(error);
	return text.replace(/^Primitive App Editor [\w ]+: /, '');
}

/** Inline Message next to the Control it explains (Editor UI 16); replaced on every report. */
function createMessageSlot(parent: HTMLElement): (text: string | undefined) => void {
	let message: HTMLElement | undefined;
	return text => {
		message?.remove();
		message = text === undefined ? undefined : append(parent, $('.pae-inline-message.pae-error', { role: 'alert' }, text));
	};
}

/** Runs one Inspector request from a Control; a rejected request is reported as the Inline Message. */
function run(button: HTMLButtonElement, report: (text: string | undefined) => void, request: () => Promise<unknown>, done: () => void, rejected?: () => boolean): void {
	button.addEventListener('click', () => {
		if (button.disabled) {
			return;
		}
		report(undefined);
		button.disabled = true;
		request().then(done, error => {
			button.disabled = false;
			if (!rejected?.()) {
				report(errorText(error));
			}
		});
	});
}

// #region Header (Selection Label + Context Actions)

/**
 * Header: the Selection's name / label (never its UUID) and the Context Actions Save / Delete as Icon Buttons.
 * Returns the updater of the Save state, so an Edit Value can enable / disable Save without a re-render.
 */
export function appendInspectorHeader(container: HTMLElement, view: IInspectorViewContent, model: IInspectorShellModel, host: IInspectorShellHost): (next: IInspectorView) => void {
	const header = append(container, $('.pae-inspector-header'));
	append(header, $('h3', { 'data-pae-marker': 'inspector.header' }, view.header.label));
	if (view.draft) {
		append(header, $('span.pae-inspector-draft', { 'data-pae-marker': INSPECTOR_DRAFT_MARKER, 'data-pae-state': 'unsaved' }, localize('primitiveAppEditor.inspector.draft', "Unsaved: Save adds the row")));
	}
	const actions = append(header, $('.pae-inspector-actions'));
	const report = createMessageSlot(container);
	let saveButton: HTMLButtonElement | undefined;
	for (const action of view.header.actions) {
		if (action.command === InspectorCommand.Save) {
			saveButton = append(actions, createInspectorIconButton(action, INSPECTOR_ACTION_SAVE_MARKER));
			// A Save the Registry Service rejected is presented next to the Controls of the rejected Edit Values
			// (Editor UI 6 Inline Validation): the view is rendered again with those drafts and Save disabled.
			run(saveButton, report, () => model.save(), () => host.refresh(), () => {
				const current = model.view;
				if (isInspectorEmpty(current) || !current.properties?.components.some(component => component.state.rejected)) {
					return false;
				}
				host.render(current);
				return true;
			});
		} else if (action.command === InspectorCommand.Delete) {
			const button = append(actions, createInspectorIconButton(action, INSPECTOR_ACTION_DELETE_MARKER));
			run(button, report, () => model.deleteSelectedBinding(), () => { host.clearSelection(); host.refresh(); });
		}
	}
	return next => {
		const save = isInspectorEmpty(next) ? undefined : next.header.actions.find(action => action.command === InspectorCommand.Save);
		if (saveButton && save) {
			saveButton.disabled = save.disabled === true;
			saveButton.title = save.tooltip;
			saveButton.setAttribute('aria-label', save.tooltip);
		}
	};
}

// #endregion

// #region Binding Section (SELECT candidate -> Initial Binding Definition -> Save = INSERT, Delete = DELETE)

function appendSelect(parent: HTMLElement, label: string, options: readonly { readonly value: string; readonly label: string; readonly item?: string }[], value: string, attributes: Record<string, string> = {}): HTMLSelectElement {
	const id = nextId('select');
	append(parent, $('label', { for: id }, label));
	const select = append(parent, $('select.pae-property-control', { id, ...attributes })) as HTMLSelectElement;
	for (const option of options) {
		append(select, $('option', { value: option.value, ...(option.item === undefined ? {} : { 'data-pae-item': option.item }) }, option.label));
	}
	select.value = value;
	return select;
}

function appendText(parent: HTMLElement, label: string, value: string, attributes: Record<string, string> = {}): HTMLInputElement {
	const id = nextId('text');
	append(parent, $('label', { for: id }, label));
	const input = append(parent, $('input.pae-property-control', { id, type: 'text', ...attributes })) as HTMLInputElement;
	input.value = value;
	return input;
}

/** The `execution.contexts` multi-select shared by the creation form and the Function Binding component. */
interface IExecutionContextControls {
	readonly group: HTMLElement;
	/** The checked options, in option order. */
	read(): readonly string[];
}

/**
 * One checkbox per option (`frontend` / `backend`) in a labelled group; `changed` runs after a selection change. The
 * checkbox and the label of an option are one item, so that a narrow Inspector wraps whole options only.
 */
function appendExecutionContextOptions(parent: HTMLElement, options: readonly string[], values: readonly string[], markers: { readonly group: string; readonly option: string }, attributes: Record<string, string>, changed: () => void): IExecutionContextControls {
	const group = append(parent, $('fieldset.pae-execution-contexts', { 'data-pae-marker': markers.group, ...attributes }));
	append(group, $('legend', undefined, localize('primitiveAppEditor.inspector.functionBinding.contexts', "Execution Context")));
	const boxes = options.map(option => {
		const id = nextId('context');
		const item = append(group, $('.pae-execution-context'));
		const box = append(item, $('input.pae-property-control', { id, type: 'checkbox', value: option, 'data-pae-marker': markers.option, 'data-pae-item': option })) as HTMLInputElement;
		box.checked = values.includes(option);
		append(item, $('label', { for: id }, option));
		box.addEventListener('change', changed);
		return box;
	});
	return { group, read: () => boxes.filter(box => box.checked).map(box => box.value) };
}

/** Inline Message of an unspecified `execution.contexts`: the Build rejects the binding, Preview runs it. */
function appendContextsUnspecifiedNotice(group: HTMLElement): HTMLElement {
	return append(group, $('.pae-inline-message.pae-warning', { role: 'status' }, localize('primitiveAppEditor.inspector.functionBinding.contextsUnspecified', "Unspecified: Build rejects this binding until an Execution Context is selected (Preview still runs it).")));
}

const sourceOptions = (sources: readonly string[]) => sources.map(source => ({ value: source, label: source }));

/** Initial `inputs` / `parameters` element of a new Function Binding, read from its Controls. */
interface IArgumentControls {
	read(): IFunctionBindingArgument | undefined;
}

/**
 * Controls of one argument of the Initial Binding Definition: the `source`, and the member it needs
 * (`constant` value, `state` column of the Selected Row, `function_output` producer, `input` / `event` key).
 * Other sources need none.
 */
function appendInitialArgument(parent: HTMLElement, name: string, initial: { readonly source: string; readonly value?: unknown }, candidates: IInspectorBindingCandidates, address: { readonly tableUuid: string; readonly rowUuid: string } | undefined, target: () => string): IArgumentControls {
	const row = append(parent, $('.pae-binding-argument'));
	const source = appendSelect(row, name, sourceOptions(candidates.sources), initial.source);
	const member = append(row, $('.pae-binding-argument-member'));
	let read: () => IFunctionBindingArgument | undefined = () => ({ source: source.value });
	const update = () => {
		clearNode(member);
		switch (source.value) {
			case FunctionBindingSource.Constant: {
				const value = appendText(member, localize('primitiveAppEditor.inspector.binding.value', "{0} value", name), formatFunctionBindingConstantInput(initial.value));
				read = () => {
					const parsed = parseFunctionBindingConstantInput(value.value);
					return parsed === undefined ? { source: source.value } : { source: source.value, value: parsed };
				};
				break;
			}
			case FunctionBindingSource.State: {
				const columns = candidates.columns.map(column => ({ value: column.uuid, label: column.label, item: column.uuid }));
				const column = appendSelect(member, localize('primitiveAppEditor.inspector.binding.stateColumn', "{0} column", name), columns, target());
				read = () => address && column.value ? { source: source.value, address: { table_uuid: address.tableUuid, row_uuid: address.rowUuid, column_uuid: column.value } } : { source: source.value };
				break;
			}
			case FunctionBindingSource.FunctionOutput: {
				const producers = candidates.producers.map(producer => ({ value: producer.uuid, label: producer.label, item: producer.uuid }));
				const producer = appendSelect(member, localize('primitiveAppEditor.inspector.binding.producer', "{0} producer", name), [{ value: '', label: '' }, ...producers], '');
				read = () => producer.value ? { source: source.value, function_binding_uuid: producer.value } : { source: source.value };
				break;
			}
			case FunctionBindingSource.Input:
			case FunctionBindingSource.Event: {
				// The Application-defined input / event name; a physical key / button assignment is not authored here.
				const key = appendText(member, localize('primitiveAppEditor.inspector.binding.key', "{0} key", name), '');
				read = () => key.value.trim() ? { source: source.value, key: key.value.trim() } : { source: source.value };
				break;
			}
			default:
				read = () => ({ source: source.value });
		}
	};
	source.addEventListener('change', update);
	update();
	return { read: () => read() };
}

/**
 * `execution.contexts` of the Initial Binding Definition: initially unspecified. While nothing is selected (also after
 * clearing every option) the notice is shown; it never affects Save, and no default is selected.
 */
function appendInitialContexts(form: HTMLElement, options: readonly string[]): () => readonly string[] {
	let notice: HTMLElement | undefined;
	const update = () => {
		const specified = controls.read().length > 0;
		controls.group.setAttribute('data-pae-state', specified ? InspectorExecutionContextsState.Specified : InspectorExecutionContextsState.Unspecified);
		if (specified) {
			notice?.remove();
			notice = undefined;
		} else {
			notice ??= appendContextsUnspecifiedNotice(controls.group);
		}
	};
	const controls: IExecutionContextControls = appendExecutionContextOptions(form, options, [], { group: INSPECTOR_BINDING_CONTEXTS_MARKER, option: INSPECTOR_BINDING_CONTEXT_MARKER }, {}, update);
	update();
	return controls.read;
}

/** Initial Binding Definition of a Function candidate: write target column of the Selected Row, execution, execution contexts, merge, inputs, parameters. */
function appendFunctionInitial(form: HTMLElement, candidate: IInspectorFunctionCandidate, view: IInspectorViewContent, candidates: IInspectorBindingCandidates, report: (text: string | undefined) => void): () => IFunctionBindingInitial | undefined {
	const address = view.inspector.address;
	const writable = candidates.columns.filter(column => column.writable);
	if (!address || writable.length === 0) {
		// The write target is a column of a Selected Row; a Selection is never an owner, so no target is guessed.
		report(localize('primitiveAppEditor.inspector.binding.noTarget', "Select a Raw Data Row with a writable column: the write target of a Function Binding is a column of the Selected Row."));
		return () => undefined;
	}
	const target = appendSelect(form, localize('primitiveAppEditor.inspector.binding.target', "Target"), writable.map(column => ({ value: column.uuid, label: column.label, item: column.uuid })), writable[0].uuid);
	const execution = appendSelect(form, localize('primitiveAppEditor.inspector.binding.execution', "Execution"), sourceOptions(candidates.executionKinds), candidates.executionKinds[0]);
	const contexts = appendInitialContexts(form, candidates.executionContexts);
	const merge = appendSelect(form, localize('primitiveAppEditor.inspector.binding.merge', "Merge"), sourceOptions(candidates.merges), candidates.merges[0]);
	const inputs = candidate.inputs.map(input => [input.name, appendInitialArgument(form, input.name, { source: FunctionBindingSource.State }, candidates, address, () => target.value)] as const);
	const parameters = candidate.parameters.map(parameter => [parameter.name, appendInitialArgument(form, parameter.name, { source: FunctionBindingSource.Constant, value: parameter.default }, candidates, address, () => target.value)] as const);
	const read = (entries: readonly (readonly [string, IArgumentControls])[]) => Object.fromEntries(entries.flatMap(([name, controls]) => {
		const value = controls.read();
		return value ? [[name, value]] : [];
	}));
	return () => ({
		functionUuid: candidate.uuid,
		columnUuid: target.value,
		execution: execution.value,
		contexts: contexts(),
		merge: merge.value,
		inputs: read(inputs),
		parameters: read(parameters),
	});
}

/** Initial Binding Definition of a Renderer candidate: each Renderer input is a column of the Selected Row, an Asset, or not bound. */
function appendRendererInitial(form: HTMLElement, candidate: IInspectorRendererCandidate, view: IInspectorViewContent, candidates: IInspectorBindingCandidates): () => IRendererBindingInitial {
	const columns = view.inspector.address ? candidates.columns.map(column => ({ value: `column:${column.uuid}`, label: localize('primitiveAppEditor.inspector.binding.columnOption', "Column: {0}", column.label), item: column.uuid })) : [];
	const assets = candidates.assets.map(asset => ({ value: `asset:${asset.uuid}`, label: localize('primitiveAppEditor.inspector.binding.assetOption', "Asset: {0}", asset.label), item: asset.uuid }));
	const inputs = candidate.inputs.map(input => [input.name, appendSelect(form, input.name, [{ value: '', label: localize('primitiveAppEditor.inspector.binding.unbound', "Not bound") }, ...columns, ...assets], '')] as const);
	return () => ({
		rendererUuid: candidate.uuid,
		bindings: Object.fromEntries(inputs.flatMap(([name, select]): [string, IRendererBindingInitialValue][] => {
			const [kind, uuid] = select.value.split(':');
			return kind === 'column' ? [[name, { column_uuid: uuid }]] : kind === 'asset' ? [[name, { asset_uuid: uuid }]] : [];
		})),
	});
}

/**
 * Binding Section: the Bindings composing the Selection (each with a destructive Delete Icon Button) and the
 * Add Icon Button that opens the candidate select (Function / Renderer, from the Registry) with its Initial
 * Binding Definition and a Save Icon Button (INSERT). Binding authoring has no other Panel / Tab / Inspector.
 */
export function appendInspectorBindingSection(container: HTMLElement, view: IInspectorViewContent, model: IInspectorShellModel, host: IInspectorShellHost): void {
	const binding = view.binding;
	if (!binding) {
		return;
	}
	const section = append(container, $('.pae-binding-section'));
	const heading = append(section, $('.pae-inspector-section-header'));
	append(heading, $('h3', undefined, localize('primitiveAppEditor.inspector.bindings', "Bindings")));
	const add = append(heading, createInspectorIconButton(binding.add, INSPECTOR_BINDING_ADD_MARKER));
	add.setAttribute('aria-expanded', 'false');

	const list = append(section, $('ul', { 'data-pae-marker': 'inspector.bindings' }));
	const listReport = createMessageSlot(section);
	for (const entry of binding.entries) {
		const item = append(list, $('li.pae-binding', { 'data-pae-marker': INSPECTOR_BINDING_MARKER, 'data-pae-item': entry.binding.uuid }));
		append(item, $('span.pae-binding-label', undefined, entry.binding.label));
		const remove = append(item, createInspectorIconButton(entry.remove, INSPECTOR_BINDING_DELETE_MARKER, entry.binding.uuid));
		run(remove, listReport, () => model.deleteBinding(entry.binding.uuid), () => host.refresh());
	}

	const form = append(section, $('.pae-binding-form'));
	form.hidden = true;
	add.addEventListener('click', () => {
		form.hidden = !form.hidden;
		add.setAttribute('aria-expanded', String(!form.hidden));
	});
	const { candidates } = binding;
	const id = nextId('candidate');
	append(form, $('label', { for: id }, localize('primitiveAppEditor.inspector.binding.candidate', "Binding")));
	const select = append(form, $('select.pae-property-control', { id, 'data-pae-marker': INSPECTOR_BINDING_CANDIDATE_MARKER })) as HTMLSelectElement;
	append(select, $('option', { value: '' }, ''));
	for (const [group, kind, entries] of [
		[localize('primitiveAppEditor.inspector.binding.functions', "Function Binding"), 'function', candidates.functions],
		[localize('primitiveAppEditor.inspector.binding.renderers', "Renderer Binding"), 'renderer', candidates.renderers],
	] as const) {
		if (entries.length === 0) {
			continue;
		}
		const optgroup = append(select, $('optgroup', { label: group }));
		for (const entry of entries) {
			append(optgroup, $('option', { value: `${kind}:${entry.uuid}`, 'data-pae-item': entry.uuid }, entry.label));
		}
	}
	const definition = append(form, $('.pae-binding-definition'));
	const actions = append(form, $('.pae-inspector-actions'));
	const save = append(actions, createInspectorIconButton({ command: InspectorCommand.Save, icon: 'save', tooltip: localize('primitiveAppEditor.inspector.binding.save', "Save Binding"), destructive: false, disabled: true }, INSPECTOR_BINDING_SAVE_MARKER));
	const report = createMessageSlot(form);
	let request: (() => Promise<unknown>) | undefined;
	select.addEventListener('change', () => {
		clearNode(definition);
		report(undefined);
		request = undefined;
		const [kind, uuid] = select.value.split(':');
		const fn = kind === 'function' ? candidates.functions.find(candidate => candidate.uuid === uuid) : undefined;
		const renderer = kind === 'renderer' ? candidates.renderers.find(candidate => candidate.uuid === uuid) : undefined;
		if (fn) {
			const read = appendFunctionInitial(definition, fn, view, candidates, report);
			request = async () => {
				const initial = read();
				if (!initial) {
					throw new Error(localize('primitiveAppEditor.inspector.binding.noTargetSave', "The write target is not defined: select a Raw Data Row."));
				}
				return model.insertFunctionBinding(initial);
			};
		} else if (renderer) {
			const read = appendRendererInitial(definition, renderer, view, candidates);
			request = () => model.insertRendererBinding(read());
		}
		save.disabled = request === undefined;
	});
	run(save, report, () => request ? request() : Promise.reject(new Error(localize('primitiveAppEditor.inspector.binding.noCandidate', "Select a Binding candidate."))), () => host.refresh());
}

// #endregion

// #region Function Binding component (Selected Function Binding -> Edit -> Save = UPDATE function_binding)

function appendArgumentRow(parent: HTMLElement, argument: IInspectorArgument, component: IInspectorFunctionBindingComponent, group: 'inputs' | 'parameters', edit: (group: 'inputs' | 'parameters', name: string, patch: IFunctionBindingArgumentPatch) => void): void {
	const row = append(parent, $('.pae-binding-argument'));
	const sourceId = nextId('source');
	// Input names carry no UUID: the label is the Item (identified by its text) and is associated with its Control.
	append(row, $('label', { for: sourceId, ...(group === 'inputs' ? { 'data-pae-marker': INSPECTOR_FUNCTION_BINDING_SOURCE_MARKER } : {}) }, argument.name));
	const source = append(row, $('select.pae-property-control', { id: sourceId, title: localize('primitiveAppEditor.inspector.functionBinding.source', "Source of {0}", argument.name) })) as HTMLSelectElement;
	for (const option of argument.options) {
		append(source, $('option', { value: option }, option));
	}
	source.value = argument.source;
	source.addEventListener('change', () => edit(group, argument.name, { source: source.value }));

	if (argument.source === FunctionBindingSource.Constant) {
		const valueId = nextId('value');
		append(row, $('label', { for: valueId, ...(group === 'parameters' ? { 'data-pae-marker': INSPECTOR_FUNCTION_BINDING_PARAMETER_MARKER } : {}) }, argument.name));
		const value = append(row, $('input.pae-property-control', { id: valueId, type: 'text', title: localize('primitiveAppEditor.inspector.functionBinding.value', "Constant value of {0}", argument.name) })) as HTMLInputElement;
		value.value = formatFunctionBindingConstantInput(argument.value);
		value.addEventListener('change', () => edit(group, argument.name, { source: FunctionBindingSource.Constant, value: parseFunctionBindingConstantInput(value.value) }));
	} else if (argument.source === FunctionBindingSource.FunctionOutput) {
		const producerId = nextId('producer');
		append(row, $('label', { for: producerId }, localize('primitiveAppEditor.inspector.functionBinding.producer', "{0} producer", argument.name)));
		const producer = append(row, $('select.pae-property-control', { id: producerId })) as HTMLSelectElement;
		append(producer, $('option', { value: '' }, ''));
		for (const candidate of component.producers) {
			append(producer, $('option', { value: candidate.uuid, 'data-pae-item': candidate.uuid }, candidate.label));
		}
		producer.value = argument.producer ?? '';
		producer.addEventListener('change', () => edit(group, argument.name, producer.value ? { source: FunctionBindingSource.FunctionOutput, function_binding_uuid: producer.value } : { source: FunctionBindingSource.FunctionOutput }));
	} else if (isFunctionBindingKeySource(argument.source)) {
		// The Application-defined input / event name (`key`): created / changed only here, listed by Input Discovery.
		const keyId = nextId('key');
		append(row, $('label', { for: keyId, 'data-pae-marker': INSPECTOR_FUNCTION_BINDING_KEY_MARKER }, argument.name));
		const key = append(row, $('input.pae-property-control', { id: keyId, type: 'text', title: localize('primitiveAppEditor.inspector.functionBinding.key', "{0} key of {1}", argument.source, argument.name) })) as HTMLInputElement;
		key.value = argument.key ?? '';
		key.addEventListener('change', () => edit(group, argument.name, { source: argument.source, key: key.value.trim() }));
	} else if (argument.detail !== undefined) {
		append(row, $('span.pae-description', undefined, argument.detail));
	}
}

/**
 * Control of one `constructor` element, dispatched by kind: checkbox (bool), number field (double), select of the
 * Code Primitive enumeration (enumerated text), text field (text), JSON text (vector / quaternion / json). A changed
 * value is an explicit Edit Value (stored as a key even when it equals the default); Reset to Default deletes the key.
 * An absent key presents the effective default only (`data-pae-state="default"`).
 */
function appendConstructorRow(parent: HTMLElement, element: IInspectorConstructorElement, edit: (patch: IFunctionBindingComponentPatch) => void): void {
	const row = append(parent, $('.pae-binding-argument.pae-constructor-element'));
	const id = nextId('constructor');
	append(row, $('label', { for: id }, element.name));
	const attributes = {
		id, 'data-pae-marker': INSPECTOR_FUNCTION_BINDING_CONSTRUCTOR_MARKER, 'data-pae-item': element.name, 'data-pae-state': element.state,
		title: element.state === InspectorConstructorState.Default
			? localize('primitiveAppEditor.inspector.functionBinding.constructorDefault', "{0}: default value (not stored)", element.name)
			: localize('primitiveAppEditor.inspector.functionBinding.constructorExplicit', "{0}: stored value", element.name),
		...(element.message === undefined ? {} : { 'aria-invalid': 'true' }),
	};
	const store = (value: unknown) => edit({ constructor_: { [element.name]: { value } } });
	switch (element.control) {
		case InspectorConstructorControl.Checkbox: {
			const input = append(row, $('input.pae-property-control', { ...attributes, type: 'checkbox' })) as HTMLInputElement;
			input.checked = element.value === true;
			input.addEventListener('change', () => store(input.checked));
			break;
		}
		case InspectorConstructorControl.Select: {
			const select = append(row, $('select.pae-property-control', attributes)) as HTMLSelectElement;
			const options = element.options ?? [];
			if (typeof element.value !== 'string' || !options.includes(element.value)) {
				// A stored value outside the enumeration stays visible (and invalid) instead of being replaced silently.
				append(select, $('option', { value: '' }, element.value === undefined ? '' : formatFunctionBindingConstantInput(element.value)));
			}
			for (const option of options) {
				append(select, $('option', { value: option }, option));
			}
			select.value = typeof element.value === 'string' && options.includes(element.value) ? element.value : '';
			select.addEventListener('change', () => store(select.value));
			break;
		}
		case InspectorConstructorControl.Number: {
			const input = append(row, $('input.pae-property-control', { ...attributes, type: 'text', inputmode: 'decimal' })) as HTMLInputElement;
			input.value = element.value === undefined ? '' : formatFunctionBindingConstantInput(element.value);
			// Not a number (or empty) is presented as the entered text: the kind check makes it an Inline Message.
			input.addEventListener('change', () => {
				const parsed = parseFunctionBindingConstantInput(input.value);
				store(typeof parsed === 'number' ? parsed : input.value);
			});
			break;
		}
		case InspectorConstructorControl.Text: {
			const input = append(row, $('input.pae-property-control', { ...attributes, type: 'text' })) as HTMLInputElement;
			input.value = typeof element.value === 'string' ? element.value : element.value === undefined ? '' : formatFunctionBindingConstantInput(element.value);
			input.addEventListener('change', () => store(input.value));
			break;
		}
		default: {
			const input = append(row, $('input.pae-property-control', { ...attributes, type: 'text' })) as HTMLInputElement;
			input.value = formatFunctionBindingConstantInput(element.value);
			input.addEventListener('change', () => store(parseFunctionBindingConstantInput(input.value)));
			break;
		}
	}
	const reset = append(row, createInspectorIconButton(element.reset, INSPECTOR_FUNCTION_BINDING_CONSTRUCTOR_RESET_MARKER, element.name));
	reset.addEventListener('click', () => {
		if (!reset.disabled) {
			edit({ constructor_: { [element.name]: { reset: true } } });
		}
	});
	if (element.message !== undefined) {
		append(row, $('.pae-inline-message.pae-error', { role: 'alert' }, element.message));
	}
}

/**
 * `execution.contexts` multi-select: one checkbox per option (`frontend` / `backend`). A change edits the whole selected
 * set (in option order); clearing every option is an invalid Edit Value (no return to unspecified). An unspecified
 * binding shows no selection and the Build reject notice; nothing is written until Save.
 */
function appendExecutionContexts(parent: HTMLElement, contexts: IInspectorExecutionContexts, edit: (patch: IFunctionBindingComponentPatch) => void): void {
	const controls: IExecutionContextControls = appendExecutionContextOptions(parent, contexts.options, contexts.values, { group: INSPECTOR_FUNCTION_BINDING_CONTEXTS_MARKER, option: INSPECTOR_FUNCTION_BINDING_CONTEXT_MARKER }, {
		'data-pae-state': contexts.state, ...(contexts.message === undefined ? {} : { 'aria-invalid': 'true' }),
	}, () => edit({ contexts: controls.read() }));
	const { group } = controls;
	if (contexts.notice !== undefined) {
		appendContextsUnspecifiedNotice(group);
	}
	if (contexts.message !== undefined) {
		append(group, $('.pae-inline-message.pae-error', { role: 'alert' }, contexts.message));
	}
}

/**
 * Registry-driven Component of the Selected Function Binding: constructor values, execution.kind, execution.contexts, the `source` of each input,
 * parameter values, the `key` of an `input` / `event` source and merge (Edit Values; the Header Save runs the `UPDATE function_binding`). The write
 * target is shown by `Table > Column`. An invalid edit is the Inline Message and disables Save.
 */
export function appendFunctionBindingComponent(container: HTMLElement, component: IInspectorFunctionBindingComponent, model: IInspectorShellModel, host: IInspectorShellHost): void {
	const section = append(container, $('.pae-function-binding', { 'data-pae-state': component.invalid ? 'invalid' : 'valid' }));
	const edit = (patch: IFunctionBindingComponentPatch) => host.render(model.editFunctionBinding(patch));

	if (component.constructorElements.length > 0) {
		append(section, $('h4', undefined, localize('primitiveAppEditor.inspector.functionBinding.constructor', "Constructor")));
		for (const element of component.constructorElements) {
			appendConstructorRow(section, element, edit);
		}
	}

	const execution = appendSelect(section, localize('primitiveAppEditor.inspector.functionBinding.execution', "Execution"), sourceOptions(component.execution.options), component.execution.kind, { 'data-pae-marker': INSPECTOR_FUNCTION_BINDING_EXECUTION_MARKER });
	execution.addEventListener('change', () => edit({ execution: execution.value }));
	appendExecutionContexts(section, component.execution.contexts, edit);

	const argumentEdit = (group: 'inputs' | 'parameters', name: string, patch: IFunctionBindingArgumentPatch) => edit({ [group]: { [name]: patch } });
	if (component.inputs.length > 0) {
		append(section, $('h4', undefined, localize('primitiveAppEditor.inspector.functionBinding.inputs', "Inputs")));
		for (const argument of component.inputs) {
			appendArgumentRow(section, argument, component, 'inputs', argumentEdit);
		}
	}
	if (component.parameters.length > 0) {
		append(section, $('h4', undefined, localize('primitiveAppEditor.inspector.functionBinding.parameters', "Parameters")));
		for (const argument of component.parameters) {
			appendArgumentRow(section, argument, component, 'parameters', argumentEdit);
		}
	}

	if (component.target !== undefined) {
		const target = append(section, $('.pae-binding-argument'));
		append(target, $('span', undefined, localize('primitiveAppEditor.inspector.functionBinding.target', "Target")));
		append(target, $('span.pae-description', undefined, component.target));
	}
	const merge = appendSelect(section, localize('primitiveAppEditor.inspector.functionBinding.merge', "Merge"), sourceOptions(component.merge.options), component.merge.kind, { 'data-pae-marker': INSPECTOR_FUNCTION_BINDING_MERGE_MARKER });
	merge.addEventListener('change', () => edit({ merge: merge.value }));

	if (component.message !== undefined) {
		append(section, $('.pae-inline-message.pae-error', { role: 'alert' }, component.message));
	}
}

// #endregion
