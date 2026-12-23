/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - AWS Lambda / DynamoDB fixture, the servers of the E2E (library.aws-lambda-dynamodb-release-fixture)
 *  Specification SSOT: docs/primitive-app-editor/AWS Lambda DynamoDB Library.md (4. Lambda Host: event source)
 *  The emulator has an Invoke API only. This stands in for what AWS puts in front of the function; it is not part of the Application.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';

export interface ILocalServer {
	readonly url: string;
	/** `<method> <path>` of the requests so far. */
	readonly requests: string[];
	close(): Promise<void>;
}

async function serve(listener: RequestListener): Promise<ILocalServer> {
	const requests: string[] = [];
	const server = createServer((request, response) => {
		requests.push(`${request.method} ${request.url}`);
		listener(request, response);
	});
	await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
	return {
		url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests,
		close: () => new Promise(resolve => {
			server.close(() => resolve());
			server.closeAllConnections();
		}),
	};
}

/** The only token of the E2E. */
export const TOKEN = 'e2e-token';

/** An HTTP API with CORS and a JWT authorizer that passes a request without a token on, so that the function refuses it. */
export function startGateway(invokeUrl: () => string): Promise<ILocalServer> {
	return serve(async (request, response) => {
		const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST' };
		if (request.method === 'OPTIONS') {
			response.writeHead(204, cors).end();
			return;
		}
		try {
			const chunks: Buffer[] = [];
			for await (const chunk of request) {
				chunks.push(chunk);
			}
			const { pathname, search } = new URL(request.url!, 'http://gateway');
			const http = { method: request.method, path: pathname, protocol: 'HTTP/1.1', sourceIp: '192.0.2.1', userAgent: request.headers['user-agent'] ?? '' };
			const event = {
				version: '2.0', routeKey: '$default', rawPath: pathname, rawQueryString: search.slice(1), headers: request.headers,
				requestContext: {
					accountId: '000000000000', apiId: 'e2e', domainName: 'e2e', http, requestId: randomUUID(), routeKey: '$default', stage: '$default',
					...(request.headers.authorization === `Bearer ${TOKEN}` ? { authorizer: { jwt: { claims: { sub: 'e2e-user' }, scopes: [] } } } : {}),
				},
				...(chunks.length > 0 ? { body: Buffer.concat(chunks).toString('base64') } : {}), isBase64Encoded: chunks.length > 0,
			};
			const answer = await (await fetch(`${invokeUrl()}/2015-03-31/functions/function/invocations`, { method: 'POST', body: JSON.stringify(event) })).json();
			if (typeof answer.statusCode !== 'number') {
				throw new Error(JSON.stringify(answer));
			}
			response.writeHead(answer.statusCode, { ...answer.headers, ...cors }).end(Buffer.from(answer.body ?? '', answer.isBase64Encoded ? 'base64' : 'utf8'));
		} catch (error) {
			response.writeHead(502, cors).end(String(error));
		}
	});
}

const types: Readonly<Record<string, string>> = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };

/** A static file host with another origin than the API. */
export function startSite(directory: string): Promise<ILocalServer> {
	return serve(async (request, response) => {
		const { pathname } = new URL(request.url!, 'http://site');
		const file = pathname === '/' ? 'index.html' : pathname.slice(1);
		try {
			const content = await readFile(join(directory, file));
			response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(content);
		} catch {
			response.writeHead(404).end();
		}
	});
}
