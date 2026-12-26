'use client';

import { Alert, MenuItem, TextField } from '@mui/material';
import { titleOf } from './registry';
import type { Schedule } from './schedule';

export function ScheduleSelect({ schedules, value, onChange }: { schedules: readonly Schedule[]; value: string; onChange(value: string): void }) {
	if (schedules.length === 0) {
		return <Alert severity="info">No DTO is rendered as calendar / todo.</Alert>;
	}
	return (
		<TextField select size="small" label="Schedule" value={value} className="w-64" onChange={event => onChange(event.target.value)}>
			{schedules.map(entry => <MenuItem key={entry.dto.uuid} value={entry.dto.uuid}>{titleOf(entry.dto)}</MenuItem>)}
		</TextField>
	);
}
