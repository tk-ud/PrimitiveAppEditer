/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Aggregate (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Data Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, FunctionPrimitiveError, requireFiniteDouble, doubleOrDefault, requireRecords, requireDataField, fieldOf, doubleOf, recordsInput, doubleOutput } from './support.js';

export const enum AggregateOperator {
	Count = 'count',
	Sum = 'sum',
	Min = 'min',
	Max = 'max',
	Average = 'average',
}

export const aggregateOperators: readonly string[] = Object.freeze([AggregateOperator.Count, AggregateOperator.Sum, AggregateOperator.Min, AggregateOperator.Max, AggregateOperator.Average]);

/**
 * Aggregate: count = number of records; sum = total of the field values (0 when empty); min / max / average of the
 * field values (`empty` when empty). `Aggregate(op)`, `Evaluate(records, field, empty) -> double`. For every op
 * except count the field is required and a record whose field value is not a finite number fails Evaluate.
 */
export class Aggregate {

	private readonly _op: AggregateOperator;

	constructor(op: unknown) {
		if (typeof op !== 'string' || !aggregateOperators.includes(op)) {
			throw new FunctionPrimitiveError(`aggregate: op ${JSON.stringify(op) ?? String(op)} must be one of ${aggregateOperators.join(' | ')}`);
		}
		this._op = op as AggregateOperator;
	}

	evaluate(records: unknown, field: unknown, empty: number): number {
		const rows = requireRecords(records, 'aggregate');
		if (typeof field !== 'string') {
			throw new FunctionPrimitiveError('aggregate: field must be text');
		}
		const bound = requireFiniteDouble(empty, 'aggregate: empty');
		if (this._op === AggregateOperator.Count) {
			return rows.length;
		}
		const key = requireDataField(field, `aggregate (${this._op})`);
		const values = rows.map((record, index) => {
			const member = fieldOf(record, key);
			if (!member.present || typeof member.value !== 'number' || !Number.isFinite(member.value)) {
				throw new FunctionPrimitiveError(`aggregate (${this._op}): records[${index}].${key} must be a finite number`);
			}
			return member.value;
		});
		let result: number;
		switch (this._op) {
			case AggregateOperator.Sum:
				result = values.reduce((total, value) => total + value, 0);
				break;
			case AggregateOperator.Min:
				result = values.length === 0 ? bound : Math.min(...values);
				break;
			case AggregateOperator.Max:
				result = values.length === 0 ? bound : Math.max(...values);
				break;
			case AggregateOperator.Average:
				result = values.length === 0 ? bound : values.reduce((total, value) => total + value, 0) / values.length;
				break;
		}
		if (!Number.isFinite(result)) {
			throw new FunctionPrimitiveError(`aggregate (${this._op}): result ${String(result)} is not finite`);
		}
		return result;
	}
}

export const aggregateDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'aggregate',
	executor: 'Aggregate',
	formula: 'count = length(records); sum = total of field (0 when empty); min / max / average of field (empty when empty)',
	signature: 'Aggregate(op); Evaluate(records, field, empty) -> double',
	input: recordsInput,
	constructor: Object.freeze([Object.freeze({ name: 'op', kind: 'text', default: AggregateOperator.Count })]),
	parameters: Object.freeze([Object.freeze({ name: 'field', kind: 'text', default: '' }), doubleOf('empty', 0)]),
	output: doubleOutput,
});

/** Evaluates an Aggregate with the Registry-shaped arguments; absent op / field / empty take "count" / "" / 0. */
export function evaluateAggregate(values: PrimitiveArguments): number {
	return new Aggregate(values.op === undefined ? AggregateOperator.Count : values.op).evaluate(
		values.records,
		values.field === undefined ? '' : values.field,
		doubleOrDefault(values.empty, 0, 'aggregate: empty'),
	);
}

/** The Code Primitive of `Aggregate` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const aggregateImplementation: IPrimitiveImplementation = Object.freeze({
	definition: aggregateDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateAggregate(args),
});
