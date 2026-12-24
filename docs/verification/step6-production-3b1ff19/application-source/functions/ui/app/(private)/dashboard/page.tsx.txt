'use client';

import { Alert, Button, Paper, Typography } from '@mui/material';
import { useCallback, useEffect, useState } from 'react';
import Markdown from 'react-markdown';
import { errorText, FormDialog } from '../../../application/dialogs';
import { registryIds } from '../../../application/registryIds';
import { useSession } from '../../../application/session';

interface Message {
	readonly uuid: string;
	readonly body_markdown: string;
	readonly author_name: string;
	readonly created_at: string;
}

export default function DashboardPage() {
	const { api, user, tables } = useSession();
	const [message, setMessage] = useState<Message>();
	const [posting, setPosting] = useState(false);
	const [failure, setFailure] = useState('');
	const load = useCallback(() => api<Message | undefined>('GET', '/api/dashboard/latest').then(setMessage, error => setFailure(errorText(error))), [api]);
	useEffect(() => { load(); }, [load]);
	const body = tables.find(table => table.uuid === registryIds.dashboard.table)?.columns.find(column => column.uuid === registryIds.dashboard.columns.body_markdown);
	return (
		<div className="flex flex-col gap-4">
			{failure && <Alert severity="error">{failure}</Alert>}
			{user.auth_role === 'admin' && <Button variant="outlined" className="self-start" onClick={() => setPosting(true)}>Post</Button>}
			{message ? (
				<Paper variant="outlined" className="p-4" component="article">
					{/* raw HTML is not rendered; only http / https links stay links */}
					<Markdown urlTransform={url => /^https?:\/\//i.test(url) ? url : ''}>{message.body_markdown}</Markdown>
					<Typography variant="caption">{message.author_name} - {new Date(message.created_at).toLocaleString()}</Typography>
				</Paper>
			) : <Typography>No message.</Typography>}
			{posting && body && (
				<FormDialog title="Post" columns={[{ ...body, name: 'body_markdown' }]} submitLabel="Post" onClose={() => setPosting(false)}
					submit={(values, key) => api('POST', '/api/dashboard', { idempotency_key: key, ...values })} onDone={() => { setPosting(false); load(); }} />
			)}
		</div>
	);
}
