/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Editor Area pane (workbench.views)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (10. Editor Area Regulation)
 *--------------------------------------------------------------------------------------------*/

import './media/primitiveAppEditor.css';
import { $, append, clearNode, Dimension } from '../../../../base/browser/dom.js';
import { CancellationToken } from '../../../../base/common/cancellation.js';
import { IStorageService } from '../../../../platform/storage/common/storage.js';
import { ITelemetryService } from '../../../../platform/telemetry/common/telemetry.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { EditorPane } from '../../../browser/parts/editor/editorPane.js';
import { IEditorOpenContext } from '../../../common/editor.js';
import { EditorInput } from '../../../common/editor/editorInput.js';
import { IEditorOptions } from '../../../../platform/editor/common/editor.js';
import { IEditorGroup } from '../../../services/editor/common/editorGroupsService.js';
import { DataEditorTarget } from '../common/dataEditor.js';
import { IPrimitiveAppEditorService } from '../common/primitiveAppEditorService.js';
import { PrimitiveAppEditorInput } from './primitiveAppEditorEditorInput.js';
import { renderEditorSurface } from './primitiveAppEditorSurfaces.js';

/** The one Editor Area pane of every App Editor tab; the tab kind picks the surface. */
export class PrimitiveAppEditorPane extends EditorPane {

	static readonly ID = PrimitiveAppEditorInput.ID;

	private container: HTMLElement | undefined;
	private generation = 0;

	constructor(
		group: IEditorGroup,
		@ITelemetryService telemetryService: ITelemetryService,
		@IThemeService themeService: IThemeService,
		@IStorageService storageService: IStorageService,
		@IPrimitiveAppEditorService private readonly appEditor: IPrimitiveAppEditorService,
	) {
		super(PrimitiveAppEditorPane.ID, group, telemetryService, themeService, storageService);
	}

	protected override createEditor(parent: HTMLElement): void {
		this.container = append(parent, $('.pae-editor'));
		// An Editor Mutation elsewhere (e.g. an Inspector Save / Binding INSERT / Registry edit) changes what the Data Grid /
		// Function Graph / Registry / Renderer definitions show: re-read them. Surfaces holding their own draft (Deploy Template, Debug Viewer) are not re-rendered.
		// The Build / Export Surface displays the Service-held Build Configuration (App Editer 31), so a re-render never resets its selection.
		this._register(this.appEditor.onDidChangeAuthoringData(() => {
			if (this.input instanceof PrimitiveAppEditorInput && (this.input.target === DataEditorTarget.DataGrid || this.input.target === DataEditorTarget.FunctionGraph
				|| this.input.target === DataEditorTarget.RegistryEditor || this.input.target === DataEditorTarget.RendererEditor || this.input.target === DataEditorTarget.PhysicalTable || this.input.target === DataEditorTarget.RelationGraph
				|| this.input.target === DataEditorTarget.BuildExport)) {
				void this.renderInput(this.input, CancellationToken.None, false);
			}
		}));
		// The held Build Configuration changed (user change, Reconcile, external edit of build.configuration.json).
		this._register(this.appEditor.onDidChangeBuildConfiguration(() => {
			if (this.input instanceof PrimitiveAppEditorInput && this.input.target === DataEditorTarget.BuildExport) {
				void this.renderInput(this.input, CancellationToken.None, false);
			}
		}));
		// The display time zone setting changed: the Data Grid presents its `timestamp` cells in the new zone.
		this._register(this.appEditor.onDidChangeTimeZone(() => {
			if (this.input instanceof PrimitiveAppEditorInput && this.input.target === DataEditorTarget.DataGrid) {
				void this.renderInput(this.input, CancellationToken.None, false);
			}
		}));
	}

	override async setInput(input: EditorInput, options: IEditorOptions | undefined, context: IEditorOpenContext, token: CancellationToken): Promise<void> {
		await super.setInput(input, options, context, token);
		if (input instanceof PrimitiveAppEditorInput) {
			await this.renderInput(input, token, true);
		}
	}

	/** Renders the surface of `input`; a re-render keeps the current content until the new one is ready. */
	private async renderInput(input: PrimitiveAppEditorInput, token: CancellationToken, clear: boolean): Promise<void> {
		if (!this.container) {
			return;
		}
		const container = this.container;
		const generation = ++this.generation;
		container.setAttribute('data-pae-marker', `editor.${input.tabKind}`);
		if (clear) {
			clearNode(container);
		}
		const body = $('div');
		try {
			await renderEditorSurface(body, input, this.appEditor);
		} catch (error) {
			append(body, $('.pae-error', undefined, error instanceof Error ? error.message : String(error)));
		}
		if (generation === this.generation && !token.isCancellationRequested && this.input === input) {
			clearNode(container);
			container.appendChild(body);
		}
	}

	override layout(dimension: Dimension): void {
		if (this.container) {
			this.container.style.height = `${dimension.height}px`;
			this.container.style.width = `${dimension.width}px`;
		}
	}
}
