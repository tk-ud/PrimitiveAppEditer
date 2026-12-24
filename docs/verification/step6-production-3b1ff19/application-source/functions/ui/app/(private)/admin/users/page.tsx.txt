'use client';

import { Alert, Button, Checkbox, FormControlLabel, MenuItem, Table, TableBody, TableCell, TableHead, TablePagination, TableRow, TextField } from '@mui/material';
import { useCallback, useEffect, useState } from 'react';
import { query, RequestKey, type User } from '../../../../application/client';
import { ConfirmDialog, errorText } from '../../../../application/dialogs';
import { registryIds } from '../../../../application/registryIds';
import { useSession } from '../../../../application/session';

const PAGE = 50;

interface ListedUser extends User {
	readonly current_status: string;
	readonly created_at: string;
}

export default function UsersPage() {
	const { api, tables, enums } = useSession();
	const [text, setText] = useState('');
	const [includeDeleted, setIncludeDeleted] = useState(false);
	const [search, setSearch] = useState('');
	const [page, setPage] = useState(0);
	const [result, setResult] = useState<{ data: ListedUser[]; total: number }>();
	const [deleting, setDeleting] = useState<ListedUser>();
	const [failure, setFailure] = useState('');
	const load = useCallback(() => api<{ data: ListedUser[]; total: number }>('GET', `/api/admin/users${query({ text: search, include_deleted: includeDeleted, limit: PAGE, offset: page * PAGE })}`).then(setResult, error => setFailure(errorText(error))), [api, search, includeDeleted, page]);
	useEffect(() => { load(); }, [load]);
	const roles = (['auth_role', 'business_role'] as const).map(name => {
		const column = tables.find(table => table.uuid === registryIds.users.table)?.columns.find(entry => entry.uuid === registryIds.users.columns[name]);
		return { name, label: column?.label ?? name, values: enums.find(entry => entry.uuid === column?.enum)?.values ?? [] };
	});
	const change = async (user: ListedUser, role: string, value: string) => {
		try {
			await api('PATCH', `/api/admin/users/${user.uuid}/roles`, { idempotency_key: new RequestKey().for(value), [role]: value });
			setFailure('');
		} catch (error) {
			setFailure(errorText(error));
		}
		await load();
	};
	return (
		<div className="flex flex-col gap-4">
			<form className="flex gap-2" onSubmit={event => { event.preventDefault(); setSearch(text); setPage(0); }}>
				<TextField size="small" label="Name" value={text} onChange={event => setText(event.target.value)} />
				<FormControlLabel label="Include deleted" control={<Checkbox checked={includeDeleted} onChange={event => setIncludeDeleted(event.target.checked)} />} />
				<Button type="submit" variant="contained">Search</Button>
			</form>
			{failure && <Alert severity="error">{failure}</Alert>}
			<Table size="small" aria-label="Users">
				<TableHead><TableRow>{['Name', ...roles.map(role => role.label), 'Status', 'Created', ''].map(label => <TableCell key={label}>{label}</TableCell>)}</TableRow></TableHead>
				<TableBody>
					{result?.data.map(user => (
						<TableRow key={user.uuid} data-user={user.name}>
							<TableCell>{user.name}</TableCell>
							{roles.map(role => (
								<TableCell key={role.name}>
									<TextField select size="small" name={role.name} value={user[role.name]} disabled={user.current_status === 'deleted'} onChange={event => change(user, role.name, event.target.value)} slotProps={{ htmlInput: { 'aria-label': `${role.label} of ${user.name}` } }}>
										{role.values.map(entry => <MenuItem key={entry.value} value={entry.value}>{entry.label || entry.value}</MenuItem>)}
									</TextField>
								</TableCell>
							))}
							<TableCell>{user.current_status}</TableCell>
							<TableCell>{new Date(user.created_at).toLocaleString()}</TableCell>
							<TableCell>{user.current_status !== 'deleted' && <Button color="error" onClick={() => setDeleting(user)}>Delete</Button>}</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
			{result && <TablePagination component="div" count={result.total} page={page} rowsPerPage={PAGE} rowsPerPageOptions={[PAGE]} onPageChange={(_, value) => setPage(value)} />}
			{deleting && (
				<ConfirmDialog title="Delete User" text={`Delete ${deleting.name} and end every session of the user?`} action="Delete" onClose={() => setDeleting(undefined)}
					run={key => api('DELETE', `/api/admin/users/${deleting.uuid}`, { idempotency_key: key })} onDone={() => { setDeleting(undefined); load(); }} />
			)}
		</div>
	);
}
