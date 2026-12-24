'use client';

import { Alert, Button, Card, CardActions, CardContent, Checkbox, FormControlLabel, IconButton, Link, MenuItem, Radio, RadioGroup, TablePagination, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import { useCallback, useEffect, useState } from 'react';
import { query } from '../../../application/client';
import { ConfirmDialog, errorText, FormDialog, MessageDialog } from '../../../application/dialogs';
import { KindField, readForm, type Draft } from '../../../application/fields';
import { canWrite, field, formatValue, members, roleColumn, surfaceOf, titleOf, type DtoEntry, type Row, type TableEntry } from '../../../application/registry';
import { RowTree } from '../../../application/row';
import { useSession } from '../../../application/session';

const PAGE = 50;

export default function SearchPage() {
	const { tables, dtos, user } = useSession();
	const targets = tables.filter(table => table.app_metadata.crud?.read === 'all' || table.app_metadata.crud?.read === 'admin' && user.auth_role === 'admin');
	const [tableId, setTableId] = useState(targets[0]?.uuid ?? '');
	const [dtoId, setDtoId] = useState('');
	const table = targets.find(entry => entry.uuid === tableId);
	const choices = dtos.filter(entry => entry.main_table === tableId);
	return (
		<div className="flex flex-col gap-4">
			<ToggleButtonGroup exclusive size="small" value={tableId} aria-label="Target table" className="flex flex-wrap" onChange={(_, value) => { if (value) { setTableId(value); setDtoId(''); } }}>
				{targets.map(entry => <ToggleButton key={entry.uuid} value={entry.uuid}>{titleOf(entry)}</ToggleButton>)}
			</ToggleButtonGroup>
			{choices.length > 0 && (
				<TextField select size="small" label="DTO" value={dtoId} className="w-64" onChange={event => setDtoId(event.target.value)}>
					<MenuItem value="">(table only)</MenuItem>
					{choices.map(entry => <MenuItem key={entry.uuid} value={entry.uuid}>{titleOf(entry)}</MenuItem>)}
				</TextField>
			)}
			{table ? <Target key={`${tableId}/${dtoId}`} table={table} dto={choices.find(entry => entry.uuid === dtoId)} /> : <Typography>No table can be read.</Typography>}
		</div>
	);
}

function Target({ table, dto }: { table: TableEntry; dto?: DtoEntry }) {
	const { api, tables, enums, user } = useSession();
	const admin = user.auth_role === 'admin';
	const joined = members(tables, table, dto);
	const start = roleColumn(table, 'period_start');
	const periods = [...(start && roleColumn(table, 'period_end') ? ['business'] : []), ...(admin && table.columns.some(column => column.name === 'created_at' && column.kind === 'timestamp') ? ['created'] : [])];
	const hasText = joined.some(entry => entry.columns.some(column => column.searchable && column.kind === 'text'));
	const [text, setText] = useState('');
	const [period, setPeriod] = useState(periods[0] ?? '');
	const [range, setRange] = useState<Record<string, Draft>>({ start: '', end: '' });
	const [includeDeleted, setIncludeDeleted] = useState(false);
	const kind = period === 'business' ? start?.kind ?? 'date' : 'timestamp';
	const inputs = [field('start', 'Start', kind, { not_null: false }), field('end', 'End', kind, { not_null: false })];
	const [errors, setErrors] = useState<Readonly<Record<string, readonly string[]>>>({});
	const [conditions, setConditions] = useState<Record<string, string | boolean | undefined>>({});
	const [page, setPage] = useState(0);
	const [result, setResult] = useState<{ data: Row[]; total: number }>();
	const [failure, setFailure] = useState('');
	const [adding, setAdding] = useState(false);
	const [message, setMessage] = useState('');

	const load = useCallback(async () => {
		try {
			setResult(await api('GET', `/api/crud/search${query({ table_id: table.uuid, dto_id: dto?.uuid, ...conditions, limit: PAGE, offset: page * PAGE })}`));
			setFailure('');
		} catch (error) {
			setFailure(errorText(error));
		}
	}, [api, table.uuid, dto?.uuid, conditions, page]);
	useEffect(() => { load(); }, [load]);

	const search = () => {
		const form = readForm(inputs, range);
		setErrors(form.errors);
		if (Object.keys(form.errors).length === 0) {
			setPage(0);
			const values = form.values as { start?: string; end?: string };
			setConditions({ text, ...(values.start || values.end ? { period, ...values } : {}), include_deleted: includeDeleted });
		}
	};
	const writable = canWrite(table, user.auth_role);
	return (
		<>
			<form className="flex flex-wrap items-start gap-3" onSubmit={event => { event.preventDefault(); search(); }}>
				{hasText && <TextField size="small" name="text" label="Text" value={text} onChange={event => setText(event.target.value)} />}
				{periods.length > 0 && (
					<>
						<RadioGroup row value={period} aria-label="Period" onChange={event => { setPeriod(event.target.value); setRange({ start: '', end: '' }); }}>
							{periods.map(value => <FormControlLabel key={value} value={value} control={<Radio size="small" />} label={value === 'business' ? 'Business period' : 'Created'} />)}
						</RadioGroup>
						{inputs.map(input => <div key={input.name} className="w-60"><KindField column={input} draft={range[input.name]} enums={enums} error={errors[input.name]} onChange={draft => setRange(current => ({ ...current, [input.name]: draft }))} /></div>)}
					</>
				)}
				{admin && table.columns.some(column => column.name === 'current_status') && <FormControlLabel label="Include deleted" control={<Checkbox name="include_deleted" checked={includeDeleted} onChange={event => setIncludeDeleted(event.target.checked)} />} />}
				<Button type="submit" variant="contained">Search</Button>
				{writable && <Button variant="outlined" onClick={() => setAdding(true)}>Add</Button>}
			</form>
			{failure && <Alert severity="error">{failure}</Alert>}
			{result && (
				<>
					<div className="flex flex-col gap-3" data-testid="results">
						{result.data.map((row, index) => <ResultCard key={row.uuid ?? index} row={row} table={table} dto={dto} tables={joined} writable={writable} onChanged={load} />)}
					</div>
					<TablePagination component="div" count={result.total} page={page} rowsPerPage={PAGE} rowsPerPageOptions={[PAGE]} onPageChange={(_, value) => setPage(value)} />
				</>
			)}
			{adding && (
				<FormDialog title={`Add ${titleOf(table)}`} columns={table.columns.filter(column => column.writable)} onClose={() => setAdding(false)}
					submit={(data, key) => api('POST', '/api/crud', { table_id: table.uuid, idempotency_key: key, data })} onDone={() => { setAdding(false); setMessage('The item was added.'); load(); }} />
			)}
			{message && <MessageDialog text={message} onClose={() => setMessage('')} />}
		</>
	);
}

function ResultCard({ row, table, dto, tables, writable, onChanged }: { row: Row; table: TableEntry; dto?: DtoEntry; tables: readonly TableEntry[]; writable: boolean; onChanged(): void }) {
	const { api, enums } = useSession();
	const [edit, setEdit] = useState(false);
	const [deleting, setDeleting] = useState(false);
	const status = table.columns.find(column => column.name === 'current_status' && column.kind === 'enum');
	const active = Boolean(row.uuid) && (!status || row.values[table.uuid]?.[status.name] !== 'deleted');
	const title = surfaceOf(tables, table, dto).map(({ table: owner, column }) => formatValue(column, row.values[owner.uuid]?.[column.name], enums)).filter(Boolean).join(' / ');
	return (
		<Card variant="outlined" data-row={row.uuid}>
			<CardContent>
				<Typography variant="h6">{title || row.uuid}</Typography>
				<RowTree row={row} tables={tables} edit={edit} onSaved={onChanged} />
			</CardContent>
			<CardActions>
				{row.uuid && <Link href={`/details${query({ table_id: table.uuid, id: row.uuid, dto_id: dto?.uuid })}`} target="_blank" rel="noopener">Details</Link>}
				{writable && active && <IconButton aria-label="Edit" aria-pressed={edit} onClick={() => setEdit(!edit)}><EditIcon /></IconButton>}
				{writable && active && status && <IconButton aria-label="Delete" onClick={() => setDeleting(true)}><DeleteIcon /></IconButton>}
			</CardActions>
			{deleting && (
				<ConfirmDialog title="Delete" text={`Delete ${title || row.uuid}?`} action="Delete" onClose={() => setDeleting(false)}
					run={key => api('DELETE', `/api/crud/${row.uuid}`, { table_id: table.uuid, idempotency_key: key })} onDone={() => { setDeleting(false); onChanged(); }} />
			)}
		</Card>
	);
}
