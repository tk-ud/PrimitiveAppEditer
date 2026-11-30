/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime / Build Status Bar status (workbench.status-bar-runtime-build)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (3. Status Bar Status)
 *  Boundary: Editor UI.md (15. UI Responsibility Boundary, 19. UI Marker Regulation),
 *  App Editer.md (31. Build Validation, 33. Runtime Authority, 39. Debug Viewer)
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { localize } from '../../../../nls.js';
import { RuntimeLoop } from './runtimeLoop.js';

/** Status Bar entry id of the Runtime status (stable GUI identifier: `div[id="status.primitiveAppEditor.runtime"]`). */
export const RUNTIME_STATUS_ENTRY_ID = 'status.primitiveAppEditor.runtime';

/** Status Bar entry id of the Build status (stable GUI identifier: `div[id="status.primitiveAppEditor.build"]`). */
export const BUILD_STATUS_ENTRY_ID = 'status.primitiveAppEditor.build';

/** Debug Viewer Preview Runtime Loop state as the Status Bar shows it. */
export const enum RuntimeStatus {
	Stopped = 'Stopped',
	Running = 'Running',
	Paused = 'Paused',
}

/** Build Validation / Build / Export Action result as the Status Bar shows it. */
export const enum BuildStatus {
	NotBuilt = 'Not Built',
	Invalid = 'Invalid',
	Exported = 'Exported',
	Failed = 'Failed',
}

interface IAttachedLoop {
	readonly loop: RuntimeLoop;
	stepping: boolean;
	stepped: boolean;
}

/**
 * Projection of the Runtime Loop state of the Debug Viewer Preview. It only observes the Runtime Loop (never
 * steps it, never writes Runtime Memory): the Runtime Loop / Runtime Memory stay the Execution Authority
 * (App Editer.md 33).
 *
 * The projected loop is the latest attached one that is still attached (the Debug Viewer's Runtime Output
 * producer): `Stopped` before its first Preview frame or without a loop, `Running` while a frame executes and
 * `Paused` after a frame committed or was rejected (the loop waits for the next Preview step).
 */
export class RuntimeStatusProjection extends Disposable {

	private readonly attached: { readonly entry: IAttachedLoop; readonly detach: () => void }[] = [];
	private readonly _onDidChange = this._register(new Emitter<RuntimeStatus>());
	readonly onDidChange: Event<RuntimeStatus> = this._onDidChange.event;
	private last: RuntimeStatus = RuntimeStatus.Stopped;

	get status(): RuntimeStatus {
		const current = this.attached.at(-1)?.entry;
		if (!current) {
			return RuntimeStatus.Stopped;
		}
		if (current.stepping) {
			return RuntimeStatus.Running;
		}
		return current.stepped || current.loop.frames > 0 ? RuntimeStatus.Paused : RuntimeStatus.Stopped;
	}

	/** Observes `loop` as the current Preview Runtime Loop; the returned function stops observing it. */
	attach(loop: RuntimeLoop): () => void {
		const entry: IAttachedLoop = { loop, stepping: false, stepped: false };
		const stopWill = loop.onWillStep(() => { entry.stepping = true; this.update(); });
		const stopDid = loop.onDidStep(() => { entry.stepping = false; entry.stepped = true; this.update(); });
		const record = { entry, detach: () => { stopWill(); stopDid(); } };
		this.attached.push(record);
		this.update();
		let detached = false;
		return () => {
			if (detached) {
				return;
			}
			detached = true;
			record.detach();
			const index = this.attached.indexOf(record);
			if (index >= 0) {
				this.attached.splice(index, 1);
			}
			this.update();
		};
	}

	/** Stops observing every loop (Project switch / Close): `Stopped`. */
	reset(): void {
		for (const record of this.attached.splice(0)) {
			record.detach();
		}
		this.update();
	}

	override dispose(): void {
		for (const record of this.attached.splice(0)) {
			record.detach();
		}
		super.dispose();
	}

	private update(): void {
		const status = this.status;
		if (status !== this.last) {
			this.last = status;
			this._onDidChange.fire(status);
		}
	}
}

/**
 * Projection of the Build Validation / Build / Export Action results. The Build Validation and the Build /
 * Export Action stay the Output Authority; this only records the results they reported.
 *
 * `Invalid` while the latest reported Build Validation is invalid; otherwise the latest Build / Export Action
 * result (`Exported` / `Failed`), or `Not Built` when no Action ran for the open Project.
 */
export class BuildStatusProjection extends Disposable {

	private validation: boolean | undefined;
	private action: BuildStatus.Exported | BuildStatus.Failed | undefined;
	private _detail: string | undefined;
	private readonly _onDidChange = this._register(new Emitter<BuildStatus>());
	readonly onDidChange: Event<BuildStatus> = this._onDidChange.event;

	get status(): BuildStatus {
		if (this.validation === false) {
			return BuildStatus.Invalid;
		}
		return this.action ?? BuildStatus.NotBuilt;
	}

	/** Message of the latest Failed Action (shown as the tooltip only). */
	get detail(): string | undefined {
		return this._detail;
	}

	/** Result of a Build Validation (the Build / Export Configuration Surface validated the current selection). */
	reportValidation(valid: boolean): void {
		this.change(() => { this.validation = valid; });
	}

	/** A Build / Export Action finished. */
	reportExported(): void {
		this.change(() => {
			this.action = BuildStatus.Exported;
			this._detail = undefined;
		});
	}

	/** A Build / Export Action did not finish: `error` is why. */
	reportFailed(error: unknown): void {
		this.change(() => {
			this.action = BuildStatus.Failed;
			this._detail = error instanceof Error ? error.message : String(error);
		});
	}

	/** Project switch / Close: no result of the open Project yet. */
	reset(): void {
		this.change(() => {
			this.validation = undefined;
			this.action = undefined;
			this._detail = undefined;
		});
	}

	private change(apply: () => void): void {
		const before = this.status;
		const detail = this._detail;
		apply();
		if (this.status !== before || this._detail !== detail) {
			this._onDidChange.fire(this.status);
		}
	}
}

/** Status Bar entry content. Status only: no command (no Authoring Control). */
export interface IStatusBarStatusEntry {
	readonly name: string;
	readonly text: string;
	readonly ariaLabel: string;
	readonly tooltip: string;
	readonly kind?: 'warning' | 'error';
}

export function toRuntimeStatusEntry(status: RuntimeStatus): IStatusBarStatusEntry {
	const name = localize('primitiveAppEditor.runtimeStatus.name', "Primitive App Editor Runtime");
	switch (status) {
		case RuntimeStatus.Running:
			return { name, text: '$(sync~spin) ' + localize('primitiveAppEditor.runtimeStatus.running', "Runtime: Running"), ariaLabel: localize('primitiveAppEditor.runtimeStatus.running.aria', "Debug Viewer Preview runtime is running"), tooltip: localize('primitiveAppEditor.runtimeStatus.running.tooltip', "The Debug Viewer Preview Runtime Loop is executing a frame.") };
		case RuntimeStatus.Paused:
			return { name, text: '$(debug-pause) ' + localize('primitiveAppEditor.runtimeStatus.paused', "Runtime: Paused"), ariaLabel: localize('primitiveAppEditor.runtimeStatus.paused.aria', "Debug Viewer Preview runtime is paused"), tooltip: localize('primitiveAppEditor.runtimeStatus.paused.tooltip', "The Debug Viewer Preview Runtime Loop stepped and waits for the next Preview step.") };
		default:
			return { name, text: '$(debug-stop) ' + localize('primitiveAppEditor.runtimeStatus.stopped', "Runtime: Stopped"), ariaLabel: localize('primitiveAppEditor.runtimeStatus.stopped.aria', "Debug Viewer Preview runtime is stopped"), tooltip: localize('primitiveAppEditor.runtimeStatus.stopped.tooltip', "No Debug Viewer Preview frame has run.") };
	}
}

export function toBuildStatusEntry(status: BuildStatus, detail?: string): IStatusBarStatusEntry {
	const name = localize('primitiveAppEditor.buildStatus.name', "Primitive App Editor Build");
	switch (status) {
		case BuildStatus.Invalid:
			return { name, text: '$(warning) ' + localize('primitiveAppEditor.buildStatus.invalid', "Build: Invalid"), ariaLabel: localize('primitiveAppEditor.buildStatus.invalid.aria', "Build validation is invalid"), kind: 'warning', tooltip: localize('primitiveAppEditor.buildStatus.invalid.tooltip', "Build Validation reported errors; see the Build / Export Configuration diagnostics.") };
		case BuildStatus.Exported:
			return { name, text: '$(check) ' + localize('primitiveAppEditor.buildStatus.exported', "Build: Exported"), ariaLabel: localize('primitiveAppEditor.buildStatus.exported.aria', "Build was exported"), tooltip: localize('primitiveAppEditor.buildStatus.exported.tooltip', "The last Build / Export finished.") };
		case BuildStatus.Failed:
			return { name, text: '$(error) ' + localize('primitiveAppEditor.buildStatus.failed', "Build: Failed"), ariaLabel: localize('primitiveAppEditor.buildStatus.failed.aria', "Build failed"), kind: 'error', tooltip: detail ?? localize('primitiveAppEditor.buildStatus.failed.tooltip', "The last Build / Export failed; see the Bottom Panel.") };
		default:
			return { name, text: '$(package) ' + localize('primitiveAppEditor.buildStatus.notBuilt', "Build: Not Built"), ariaLabel: localize('primitiveAppEditor.buildStatus.notBuilt.aria', "Build has not run"), tooltip: localize('primitiveAppEditor.buildStatus.notBuilt.tooltip', "No Build / Export has run for this project.") };
	}
}
