/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Editor timestamp time zone conversion (editor.timestamp-timezone)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (6. Date / Timestamp Input), App Editer.md (8. Date / Timestamp)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import {
	formatTimestampDisplay, formatTimestampInput, formatTimeZoneIndication, getLocalTimeZone, normalizeTimeZone, parseTimestampInput, resolveDisplayTimeZone,
} from '../../common/timestampTimeZone.js';

suite('Primitive App Editor - timestamp time zone conversion', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('display time zone: an IANA setting, else the OS local time zone', () => {
		assert.strictEqual(resolveDisplayTimeZone('Asia/Tokyo'), 'Asia/Tokyo');
		assert.strictEqual(resolveDisplayTimeZone(' America/New_York '), 'America/New_York');
		assert.strictEqual(resolveDisplayTimeZone(''), getLocalTimeZone(), 'empty = OS local');
		assert.strictEqual(resolveDisplayTimeZone(undefined), getLocalTimeZone());
		assert.strictEqual(resolveDisplayTimeZone('Not/AZone'), getLocalTimeZone(), 'unknown name = OS local');
		assert.strictEqual(normalizeTimeZone('Not/AZone'), undefined);
		assert.ok(getLocalTimeZone().length > 0);
	});

	test('JST (no DST): input 2026-12-01 10:00 <-> stored 2026-12-01T01:00:00Z (App Editer 8 example)', () => {
		assert.strictEqual(parseTimestampInput('2026-12-01T10:00', 'Asia/Tokyo'), '2026-12-01T01:00:00Z');
		assert.strictEqual(parseTimestampInput('2026-12-01T10:00:00', 'Asia/Tokyo'), '2026-12-01T01:00:00Z');
		assert.strictEqual(formatTimestampInput('2026-12-01T01:00:00Z', 'Asia/Tokyo'), '2026-12-01T10:00:00');
		assert.strictEqual(formatTimestampDisplay('2026-12-01T01:00:00Z', 'Asia/Tokyo'), '2026-12-01 10:00:00 (Asia/Tokyo UTC+09:00)');
		// Crossing the date line: 2026-12-01 05:00 JST is the previous UTC day.
		assert.strictEqual(parseTimestampInput('2026-12-01T05:00', 'Asia/Tokyo'), '2026-11-30T20:00:00Z');
		// UTC display zone: no shift.
		assert.strictEqual(parseTimestampInput('2026-12-01T01:00', 'UTC'), '2026-12-01T01:00:00Z');
		assert.strictEqual(formatTimestampDisplay('2026-12-01T01:00:00Z', 'UTC'), '2026-12-01 01:00:00 (UTC UTC+00:00)');
	});

	test('DST zone (America/New_York): standard / daylight offsets, DST gap and overlap', () => {
		// Winter (EST, -05:00) and summer (EDT, -04:00).
		assert.strictEqual(parseTimestampInput('2026-01-15T10:00', 'America/New_York'), '2026-01-15T15:00:00Z');
		assert.strictEqual(parseTimestampInput('2026-07-15T10:00', 'America/New_York'), '2026-07-15T14:00:00Z');
		assert.strictEqual(formatTimestampInput('2026-07-15T14:00:00Z', 'America/New_York'), '2026-07-15T10:00:00');
		assert.strictEqual(formatTimestampDisplay('2026-01-15T15:00:00Z', 'America/New_York'), '2026-01-15 10:00:00 (America/New_York UTC-05:00)');
		assert.strictEqual(formatTimestampDisplay('2026-07-15T14:00:00Z', 'America/New_York'), '2026-07-15 10:00:00 (America/New_York UTC-04:00)');
		// DST start 2026-03-08 02:00 -> 03:00: 02:30 does not exist and moves forward by the gap (= 03:30 EDT).
		assert.strictEqual(parseTimestampInput('2026-03-08T02:30', 'America/New_York'), '2026-03-08T07:30:00Z');
		assert.strictEqual(formatTimestampInput('2026-03-08T07:30:00Z', 'America/New_York'), '2026-03-08T03:30:00');
		// DST end 2026-11-01 02:00 -> 01:00: 01:30 occurs twice; the earlier instant (EDT) is chosen.
		assert.strictEqual(parseTimestampInput('2026-11-01T01:30', 'America/New_York'), '2026-11-01T05:30:00Z');
		assert.strictEqual(formatTimestampInput('2026-11-01T06:30:00Z', 'America/New_York'), '2026-11-01T01:30:00', 'the later instant presents the same wall clock (EST)');
		// Round trip around the transitions.
		for (const stored of ['2026-03-08T06:59:59Z', '2026-03-08T07:00:00Z', '2026-11-01T05:59:59Z', '2026-11-01T07:00:00Z', '2026-12-31T23:59:59Z']) {
			assert.strictEqual(parseTimestampInput(formatTimestampInput(stored, 'America/New_York'), 'America/New_York'), stored);
		}
	});

	test('southern hemisphere DST (Australia/Sydney) and a half-hour zone (Asia/Kolkata)', () => {
		assert.strictEqual(parseTimestampInput('2026-01-15T10:00', 'Australia/Sydney'), '2026-01-14T23:00:00Z', 'AEDT +11:00');
		assert.strictEqual(parseTimestampInput('2026-07-15T10:00', 'Australia/Sydney'), '2026-07-15T00:00:00Z', 'AEST +10:00');
		assert.strictEqual(parseTimestampInput('2026-12-01T10:00', 'Asia/Kolkata'), '2026-12-01T04:30:00Z');
		assert.strictEqual(formatTimeZoneIndication('Asia/Kolkata', Date.parse('2026-12-01T04:30:00Z')), 'Asia/Kolkata UTC+05:30');
	});

	test('zoned / invalid input; the stored value is always ISO 8601 UTC', () => {
		assert.strictEqual(parseTimestampInput('2026-12-01T10:00:00+09:00', 'America/New_York'), '2026-12-01T01:00:00Z', 'an explicit zone is that instant');
		assert.strictEqual(parseTimestampInput('2026-12-01T01:00:00Z', 'Asia/Tokyo'), '2026-12-01T01:00:00Z');
		assert.strictEqual(parseTimestampInput('2026-12-01T10:00:00.250', 'Asia/Tokyo'), '2026-12-01T01:00:00.250Z');
		assert.strictEqual(parseTimestampInput('2026-02-30T10:00', 'UTC'), undefined);
		assert.strictEqual(parseTimestampInput('2026-12-01', 'UTC'), undefined, 'a date is not a timestamp');
		assert.strictEqual(parseTimestampInput('soon', 'UTC'), undefined);
		assert.strictEqual(formatTimestampDisplay('not a time', 'Asia/Tokyo'), 'not a time', 'an unreadable stored value stays as is');
		assert.strictEqual(formatTimestampDisplay('2026-12-01T01:00:00', 'Asia/Tokyo'), '2026-12-01T01:00:00', 'a zone-less stored value is never guessed');
	});
});
