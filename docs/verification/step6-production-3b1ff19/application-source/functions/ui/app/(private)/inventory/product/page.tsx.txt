'use client';

import { Alert, Button, Checkbox, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { query } from '../../../../application/client';
import { errorText, FormDialog } from '../../../../application/dialogs';
import { INVENTORY_ERRORS, readAll, useTable, type Bound } from '../../../../application/inventory';
import { formatValue, titleOf, type Column, type Row } from '../../../../application/registry';
import { useSession } from '../../../../application/session';

type Action = 'purchase' | 'sale' | 'maintenance' | 'verification' | 'edit' | 'reserve' | 'release' | { readonly receive: string };
const USABLE = ['buyed', 'reserved'];

export default function ProductPage() {
	const { api, enums, user } = useSession();
	const id = useSearchParams().get('id') ?? '';
	const [stock, items, purchases, verification, maintenance] = [useTable('stock_config'), useTable('trade_unique_item'), useTable('purchase'), useTable('stocks_verification'), useTable('maintenance')];
	const [product, setProduct] = useState<Row>();
	const [units, setUnits] = useState<Row[]>([]);
	const [orders, setOrders] = useState<Row[]>([]);
	const [selected, setSelected] = useState<readonly string[]>([]);
	const [action, setAction] = useState<Action>();
	const [failure, setFailure] = useState('');
	const [stockId, itemsId, purchasesId, stockColumn] = [stock.table.uuid, items.table.uuid, purchases.table.uuid, stock.table.columns.find(column => column.uuid === stock.column('product_id').uuid)!.name];
	const load = useCallback(async () => {
		try {
			const { data } = await api<{ data: Row }>('GET', `/api/crud/${id}${query({ table_id: stockId })}`);
			const code = String(data.values[stockId]?.[stockColumn]);
			// the text search is a partial match on the product code: only the rows of this product are kept
			const own = (rows: Row[], table: string) => rows.filter(row => Object.values(row.values[table] ?? {}).includes(id));
			const [allUnits, allOrders] = await Promise.all([readAll(api, itemsId, code), readAll(api, purchasesId, code)]);
			setProduct(data);
			setUnits(own(allUnits, itemsId));
			setOrders(own(allOrders, purchasesId));
			setSelected([]);
		} catch (error) {
			setFailure(errorText(error));
		}
	}, [api, id, stockId, itemsId, purchasesId, stockColumn]);
	useEffect(() => { load(); }, [load]);
	if (!product) {
		return failure ? <Alert severity="error">{failure}</Alert> : null;
	}
	const tracked = stock.value(product, 'individual_tracking') === true;
	const state = (row: Row) => String(items.value(row, 'status'));
	const onlyState = (wanted: string) => selected.length > 0 && units.filter(row => selected.includes(row.uuid)).every(row => state(row) === wanted);
	const close = () => setAction(undefined);
	const done = () => { close(); load(); };
	const post = (path: string) => (values: Record<string, unknown>, key: string) => api('POST', `/api/inventory/${path}`, { idempotency_key: key, ...values });
	const common = { onClose: close, onDone: done, known: INVENTORY_ERRORS };
	const quantity = purchases.column('quantity');
	return (
		<div className="flex flex-col gap-4">
			<Typography variant="h5" component="h1">{String(stock.value(product, 'product_id'))} {String(stock.value(product, 'name'))}</Typography>
			<dl className="m-0 flex flex-wrap gap-6">
				{(['current', 'individual_tracking', 'audit_archive', 'details'] as const).map(name => <div key={name}><dt>{titleOf(stock.column(name))}</dt><dd className="m-0" data-testid={name}>{formatValue(stock.column(name), stock.value(product, name), enums)}</dd></div>)}
			</dl>
			<div className="flex flex-wrap gap-2">
				<Button variant="outlined" onClick={() => setAction('purchase')}>Purchase</Button>
				<Button variant="outlined" onClick={() => setAction('sale')}>Sale</Button>
				<Button variant="outlined" onClick={() => setAction('maintenance')}>Maintenance</Button>
				<Button variant="outlined" onClick={() => setAction('verification')}>Request Stocktaking</Button>
				{user.business_role === 'manager' && <Button onClick={() => setAction('edit')}>Edit Product</Button>}
			</div>
			<Typography variant="h6" component="h2">Open Purchases</Typography>
			<Table size="small" aria-label="Purchases">
				<TableBody>
					{orders.filter(row => !purchases.value(row, 'received_at')).map(row => (
						<TableRow key={row.uuid} data-row={row.uuid}>
							<TableCell>{formatValue(purchases.column('ordered_at'), purchases.value(row, 'ordered_at'), enums)}</TableCell>
							<TableCell>{String(purchases.value(row, 'quantity'))}</TableCell>
							<TableCell><Button size="small" onClick={() => setAction({ receive: row.uuid })}>Receive</Button></TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
			{tracked && (
				<>
					<div className="flex items-center gap-2">
						<Typography variant="h6" component="h2">Items</Typography>
						<Button disabled={!onlyState('buyed')} onClick={() => setAction('reserve')}>Reserve</Button>
						<Button disabled={!onlyState('reserved')} onClick={() => setAction('release')}>Release</Button>
					</div>
					<ItemTable label="Items" items={items} rows={units} selected={selected} onChange={setSelected} />
				</>
			)}
			{action === 'purchase' && <FormDialog title="Purchase" {...common} columns={[quantity]} extra={{ stock_config: id }} submit={post('purchases')} />}
			{typeof action === 'object' && <FormDialog title="Receive" submitLabel="Receive" {...common} columns={[]} submit={post(`purchases/${action.receive}/receive`)} />}
			{action === 'sale' && <SelectionDialog title="Sale" {...common} columns={[quantity]} items={items} product={id} submit={post('sales')} lists={tracked ? [['items', 'Items to sell (optional)', units.filter(row => USABLE.includes(state(row)))]] : []} />}
			{action === 'maintenance' && <SelectionDialog title="Maintenance" {...common} columns={[quantity, maintenance.column('bringout_user'), maintenance.column('note')]} items={items} product={id} submit={post('maintenance')} lists={tracked ? [['items', 'Items to use (optional)', units.filter(row => USABLE.includes(state(row)))]] : []} />}
			{action === 'verification' && (
				<SelectionDialog title="Request Stocktaking" {...common} columns={[verification.column('location'), verification.column('current', { label: 'Counted stock' })]} items={items} product={id} submit={post('verifications')}
					lists={tracked ? [['requested_lost_items', 'Lost items', units.filter(row => USABLE.includes(state(row)))], ['await_lost_items', 'Lost items that were not received', units.filter(row => state(row) === 'await stock')]] : []} />
			)}
			{action === 'edit' && (
				<FormDialog title="Edit Product" {...common} columns={(['name', 'details', 'audit_archive'] as const).map(name => stock.column(name))} initial={Object.fromEntries((['name', 'details', 'audit_archive'] as const).map(name => [name, stock.value(product, name)]))}
					submit={(values, key) => api('PATCH', `/api/inventory/products/${id}`, { idempotency_key: key, details: null, ...values })} />
			)}
			{(action === 'reserve' || action === 'release') && (
				<FormDialog title={action === 'reserve' ? 'Reserve' : 'Release'} submitLabel="OK" {...common} columns={[]} extra={{ stock_config: id, items: selected }} submit={post(action === 'reserve' ? 'reservations' : 'reservations/release')}>
					<Typography>{selected.length} item(s) selected.</Typography>
				</FormDialog>
			)}
		</div>
	);
}

function ItemTable({ label, items, rows, selected, onChange }: { label: string; items: Bound<'trade_unique_item'>; rows: readonly Row[]; selected: readonly string[]; onChange(selected: readonly string[]): void }) {
	const { enums } = useSession();
	const [status, date] = [items.column('status'), items.column('buying_date')];
	return (
		<Table size="small" aria-label={label}>
			<TableHead><TableRow><TableCell padding="checkbox" /><TableCell>UUID</TableCell><TableCell>{titleOf(status)}</TableCell><TableCell>{titleOf(date)}</TableCell></TableRow></TableHead>
			<TableBody>
				{rows.map(row => (
					<TableRow key={row.uuid} data-row={row.uuid}>
						<TableCell padding="checkbox"><Checkbox slotProps={{ input: { 'aria-label': `Select ${row.uuid}` } }} checked={selected.includes(row.uuid)} onChange={event => onChange(event.target.checked ? [...selected, row.uuid] : selected.filter(uuid => uuid !== row.uuid))} /></TableCell>
						<TableCell>{row.uuid}</TableCell>
						<TableCell>{formatValue(status, items.value(row, 'status'), enums)}</TableCell>
						<TableCell>{formatValue(date, items.value(row, 'buying_date'), enums)}</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}

interface SelectionDialogProps {
	readonly title: string;
	readonly columns: readonly Column[];
	readonly items: Bound<'trade_unique_item'>;
	readonly product: string;
	readonly lists: readonly (readonly [string, string, readonly Row[]])[];
	readonly known: Readonly<Record<string, string>>;
	submit(values: Record<string, unknown>, key: string): Promise<unknown>;
	onDone(): void;
	onClose(): void;
}

/** A dialog that can also select items; an empty selection is not sent. */
function SelectionDialog({ items, product, lists, ...dialog }: SelectionDialogProps) {
	const [chosen, setChosen] = useState<Readonly<Record<string, readonly string[]>>>({});
	const extra = Object.fromEntries(Object.entries(chosen).filter(([, uuids]) => uuids.length > 0));
	return (
		<FormDialog {...dialog} extra={{ stock_config: product, ...extra }}>
			{lists.map(([name, label, rows]) => (
				<div key={name}>
					<Typography variant="subtitle2">{label}</Typography>
					<ItemTable label={label} items={items} rows={rows} selected={chosen[name] ?? []} onChange={uuids => setChosen(current => ({ ...current, [name]: uuids }))} />
				</div>
			))}
		</FormDialog>
	);
}
