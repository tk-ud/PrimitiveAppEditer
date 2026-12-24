'use client';

import { IconButton, Typography } from '@mui/material';
import SaveIcon from '@mui/icons-material/Save';
import { useState } from 'react';
import { ApiError, RequestKey } from './client';
import { errorText } from './dialogs';
import { fromDraft, KindField, toDraft, type Draft } from './fields';
import { formatValue, titleOf, type Column, type Row, type TableEntry, type Values } from './registry';
import { useSession } from './session';

/** Nested JSON as a tree. */
function JsonTree({ value }: { value: unknown }) {
	if (value === null || value === undefined || typeof value !== 'object') {
		return <>{value === null || value === undefined ? '' : String(value)}</>;
	}
	return (
		<ul role="group" className="m-0 pl-6">
			{Object.entries(value).map(([key, item]) => <li key={key} role="treeitem"><strong>{key}</strong> <JsonTree value={item} /></li>)}
		</ul>
	);
}

/** The values of a row by table (§11 `tree`); with `edit`, the writable columns of the main table are inputs. */
export function RowTree({ row, tables, edit, onSaved }: { row: Row; tables: readonly TableEntry[]; edit?: boolean; onSaved?(): void }) {
	const { enums } = useSession();
	return (
		<ul role="tree" className="m-0 list-none p-0">
			{tables.map((table, index) => {
				const values = row.values[table.uuid];
				return (
					<li key={table.uuid} role="treeitem">
						<Typography variant="subtitle2" component="span">{titleOf(table)}</Typography>
						{values && (
							<ul role="group" className="m-0 flex list-none flex-col gap-1 pl-4">
								{table.columns.map(column => (
									<li key={column.uuid} role="treeitem" data-column={column.name}>
										{edit && index === 0 && column.writable
											? <EditableValue table={table} column={column} values={values} onSaved={onSaved} />
											: <Typography variant="body2" component="div"><strong>{titleOf(column)}</strong>: {column.kind === 'json' ? <JsonTree value={values[column.name]} /> : formatValue(column, values[column.name], enums)}</Typography>}
									</li>
								))}
							</ul>
						)}
					</li>
				);
			})}
		</ul>
	);
}

/** One value being edited: Enter (or the save button) sends only this column. */
function EditableValue({ table, column, values, onSaved }: { table: TableEntry; column: Column; values: Values; onSaved?(): void }) {
	const { api, enums } = useSession();
	const [key] = useState(() => new RequestKey());
	const [draft, setDraft] = useState<Draft>(() => toDraft(column, values[column.name]));
	const [error, setError] = useState<readonly string[]>();
	const save = async () => {
		const result = fromDraft(column, draft);
		setError(result.error ? [result.error] : undefined);
		if (result.error) {
			return;
		}
		const data = { [column.name]: result.value };
		try {
			await api('PATCH', `/api/crud/${values.uuid}`, { table_id: table.uuid, idempotency_key: key.for(data), data });
			onSaved?.();
		} catch (failure) {
			setError(failure instanceof ApiError && failure.errors[column.name] || [errorText(failure)]);
		}
	};
	return (
		<div className="flex items-start gap-1 pt-2">
			<div className="grow"><KindField column={column} draft={draft} enums={enums} error={error} onChange={setDraft} onEnter={save} /></div>
			<IconButton aria-label={`Save ${titleOf(column)}`} onClick={save}><SaveIcon /></IconButton>
		</div>
	);
}
