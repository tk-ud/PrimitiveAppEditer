'use client';

import { Alert, Link, List, ListItem, ListItemText } from '@mui/material';
import { useState } from 'react';
import { ApiError, query, RequestKey } from '../../../application/client';
import { errorText } from '../../../application/dialogs';
import { KindField } from '../../../application/fields';
import { canWrite, formatValue } from '../../../application/registry';
import { useEvents, useSchedules, type Event, type Schedule } from '../../../application/schedule';
import { ScheduleSelect } from '../../../application/scheduleSelect';
import { useSession } from '../../../application/session';

const DAYS = 30;

export default function TodoPage() {
	const schedules = useSchedules();
	const [selected, setSelected] = useState(schedules[0]?.dto.uuid ?? '');
	const schedule = schedules.find(entry => entry.dto.uuid === selected);
	const [today] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()));
	const { events, failure, reload } = useEvents(schedule, today, new Date(today.getFullYear(), today.getMonth(), today.getDate() + DAYS));
	return (
		<div className="flex flex-col gap-4">
			<ScheduleSelect schedules={schedules} value={selected} onChange={setSelected} />
			{failure && <Alert severity="error">{failure}</Alert>}
			<List>{schedule && events.map(event => <TodoItem key={event.row.uuid} event={event} schedule={schedule} onChanged={reload} />)}</List>
		</div>
	);
}

function TodoItem({ event, schedule, onChanged }: { event: Event; schedule: Schedule; onChanged(): void }) {
	const { api, enums, user } = useSession();
	const { table, dto, title, start, end, status } = schedule;
	const values = event.row.values[table.uuid] ?? {};
	const [key] = useState(() => new RequestKey());
	const [error, setError] = useState<readonly string[]>();
	const change = async (value: unknown) => {
		if (!status) {
			return;
		}
		const data = { [status.name]: value === '' ? null : value };
		try {
			await api('PATCH', `/api/crud/${event.row.uuid}`, { table_id: table.uuid, idempotency_key: key.for(data), data });
			setError(undefined);
			onChanged();
		} catch (failure) {
			setError(failure instanceof ApiError && failure.errors[status.name] || [errorText(failure)]);
		}
	};
	return (
		<ListItem divider className="flex gap-4">
			<ListItemText primary={<Link href={`/details${query({ table_id: table.uuid, id: event.row.uuid, dto_id: dto.uuid })}`} target="_blank" rel="noopener">{formatValue(title, values[title.name], enums)}</Link>}
				secondary={`${formatValue(start, values[start.name], enums)} - ${formatValue(end, values[end.name], enums)}`} />
			{status && <div className="w-48"><KindField column={status} draft={String(values[status.name] ?? '')} enums={enums} error={error} disabled={!status.writable || !canWrite(table, user.auth_role)} onChange={change} /></div>}
		</ListItem>
	);
}
