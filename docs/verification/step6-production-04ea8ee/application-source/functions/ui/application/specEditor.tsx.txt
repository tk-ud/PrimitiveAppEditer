'use client';

import { Button, FormHelperText, IconButton, MenuItem, TextField, Typography } from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import { members, titleOf, type SurfaceReference, type TableEntry } from './registry';
import { useSession } from './session';

/** Aggregate conditions (§14.2). */
export interface Spec {
	readonly target: { readonly table_id?: string; readonly dto_id?: string };
	readonly measures: readonly { readonly function: string; readonly column?: SurfaceReference }[];
	readonly group_by: readonly SurfaceReference[];
	readonly period: { readonly kind: string };
}

export const EMPTY_SPEC: Spec = { target: {}, measures: [{ function: 'count' }], group_by: [], period: { kind: 'business' } };

const FUNCTIONS = ['count', 'sum', 'avg', 'min', 'max'];
const KINDS: Readonly<Record<string, readonly string[]>> = { sum: ['int', 'double'], avg: ['int', 'double'], min: ['int', 'double', 'date', 'timestamp'], max: ['int', 'double', 'date', 'timestamp'] };
const GROUP_KINDS = ['uuid', 'text', 'int', 'bool', 'date', 'enum'];
const reference = (value?: SurfaceReference) => value ? `${value.table_id}/${value.column_uuid}` : '';
const parse = (value: string): SurfaceReference => ({ table_id: value.split('/')[0], column_uuid: value.split('/')[1] });

/** The tables a spec refers to. */
export function specTables(spec: Spec, tables: readonly TableEntry[], dtos: ReturnType<typeof useSession>['dtos']): TableEntry[] {
	const dto = dtos.find(entry => entry.uuid === spec.target.dto_id);
	const main = tables.find(entry => entry.uuid === (dto?.main_table ?? spec.target.table_id));
	return main ? members(tables, main, dto) : [];
}

function ColumnSelect({ label, value, kinds, tables, optional, onChange }: { label: string; value: string; kinds?: readonly string[]; tables: readonly TableEntry[]; optional?: boolean; onChange(value: string): void }) {
	const options = tables.flatMap(table => table.columns.filter(column => !kinds || kinds.includes(column.kind)).map(column => ({ key: `${table.uuid}/${column.uuid}`, text: `${titleOf(table)}: ${titleOf(column)}` })));
	return (
		<TextField select size="small" label={label} className="w-72" value={options.some(option => option.key === value) ? value : ''} onChange={event => onChange(event.target.value)}>
			{optional && <MenuItem value="">(rows)</MenuItem>}
			{options.map(option => <MenuItem key={option.key} value={option.key}>{option.text}</MenuItem>)}
		</TextField>
	);
}

export function SpecEditor({ spec, errors, onChange }: { spec: Spec; errors?: Readonly<Record<string, readonly string[]>>; onChange(spec: Spec): void }) {
	const { tables, dtos, user } = useSession();
	const targets = specTables(spec, tables, dtos);
	const messages = Object.entries(errors ?? {});
	return (
		<div className="flex flex-col gap-3" role="group" aria-label="Aggregate conditions">
			<div className="flex gap-3">
				<TextField select size="small" label="Target" className="w-72" value={spec.target.dto_id ? `dto/${spec.target.dto_id}` : spec.target.table_id ? `table/${spec.target.table_id}` : ''}
					onChange={event => { const [kind, id] = event.target.value.split('/'); onChange({ ...spec, target: kind === 'dto' ? { dto_id: id } : { table_id: id }, measures: [{ function: 'count' }], group_by: [] }); }}>
					{tables.map(entry => <MenuItem key={entry.uuid} value={`table/${entry.uuid}`}>{titleOf(entry)}</MenuItem>)}
					{dtos.map(entry => <MenuItem key={entry.uuid} value={`dto/${entry.uuid}`}>DTO: {titleOf(entry)}</MenuItem>)}
				</TextField>
				<TextField select size="small" label="Period" className="w-48" value={spec.period.kind} onChange={event => onChange({ ...spec, period: { kind: event.target.value } })}>
					<MenuItem value="business">Business period</MenuItem>
					{user.auth_role === 'admin' && <MenuItem value="created">Created</MenuItem>}
				</TextField>
			</div>
			<Typography variant="subtitle2">Measures</Typography>
			{spec.measures.map((measure, index) => {
				const change = (next: Spec['measures'][number]) => onChange({ ...spec, measures: spec.measures.map((item, at) => at === index ? next : item) });
				return (
					<div key={index} className="flex gap-3">
						<TextField select size="small" label="Function" className="w-32" value={measure.function} onChange={event => change({ function: event.target.value })}>{FUNCTIONS.map(name => <MenuItem key={name} value={name}>{name}</MenuItem>)}</TextField>
						<ColumnSelect label="Column" value={reference(measure.column)} kinds={KINDS[measure.function]} tables={targets} optional={measure.function === 'count'} onChange={value => change(value ? { ...measure, column: parse(value) } : { function: measure.function })} />
						<IconButton aria-label="Remove Measure" disabled={spec.measures.length === 1} onClick={() => onChange({ ...spec, measures: spec.measures.filter((_, at) => at !== index) })}><DeleteIcon /></IconButton>
					</div>
				);
			})}
			<Button className="self-start" onClick={() => onChange({ ...spec, measures: [...spec.measures, { function: 'count' }] })}>Add Measure</Button>
			<Typography variant="subtitle2">Groups</Typography>
			{spec.group_by.map((group, index) => (
				<div key={index} className="flex gap-3">
					<ColumnSelect label="Group" value={reference(group)} kinds={GROUP_KINDS} tables={targets} onChange={value => onChange({ ...spec, group_by: spec.group_by.map((item, at) => at === index ? parse(value) : item) })} />
					<IconButton aria-label="Remove Group" onClick={() => onChange({ ...spec, group_by: spec.group_by.filter((_, at) => at !== index) })}><DeleteIcon /></IconButton>
				</div>
			))}
			<Button className="self-start" onClick={() => onChange({ ...spec, group_by: [...spec.group_by, { table_id: '', column_uuid: '' }] })}>Add Group</Button>
			{messages.map(([path, texts]) => <FormHelperText key={path} error>{path}: {texts.join(' ')}</FormHelperText>)}
		</div>
	);
}
