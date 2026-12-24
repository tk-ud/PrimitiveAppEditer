'use client';

import { Alert, Button, Checkbox, FormControlLabel, Link, List, ListItem, ListItemText, TablePagination } from '@mui/material';
import { useCallback, useEffect, useState } from 'react';
import { query } from '../../../application/client';
import { errorText, FormDialog, MessageDialog } from '../../../application/dialogs';
import { field } from '../../../application/registry';
import { useSession } from '../../../application/session';
import { NOTIFICATIONS_CHANGED } from '../../../application/shell';

const PAGE = 50;

interface Notification {
	readonly uuid: string;
	readonly kind: string;
	readonly title: string;
	readonly body: string;
	readonly source_table_id: string | null;
	readonly source_uuid: string | null;
	readonly read_at: string | null;
	readonly created_at: string;
}

export default function NotificationsPage() {
	const { api, user } = useSession();
	const [unreadOnly, setUnreadOnly] = useState(false);
	const [page, setPage] = useState(0);
	const [result, setResult] = useState<{ data: Notification[]; total: number }>();
	const [announcing, setAnnouncing] = useState(false);
	const [message, setMessage] = useState('');
	const [failure, setFailure] = useState('');
	const load = useCallback(() => api<{ data: Notification[]; total: number }>('GET', `/api/notifications${query({ unread_only: unreadOnly, limit: PAGE, offset: page * PAGE })}`).then(setResult, error => setFailure(errorText(error))), [api, unreadOnly, page]);
	useEffect(() => { load(); }, [load]);
	const read = async (path: string) => {
		try {
			await api('POST', `/api/notifications/${path}`);
			window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
			await load();
		} catch (error) {
			setFailure(errorText(error));
		}
	};
	return (
		<div className="flex flex-col gap-4">
			<div className="flex gap-2">
				<FormControlLabel label="Unread only" control={<Checkbox checked={unreadOnly} onChange={event => { setUnreadOnly(event.target.checked); setPage(0); }} />} />
				<Button onClick={() => read('read-all')}>Mark All as Read</Button>
				{user.auth_role === 'admin' && <Button variant="outlined" onClick={() => setAnnouncing(true)}>New Announcement</Button>}
			</div>
			{failure && <Alert severity="error">{failure}</Alert>}
			<List>
				{result?.data.map(item => (
					<ListItem key={item.uuid} divider data-unread={!item.read_at} secondaryAction={!item.read_at && <Button onClick={() => read(`${item.uuid}/read`)}>Mark as Read</Button>}>
						<ListItemText primary={<span className={item.read_at ? undefined : 'font-bold'}>{item.title}</span>}
							secondary={<>{item.body}<br />{new Date(item.created_at).toLocaleString()} {item.source_table_id && item.source_uuid && <Link href={`/details${query({ table_id: item.source_table_id, id: item.source_uuid })}`} target="_blank" rel="noopener">Details</Link>}</>} />
					</ListItem>
				))}
			</List>
			{result && <TablePagination component="div" count={result.total} page={page} rowsPerPage={PAGE} rowsPerPageOptions={[PAGE]} onPageChange={(_, value) => setPage(value)} />}
			{announcing && (
				<FormDialog title="New Announcement" columns={[field('title', 'Title', 'text'), field('body', 'Body', 'text')]} submitLabel="Send" onClose={() => setAnnouncing(false)}
					submit={async (values, key) => { const sent = await api<{ count: number }>('POST', '/api/admin/announcements', { idempotency_key: key, ...values }); setMessage(`Sent to ${sent.count} users.`); }}
					onDone={() => { setAnnouncing(false); window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED)); load(); }} />
			)}
			{message && <MessageDialog text={message} onClose={() => setMessage('')} />}
		</div>
	);
}
