/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Filter (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Data Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, FunctionPrimitiveError, requireValueOfKind, CompareOperator, compareOperators, requireRecords, requireDataField, requireDataScalar, dataCompare, recordsInput, dataMatchParameters, jsonOutput } from './support.js';

/**
 * Filter: `output = the records whose field satisfies op against value` (original order, detached).
 * `Filter(op)`, `Evaluate(records, field, value) -> json`; op is one of eq | ne | lt | le | gt | ge.
 */
export class Filter {

	private readonly _op: CompareOperator;

	constructor(op: unknown) {
		if (typeof op !== 'string' || !compareOperators.includes(op)) {
			throw new FunctionPrimitiveError(`filter: op ${JSON.stringify(op) ?? String(op)} must be one of ${compareOperators.join(' | ')}`);
		}
		this._op = op as CompareOperator;
	}

	evaluate(records: unknown, field: unknown, value: unknown): unknown {
		const rows = requireRecords(records, 'filter');
		const key = requireDataField(field, 'filter');
		const scalar = requireDataScalar(value, 'filter');
		return requireValueOfKind('json', rows.filter(record => dataCompare(this._op, record, key, scalar)), 'filter: output');
	}
}

export const filterDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'filter',
	executor: 'Filter',
	formula: 'output = the records whose field satisfies op against value (original order)',
	signature: 'Filter(op); Evaluate(records, field, value) -> json',
	input: recordsInput,
	constructor: Object.freeze([Object.freeze({ name: 'op', kind: 'text', default: CompareOperator.Eq })]),
	parameters: dataMatchParameters,
	output: jsonOutput,
});

/** Evaluates a Filter with the Registry-shaped arguments; an absent op takes "eq" and an absent value null. */
export function evaluateFilter(values: PrimitiveArguments): unknown {
	return new Filter(values.op === undefined ? CompareOperator.Eq : values.op).evaluate(values.records, values.field, values.value);
}

/** The Code Primitive of `Filter` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const filterImplementation: IPrimitiveImplementation = Object.freeze({
	definition: filterDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateFilter(args),
});
