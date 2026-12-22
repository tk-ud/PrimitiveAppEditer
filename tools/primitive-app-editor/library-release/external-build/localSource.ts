/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - external Build fixture, local https source (library.release-distribution)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (10. external Build fixture, 6.2 source)
 *--------------------------------------------------------------------------------------------*/

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

export interface ILocalSource {
	/** The `source` of a Lock: `<source>/<tag>/<asset>` */
	readonly url: string;
	/** The certificate a client has to trust (NODE_EXTRA_CA_CERTS, curl --cacert). */
	readonly certificate: string;
	/** The paths answered so far, relative to the source. */
	readonly requests: readonly string[];
	close(): Promise<void>;
}

/** Serves `read(<tag>/<asset>)` on https://localhost with a certificate made for this run: a Lock source is always https. */
export async function startLocalSource(directory: string, read: (path: string) => Uint8Array | undefined): Promise<ILocalSource> {
	const key = join(directory, 'localhost.key');
	const certificate = join(directory, 'localhost.crt');
	execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost', '-keyout', key, '-out', certificate], { stdio: 'pipe' });
	const root = '/releases/download/';
	const requests: string[] = [];
	const server = createServer({ key: readFileSync(key), cert: readFileSync(certificate) }, (request, response) => {
		const path = request.url?.startsWith(root) ? request.url.slice(root.length) : '';
		requests.push(path);
		const bytes = read(path);
		response.writeHead(bytes ? 200 : 404).end(bytes);
	});
	await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, 'localhost', resolve));
	return {
		url: `https://localhost:${(server.address() as AddressInfo).port}${root.slice(0, -1)}`, certificate, requests,
		close: () => new Promise(resolve => {
			server.close(() => resolve());
			server.closeAllConnections();
		}),
	};
}
