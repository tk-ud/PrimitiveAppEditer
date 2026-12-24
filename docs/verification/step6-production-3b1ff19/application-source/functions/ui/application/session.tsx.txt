'use client';

import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError, send, type Session, type User } from './client';
import type { DtoEntry, EnumEntry, TableEntry } from './registry';

interface Registry {
	readonly tables: readonly TableEntry[];
	readonly dtos: readonly DtoEntry[];
	readonly enums: readonly EnumEntry[];
}

interface SessionContext extends Registry {
	readonly user: User;
	api<T>(method: string, path: string, body?: unknown): Promise<T>;
	reloadRegistry(): Promise<void>;
	signOut(): Promise<void>;
}

const Context = createContext<SessionContext | undefined>(undefined);

export function useSession(): SessionContext {
	const session = useContext(Context);
	if (!session) {
		throw new Error('No session.');
	}
	return session;
}

/** Only one tab rotates the refresh cookie at a time: a second use of the same token would end the session (§5.4). */
export function refreshSession(): Promise<Session> {
	return navigator.locks.request('pae-refresh', () => send<Session>('POST', '/api/auth/refresh', { cookie: true }));
}

/** Restores the session, keeps the access token in memory only and refreshes it 60 seconds before it expires (§5.6). */
export function SessionProvider({ children }: { children: ReactNode }) {
	const router = useRouter();
	const token = useRef('');
	const timer = useRef<ReturnType<typeof setTimeout>>();
	const pending = useRef<Promise<void>>();
	const [user, setUser] = useState<User>();
	const [registry, setRegistry] = useState<Registry>();
	const [failure, setFailure] = useState('');

	const refresh = useCallback((): Promise<void> => {
		pending.current ??= refreshSession().then(session => {
			token.current = session.access_token;
			setUser(session.user);
			clearTimeout(timer.current);
			timer.current = setTimeout(() => { refresh().catch(() => undefined); }, Math.max(1000, Date.parse(session.expires_at) - Date.now() - 60_000));
		}, error => {
			if (error instanceof ApiError && error.code !== 'network_error') {
				token.current = '';
				router.replace('/auth');
			}
			throw error;
		}).finally(() => { pending.current = undefined; });
		return pending.current;
	}, [router]);

	const api = useCallback(async <T,>(method: string, path: string, body?: unknown): Promise<T> => {
		try {
			return await send<T>(method, path, { token: token.current, body });
		} catch (error) {
			if (!(error instanceof ApiError) || error.code !== 'token_expired' && error.code !== 'unauthenticated') {
				throw error;
			}
			await refresh();
			return send<T>(method, path, { token: token.current, body });
		}
	}, [refresh]);

	const reloadRegistry = useCallback(async () => {
		const [tables, dtos, enums] = await Promise.all([
			api<{ data: TableEntry[] }>('GET', '/api/registry/tables'), api<{ data: DtoEntry[] }>('GET', '/api/registry/dtos'), api<{ data: EnumEntry[] }>('GET', '/api/registry/enums'),
		]);
		setRegistry({ tables: tables.data, dtos: dtos.data, enums: enums.data });
	}, [api]);

	useEffect(() => {
		refresh().then(reloadRegistry).catch(error => setFailure(error instanceof Error ? error.message : ''));
		return () => clearTimeout(timer.current);
	}, [refresh, reloadRegistry]);

	const signOut = useCallback(async () => {
		await navigator.locks.request('pae-refresh', () => send('POST', '/api/auth/sign-out', { cookie: true }));
		clearTimeout(timer.current);
		token.current = '';
		router.replace('/auth');
	}, [router]);

	const value = useMemo(() => user && registry && { user, ...registry, api, reloadRegistry, signOut }, [user, registry, api, reloadRegistry, signOut]);
	return value ? <Context.Provider value={value}>{children}</Context.Provider> : <p role="status">{failure || 'Loading...'}</p>;
}
