'use client';

import { AppBar, Badge, Button, CssBaseline, StyledEngineProvider, Toolbar } from '@mui/material';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { SessionProvider, useSession } from './session';

const NAVIGATION = [['Search', '/search'], ['Calendar', '/calendar'], ['Todo', '/todo'], ['Dashboard', '/dashboard'], ['Aggregate', '/aggregate'], ['Inventory', '/inventory']] as const;
const ADMINISTRATION = [['Registry', '/admin/registry'], ['Users', '/admin/users']] as const;
const POLL_INTERVAL = 30_000;

/** Raised by the notifications page after it marked something as read. */
export const NOTIFICATIONS_CHANGED = 'pae-notifications-changed';

export function Shell({ children }: { children: ReactNode }) {
	const [mounted, setMounted] = useState(false);
	useEffect(() => setMounted(true), []);
	return mounted ? (
		<StyledEngineProvider injectFirst>
			<CssBaseline />
			<SessionProvider>
				<Header />
				<main className="mx-auto max-w-6xl p-4"><Suspense><Guard>{children}</Guard></Suspense></main>
			</SessionProvider>
		</StyledEngineProvider>
	) : null;
}

/** /admin is only for administrators (the API enforces the same policy). */
function Guard({ children }: { children: ReactNode }) {
	const { user } = useSession();
	const router = useRouter();
	const denied = usePathname().startsWith('/admin') && user.auth_role !== 'admin';
	useEffect(() => {
		if (denied) {
			router.replace('/search');
		}
	}, [denied, router]);
	return denied ? null : <>{children}</>;
}

function Header() {
	const { user, api, signOut } = useSession();
	const path = usePathname();
	const [unread, setUnread] = useState(0);
	useEffect(() => {
		const poll = () => { api<{ count: number }>('GET', '/api/notifications/unread-count').then(result => setUnread(result.count), () => undefined); };
		poll();
		const timer = setInterval(poll, POLL_INTERVAL);
		window.addEventListener(NOTIFICATIONS_CHANGED, poll);
		return () => {
			clearInterval(timer);
			window.removeEventListener(NOTIFICATIONS_CHANGED, poll);
		};
	}, [api]);
	const items = [...NAVIGATION, ...(user.auth_role === 'admin' ? ADMINISTRATION : [])];
	return (
		<AppBar position="static">
			<Toolbar component="nav" className="flex flex-wrap gap-1">
				{items.map(([label, href]) => <Button key={href} component={Link} href={href} color="inherit" aria-current={path === href ? 'page' : undefined} variant={path === href ? 'outlined' : 'text'}>{label}</Button>)}
				<Button component={Link} href="/notifications" color="inherit"><Badge badgeContent={unread} color="error">Notifications</Badge></Button>
				<span className="ml-auto">{user.name}</span>
				<Button color="inherit" onClick={() => signOut()}>Sign Out</Button>
			</Toolbar>
		</AppBar>
	);
}
