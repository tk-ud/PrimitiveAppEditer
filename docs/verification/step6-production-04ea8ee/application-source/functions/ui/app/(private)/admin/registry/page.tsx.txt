'use client';

import { Alert, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Tab, Table, TableBody, TableCell, TableHead, TablePagination, TableRow, Tabs, TextField } from '@mui/material';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, query, RequestKey } from '../../../../application/client';
import { errorText } from '../../../../application/dialogs';
import { AggregateForm, DtoForm, EnumForm, TableForm, type AdminRegistry, type AggregateEntry, type Errors } from '../../../../application/registryForms';
import type { DtoEntry, EnumEntry, TableEntry } from '../../../../application/registry';
import { useSession } from '../../../../application/session';
import { EMPTY_SPEC } from '../../../../application/specEditor';

type Kind = keyof AdminRegistry;
type Entry = TableEntry | DtoEntry | EnumEntry | AggregateEntry;

const KINDS: readonly Kind[] = ['tables', 'dtos', 'enums', 'aggregates'];
const PAGE = 50;
const FIELDS: Readonly<Record<Kind, readonly string[]>> = {
	tables: ['schema', 'columns', 'app_metadata'], dtos: ['main_table', 'relations', 'search_surface', 'calendar_todo_rendering'], enums: ['values', 'group_tags'], aggregates: ['spec'],
};
const NEW: Readonly<Record<Kind, object>> = {
	tables: { schema: 'items', columns: [], app_metadata: { crud: { read: 'all', write: 'all' }, roles: {}, columns: {} } },
	dtos: { main_table: '', relations: [], search_surface: [], calendar_todo_rendering: false },
	enums: { values: [], group_tags: [] },
	aggregates: { spec: EMPTY_SPEC },
};

export default function RegistryPage() {
	const { api, reloadRegistry } = useSession();
	const [tab, setTab] = useState<Kind | 'history' | 'deploys'>('tables');
	const [registry, setRegistry] = useState<AdminRegistry>();
	const [text, setText] = useState('');
	const [tags, setTags] = useState<readonly string[]>([]);
	const [editing, setEditing] = useState<{ entry: Entry; existing: boolean }>();
	const [deleting, setDeleting] = useState<Entry>();
	const [failure, setFailure] = useState('');
	const load = useCallback(async () => {
		try {
			const [tables, dtos, enums, aggregates] = await Promise.all(KINDS.map(kind => api<{ data: never[] }>('GET', `/api/admin/registry/${kind}`)));
			setRegistry({ tables: tables.data, dtos: dtos.data, enums: enums.data, aggregates: aggregates.data });
		} catch (error) {
			setFailure(errorText(error));
		}
	}, [api]);
	useEffect(() => { load(); }, [load]);
	const done = () => { setEditing(undefined); setDeleting(undefined); load(); reloadRegistry().catch(error => setFailure(errorText(error))); };
	const kind = tab === 'history' || tab === 'deploys' ? undefined : tab;
	const all: readonly Entry[] = registry && kind ? registry[kind] : [];
	const allTags = [...new Set(registry?.enums.flatMap(entry => entry.group_tags))].sort();
	const shown = all.filter(entry => `${entry.name} ${entry.label}`.toLowerCase().includes(text.toLowerCase()) && (kind !== 'enums' || tags.every(tag => (entry as EnumEntry).group_tags.includes(tag))));
	return (
		<div className="flex flex-col gap-4">
			<Tabs value={tab} onChange={(_, value) => setTab(value)}>{[...KINDS, 'history', 'deploys'].map(name => <Tab key={name} value={name} label={name} />)}</Tabs>
			{failure && <Alert severity="error">{failure}</Alert>}
			{kind && registry && (
				<>
					<div className="flex flex-wrap items-center gap-2">
						<TextField size="small" label="Search" value={text} onChange={event => setText(event.target.value)} />
						{kind === 'enums' && allTags.map(tag => <Chip key={tag} label={tag} color={tags.includes(tag) ? 'primary' : 'default'} aria-pressed={tags.includes(tag)} onClick={() => setTags(tags.includes(tag) ? tags.filter(item => item !== tag) : [...tags, tag])} />)}
						<Button variant="outlined" onClick={() => setEditing({ existing: false, entry: { uuid: crypto.randomUUID(), index: Math.max(-1, ...all.map(entry => entry.index)) + 1, name: '', label: '', ...NEW[kind] } as Entry })}>Add</Button>
					</div>
					<Table size="small" aria-label="Registry entries">
						<TableHead><TableRow>{['Index', 'Name', 'Label', 'Origin', ''].map(label => <TableCell key={label}>{label}</TableCell>)}</TableRow></TableHead>
						<TableBody>
							{shown.map(entry => (
								<TableRow key={entry.uuid} data-entry={entry.name}>
									<TableCell>{entry.index}</TableCell><TableCell>{entry.name}</TableCell><TableCell>{entry.label}</TableCell><TableCell>{(entry as Entry & { origin: string }).origin}</TableCell>
									<TableCell><Button size="small" onClick={() => setEditing({ entry, existing: true })}>Edit</Button><Button size="small" color="error" onClick={() => setDeleting(entry)}>Delete</Button></TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
					{editing && <EntryDialog kind={kind} registry={registry} {...editing} onDone={done} onClose={() => setEditing(undefined)} />}
					{deleting && <DeleteDialog kind={kind} entry={deleting} onDone={done} onClose={() => setDeleting(undefined)} />}
				</>
			)}
			{!kind && <LogTable key={tab} path={tab} />}
		</div>
	);
}

function EntryDialog({ kind, registry, entry, existing, onDone, onClose }: { kind: Kind; registry: AdminRegistry; entry: Entry; existing: boolean; onDone(): void; onClose(): void }) {
	const { api } = useSession();
	const [value, setValue] = useState(entry);
	const [key] = useState(() => new RequestKey());
	const [errors, setErrors] = useState<Errors>({});
	const [failure, setFailure] = useState('');
	const save = async () => {
		const fields = ['index', 'name', 'label', ...FIELDS[kind]];
		const [before, after] = [entry, value] as unknown as Record<string, unknown>[];
		// a change sends only the changed fields
		const data = Object.fromEntries([...(existing ? [] : ['uuid']), ...fields].filter(name => !existing || JSON.stringify(before[name]) !== JSON.stringify(after[name])).map(name => [name, after[name]]));
		try {
			await api(existing ? 'PATCH' : 'POST', `/api/admin/registry/${kind}${existing ? `/${entry.uuid}` : ''}`, { idempotency_key: key.for(data), data });
			onDone();
		} catch (error) {
			setErrors(error instanceof ApiError ? error.errors : {});
			setFailure(errorText(error));
		}
	};
	const form = { registry, errors, onChange: setValue };
	return (
		<Dialog open onClose={onClose} fullWidth maxWidth="xl">
			<DialogTitle>{existing ? `Edit ${entry.name}` : 'Add'}</DialogTitle>
			<DialogContent>
				<div className="flex flex-col gap-4 pt-2">
					<div className="flex gap-2">
						{(['name', 'label'] as const).map(name => <TextField key={name} size="small" name={name} label={name === 'name' ? 'Name' : 'Label'} value={value[name]} error={Boolean(errors[name])} helperText={errors[name]?.join(' ')} onChange={event => setValue({ ...value, [name]: event.target.value })} />)}
						<TextField size="small" name="index" label="Index" type="number" value={value.index} error={Boolean(errors.index)} helperText={errors.index?.join(' ')} onChange={event => setValue({ ...value, index: Number(event.target.value) })} />
					</div>
					{kind === 'tables' && <TableForm {...form} value={value as TableEntry} />}
					{kind === 'dtos' && <DtoForm {...form} value={value as DtoEntry} />}
					{kind === 'enums' && <EnumForm {...form} value={value as EnumEntry} />}
					{kind === 'aggregates' && <AggregateForm {...form} value={value as AggregateEntry} />}
					{failure && <Alert severity="error">{failure}</Alert>}
				</div>
			</DialogContent>
			<DialogActions><Button onClick={onClose}>Cancel</Button><Button variant="contained" onClick={save}>Save</Button></DialogActions>
		</Dialog>
	);
}

function DeleteDialog({ kind, entry, onDone, onClose }: { kind: Kind; entry: Entry; onDone(): void; onClose(): void }) {
	const { api } = useSession();
	const [key] = useState(() => new RequestKey());
	const [confirmed, setConfirmed] = useState(false);
	const [error, setError] = useState<unknown>();
	const needed = error instanceof ApiError && error.code === 'confirmation_required';
	const remove = async () => {
		const request = confirmed ? { confirm_drop_data: true } : {};
		try {
			await api('DELETE', `/api/admin/registry/${kind}/${entry.uuid}`, { idempotency_key: key.for(request), ...request });
			onDone();
		} catch (failure) {
			setError(failure);
		}
	};
	return (
		<Dialog open onClose={onClose}>
			<DialogTitle>Delete {entry.name}?</DialogTitle>
			<DialogContent>
				{Boolean(error) && <Alert severity="error">{errorText(error)}</Alert>}
				{needed && <FormControlLabel label="Delete the data of the table permanently" control={<Checkbox checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />} />}
			</DialogContent>
			<DialogActions><Button onClick={onClose}>Cancel</Button><Button color="error" variant="contained" disabled={needed && !confirmed} onClick={remove}>Delete</Button></DialogActions>
		</Dialog>
	);
}

/** registry_history / deploy_state, newest first. */
function LogTable({ path }: { path: string }) {
	const { api } = useSession();
	const [page, setPage] = useState(0);
	const [result, setResult] = useState<{ data: Record<string, unknown>[]; total: number }>();
	const [failure, setFailure] = useState('');
	useEffect(() => { api<{ data: Record<string, unknown>[]; total: number }>('GET', `/api/admin/registry/${path}${query({ limit: PAGE, offset: page * PAGE })}`).then(setResult, error => setFailure(errorText(error))); }, [api, path, page]);
	const columns = path === 'history' ? ['created_at', 'registry', 'action', 'entity_uuid', 'actor', 'before', 'after'] : ['started_at', 'finished_at', 'status', 'definition_hash', 'summary'];
	return (
		<>
			{failure && <Alert severity="error">{failure}</Alert>}
			<Table size="small" aria-label={path}>
				<TableHead><TableRow>{columns.map(name => <TableCell key={name}>{name}</TableCell>)}</TableRow></TableHead>
				<TableBody>
					{result?.data.map(row => (
						<TableRow key={String(row.uuid)}>
							{columns.map(name => {
								const value = row[name];
								return <TableCell key={name}>{value && typeof value === 'object' ? <details><summary>JSON</summary><pre className="max-w-xl overflow-auto">{JSON.stringify(value, null, 2)}</pre></details> : name.endsWith('_at') && value ? new Date(String(value)).toLocaleString() : String(value ?? '')}</TableCell>;
							})}
						</TableRow>
					))}
				</TableBody>
			</Table>
			{result && <TablePagination component="div" count={result.total} page={page} rowsPerPage={PAGE} rowsPerPageOptions={[PAGE]} onPageChange={(_, value) => setPage(value)} />}
		</>
	);
}
