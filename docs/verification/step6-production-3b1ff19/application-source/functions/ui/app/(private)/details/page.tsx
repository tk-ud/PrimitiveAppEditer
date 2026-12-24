'use client';

import { Alert, Button, List, ListItemButton, ListItemText, Paper, Typography } from '@mui/material';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, query } from '../../../application/client';
import { ConfirmDialog, errorText } from '../../../application/dialogs';
import { canWrite, members, titleOf, type Row, type Values } from '../../../application/registry';
import { RowTree } from '../../../application/row';
import { useSession } from '../../../application/session';

interface HistoryEntry {
	readonly mutation_uuid: string;
	readonly action: string;
	readonly operation: string;
	readonly user: string;
	readonly created_at: string;
	readonly changes: readonly { readonly column_uuid: string; readonly column_name: string }[];
	readonly status: string | null;
}

export default function DetailsPage() {
	const { api, tables, dtos, user } = useSession();
	const parameters = useSearchParams();
	const [tableId, id, dtoId] = ['table_id', 'id', 'dto_id'].map(name => parameters.get(name) ?? '');
	const table = tables.find(entry => entry.uuid === tableId);
	const [row, setRow] = useState<Row>();
	const [deleted, setDeleted] = useState(false);
	const [history, setHistory] = useState<readonly HistoryEntry[]>([]);
	const [selected, setSelected] = useState<{ mutation: string; data: Values }>();
	const [restoring, setRestoring] = useState(false);
	const [failure, setFailure] = useState('');

	const load = useCallback(async () => {
		const read = async (includeDeleted: boolean) => {
			const details = await api<{ data: Row }>('GET', `/api/crud/${id}${query({ table_id: tableId, dto_id: dtoId, include_deleted: includeDeleted })}`);
			const entries = await api<{ data: HistoryEntry[] }>('GET', `/api/crud/${id}/history${query({ table_id: tableId, include_deleted: includeDeleted })}`);
			setRow(details.data);
			setHistory(entries.data);
			setDeleted(includeDeleted);
			setFailure('');
		};
		try {
			await read(false).catch(error => {
				// a deleted row is only visible to an administrator who asks for it
				if (error instanceof ApiError && error.code === 'not_found' && user.auth_role === 'admin') {
					return read(true);
				}
				throw error;
			});
		} catch (error) {
			setFailure(errorText(error));
		}
	}, [api, id, tableId, dtoId, user.auth_role]);
	useEffect(() => { load(); }, [load]);

	const select = async (mutation: string) => {
		try {
			setSelected({ mutation, data: (await api<{ data: Values }>('GET', `/api/crud/${id}/state${query({ table_id: tableId, mutation_uuid: mutation, include_deleted: deleted })}`)).data });
		} catch (error) {
			setFailure(errorText(error));
		}
	};
	if (!table || !row) {
		return failure || !table ? <Alert severity="error">{failure || 'The table cannot be read.'}</Alert> : null;
	}
	return (
		<div className="flex flex-col gap-4">
			<Typography variant="h5" component="h1">{titleOf(table)}</Typography>
			{failure && <Alert severity="error">{failure}</Alert>}
			<Paper variant="outlined" className="p-4"><RowTree row={row} tables={members(tables, table, dtos.find(entry => entry.uuid === dtoId))} /></Paper>
			<Typography variant="h6" component="h2">History</Typography>
			<div className="flex flex-wrap gap-4">
				<List className="w-96" aria-label="Timeline">
					{history.map(entry => (
						<ListItemButton key={entry.mutation_uuid} selected={selected?.mutation === entry.mutation_uuid} onClick={() => select(entry.mutation_uuid)}>
							<ListItemText primary={`${entry.operation} - ${new Date(entry.created_at).toLocaleString()}`} secondary={entry.changes.map(change => change.column_name).join(', ') || entry.status} />
						</ListItemButton>
					))}
				</List>
				{selected && (
					<Paper variant="outlined" className="grow p-4" data-testid="state">
						<Typography variant="subtitle1">State at the selected change</Typography>
						<RowTree row={{ uuid: id, values: { [table.uuid]: selected.data } }} tables={[table]} />
						{canWrite(table, user.auth_role) && !deleted && <Button variant="outlined" onClick={() => setRestoring(true)}>Restore</Button>}
					</Paper>
				)}
			</div>
			{restoring && selected && (
				<ConfirmDialog title="Restore" text="Restore the values of the selected change?" action="Restore" onClose={() => setRestoring(false)}
					run={key => api('POST', `/api/crud/${id}/restore`, { table_id: tableId, idempotency_key: key, mutation_uuid: selected.mutation })} onDone={() => { setRestoring(false); setSelected(undefined); load(); }} />
			)}
		</div>
	);
}
