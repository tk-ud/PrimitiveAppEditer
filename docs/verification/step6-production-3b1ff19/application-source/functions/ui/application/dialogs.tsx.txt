'use client';

import { Alert, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material';
import { useState, type ReactNode } from 'react';
import { ApiError, RequestKey } from './client';
import { KindField, readForm, toDraft, type Draft } from './fields';
import type { Column } from './registry';
import { useSession } from './session';

/** The message of a failed request; `known` replaces the text for the codes a view explains itself. */
export function errorText(error: unknown, known: Readonly<Record<string, string>> = {}): string {
	return error instanceof ApiError ? known[error.code] ?? error.message : 'The operation failed.';
}

/** Field messages that belong to no visible input are shown with the general message. */
function otherErrors(errors: Readonly<Record<string, readonly string[]>>, columns: readonly Column[]): string[] {
	return Object.entries(errors).filter(([name]) => !columns.some(column => column.name === name)).map(([name, messages]) => `${name}: ${messages.join(' ')}`);
}

interface FormDialogProps {
	readonly title: string;
	readonly columns: readonly Column[];
	readonly initial?: Readonly<Record<string, unknown>>;
	readonly submitLabel?: string;
	readonly children?: ReactNode;
	readonly known?: Readonly<Record<string, string>>;
	/** Request values that the inputs do not hold (shown by `children`). */
	readonly extra?: Readonly<Record<string, unknown>>;
	submit(values: Record<string, unknown>, key: string): Promise<unknown>;
	onDone(): void;
	onClose(): void;
}

/** A dialog with one input per column; mount it to open it, so that every opening has its own idempotency key. */
export function FormDialog({ title, columns, initial, submitLabel = 'Save', children, known, extra, submit, onDone, onClose }: FormDialogProps) {
	const { enums } = useSession();
	const [key] = useState(() => new RequestKey());
	const [drafts, setDrafts] = useState<Record<string, Draft>>(() => Object.fromEntries(columns.map(column => [column.name, toDraft(column, initial?.[column.name])])));
	const [errors, setErrors] = useState<Readonly<Record<string, readonly string[]>>>({});
	const [message, setMessage] = useState('');
	const [busy, setBusy] = useState(false);

	const run = async () => {
		const form = readForm(columns, drafts);
		setErrors(form.errors);
		setMessage('');
		if (Object.keys(form.errors).length > 0) {
			return;
		}
		const values = { ...form.values, ...extra };
		setBusy(true);
		try {
			await submit(values, key.for(values));
			onDone();
		} catch (error) {
			const fields = error instanceof ApiError ? error.errors : {};
			setErrors(fields);
			setMessage([errorText(error, known), ...otherErrors(fields, columns)].join(' '));
		} finally {
			setBusy(false);
		}
	};
	return (
		<Dialog open onClose={onClose} fullWidth maxWidth="sm">
			<DialogTitle>{title}</DialogTitle>
			<DialogContent>
				<div className="flex flex-col gap-4 pt-2">
					{columns.map(column => <KindField key={column.uuid} column={column} draft={drafts[column.name]} enums={enums} error={errors[column.name]} disabled={busy} onChange={draft => setDrafts(current => ({ ...current, [column.name]: draft }))} />)}
					{children}
					{message && <Alert severity="error">{message}</Alert>}
				</div>
			</DialogContent>
			<DialogActions>
				<Button onClick={onClose} disabled={busy}>Cancel</Button>
				<Button variant="contained" onClick={run} disabled={busy}>{submitLabel}</Button>
			</DialogActions>
		</Dialog>
	);
}

/** A confirmation; mount it to open it (one idempotency key per opening). */
export function ConfirmDialog({ title, text, action, run, onDone, onClose }: { title: string; text: string; action: string; run(key: string): Promise<unknown>; onDone(): void; onClose(): void }) {
	const [key] = useState(() => new RequestKey());
	const [message, setMessage] = useState('');
	const [busy, setBusy] = useState(false);
	const confirm = async () => {
		setBusy(true);
		try {
			await run(key.for(null));
			onDone();
		} catch (error) {
			setMessage(errorText(error));
		} finally {
			setBusy(false);
		}
	};
	return (
		<Dialog open onClose={onClose}>
			<DialogTitle>{title}</DialogTitle>
			<DialogContent>
				<DialogContentText>{text}</DialogContentText>
				{message && <Alert severity="error">{message}</Alert>}
			</DialogContent>
			<DialogActions>
				<Button onClick={onClose} disabled={busy}>Cancel</Button>
				<Button color="error" variant="contained" onClick={confirm} disabled={busy}>{action}</Button>
			</DialogActions>
		</Dialog>
	);
}

export function MessageDialog({ text, onClose }: { text: string; onClose(): void }) {
	return (
		<Dialog open onClose={onClose}>
			<DialogContent><DialogContentText>{text}</DialogContentText></DialogContent>
			<DialogActions><Button onClick={onClose} autoFocus>OK</Button></DialogActions>
		</Dialog>
	);
}
