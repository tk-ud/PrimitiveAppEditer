import { useCallback, useEffect, useState } from 'react';
import { query } from './client';
import { errorText } from './dialogs';
import { localDate } from './fields';
import { roleColumn, type Column, type DtoEntry, type Row, type TableEntry } from './registry';
import { useSession } from './session';

/** A DTO shown in Calendar / Todo with the columns resolved from the roles of its main table (§12). */
export interface Schedule {
	readonly dto: DtoEntry;
	readonly table: TableEntry;
	readonly start: Column;
	readonly end: Column;
	readonly title: Column;
	readonly status?: Column;
}

export interface Event {
	readonly row: Row;
	readonly start: Date;
	/** The start for an open end. */
	readonly end: Date;
}

export function useSchedules(): Schedule[] {
	const { dtos, tables } = useSession();
	return dtos.filter(dto => dto.calendar_todo_rendering).flatMap(dto => {
		const table = tables.find(entry => entry.uuid === dto.main_table);
		const [start, end, title, status] = ['period_start', 'period_end', 'title', 'status'].map(role => table && roleColumn(table, role));
		return table && start && end && title ? [{ dto, table, start, end, title, status }] : [];
	});
}

const parse = (column: Column, value: unknown) => new Date(column.kind === 'date' ? `${value}T00:00:00` : String(value));

/** The rows whose business period overlaps [from, to], by start. */
export function useEvents(schedule: Schedule | undefined, from: Date, to: Date): { events: Event[]; failure: string; reload(): Promise<void> } {
	const { api } = useSession();
	const [events, setEvents] = useState<Event[]>([]);
	const [failure, setFailure] = useState('');
	const [first, last] = [from.getTime(), to.getTime()];
	const reload = useCallback(async () => {
		if (!schedule) {
			return;
		}
		const bound = (time: number) => schedule.start.kind === 'date' ? localDate(new Date(time)) : new Date(time).toISOString();
		const rows: Row[] = [];
		try {
			for (let total = 1; rows.length < total;) {
				const page = await api<{ data: Row[]; total: number }>('GET', `/api/crud/search${query({ table_id: schedule.table.uuid, dto_id: schedule.dto.uuid, period: 'business', start: bound(first), end: bound(last), limit: 200, offset: rows.length })}`);
				rows.push(...page.data);
				total = page.data.length === 0 ? 0 : page.total;
			}
			setFailure('');
		} catch (error) {
			setFailure(errorText(error));
		}
		setEvents(rows.flatMap(row => {
			const values = row.values[schedule.table.uuid];
			const begins = values?.[schedule.start.name];
			const ends = values?.[schedule.end.name];
			return begins ? [{ row, start: parse(schedule.start, begins), end: parse(ends ? schedule.end : schedule.start, ends ?? begins) }] : [];
		}).sort((a, b) => a.start.getTime() - b.start.getTime()));
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [api, schedule?.dto, schedule?.table, first, last]);
	useEffect(() => { reload(); }, [reload]);
	return { events, failure, reload };
}
