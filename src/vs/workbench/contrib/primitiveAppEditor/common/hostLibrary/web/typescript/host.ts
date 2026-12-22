/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - browser Host Library, TypeScript: Frontend Runtime Host (library.host-browser-typescript)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (4. Host Contract: Frame, Persistence Host, Lifecycle)
 *  Boundary: App Editer.md (22. Runtime Contract, 31. Generated Function Runtime: Frontend Runtime Host, 31. Persistence Host: Frontend Persistence Host)
 *  Imports only this directory and the typescript Runtime Library.
 *--------------------------------------------------------------------------------------------*/

import { IRuntimeFrameInput, IRuntimeFrameResult, IRuntimePersistenceRequest, IRuntimePersistenceResult } from '../../../runtimeLibrary/typescript/frame.js';
import { IRuntimeStateSnapshot, Runtime } from '../../../runtimeLibrary/typescript/runtime.js';
import { detach, isFiniteNumber } from '../../../runtimeLibrary/typescript/support.js';
import { IRuntimePersistenceTransport, performPersistenceBatch } from './persistence.js';

/**
 * ```text
 * Frame Loop (after start, until stop)
 *   one frame per display frame (the injected frame scheduler: requestAnimationFrame in the browser)
 *   time        = seconds since the Runtime start (the injected monotonic clock)
 *   progress    = the value the Application set (initially 0)
 *   input       = snapshot of the Application's input name -> value at frame start (changes during a frame: next frame)
 *   events      = the events emitted since the previous frame, in arrival order; consumed by the frame
 *   persistence = the Persistence Results handed over by the Persistence Host since the previous frame
 *   frame reject -> Runtime State unchanged, the loop stops and the Application is notified
 *                   (the rejected frame's events are not redelivered; its Persistence Results stay pending for the next frame;
 *                    the Application resumes with start)
 * Frontend Persistence Host (a persistence transport is bound: a Save / Load Binding with the frontend Context is in the Build)
 *   after a committed frame -> its Persistence Requests are sent as one batch, in Request Order, after the batches before it
 *                              (one batch in flight; the next is sent after the previous response)
 *   response                -> the Results are passed to the first frame after its arrival (frames before it: no Save / Load
 *                              target change, 22. Persistence Result Reflection)
 *   transport failure / 4xx / 5xx -> every Request of the batch failed + onPersistenceDiagnostic
 *   step(frameInput)        -> waits for the pending batches first, so frame N Requests are reflected by frame N+1
 *                              (a frameInput carrying persistence is refused: the Persistence Host supplies it)
 * Application Contract
 *   start / stop / step(frameInput) / setInput / clearInput / emit / setProgress / state / onFrame / onError /
 *   onPersistenceDiagnostic
 * ```
 *
 * The Host holds no Storage (no browser storage either) and sends no request during a frame: a batch is sent only after the frame
 * committed, and never a second time. The clock, the frame scheduler and the persistence transport are given to it: load.ts passes
 * those of the browser.
 */

/** A monotonic clock in milliseconds (the browser: `performance.now()`). */
export interface IRuntimeClock {
	now(): number;
}

/** A display-frame scheduler (the browser: `requestAnimationFrame` / `cancelAnimationFrame`). */
export interface IRuntimeFrameScheduler {
	request(callback: () => void): unknown;
	cancel(handle: unknown): void;
}

export interface IFrontendRuntimeHostOptions {
	readonly clock: IRuntimeClock;
	readonly scheduler: IRuntimeFrameScheduler;
	/**
	 * The Frontend Persistence Host transport (31. Persistence Host): POST /api/runtime/persistence. Without it the
	 * Host performs no Persistence Request (an Application hands Results over with deliverPersistence or frameInput.persistence).
	 */
	readonly persistence?: IRuntimePersistenceTransport;
	/** Receives a failure of an onFrame / onError / onPersistenceDiagnostic listener; a listener never changes the outcome of a frame. */
	readonly onListenerError?: (error: unknown) => void;
}

/** A batch the Persistence endpoint did not answer with its Results: every Request of it was handed to a frame as failed. */
export interface IRuntimePersistenceDiagnosticEvent {
	readonly requests: readonly IRuntimePersistenceRequest[];
	readonly results: readonly IRuntimePersistenceResult[];
	readonly message: string;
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
	/** Batches waiting to be sent (Request Order across frames) and the batch in flight. */
	private readonly batches: IRuntimePersistenceRequest[][] = [];
	private inFlight: Promise<void> | undefined;
	private readonly frameListeners = new Set<(event: IRuntimeFrameEvent) => void>();
	private readonly errorListeners = new Set<(event: IRuntimeFrameErrorEvent) => void>();
	private readonly persistenceListeners = new Set<(event: IRuntimePersistenceDiagnosticEvent) => void>();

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
	 * Executes one explicit frame with the given Frame Input (tests, deterministic replay). Resolves with the Frame Result, or
	 * rejects with the frame reject (which, like any frame reject, stops the Frame Loop); observers are notified either way.
	 * With a Persistence Host the frame waits for the pending batches and receives their Results (frame N Requests -> frame N+1),
	 * and a frameInput carrying persistence is refused (the Persistence Host supplies it).
	 */
	async step(frameInput: IRuntimeFrameInput): Promise<IRuntimeFrameResult> {
		if (!this.options.persistence) {
			return this.execute(frameInput);
		}
		if (frameInput.persistence !== undefined) {
			throw new Error('Primitive App Editor runtime library: persistence is supplied by the Persistence Host; a frameInput does not carry it');
		}
		// Checked in the same turn as the frame: a step called while another waits also waits for the batch that one sends.
		while (this.inFlight) {
			await this.inFlight;
		}
		const persistence = this.takePersistence();
		return this.execute(persistence ? { ...frameInput, persistence } : frameInput, persistence);
	}

	/** Resolves when no Persistence batch is waiting or in flight (their Results are then pending for the next frame). */
	async settled(): Promise<void> {
		while (this.inFlight) {
			await this.inFlight;
		}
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

	/** Observes every Persistence batch that failed as a whole (transport failure / 4xx / 5xx / invalid response). */
	onPersistenceDiagnostic(listener: (event: IRuntimePersistenceDiagnosticEvent) => void): () => void {
		this.persistenceListeners.add(listener);
		return () => { this.persistenceListeners.delete(listener); };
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
		const persistence = this.takePersistence();
		const frameInput: IRuntimeFrameInput = {
			time: (this.options.clock.now() - this.origin!) / 1000,
			progress: this.progress,
			input: Object.fromEntries([...this.input].map(([key, value]) => [key, detach(value)])),
			events: this.events,
			...(persistence ? { persistence } : {}),
		};
		// The frame consumes the events; a rejected frame does not redeliver them (its Persistence Results stay pending).
		this.events = [];
		try {
			this.execute(frameInput, persistence);
		} catch {
			// Rejected: the loop is stopped and the observers notified; the Application resumes with start.
			return;
		}
		if (this.active && !this.scheduled) {
			this.schedule();
		}
	}

	/** The pending Persistence Results for the next frame (consumed; restored when that frame is rejected). */
	private takePersistence(): IRuntimePersistenceResult[] | undefined {
		if (this.persistence.length === 0) {
			return undefined;
		}
		const persistence = this.persistence;
		this.persistence = [];
		return persistence;
	}

	/** `pending` = the Persistence Results the Host handed to this frame (they stay pending when the frame is rejected). */
	private execute(frameInput: IRuntimeFrameInput, pending?: readonly IRuntimePersistenceResult[]): IRuntimeFrameResult {
		const frame = this.runtime.frames + 1;
		let result: IRuntimeFrameResult;
		try {
			result = this.runtime.step(frameInput);
		} catch (error) {
			if (pending) {
				// A rejected frame consumed no Result: they reach the next frame (22. Persistence Result Reflection).
				this.persistence.unshift(...pending);
			}
			// A frame reject stops the Frame Loop before observers run, so they see a stopped Host.
			this.stop();
			this.notify(this.errorListeners, { frame, input: frameInput, error });
			throw error;
		}
		// The frame committed: its Requests are sent after it, never during a frame.
		if (this.options.persistence && result.persistence.length > 0) {
			this.batches.push(result.persistence.map(request => detach(request)));
			this.sendNext();
		}
		this.notify(this.frameListeners, { frame, input: frameInput, result });
		return result;
	}

	/** Sends the next waiting batch when none is in flight; its Results go to the first frame after the response. */
	private sendNext(): void {
		if (this.inFlight || this.batches.length === 0) {
			return;
		}
		const requests = this.batches.shift()!;
		this.inFlight = performPersistenceBatch(this.options.persistence!, requests).then(outcome => {
			this.deliverPersistence(outcome.results);
			if (outcome.diagnostic !== undefined) {
				this.notify(this.persistenceListeners, { requests, results: outcome.results, message: outcome.diagnostic });
			}
		}).finally(() => {
			this.inFlight = undefined;
			this.sendNext();
		});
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
