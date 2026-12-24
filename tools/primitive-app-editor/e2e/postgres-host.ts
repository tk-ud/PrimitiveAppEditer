/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - throwaway PostgreSQL cluster of the generated C# tests (contract.ts, migration-check.ts). No Docker.
 *--------------------------------------------------------------------------------------------*/

import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';

export function freePort(): Promise<number> {
	return new Promise((resolvePort, reject) => {
		const server = createServer();
		server.once('error', reject);
		server.listen(0, '127.0.0.1', () => {
			const { port } = server.address() as { port: number };
			server.close(() => resolvePort(port));
		});
	});
}

/**
 * A throwaway PostgreSQL cluster from the host's PostgreSQL binaries (PAE_PG_BIN, else the newest /usr/lib/postgresql/<v>/bin, else
 * PATH): initdb (trust, 127.0.0.1 only) -> pg_ctl start -> database 'application'. As root the cluster runs as the 'postgres' user.
 */
export async function startPostgres(dir: string) {
	const versions = existsSync('/usr/lib/postgresql') ? readdirSync('/usr/lib/postgresql').filter(v => /^\d+$/.test(v)).sort((a, b) => Number(b) - Number(a)) : [];
	const bin = process.env.PAE_PG_BIN ?? (versions.length > 0 ? `/usr/lib/postgresql/${versions[0]}/bin` : '');
	const tool = (name: string) => bin ? join(bin, name) : name;
	const asRoot = process.getuid?.() === 0;
	// Only the server tools run as 'postgres' (initdb refuses root); psql is a TCP client and runs as the caller.
	const run = (name: string, args: string[]) => {
		const result = asRoot && name !== 'psql' ? spawnSync('runuser', ['-u', 'postgres', '--', tool(name), ...args], { encoding: 'utf8' }) : spawnSync(tool(name), args, { encoding: 'utf8' });
		if (result.status !== 0) { throw new Error(`${name} ${args.join(' ')} failed: ${result.stdout}${result.stderr}${result.error ?? ''}`); }
		return result.stdout;
	};
	mkdirSync(dir, { recursive: true });
	if (asRoot) { chmodSync(dirname(dir), 0o711); spawnSync('chown', ['postgres', dir]); }
	const data = join(dir, 'data');
	const port = await freePort();
	run('initdb', ['-D', data, '-U', 'application', '--auth=trust', '-E', 'UTF8', '--no-sync']);
	run('pg_ctl', ['-D', data, '-l', join(dir, 'postgres.log'), '-w', '-o', `-p ${port} -k ${dir} -c listen_addresses=127.0.0.1`, 'start']);
	const psql = (database: string, args: string[]) => run('psql', ['-h', '127.0.0.1', '-p', String(port), '-U', 'application', '-d', database, '-v', 'ON_ERROR_STOP=1', '-q', ...args]);
	psql('postgres', ['-c', 'CREATE DATABASE application']);
	return {
		connection: `Host=127.0.0.1;Port=${port};Database=application;Username=application;Password=unused`,
		psql: (args: string[]) => psql('application', args),
		stop: () => { try { run('pg_ctl', ['-D', data, '-m', 'immediate', 'stop']); } catch { /* already stopped */ } },
	};
}
