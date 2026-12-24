'use client';

import { Button, Checkbox, Chip, FormControlLabel, FormHelperText, MenuItem, TextField, Typography } from '@mui/material';
import { useState, type KeyboardEvent } from 'react';
import { formatScalar, titleOf, type Column, type EnumEntry } from './registry';

/** What an input holds while it is edited: a text, a boolean or the finished elements of an array. */
export type Draft = string | boolean | readonly unknown[] | null;

const pad = (value: number) => String(value).padStart(2, '0');
export const localDate = (date: Date): string => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const localDateTime = (date: Date): string => `${localDate(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;

export function toDraft(column: Column, value: unknown): Draft {
	if (value === null || value === undefined) {
		return column.kind === 'array' ? [] : column.kind === 'bool' ? (column.not_null ? false : null) : '';
	}
	switch (column.kind) {
		case 'bool': return value as boolean;
		case 'array': return value as unknown[];
		case 'json': return JSON.stringify(value, null, 2);
		case 'timestamp': return localDateTime(new Date(String(value)));
		default: return String(value);
	}
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Text -> JSON value of the kind, or a message. */
function parseScalar(kind: string, text: string): { value?: unknown; error?: string } {
	switch (kind) {
		case 'uuid': return UUID.test(text.trim()) ? { value: text.trim() } : { error: 'Must be a UUID.' };
		case 'int': return /^-?\d+$/.test(text.trim()) ? { value: Number(text) } : { error: 'Must be a whole number.' };
		case 'double': return Number.isFinite(Number(text)) ? { value: Number(text) } : { error: 'Must be a number.' };
		case 'timestamp': return Number.isNaN(Date.parse(text)) ? { error: 'Must be a date and time.' } : { value: new Date(text).toISOString() };
		case 'json':
			try {
				return { value: JSON.parse(text) };
			} catch {
				return { error: 'Must be valid JSON.' };
			}
		default: return { value: text };
	}
}

export function fromDraft(column: Column, draft: Draft): { value?: unknown; error?: string } {
	if (column.kind === 'bool') {
		return { value: draft ?? (column.not_null ? false : null) };
	}
	if (draft === null || draft === '' || Array.isArray(draft) && draft.length === 0 && !column.not_null) {
		return column.not_null ? { error: 'A value is required.' } : { value: null };
	}
	return Array.isArray(draft) ? { value: draft } : parseScalar(column.kind, String(draft));
}

/** Every field of a form: the JSON values, or the messages by column name. */
export function readForm(columns: readonly Column[], drafts: Readonly<Record<string, Draft>>): { values: Record<string, unknown>; errors: Record<string, readonly string[]> } {
	const values: Record<string, unknown> = {};
	const errors: Record<string, readonly string[]> = {};
	for (const column of columns) {
		const { value, error } = fromDraft(column, drafts[column.name] ?? toDraft(column, null));
		if (error) {
			errors[column.name] = [error];
		} else if (value !== null && value !== undefined) {
			values[column.name] = value;
		}
	}
	return { values, errors };
}

interface KindFieldProps {
	readonly column: Column;
	readonly draft: Draft;
	readonly enums: readonly EnumEntry[];
	readonly error?: readonly string[];
	readonly disabled?: boolean;
	onChange(draft: Draft): void;
	onEnter?(): void;
}

const INPUT_TYPES: Readonly<Record<string, string>> = { int: 'number', double: 'number', date: 'date', timestamp: 'datetime-local' };

/** Component Dispatch by kind (§11). */
export function KindField({ column, draft, enums, error, disabled, onChange, onEnter }: KindFieldProps) {
	const label = titleOf(column);
	const message = error?.join(' ');
	const onKeyUp = (event: KeyboardEvent) => {
		if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
			onEnter?.();
		}
	};
	if (column.kind === 'bool') {
		return (
			<div>
				<FormControlLabel label={label} disabled={disabled} control={<Checkbox name={column.name} checked={draft === true} onChange={event => onChange(event.target.checked)} onKeyUp={onKeyUp} />} />
				{message && <FormHelperText error>{message}</FormHelperText>}
			</div>
		);
	}
	if (column.kind === 'array') {
		return <ArrayField column={column} items={Array.isArray(draft) ? draft : []} enums={enums} message={message} disabled={disabled} onChange={onChange} />;
	}
	const common = {
		label, name: column.name, value: typeof draft === 'string' ? draft : '', required: column.not_null, disabled, error: Boolean(message), helperText: message, fullWidth: true, size: 'small' as const,
	};
	if (column.kind === 'enum') {
		return (
			<TextField {...common} select onChange={event => onChange(event.target.value)}>
				{!column.not_null && <MenuItem value="">(none)</MenuItem>}
				{enums.find(entry => entry.uuid === column.enum)?.values.map(entry => <MenuItem key={entry.value} value={entry.value}>{entry.label || entry.value}</MenuItem>)}
			</TextField>
		);
	}
	const type = INPUT_TYPES[column.kind] ?? 'text';
	return (
		<TextField {...common} type={type} multiline={column.kind === 'json'} minRows={column.kind === 'json' ? 3 : undefined} onChange={event => onChange(event.target.value)}
			onKeyUp={column.kind === 'json' ? undefined : onKeyUp}
			slotProps={{ inputLabel: type === 'date' || type === 'datetime-local' ? { shrink: true } : undefined, htmlInput: { step: column.kind === 'double' ? 'any' : type === 'datetime-local' ? 1 : undefined } }} />
	);
}

function ArrayField({ column, items, enums, message, disabled, onChange }: { column: Column; items: readonly unknown[]; enums: readonly EnumEntry[]; message?: string; disabled?: boolean; onChange(draft: Draft): void }) {
	const element: Column = { ...column, kind: column.element_kind ?? 'text', element_kind: null, not_null: true, label: `${titleOf(column)} element` };
	const [draft, setDraft] = useState<Draft>(toDraft(element, null));
	const [error, setError] = useState<string>();
	const add = () => {
		const result = fromDraft(element, draft);
		setError(result.error);
		if (!result.error) {
			onChange([...items, result.value]);
			setDraft(toDraft(element, null));
		}
	};
	return (
		<div role="group" aria-label={titleOf(column)}>
			<Typography variant="caption">{titleOf(column)}{column.not_null ? ' *' : ''}</Typography>
			<div className="flex flex-wrap gap-1 pb-2">
				{items.map((item, index) => <Chip key={index} size="small" label={formatScalar(element.kind, column.enum, item, enums)} disabled={disabled} onDelete={() => onChange(items.filter((_, at) => at !== index))} />)}
			</div>
			<div className="flex items-start gap-2">
				<KindField column={element} draft={draft} enums={enums} error={error ? [error] : undefined} disabled={disabled} onChange={setDraft} onEnter={add} />
				<Button onClick={add} disabled={disabled}>Add</Button>
			</div>
			{message && <FormHelperText error>{message}</FormHelperText>}
		</div>
	);
}
