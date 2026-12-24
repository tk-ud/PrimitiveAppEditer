import { API_BASE } from '../lib/api';

export interface User {
	readonly uuid: string;
	readonly name: string;
	readonly auth_role: string;
	readonly business_role: string;
}

export interface Session {
	readonly access_token: string;
	readonly expires_at: string;
	readonly user: User;
}

/** A ProblemDetails answer (§15). The UI branches on `code`, never on the texts. */
export class ApiError extends Error {
	constructor(readonly status: number, readonly code: string, detail: string, readonly errors: Readonly<Record<string, readonly string[]>>) {
		super(detail);
	}
}

export async function send<T>(method: string, path: string, options: { token?: string; body?: unknown; cookie?: boolean } = {}): Promise<T> {
	const headers: Record<string, string> = {};
	if (options.body !== undefined) {
		headers['Content-Type'] = 'application/json';
	}
	if (options.token) {
		headers.Authorization = `Bearer ${options.token}`;
	}
	if (options.cookie) {
		headers['X-CSRF-Protection'] = '1';
	}
	let response: Response;
	try {
		response = await fetch(`${API_BASE}${path}`, {
			method, headers, cache: 'no-store', credentials: path.startsWith('/api/auth/') ? 'include' : 'omit',
			body: options.body === undefined ? undefined : JSON.stringify(options.body),
		});
	} catch {
		throw new ApiError(0, 'network_error', 'The server cannot be reached. Try again.', {});
	}
	if (!response.ok) {
		const problem = await response.json().catch(() => ({}));
		throw new ApiError(response.status, problem.code ?? 'internal_error', problem.detail ?? 'The request failed.', problem.errors ?? {});
	}
	return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

/** Query string without the empty values. */
export function query(values: Readonly<Record<string, string | number | boolean | undefined | null>>): string {
	const parameters = new URLSearchParams();
	for (const [key, value] of Object.entries(values)) {
		if (value !== undefined && value !== null && value !== '' && value !== false) {
			parameters.set(key, String(value));
		}
	}
	return `?${parameters}`;
}

/**
 * The idempotency key of one dialog / edit (§8): created when it opens and kept for every resend of the same request.
 * A corrected request is another request (its request_hash differs), so it gets a new key.
 */
export class RequestKey {
	private key = crypto.randomUUID();
	private sent: string | undefined;

	for(request: unknown): string {
		const text = JSON.stringify(request);
		if (this.sent !== undefined && this.sent !== text) {
			this.key = crypto.randomUUID();
		}
		this.sent = text;
		return this.key;
	}
}
