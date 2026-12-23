/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - AWS Lambda / DynamoDB fixture, its tables (library.aws-lambda-dynamodb-release-fixture)
 *  Specification SSOT: docs/primitive-app-editor/AWS Lambda DynamoDB Library.md (5.1 tables, 5.4 Application Row)
 *
 *  Usage: npm run create-tables
 *  Creates the three tables of tables.json and writes the rows of initial-state.json. The names, the region and the credentials come
 *  from the environment of the function; PrimitiveStorage__DynamoDb__ServiceUrl selects DynamoDB Local. An existing table is an error:
 *  nothing is changed or deleted.
 *--------------------------------------------------------------------------------------------*/

import { type AttributeDefinition, CreateTableCommand, DynamoDBClient, type KeySchemaElement, PutItemCommand, waitUntilTableExists } from '@aws-sdk/client-dynamodb';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const application = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (file: string) => JSON.parse(readFileSync(join(application, file), 'utf8'));

interface ITable {
	readonly table: string;
	/** The variable with the name of the table. */
	readonly configuration: string;
	readonly KeySchema: KeySchemaElement[];
	readonly AttributeDefinitions: AttributeDefinition[];
}

const { tables }: { readonly tables: readonly ITable[] } = read('libraries/storage-dynamodb-csharp/dynamodb/tables.json');
const names = new Map(tables.map(({ table, configuration }) => {
	const name = process.env[configuration];
	if (!name) {
		throw new Error(`${configuration} is not set`);
	}
	return [table, name];
}));

/** Canonical JSON text: keys in UTF-16 order, no white space. */
function canonical(value: unknown): string {
	if (Array.isArray(value)) {
		return `[${value.map(canonical).join(',')}]`;
	}
	return value && typeof value === 'object'
		? `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}`
		: JSON.stringify(value);
}

const client = new DynamoDBClient({ endpoint: process.env.PrimitiveStorage__DynamoDb__ServiceUrl || undefined });
for (const { table, KeySchema, AttributeDefinitions } of tables) {
	await client.send(new CreateTableCommand({ TableName: names.get(table), KeySchema, AttributeDefinitions, BillingMode: 'PAY_PER_REQUEST' }));
}
for (const name of names.values()) {
	await waitUntilTableExists({ client, minDelay: 1, maxWaitTime: 120 }, { TableName: name });
	console.log(`created ${name}`);
}
const { rows }: { readonly rows: readonly { readonly table: string; readonly row: string; readonly values: Readonly<Record<string, unknown>> }[] } = read('initial-state.json');
for (const { table, row, values } of rows) {
	const columns = Object.entries(values).map(([column, value]) => [column, { S: canonical(value) }] as const);
	await client.send(new PutItemCommand({ TableName: names.get('rows'), Item: { t: { S: table }, r: { S: row }, ...Object.fromEntries(columns) } }));
}
console.log(`wrote ${rows.length} rows`);
