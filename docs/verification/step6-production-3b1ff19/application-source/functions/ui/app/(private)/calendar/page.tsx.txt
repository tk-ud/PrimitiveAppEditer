'use client';

import { Alert, Button, Link, Typography } from '@mui/material';
import { useState } from 'react';
import { query } from '../../../application/client';
import { localDate } from '../../../application/fields';
import { formatValue, surfaceOf, titleOf } from '../../../application/registry';
import { useEvents, useSchedules } from '../../../application/schedule';
import { ScheduleSelect } from '../../../application/scheduleSelect';
import { useSession } from '../../../application/session';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function CalendarPage() {
	const { tables, enums } = useSession();
	const schedules = useSchedules();
	const [selected, setSelected] = useState(schedules[0]?.dto.uuid ?? '');
	const schedule = schedules.find(entry => entry.dto.uuid === selected);
	const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
	const [year, index] = [month.getFullYear(), month.getMonth()];
	const { events, failure } = useEvents(schedule, month, new Date(year, index + 1, 0, 23, 59, 59, 999));
	const days = Array.from({ length: new Date(year, index + 1, 0).getDate() }, (_, day) => new Date(year, index, day + 1));
	return (
		<div className="flex flex-col gap-4">
			<ScheduleSelect schedules={schedules} value={selected} onChange={setSelected} />
			<div className="flex items-center gap-2">
				<Button onClick={() => setMonth(new Date(year, index - 1, 1))}>Previous</Button>
				<Typography variant="h6" component="h1">{month.toLocaleDateString(undefined, { year: 'numeric', month: 'long' })}</Typography>
				<Button onClick={() => setMonth(new Date(year, index + 1, 1))}>Next</Button>
			</div>
			{failure && <Alert severity="error">{failure}</Alert>}
			<div className="grid grid-cols-7 gap-1">
				{WEEKDAYS.map(day => <Typography key={day} variant="caption">{day}</Typography>)}
				{days.map(day => {
					const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
					return (
						<div key={day.getDate()} data-day={localDate(day)} className="min-h-24 border border-solid border-gray-300 p-1" style={day.getDate() === 1 ? { gridColumnStart: day.getDay() + 1 } : undefined}>
							<Typography variant="caption">{day.getDate()}</Typography>
							{schedule && events.filter(event => event.start < next && event.end >= day).map(event => {
								const surface = schedule.dto.search_surface.length > 0 ? surfaceOf(tables, schedule.table, schedule.dto) : [];
								const text = [formatValue(schedule.title, event.row.values[schedule.table.uuid]?.[schedule.title.name], enums), ...surface.filter(item => item.column !== schedule.title).map(item => `${titleOf(item.column)}: ${formatValue(item.column, event.row.values[item.table.uuid]?.[item.column.name], enums)}`)].join(' ');
								return <Link key={event.row.uuid} className="block truncate" title={text} variant="body2" target="_blank" rel="noopener" href={`/details${query({ table_id: schedule.table.uuid, id: event.row.uuid, dto_id: schedule.dto.uuid })}`}>{text}</Link>;
							})}
						</div>
					);
				})}
			</div>
		</div>
	);
}
