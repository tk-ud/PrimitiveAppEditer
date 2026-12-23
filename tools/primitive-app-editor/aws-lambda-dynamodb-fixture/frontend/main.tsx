/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - AWS Lambda / DynamoDB fixture, the static frontend (library.aws-lambda-dynamodb-release-fixture)
 *  Specification SSOT: docs/primitive-app-editor/AWS Lambda DynamoDB Library.md (10. external Build fixture)
 *
 *  Application code: gives the browser Host the Definition, the Initial State and the address of the backend, and draws the Renderer
 *  Bindings with the react Renderer. `libraries/` is the layout build.ts makes of the fetched Libraries.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { FrontendRuntimeHost } from 'libraries/hostLibrary/web/typescript/host.ts';
import { loadBrowserHost } from 'libraries/hostLibrary/web/typescript/load.ts';
import { createPersistenceTransport } from 'libraries/hostLibrary/web/typescript/persistence.ts';
import { linearImplementation } from 'libraries/primitiveLibrary/typescript/linear.ts';
import { loadImplementation } from 'libraries/primitiveLibrary/typescript/load.ts';
import { saveImplementation } from 'libraries/primitiveLibrary/typescript/save.ts';
import { GaugeRenderer } from 'libraries/rendererLibrary/presentation/react/gauge.tsx';
import { RendererCanvas } from 'libraries/rendererLibrary/presentation/react/support.tsx';
import definition from '../application.definition.json';
import initialState from '../initial-state.json';

const presentations = { Gauge: GaugeRenderer };

/** The rows of the Initial State belong to the Application: this one ships them with the page, as column name -> value. */
function readInitialRow({ table, row_uuid }: { readonly table: { readonly uuid: string; readonly columns: readonly { readonly uuid: string | null; readonly name: string }[] }; readonly row_uuid: string }) {
	const found = initialState.rows.find(({ table: uuid, row }) => uuid === table.uuid && row === row_uuid);
	const values: Record<string, unknown> | undefined = found?.values;
	return Promise.resolve(values && Object.fromEntries(table.columns.filter(({ uuid }) => uuid !== null && uuid in values).map(({ uuid, name }) => [name, values[uuid!]])));
}

function Canvas({ host }: { readonly host: FrontendRuntimeHost }) {
	const [state, setState] = useState(host.state);
	useEffect(() => host.onFrame(() => setState(host.state)), [host]);
	const items = definition.bindings.renderers.map(({ uuid, renderer, bindings }) => ({
		binding_uuid: uuid,
		executor: definition.renderers.find(candidate => candidate.uuid === renderer.uuid)!.executor,
		inputs: Object.fromEntries(Object.entries(bindings).map(([name, { address }]) =>
			[name, { value: state.entities.find(({ row_uuid }) => row_uuid === address.row_uuid)!.properties[address.column_uuid] }])),
	}));
	return <RendererCanvas items={items} presentations={presentations} host={{ resolveAsset: () => undefined }} />;
}

async function start() {
	// config.json is the only file that differs between two deployments of the site.
	const { api } = await (await fetch('config.json', { cache: 'no-store' })).json();
	// How a user signs in is the Application's choice; the fixture takes a token from the address.
	const token = new URLSearchParams(location.hash.slice(1)).get('token');
	return loadBrowserHost({
		definition,
		primitives: new Map([['Linear', linearImplementation], ['Load', loadImplementation], ['Save', saveImplementation]]),
		readInitialRow,
		persistence: createPersistenceTransport(api, token ? { headers: { Authorization: `Bearer ${token}` } } : undefined),
	});
}

const root = createRoot(document.getElementById('application')!);
start().then(host => {
	// For the E2E, which runs explicit frames; an Application calls host.start().
	Object.assign(globalThis, { primitiveHost: host });
	root.render(<Canvas host={host} />);
}, error => root.render(<p role={'alert'}>{String(error)}</p>));
