/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Editor timestamp time zone conversion (editor.timestamp-timezone)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (6. Date / Timestamp Input)
 *  Boundary: App Editer.md (8. Date / Timestamp, 25. Kind Dispatch)
 *--------------------------------------------------------------------------------------------*/

/**
 * A `timestamp` is an instant stored as ISO 8601 UTC (`2026-12-01T01:00:00Z`); the Editor UI converts it at input
 * and display time with the display time zone (a Workbench setting, default the OS local time zone):
 *
 * ```text
 * datetime picker input  2026-12-01T10:00 (display zone Asia/Tokyo) -> stored 2026-12-01T01:00:00Z
 * display (Inspector / Data Grid)  2026-12-01T01:00:00Z -> 2026-12-01 10:00:00 (Asia/Tokyo UTC+09:00)
 * date  YYYY-MM-DD: entered / stored / shown as is (never converted, not handled here)
 * ```
 *
 * The Server Side never guesses a zone, so a stored value always carries `Z` and never the zone-less local text.
 */

/** Workbench setting of the display time zone: an IANA time zone name; empty = the OS local time zone. */
export const TIMESTAMP_TIME_ZONE_SETTING = 'primitiveAppEditor.timestamp.timeZone';

/** The OS local time zone (IANA name) of this process. */
export function getLocalTimeZone(): string {
	return new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/** Canonical IANA name of `timeZone`, or `undefined` when it is not a time zone this runtime knows. */
export function normalizeTimeZone(timeZone: string): string | undefined {
	const name = timeZone.trim();
	if (name === '') {
		return undefined;
	}
	try {
		return new Intl.DateTimeFormat('en-US', { timeZone: name }).resolvedOptions().timeZone;
	} catch {
		return undefined;
	}
}

/** The display time zone of a setting value: the named IANA time zone, else (empty / unknown) the OS local time zone. */
export function resolveDisplayTimeZone(setting: unknown): string {
	return (typeof setting === 'string' ? normalizeTimeZone(setting) : undefined) ?? getLocalTimeZone();
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function wallClockFormatter(timeZone: string): Intl.DateTimeFormat {
	let formatter = formatters.get(timeZone);
	if (!formatter) {
		formatter = new Intl.DateTimeFormat('en-US', {
			timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
		});
		formatters.set(timeZone, formatter);
	}
	return formatter;
}

interface IWallClock {
	readonly year: number;
	readonly month: number;
	readonly day: number;
	readonly hour: number;
	readonly minute: number;
	readonly second: number;
}

/** The wall clock of the instant `time` (ms since epoch, whole seconds) in `timeZone`. */
function wallClock(time: number, timeZone: string): IWallClock {
	const parts: Record<string, number> = {};
	for (const part of wallClockFormatter(timeZone).formatToParts(new Date(time))) {
		if (part.type !== 'literal') {
			parts[part.type] = Number(part.value);
		}
	}
	return { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour % 24, minute: parts.minute, second: parts.second };
}

function wallClockTime(clock: IWallClock): number {
	const time = new Date(0);
	time.setUTCFullYear(clock.year, clock.month - 1, clock.day);
	time.setUTCHours(clock.hour, clock.minute, clock.second, 0);
	return time.getTime();
}

/** UTC offset (ms) of `timeZone` at the instant `time`. */
export function getTimeZoneOffset(time: number, timeZone: string): number {
	const whole = Math.floor(time / 1000) * 1000;
	return wallClockTime(wallClock(whole, timeZone)) - whole;
}

function pad(value: number, length = 2): string {
	return String(Math.abs(value)).padStart(length, '0');
}

function formatWallClock(clock: IWallClock, separator: string): string {
	return `${pad(clock.year, 4)}-${pad(clock.month)}-${pad(clock.day)}${separator}${pad(clock.hour)}:${pad(clock.minute)}:${pad(clock.second)}`;
}

/** `+09:00` / `-04:00` / `+00:00` of an offset in ms. */
export function formatTimeZoneOffset(offset: number): string {
	const minutes = Math.round(offset / 60000);
	return `${minutes < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(minutes) / 60))}:${pad(Math.abs(minutes) % 60)}`;
}

/** ISO 8601 UTC text of an instant: `YYYY-MM-DDTHH:mm:ssZ` (with `.sss` only when the instant has milliseconds). */
export function formatUtcTimestamp(time: number): string {
	const iso = new Date(time).toISOString();
	return iso.endsWith('.000Z') ? `${iso.slice(0, -5)}Z` : iso;
}

const LOCAL_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/;
const ZONED_TIMESTAMP = /(?:Z|[+-]\d{2}:?\d{2})$/i;

/**
 * The instant of a local date time entered in `timeZone` (the `datetime-local` text `YYYY-MM-DDTHH:mm[:ss[.sss]]`),
 * as ISO 8601 UTC. A text that already carries a zone (`Z` / `+09:00`) is that instant. A wall clock that occurs
 * twice (DST end) is the earlier instant; one that does not exist (DST start gap) is moved forward by the gap,
 * as a clock set before the transition would read. `undefined` when the text is not a date time.
 */
export function parseTimestampInput(text: string, timeZone: string): string | undefined {
	const input = text.trim();
	if (ZONED_TIMESTAMP.test(input)) {
		const time = Date.parse(input);
		return Number.isNaN(time) ? undefined : formatUtcTimestamp(time);
	}
	const match = LOCAL_DATE_TIME.exec(input);
	if (!match) {
		return undefined;
	}
	const clock: IWallClock = { year: +match[1], month: +match[2], day: +match[3], hour: +match[4], minute: +match[5], second: match[6] ? +match[6] : 0 };
	const milliseconds = match[7] ? Number(match[7].padEnd(3, '0')) : 0;
	if (clock.month < 1 || clock.month > 12 || clock.day < 1 || clock.hour > 23 || clock.minute > 59 || clock.second > 59) {
		return undefined;
	}
	const local = wallClockTime(clock);
	const check = wallClock(local, 'UTC');
	if (check.day !== clock.day || check.month !== clock.month) {
		return undefined; // e.g. 2026-02-30
	}
	const day = 24 * 60 * 60 * 1000;
	const before = getTimeZoneOffset(local - day, timeZone);
	const after = getTimeZoneOffset(local + day, timeZone);
	const candidates = [...new Set([local - before, local - after])]
		.filter(time => getTimeZoneOffset(time, timeZone) === local - time)
		.sort((a, b) => a - b);
	// No candidate: the wall clock is in the DST start gap; read with the offset before the transition (moved forward).
	const time = candidates.length > 0 ? candidates[0] : local - before;
	return formatUtcTimestamp(time + milliseconds);
}

/** The `datetime-local` input text (`YYYY-MM-DDTHH:mm:ss`) of a stored `timestamp` in `timeZone`; an unreadable value stays as is. */
export function formatTimestampInput(value: string, timeZone: string): string {
	const time = Date.parse(value);
	if (Number.isNaN(time)) {
		return value;
	}
	return formatWallClock(wallClock(time, timeZone), 'T');
}

/** Time zone indication of `timeZone` at an instant: `Asia/Tokyo UTC+09:00`. */
export function formatTimeZoneIndication(timeZone: string, time: number = Date.now()): string {
	return `${timeZone} UTC${formatTimeZoneOffset(getTimeZoneOffset(time, timeZone))}`;
}

/**
 * Display text of a stored `timestamp` in `timeZone` with its zone (Inspector / Data Grid):
 * `2026-12-01 10:00:00 (Asia/Tokyo UTC+09:00)`. An unreadable value stays as is (Validation reports it).
 */
export function formatTimestampDisplay(value: string, timeZone: string): string {
	const time = Date.parse(value);
	if (Number.isNaN(time) || !ZONED_TIMESTAMP.test(value.trim())) {
		return value;
	}
	return `${formatWallClock(wallClock(time, timeZone), ' ')} (${formatTimeZoneIndication(timeZone, time)})`;
}
