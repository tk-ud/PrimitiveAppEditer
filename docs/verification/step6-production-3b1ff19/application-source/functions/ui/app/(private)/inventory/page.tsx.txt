'use client';

import { Alert, Button, Link as MuiLink, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ConfirmDialog, errorText, FormDialog, MessageDialog } from '../../../application/dialogs';
import { INVENTORY_ERRORS, readAll, useTable } from '../../../application/inventory';
import { formatValue, surfaceOf, titleOf, type Row } from '../../../application/registry';
import { useSession } from '../../../application/session';

export default function InventoryPage() {
	const { api, user, enums, tables } = useSession();
	const stock = useTable('stock_config');
	const [text, setText] = useState('');
	const [rows, setRows] = useState<Row[]>([]);
	const [failure, setFailure] = useState('');
	const [dialog, setDialog] = useState<'register' | 'cleanup' | Row>();
	const [message, setMessage] = useState('');
	const manager = user.business_role === 'manager';
	const tableId = stock.table.uuid;
	const load = useCallback((value: string) => readAll(api, tableId, value).then(setRows, error => setFailure(errorText(error))), [api, tableId]);
	useEffect(() => { load(''); }, [load]);
	const surface = surfaceOf(tables, stock.table);
	const close = () => setDialog(undefined);
	const done = () => { close(); load(text); };
	return (
		<div className="flex flex-col gap-4">
			<form className="flex gap-2" onSubmit={event => { event.preventDefault(); load(text); }}>
				<TextField size="small" label="Text" value={text} onChange={event => setText(event.target.value)} />
				<Button type="submit" variant="contained">Search</Button>
				{manager && <Button variant="outlined" onClick={() => setDialog('register')}>Register Product</Button>}
				<Button component={Link} href="/inventory/verifications">Stocktaking</Button>
				{user.auth_role === 'admin' && <Button color="error" variant="outlined" onClick={() => setDialog('cleanup')}>Cleanup</Button>}
			</form>
			{failure && <Alert severity="error">{failure}</Alert>}
			<Table size="small" aria-label="Products">
				<TableHead><TableRow>{surface.map(({ column }) => <TableCell key={column.uuid}>{titleOf(column)}</TableCell>)}{manager && <TableCell />}</TableRow></TableHead>
				<TableBody>
					{rows.map(row => (
						<TableRow key={row.uuid} data-row={row.uuid}>
							{surface.map(({ table, column }, index) => {
								const value = formatValue(column, row.values[table.uuid]?.[column.name], enums);
								return <TableCell key={column.uuid}>{index === 0 ? <MuiLink component={Link} href={`/inventory/product?id=${row.uuid}`}>{value}</MuiLink> : value}</TableCell>;
							})}
							{manager && <TableCell><Button size="small" onClick={() => setDialog(row)}>Management Mode</Button></TableCell>}
						</TableRow>
					))}
				</TableBody>
			</Table>
			{rows.length === 0 && <Typography>No product.</Typography>}
			{dialog === 'register' && (
				<FormDialog title="Register Product" submitLabel="Register" onClose={close} onDone={done} known={INVENTORY_ERRORS}
					columns={(['product_id', 'name', 'details', 'individual_tracking', 'audit_archive'] as const).map(name => stock.column(name))} submit={(values, key) => api('POST', '/api/inventory/products', { idempotency_key: key, ...values })} />
			)}
			{dialog === 'cleanup' && (
				<ConfirmDialog title="Cleanup" text="Delete the finished items that are older than the retention period? This cannot be undone." action="Cleanup" onClose={close} onDone={done}
					run={async key => { const result = await api<{ archived: number; removed: number }>('POST', '/api/inventory/cleanup', { idempotency_key: key }); setMessage(`${result.removed} items removed, ${result.archived} archived.`); }} />
			)}
			{typeof dialog === 'object' && (
				<FormDialog title="Management Mode" onClose={close} onDone={done} known={INVENTORY_ERRORS} columns={[stock.column('individual_tracking')]} initial={{ individual_tracking: stock.value(dialog, 'individual_tracking') }}
					submit={(values, key) => api('POST', `/api/inventory/products/${dialog.uuid}/tracking`, { idempotency_key: key, ...values })} />
			)}
			{message && <MessageDialog text={message} onClose={() => setMessage('')} />}
		</div>
	);
}
