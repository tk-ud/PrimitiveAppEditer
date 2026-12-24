'use client';

import { Alert, Button, MenuItem, Paper, Table, TableBody, TableCell, TableHead, TablePagination, TableRow, TextField, Typography } from '@mui/material';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, query, RequestKey } from '../../../application/client';
import { ConfirmDialog, errorText } from '../../../application/dialogs';
import { KindField, readForm, type Draft } from '../../../application/fields';
import { field, formatValue, titleOf } from '../../../application/registry';
import { useSession } from '../../../application/session';
import { EMPTY_SPEC, SpecEditor, specTables, type Spec } from '../../../application/specEditor';

const PAGE = 20;
const RANGE = [field('start_date', 'Start Date', 'date'), field('end_date', 'End Date', 'date')];

interface Status {
	readonly state: string;
	readonly send?: boolean;
	readonly completed?: boolean;
}

interface Aggregated {
	readonly uuid: string;
	readonly aggregate_id: string | null;
	readonly spec: Spec;
	readonly period_kind: string;
	readonly start_date: string;
	readonly end_date: string;
	readonly values: { readonly rows: readonly { readonly group: Readonly<Record<string, unknown>>; readonly measures: readonly unknown[] }[]; readonly computed_at: string };
	readonly status: Status;
	readonly recomputed_from: string | null;
	readonly created_at: string;
}

interface Registered {
	readonly uuid: string;
	readonly name: string;
	readonly label: string;
}

const describe = (status: Status) => status.state === 'draft' ? 'Draft' : status.completed ? 'Completed' : status.send ? 'Sent' : 'Applied';
const transitions = (status: Status) => status.state === 'draft' ? ['apply'] : status.completed ? [] : status.send ? ['complete'] : ['revert', 'send'];

export default function AggregatePage() {
	const { api, enums } = useSession();
	const [registered, setRegistered] = useState<readonly Registered[]>([]);
	const [aggregate, setAggregate] = useState('');
	const [spec, setSpec] = useState<Spec>(EMPTY_SPEC);
	const [range, setRange] = useState<Record<string, Draft>>({ start_date: '', end_date: '' });
	const [key] = useState(() => ({ current: new RequestKey() }));
	const [errors, setErrors] = useState<Readonly<Record<string, readonly string[]>>>({});
	const [failure, setFailure] = useState('');
	const [page, setPage] = useState(0);
	const [list, setList] = useState<{ data: Aggregated[]; total: number }>();
	const [selected, setSelected] = useState('');

	const load = useCallback(() => api<{ data: Aggregated[]; total: number }>('GET', `/api/aggregates${query({ limit: PAGE, offset: page * PAGE })}`).then(setList, error => setFailure(errorText(error))), [api, page]);
	useEffect(() => { load(); }, [load]);
	useEffect(() => { api<{ data: Registered[] }>('GET', '/api/registry/aggregates').then(result => setRegistered(result.data), error => setFailure(errorText(error))); }, [api]);

	const run = async () => {
		const form = readForm(RANGE, range);
		setErrors(form.errors);
		setFailure('');
		if (Object.keys(form.errors).length > 0) {
			return;
		}
		const request = { ...(aggregate ? { aggregate_id: aggregate } : { spec }), ...form.values };
		try {
			const result = await api<{ uuid: string }>('POST', '/api/aggregates/run', { idempotency_key: key.current.for(request), ...request });
			key.current = new RequestKey();
			setSelected(result.uuid);
			await load();
		} catch (error) {
			setErrors(error instanceof ApiError ? error.errors : {});
			setFailure(errorText(error));
		}
	};
	const item = list?.data.find(entry => entry.uuid === selected);
	const conditions = Object.fromEntries(Object.entries(errors).filter(([name]) => !RANGE.some(column => column.name === name)));
	return (
		<div className="flex flex-col gap-4">
			<Paper variant="outlined" className="flex flex-col gap-3 p-4">
				<TextField select size="small" label="Aggregate" className="w-72" value={aggregate} onChange={event => setAggregate(event.target.value)}>
					<MenuItem value="">(own conditions)</MenuItem>
					{registered.map(entry => <MenuItem key={entry.uuid} value={entry.uuid}>{titleOf(entry)}</MenuItem>)}
				</TextField>
				{!aggregate && <SpecEditor spec={spec} errors={conditions} onChange={setSpec} />}
				<div className="flex gap-3">{RANGE.map(column => <div key={column.name} className="w-48"><KindField column={column} draft={range[column.name]} enums={enums} error={errors[column.name]} onChange={draft => setRange(current => ({ ...current, [column.name]: draft }))} /></div>)}</div>
				{failure && <Alert severity="error">{failure}</Alert>}
				<Button variant="contained" className="self-start" onClick={run}>Run</Button>
			</Paper>
			<Table size="small" aria-label="Aggregates">
				<TableHead><TableRow>{['Created', 'Aggregate', 'Period', 'Status', ''].map(text => <TableCell key={text}>{text}</TableCell>)}</TableRow></TableHead>
				<TableBody>
					{list?.data.map(entry => (
						<TableRow key={entry.uuid} selected={entry.uuid === selected} data-row={entry.uuid}>
							<TableCell>{new Date(entry.created_at).toLocaleString()}</TableCell>
							<TableCell>{registered.find(other => other.uuid === entry.aggregate_id)?.label ?? 'Own conditions'}{entry.recomputed_from ? ' (recomputed)' : ''}</TableCell>
							<TableCell>{entry.start_date} - {entry.end_date}</TableCell>
							<TableCell>{describe(entry.status)}</TableCell>
							<TableCell><Button size="small" onClick={() => setSelected(entry.uuid)}>Open</Button></TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
			{list && <TablePagination component="div" count={list.total} page={page} rowsPerPage={PAGE} rowsPerPageOptions={[PAGE]} onPageChange={(_, value) => setPage(value)} />}
			{item && <Result key={item.uuid} item={item} onChanged={uuid => { setSelected(uuid); load(); }} />}
		</div>
	);
}

function Result({ item, onChanged }: { item: Aggregated; onChanged(uuid: string): void }) {
	const { api, tables, dtos, enums, user } = useSession();
	const [action, setAction] = useState('');
	const columns = specTables(item.spec, tables, dtos).flatMap(table => table.columns);
	const groups = (item.spec.group_by ?? []).map(group => columns.find(column => column.uuid === group.column_uuid));
	const measured = item.spec.measures.map(measure => ({ name: measure.function, column: columns.find(column => column.uuid === measure.column?.column_uuid) }));
	return (
		<Paper variant="outlined" className="flex flex-col gap-3 p-4" data-testid="aggregate-result">
			<Typography variant="h6">{describe(item.status)}</Typography>
			<Table size="small">
				<TableHead><TableRow>
					{groups.map((column, index) => <TableCell key={index}>{column ? titleOf(column) : item.spec.group_by[index].column_uuid}</TableCell>)}
					{measured.map((measure, index) => <TableCell key={index} align="right">{measure.name}{measure.column ? ` ${titleOf(measure.column)}` : ''}</TableCell>)}
				</TableRow></TableHead>
				<TableBody>
					{item.values.rows.map((row, at) => (
						<TableRow key={at}>
							{item.spec.group_by?.map((group, index) => <TableCell key={index}>{groups[index] ? formatValue(groups[index], row.group[group.column_uuid], enums) : String(row.group[group.column_uuid])}</TableCell>)}
							{row.measures.map((value, index) => <TableCell key={index} align="right">{measured[index].column && ['min', 'max'].includes(measured[index].name) ? formatValue(measured[index].column, value, enums) : String(value ?? '')}</TableCell>)}
						</TableRow>
					))}
				</TableBody>
			</Table>
			<div className="flex gap-2">
				<Button variant="outlined" onClick={() => setAction('recompute')}>Recompute</Button>
				{user.business_role === 'manager' && transitions(item.status).map(name => <Button key={name} variant="outlined" onClick={() => setAction(name)}>{name[0].toUpperCase() + name.slice(1)}</Button>)}
			</div>
			{action && (
				<ConfirmDialog title="Aggregate" text={action === 'send' ? 'Publish the result to every user?' : `Run '${action}'?`} action="OK" onClose={() => setAction('')} onDone={() => setAction('')}
					run={async key => {
						if (action === 'recompute') {
							onChanged((await api<{ uuid: string }>('POST', `/api/aggregates/${item.uuid}/recompute`, { idempotency_key: key })).uuid);
						} else {
							await api('PATCH', `/api/aggregates/${item.uuid}/status`, { idempotency_key: key, transition: action });
							onChanged(item.uuid);
						}
					}} />
			)}
		</Paper>
	);
}
