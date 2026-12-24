'use client';

import { Alert, Button, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, RequestKey } from '../../../../application/client';
import { errorText } from '../../../../application/dialogs';
import { INVENTORY_ERRORS, readAll, useTable, type Bound } from '../../../../application/inventory';
import { formatValue, titleOf, type Row } from '../../../../application/registry';
import { useSession } from '../../../../application/session';

const COLUMNS = ['product_id', 'location', 'current', 'book_current', 'request_user', 'request_date', 'requested_lost_items', 'await_lost_items'] as const;

export default function VerificationsPage() {
	const { api, user } = useSession();
	const verification = useTable('stocks_verification');
	const [rows, setRows] = useState<Row[]>([]);
	const [failure, setFailure] = useState('');
	const tableId = verification.table.uuid;
	const load = useCallback(() => readAll(api, tableId).then(setRows, error => setFailure(errorText(error))), [api, tableId]);
	useEffect(() => { load(); }, [load]);
	const pending = rows.filter(row => verification.value(row, 'decision') === 'pending');
	const manager = user.business_role === 'manager';
	return (
		<div className="flex flex-col gap-4">
			<Typography variant="h5" component="h1">Pending Stocktaking</Typography>
			{failure && <Alert severity="error">{failure}</Alert>}
			<Table size="small" aria-label="Pending stocktaking">
				<TableHead><TableRow>{COLUMNS.map(name => <TableCell key={name}>{titleOf(verification.column(name))}</TableCell>)}{manager && <TableCell />}</TableRow></TableHead>
				<TableBody>{pending.map(row => <Verification key={row.uuid} row={row} verification={verification} manager={manager} onDecided={load} />)}</TableBody>
			</Table>
			{pending.length === 0 && <Typography>No pending stocktaking.</Typography>}
		</div>
	);
}

function Verification({ row, verification, manager, onDecided }: { row: Row; verification: Bound<'stocks_verification'>; manager: boolean; onDecided(): void }) {
	const { api, enums } = useSession();
	const [key] = useState(() => new RequestKey());
	const [error, setError] = useState<unknown>();
	const [busy, setBusy] = useState(false);
	const decide = async (decision: string) => {
		setBusy(true);
		try {
			await api('POST', `/api/inventory/verifications/${row.uuid}/decision`, { idempotency_key: key.for(decision), decision });
			onDecided();
		} catch (failure) {
			setError(failure);
			setBusy(false);
		}
	};
	const changed = error instanceof ApiError && error.code === 'stock_changed_since_request';
	return (
		<TableRow data-row={row.uuid}>
			{COLUMNS.map(name => <TableCell key={name}>{formatValue(verification.column(name), verification.value(row, name), enums)}</TableCell>)}
			{manager && (
				<TableCell>
					<Button disabled={busy || changed} onClick={() => decide('approve')}>Approve</Button>
					<Button color="error" disabled={busy} onClick={() => decide('reject')}>Reject</Button>
					{Boolean(error) && <Alert severity={changed ? 'warning' : 'error'}>{errorText(error, INVENTORY_ERRORS)}</Alert>}
				</TableCell>
			)}
		</TableRow>
	);
}
