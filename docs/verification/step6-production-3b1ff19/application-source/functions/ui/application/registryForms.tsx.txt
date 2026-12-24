'use client';

import { Button, Checkbox, Chip, FormControlLabel, FormHelperText, IconButton, MenuItem, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import { useState, type ReactNode } from 'react';
import { titleOf, type Column, type ColumnReference, type DtoEntry, type EnumEntry, type Metadata, type Relation, type SurfaceReference, type TableEntry } from './registry';
import { SpecEditor, type Spec } from './specEditor';

/** The complete Registry as the administration sees it (§7.4). */
export interface AdminRegistry {
	readonly tables: readonly TableEntry[];
	readonly dtos: readonly DtoEntry[];
	readonly enums: readonly EnumEntry[];
	readonly aggregates: readonly AggregateEntry[];
}

export interface AggregateEntry {
	readonly uuid: string;
	readonly index: number;
	readonly name: string;
	readonly label: string;
	readonly spec: Spec;
}

export type Errors = Readonly<Record<string, readonly string[]>>;

interface FormProps<T> {
	readonly value: T;
	readonly registry: AdminRegistry;
	readonly errors: Errors;
	onChange(value: T): void;
}

const KINDS = ['uuid', 'text', 'int', 'double', 'bool', 'date', 'timestamp', 'enum', 'json', 'array'];
const ACCESS = ['all', 'admin', 'none'];
const ROLES: Readonly<Record<string, readonly string[]>> = { period_start: ['date', 'timestamp'], period_end: ['date', 'timestamp'], status: ['enum'], title: ['text'] };
const FLAGS = ['not_null', 'unique', 'writable', 'searchable'] as const;

interface Option {
	readonly value: string;
	readonly text: string;
}
const plain = (values: readonly string[]): Option[] => values.map(value => ({ value, text: value }));
const entries = (values: readonly { readonly uuid: string; readonly name: string; readonly label: string }[]): Option[] => values.map(entry => ({ value: entry.uuid, text: titleOf(entry) }));

export function Choice({ label, value, options, optional, error, onChange }: { label: string; value: string; options: readonly Option[]; optional?: boolean; error?: readonly string[]; onChange(value: string): void }) {
	return (
		<TextField select size="small" label={label} value={options.some(option => option.value === value) ? value : ''} className="min-w-32" error={Boolean(error)} helperText={error?.join(' ')} onChange={event => onChange(event.target.value)}>
			{optional && <MenuItem value="">(none)</MenuItem>}
			{options.map(option => <MenuItem key={option.value} value={option.value}>{option.text}</MenuItem>)}
		</TextField>
	);
}

const replace = <T,>(items: readonly T[], index: number, item: T): T[] => items.map((old, at) => at === index ? item : old);
const without = <T,>(items: readonly T[], index: number): T[] => items.filter((_, at) => at !== index);

function Section({ title, add, children }: { title: string; add?(): void; children: ReactNode }) {
	return (
		<section className="flex flex-col gap-2">
			<div className="flex items-center gap-2"><Typography variant="subtitle1" component="h3">{title}</Typography>{add && <Button size="small" onClick={add}>Add {title.replace(/s$/, '')}</Button>}</div>
			{children}
		</section>
	);
}

/** Messages of the paths that no input shows. */
export function OtherErrors({ errors, prefix = '' }: { errors: Errors; prefix?: string }) {
	return <>{Object.entries(errors).filter(([path]) => path.startsWith(prefix)).map(([path, messages]) => <FormHelperText key={path} error>{path}: {messages.join(' ')}</FormHelperText>)}</>;
}

export function TableForm({ value, registry, errors, onChange }: FormProps<TableEntry>) {
	const metadata = value.app_metadata;
	const change = (columns: readonly Column[]) => onChange({ ...value, columns });
	const setMetadata = (next: Metadata) => onChange({ ...value, app_metadata: next });
	const setRole = (role: string, column: string) => {
		const { [role]: _, ...rest } = metadata.roles ?? {};
		setMetadata({ ...metadata, roles: column ? { ...rest, [role]: column } : rest });
	};
	const remove = (index: number) => {
		const uuid = value.columns[index].uuid;
		const { [uuid]: _, ...exposures } = metadata.columns ?? {};
		onChange({ ...value, columns: without(value.columns, index), app_metadata: { ...metadata, columns: exposures, roles: Object.fromEntries(Object.entries(metadata.roles ?? {}).filter(([, column]) => column !== uuid)) } });
	};
	const add = () => change([...value.columns, { uuid: crypto.randomUUID(), index: Math.max(-1, ...value.columns.map(column => column.index)) + 1, name: '', label: '', kind: 'text', not_null: false, unique: false, writable: true, searchable: false, enum: null, element_kind: null }]);
	return (
		<>
			<Choice label="Schema" value={value.schema} options={plain(['items', 'logs'])} error={errors.schema} onChange={schema => onChange({ ...value, schema })} />
			<Section title="Columns" add={add}>
				<Table size="small" aria-label="Columns">
					<TableHead><TableRow>{['Name', 'Label', 'Kind', 'Enum / Element', ...FLAGS, 'Exposure', ''].map(text => <TableCell key={text}>{text}</TableCell>)}</TableRow></TableHead>
					<TableBody>
						{value.columns.map((column, index) => {
							const set = (next: Partial<Column>) => change(replace(value.columns, index, { ...column, ...next }));
							const path = `columns.${column.name}`;
							const enumerated = column.kind === 'enum' || column.element_kind === 'enum';
							return (
								<TableRow key={column.uuid} data-column={column.name}>
									<TableCell><TextField size="small" value={column.name} error={Boolean(errors[`${path}.name`])} helperText={errors[`${path}.name`]?.join(' ')} slotProps={{ htmlInput: { 'aria-label': `Column ${index + 1} name` } }} onChange={event => set({ name: event.target.value })} /></TableCell>
									<TableCell><TextField size="small" value={column.label} slotProps={{ htmlInput: { 'aria-label': `Column ${index + 1} label` } }} onChange={event => set({ label: event.target.value })} /></TableCell>
									<TableCell><Choice label="Kind" value={column.kind} options={plain(KINDS)} error={errors[`${path}.kind`]} onChange={kind => set({ kind, enum: null, element_kind: kind === 'array' ? 'text' : null })} /></TableCell>
									<TableCell>
										{column.kind === 'array' && <Choice label="Element" value={column.element_kind ?? ''} options={plain(KINDS.filter(kind => kind !== 'array' && kind !== 'json'))} error={errors[`${path}.element_kind`]} onChange={kind => set({ element_kind: kind, enum: null })} />}
										{enumerated && <Choice label="Enum" value={column.enum ?? ''} options={entries(registry.enums)} error={errors[`${path}.enum`]} onChange={id => set({ enum: id })} />}
									</TableCell>
									{FLAGS.map(flag => <TableCell key={flag}><Checkbox size="small" checked={column[flag]} slotProps={{ input: { 'aria-label': `${column.name} ${flag}` } }} onChange={event => set({ [flag]: event.target.checked })} /></TableCell>)}
									<TableCell><Choice label="Exposure" value={metadata.columns?.[column.uuid]?.exposure ?? 'all'} options={plain(['all', 'admin', 'hidden'])} onChange={exposure => setMetadata({ ...metadata, columns: { ...metadata.columns, [column.uuid]: { exposure } } })} /></TableCell>
									<TableCell><IconButton aria-label={`Remove Column ${column.name}`} onClick={() => remove(index)}><DeleteIcon /></IconButton></TableCell>
								</TableRow>
							);
						})}
					</TableBody>
				</Table>
				<OtherErrors errors={errors} prefix="columns" />
			</Section>
			<Section title="Metadata">
				<div className="flex flex-wrap gap-2">
					{(['read', 'write'] as const).map(name => <Choice key={name} label={`CRUD ${name}`} value={metadata.crud?.[name] ?? 'none'} options={plain(ACCESS)} onChange={access => setMetadata({ ...metadata, crud: { ...metadata.crud, [name]: access } })} />)}
					{Object.entries(ROLES).map(([role, kinds]) => <Choice key={role} label={role} optional value={metadata.roles?.[role] ?? ''} options={entries(value.columns.filter(column => kinds.includes(column.kind)))} error={errors[`app_metadata.roles.${role}`]} onChange={column => setRole(role, column)} />)}
				</div>
				<OtherErrors errors={errors} prefix="app_metadata" />
			</Section>
		</>
	);
}

const ROW_IDENTITY = 'uuid (row identity)';
const referenceValue = (reference: ColumnReference) => reference.row_identity ? ROW_IDENTITY : reference.column_uuid ?? '';
const toReference = (value: string): ColumnReference => value === ROW_IDENTITY ? { row_identity: true } : { column_uuid: value };

export function DtoForm({ value, registry, errors, onChange }: FormProps<DtoEntry>) {
	const columns = (id: string) => registry.tables.find(table => table.uuid === id)?.columns ?? [];
	const references = (id: string): Option[] => [{ value: ROW_IDENTITY, text: ROW_IDENTITY }, ...entries(columns(id))];
	const setRelation = (index: number, next: Partial<Relation>) => onChange({ ...value, relations: replace(value.relations, index, { ...value.relations[index], ...next }) });
	const joined = registry.tables.filter(table => table.uuid === value.main_table || value.relations.some(relation => relation.join_table === table.uuid));
	const surfaces: Option[] = joined.flatMap(table => table.columns.map(column => ({ value: `${table.uuid}/${column.uuid}`, text: `${titleOf(table)}: ${titleOf(column)}` })));
	const setSurface = (search_surface: readonly SurfaceReference[]) => onChange({ ...value, search_surface });
	return (
		<>
			<Choice label="Main Table" value={value.main_table} options={entries(registry.tables)} error={errors.main_table} onChange={main_table => onChange({ ...value, main_table })} />
			<Section title="Relations" add={() => onChange({ ...value, relations: [...value.relations, { join_table: '', main_column: { row_identity: true }, join_column: { row_identity: true }, relation_type: 'left' }] })}>
				{value.relations.map((relation, index) => (
					<div key={index} className="flex flex-wrap gap-2">
						<Choice label="Join Table" value={relation.join_table} options={entries(registry.tables)} onChange={join_table => setRelation(index, { join_table })} />
						<Choice label="Main Column" value={referenceValue(relation.main_column)} options={references(value.main_table)} onChange={column => setRelation(index, { main_column: toReference(column) })} />
						<Choice label="Join Column" value={referenceValue(relation.join_column)} options={references(relation.join_table)} onChange={column => setRelation(index, { join_column: toReference(column) })} />
						<Choice label="Type" value={relation.relation_type} options={plain(['inner', 'left', 'right', 'full'])} onChange={relation_type => setRelation(index, { relation_type })} />
						<IconButton aria-label="Remove Relation" onClick={() => onChange({ ...value, relations: without(value.relations, index) })}><DeleteIcon /></IconButton>
					</div>
				))}
				<OtherErrors errors={errors} prefix="relations" />
			</Section>
			<Section title="Search Surface">
				<div className="flex flex-wrap items-center gap-2">
					{value.search_surface.map((item, index) => <Chip key={index} label={surfaces.find(option => option.value === `${item.table_id}/${item.column_uuid}`)?.text ?? item.column_uuid} onDelete={() => setSurface(without(value.search_surface, index))} />)}
					<Choice label="Add Column" value="" options={surfaces} onChange={text => setSurface([...value.search_surface, { table_id: text.split('/')[0], column_uuid: text.split('/')[1] }])} />
				</div>
				<OtherErrors errors={errors} prefix="search_surface" />
			</Section>
			<FormControlLabel label="Calendar / Todo" control={<Checkbox checked={value.calendar_todo_rendering} onChange={event => onChange({ ...value, calendar_todo_rendering: event.target.checked })} />} />
			<OtherErrors errors={errors} prefix="calendar_todo_rendering" />
		</>
	);
}

export function EnumForm({ value, errors, onChange }: FormProps<EnumEntry>) {
	const [tag, setTag] = useState('');
	return (
		<>
			<Section title="Values" add={() => onChange({ ...value, values: [...value.values, { value: '', label: '' }] })}>
				{value.values.map((item, index) => (
					<div key={index} className="flex gap-2">
						<TextField size="small" label={`Value ${index + 1}`} value={item.value} error={Boolean(errors[`values[${index}].value`])} helperText={errors[`values[${index}].value`]?.join(' ')} onChange={event => onChange({ ...value, values: replace(value.values, index, { ...item, value: event.target.value }) })} />
						<TextField size="small" label={`Label ${index + 1}`} value={item.label} onChange={event => onChange({ ...value, values: replace(value.values, index, { ...item, label: event.target.value }) })} />
						<IconButton aria-label="Remove Value" onClick={() => onChange({ ...value, values: without(value.values, index) })}><DeleteIcon /></IconButton>
					</div>
				))}
			</Section>
			<Section title="Group Tags">
				<div className="flex flex-wrap items-center gap-2">
					{value.group_tags.map((item, index) => <Chip key={index} label={item} onDelete={() => onChange({ ...value, group_tags: without(value.group_tags, index) })} />)}
					<TextField size="small" label="New Tag" value={tag} onChange={event => setTag(event.target.value)} />
					<Button disabled={!tag || value.group_tags.includes(tag)} onClick={() => { onChange({ ...value, group_tags: [...value.group_tags, tag] }); setTag(''); }}>Add Tag</Button>
				</div>
			</Section>
		</>
	);
}

export function AggregateForm({ value, errors, onChange }: FormProps<AggregateEntry>) {
	const own = Object.fromEntries(Object.entries(errors).filter(([path]) => /^(spec|target|measures|group_by|period)/.test(path)));
	return <SpecEditor spec={value.spec} errors={own} onChange={spec => onChange({ ...value, spec })} />;
}
