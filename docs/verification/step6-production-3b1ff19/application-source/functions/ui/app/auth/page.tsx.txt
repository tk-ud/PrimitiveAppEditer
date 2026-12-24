'use client';

import { Alert, Button, CssBaseline, Paper, StyledEngineProvider, TextField, Typography } from '@mui/material';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import '../../application/globals.css';
import { ApiError, send } from '../../application/client';

const FIELDS = {
	sign_in: [['name', 'Name', 'text'], ['pass', 'Password', 'password']],
	sign_up: [['name', 'Name', 'text'], ['pass', 'Password', 'password'], ['pass_confirm', 'Confirm Password', 'password']],
} as const;

export default function AuthPage() {
	const router = useRouter();
	const [mounted, setMounted] = useState(false);
	const [kind, setKind] = useState<keyof typeof FIELDS>('sign_in');
	const [values, setValues] = useState<Record<string, string>>({});
	const [failure, setFailure] = useState<ApiError>();
	const [busy, setBusy] = useState(false);
	useEffect(() => setMounted(true), []);

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setBusy(true);
		setFailure(undefined);
		const { name = '', pass = '', pass_confirm = '' } = values;
		try {
			if (kind === 'sign_up') {
				await send('POST', '/api/auth/sign-up', { body: { name, pass, pass_confirm } });
			}
			await send('POST', '/api/auth/sign-in', { body: { name, pass } });
			// /search restores the session from the refresh cookie; the access token never leaves the memory of a page
			router.replace('/search');
		} catch (error) {
			setFailure(error as ApiError);
			setBusy(false);
		}
	};
	if (!mounted) {
		return null;
	}
	return (
		<StyledEngineProvider injectFirst>
			<CssBaseline />
			<Paper component="main" className="mx-auto mt-24 w-96 p-8">
				<form onSubmit={submit} className="flex flex-col gap-4" noValidate>
					<Typography variant="h5" component="h1">{kind === 'sign_in' ? 'Sign In' : 'Create Account'}</Typography>
					{FIELDS[kind].map(([name, label, type]) => (
						<TextField key={name} name={name} label={label} type={type} value={values[name] ?? ''} autoComplete={type === 'password' ? (kind === 'sign_in' ? 'current-password' : 'new-password') : 'username'}
							error={Boolean(failure?.errors?.[name])} helperText={failure?.errors?.[name]?.join(' ')} onChange={event => setValues(current => ({ ...current, [name]: event.target.value }))} />
					))}
					{failure && <Alert severity="error">{failure.message}</Alert>}
					<Button type="submit" variant="contained" disabled={busy}>{kind === 'sign_in' ? 'Sign In' : 'Sign Up'}</Button>
					<Button onClick={() => { setKind(kind === 'sign_in' ? 'sign_up' : 'sign_in'); setFailure(undefined); }}>{kind === 'sign_in' ? 'New Account' : 'Back to Sign In'}</Button>
				</form>
			</Paper>
		</StyledEngineProvider>
	);
}
