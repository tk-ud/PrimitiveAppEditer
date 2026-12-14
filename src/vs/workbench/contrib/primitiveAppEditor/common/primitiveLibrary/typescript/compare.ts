/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Compare (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. State Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, FunctionPrimitiveError, requireFiniteDouble, doubleOrDefault, CompareOperator, compareOperators, doubleOf } from './support.js';

/**
 * Compare: `eq = |a - b| <= epsilon`, `ne = not eq`, `lt / le / gt / ge` = `a < b` / `a <= b` / `a > b` / `a >= b`
 * (epsilon acts on eq / ne only). `Compare(op)`, `Evaluate(a, b, epsilon) -> bool`; an op outside the enumeration or
 * `epsilon < 0` fails Evaluate.
 */
export class Compare {

	private readonly _op: CompareOperator;

	constructor(op: unknown) {
		if (typeof op !== 'string' || !compareOperators.includes(op)) {
			throw new FunctionPrimitiveError(`compare: op ${JSON.stringify(op) ?? String(op)} must be one of ${compareOperators.join(' | ')}`);
		}
		this._op = op as CompareOperator;
	}

	evaluate(a: number, b: number, epsilon: number): boolean {
		if (epsilon < 0) {
			throw new FunctionPrimitiveError(`compare: epsilon ${String(epsilon)} must not be negative`);
		}
		switch (this._op) {
			case CompareOperator.Eq: return Math.abs(a - b) <= epsilon;
			case CompareOperator.Ne: return !(Math.abs(a - b) <= epsilon);
			case CompareOperator.Lt: return a < b;
			case CompareOperator.Le: return a <= b;
			case CompareOperator.Gt: return a > b;
			case CompareOperator.Ge: return a >= b;
		}
	}
}

export const compareDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'compare',
	executor: 'Compare',
	formula: 'eq = |a - b| <= epsilon, ne = not eq, lt = a < b, le = a <= b, gt = a > b, ge = a >= b (epsilon acts on eq / ne only)',
	signature: 'Compare(op); Evaluate(a, b, epsilon) -> bool',
	input: Object.freeze([Object.freeze({ name: 'a', kind: 'double' })]),
	constructor: Object.freeze([Object.freeze({ name: 'op', kind: 'text', default: CompareOperator.Eq })]),
	parameters: Object.freeze([doubleOf('b', 0), doubleOf('epsilon', 0)]),
	output: Object.freeze({ kind: 'bool' }),
});

/** Evaluates a Compare with the Registry-shaped arguments; an absent op / b / epsilon takes the Code Primitive default. */
export function evaluateCompare(values: PrimitiveArguments): boolean {
	return new Compare(values.op === undefined ? CompareOperator.Eq : values.op).evaluate(
		requireFiniteDouble(values.a, 'compare: a'),
		doubleOrDefault(values.b, 0, 'compare: b'),
		doubleOrDefault(values.epsilon, 0, 'compare: epsilon'),
	);
}

/** The Code Primitive of `Compare` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const compareImplementation: IPrimitiveImplementation = Object.freeze({
	definition: compareDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateCompare(args),
});
