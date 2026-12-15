/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime Library, TypeScript: Frontend Runtime Host (runtime.library-typescript)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Generated Function Runtime: Frontend Runtime Host)
 *  Boundary: App Editer.md (22. Runtime Contract, 24. Runtime State)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IRuntimeFrameInput, IRuntimeFrameResult, IRuntimePersistenceResult } from './frame.js';
import { IRuntimeStateSnapshot, Runtime } from './runtime.js';
import { detach, isFiniteNumber } from './support.js';

/**
 * ```text
 * Frame Loop (after start, until stop)
 *   one frame per display frame (the injected frame scheduler: requestAnimationFrame in the generated UI)
 *   time        = seconds since the Runtime start (the injected monotonic clock)
 *   progress    = the value the Application set (initially 0)
 *   input       = snapshot of the Application's input name -> value at frame start (changes during a frame: next frame)
 *   events      = the events emitted since the previous frame, in arrival order; consumed by the frame
 *   persistence = the Persistence Results handed over by the Persistence Host since the previous frame
 *   frame reject -> Runtime State unchanged, the loop stops and the Application is notified
 *                   (the rejected frame's events are not redelivered; the Application resumes with start)
 * Application Contract
 *   start / stop / step(frameInput) / setInput / clearInput / emit / setProgress / state / onFrame / onError
 * ```
 *
 * The Host holds no Storage and sends no request during a frame. The clock and the frame scheduler are injected, so the
 * Library depends on no DOM API: the generated UI passes `performance.now` / `requestAnimationFrame`, tests a fake.
 */

/** A monotonic clock in milliseconds (the generated UI: `performance.now()`). */
export interface IRuntimeClock {
	now(): number;
}

/** A display-frame scheduler (the generated UI: `requestAnimationFrame` / `cancelAnimationFrame`). */
export interface IRuntimeFrameScheduler {
	request(callback: () => void): unknown;
	cancel(handle: unknown): void;
}

export interface IFrontendRuntimeHostOptions {
	readonly clock: IRuntimeClock;
	readonly scheduler: IRuntimeFrameScheduler;
	/** Receives a failure of an onFrame / onError listener; a listener never changes the outcome of a frame. */
	readonly onListenerError?: (error: unknown) => void;
}

/** A committed frame as its observers see it. `frame` numbers the committed frames from 1. */
export interface IRuntimeFrameEvent {
	readonly frame: number;
	readonly input: IRuntimeFrameInput;
	readonly result: IRuntimeFrameResult;
}

/** A rejected frame: the Runtime State is unchanged and, in the Frame Loop, the loop has stopped. */
export interface IRuntimeFrameErrorEvent {
	readonly frame: number;
	readonly input: IRuntimeFrameInput;
	readonly error: unknown;
}

export class FrontendRuntimeHost {

	private origin: number | undefined;
	private handle: unknown;
	private scheduled = false;
	private active = false;
	private progress = 0;
	private readonly input = new Map<string, unknown>();
	private events: unknown[] = [];
	private persistence: IRuntimePersistenceResult[] = [];
	private readonly frameListeners = new Set<(event: IRuntimeFrameEvent) => void>();
	private readonly errorListeners = new Set<(event: IRuntimeFrameErrorEvent) => void>();

	constructor(
		readonly runtime: Runtime,
		private readonly options: IFrontendRuntimeHostOptions,
	) { }

	/** Whether the Frame Loop runs. */
	get running(): boolean {
		return this.active;
	}

	/** Starts the Frame Loop (no-op while running). `time` counts from the first start of this Host (monotonic). */
	start(): void {
		if (this.active) {
			return;
		}
		if (this.origin === undefined) {
			this.origin = this.options.clock.now();
		}
		this.active = true;
		this.schedule();
	}

	/** Stops the Frame Loop. A frame already executed is kept; the pending display frame is cancelled. */
	stop(): void {
		this.active = false;
		if (this.scheduled) {
			this.scheduled = false;
			this.options.scheduler.cancel(this.handle);
		}
	}

	/**
	 * Executes one explicit frame with the given Frame Input (tests, deterministic replay). Returns the Frame Result, or
	 * throws the frame reject (which, like any frame reject, stops the Frame Loop); observers are notified either way.
	 */
	step(frameInput: IRuntimeFrameInput): IRuntimeFrameResult {
		return this.execute(frameInput);
	}

	/** Sets the Application input `key` (read by the next frame's Input Capture). */
	setInput(key: string, value: unknown): void {
		this.input.set(key, detach(value));
	}

	clearInput(key: string): void {
		this.input.delete(key);
	}

	/** Emits an Application event `{ key, payload? }`, delivered to the next frame in arrival order. */
	emit(key: string, payload?: unknown): void {
		this.events.push(payload === undefined ? { key } : { key, payload: detach(payload) });
	}

	setProgress(value: number): void {
		if (!isFiniteNumber(value)) {
			throw new Error('Primitive App Editor runtime library: progress must be a finite number');
		}
		this.progress = value;
	}

	/** Hands Persistence Results over to the next frame (used by the Persistence Host, 31. Persistence Host). */
	deliverPersistence(results: readonly IRuntimePersistenceResult[]): void {
		this.persistence.push(...results.map(result => detach(result)));
	}

	/** The current Runtime State (detached): the Next State Renderers and Application screens consume. */
	get state(): IRuntimeStateSnapshot {
		return this.runtime.state;
	}

	/** Observes every committed frame. Returns the unsubscribe function. */
	onFrame(listener: (event: IRuntimeFrameEvent) => void): () => void {
		this.frameListeners.add(listener);
		return () => { this.frameListeners.delete(listener); };
	}

	/** Observes every rejected frame. Returns the unsubscribe function. */
	onError(listener: (event: IRuntimeFrameErrorEvent) => void): () => void {
		this.errorListeners.add(listener);
		return () => { this.errorListeners.delete(listener); };
	}

	private schedule(): void {
		this.scheduled = true;
		this.handle = this.options.scheduler.request(() => this.tick());
	}

	/** One display frame of the Frame Loop. */
	private tick(): void {
		this.scheduled = false;
		if (!this.active) {
			return;
		}
		const frameInput: IRuntimeFrameInput = {
			time: (this.options.clock.now() - this.origin!) / 1000,
			progress: this.progress,
			input: Object.fromEntries([...this.input].map(([key, value]) => [key, detach(value)])),
			events: this.events,
			...(this.persistence.length > 0 ? { persistence: this.persistence } : {}),
		};
		// The frame consumes the events and Persistence Results; a rejected frame does not redeliver them.
		this.events = [];
		this.persistence = [];
		try {
			this.execute(frameInput);
		} catch {
			// Rejected: the loop is stopped and the observers notified; the Application resumes with start.
			return;
		}
		if (this.active && !this.scheduled) {
			this.schedule();
		}
	}

	private execute(frameInput: IRuntimeFrameInput): IRuntimeFrameResult {
		const frame = this.runtime.frames + 1;
		let result: IRuntimeFrameResult;
		try {
			result = this.runtime.step(frameInput);
		} catch (error) {
			// A frame reject stops the Frame Loop before observers run, so they see a stopped Host.
			this.stop();
			this.notify(this.errorListeners, { frame, input: frameInput, error });
			throw error;
		}
		this.notify(this.frameListeners, { frame, input: frameInput, result });
		return result;
	}

	private notify<T>(listeners: ReadonlySet<(value: T) => void>, value: T): void {
		for (const listener of [...listeners]) {
			try {
				listener(value);
			} catch (error) {
				this.options.onListenerError?.(error);
			}
		}
	}
}
