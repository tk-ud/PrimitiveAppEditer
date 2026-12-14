/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Query (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Data Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, requireValueOfKind, requireRecords, requireDataField, requireDataScalar, dataEquals, noArguments, recordsInput, dataMatchParameters, jsonOutput } from './support.js';

/** Query: `output = the first record whose field eq value` (null when none). `Query()`, `Evaluate(records, field, value) -> json`. */
export class Query {

	evaluate(records: unknown, field: unknown, value: unknown): unknown {
		const rows = requireRecords(records, 'query');
		const key = requireDataField(field, 'query');
		const scalar = requireDataScalar(value, 'query');
		const found = rows.find(record => dataEquals(record, key, scalar));
		return found === undefined ? null : requireValueOfKind('json', found, 'query: record');
	}
}

export const queryDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'query',
	executor: 'Query',
	formula: 'output = the first record of records whose field eq value (null when none)',
	signature: 'Query(); Evaluate(records, field, value) -> json',
	input: recordsInput,
	constructor: noArguments,
	parameters: dataMatchParameters,
	output: jsonOutput,
});

/** Evaluates a Query with the Registry-shaped arguments (field has no default; an absent value takes null). */
export function evaluateQuery(values: PrimitiveArguments): unknown {
	return new Query().evaluate(values.records, values.field, values.value);
}

/** The Code Primitive of `Query` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const queryImplementation: IPrimitiveImplementation = Object.freeze({
	definition: queryDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateQuery(args),
});
