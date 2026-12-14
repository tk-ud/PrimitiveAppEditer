/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, language-independent Function Definition Contract (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (15. Function Definition Contract, 16. Linear,
 *  17. Function Catalog / Category sections, 17. Primitive Library)
 *--------------------------------------------------------------------------------------------*/

/**
 * The Function Definition Contract of the 32 Catalog executors as language-independent data (17. Primitive Library):
 * Formula / Signature / Input / Constructor / Parameters / Output / default and Kind Variables. Each language
 * implementation (typescript/ and, in their own bundles, csharp/ / dart/) is one implementation of this contract;
 * Registry Validate requires the TypeScript Code Primitive definitions to equal it (17. Primitive Library Registry).
 * Pure data: no import, no behaviour.
 */

export interface IPrimitiveContractValue {
	readonly name: string;
	readonly kind: string;
	/** Absent = no default. */
	readonly default?: unknown;
}

export interface IPrimitiveContract {
	readonly executor: string;
	/** 17. Catalog Scope Category. */
	readonly category: string;
	readonly name: string;
	readonly formula: string;
	readonly signature: string;
	readonly input: readonly IPrimitiveContractValue[];
	readonly constructor: readonly IPrimitiveContractValue[];
	readonly parameters: readonly IPrimitiveContractValue[];
	readonly output: { readonly kind: string };
	/** Kind Variables (15. Kind Variable): placeholder kind -> allowed concrete kinds. */
	readonly kindVariables?: Readonly<Record<string, readonly string[]>>;
}

function freezeDeep<T>(value: T): T {
	if (value !== null && typeof value === 'object') {
		for (const member of Object.values(value)) {
			freezeDeep(member);
		}
		Object.freeze(value);
	}
	return value;
}

export const primitiveContracts: readonly IPrimitiveContract[] = freezeDeep<IPrimitiveContract[]>([
	{
		executor: 'Linear',
		category: 'math',
		name: 'linear',
		formula: 'y = ax + b',
		signature: 'Linear(subtractB); Evaluate(a, x, b) -> double',
		input: [{ name: 'x', kind: 'double' }],
		constructor: [{ name: 'subtract_b', kind: 'bool', default: false }],
		parameters: [{ name: 'a', kind: 'double', default: 1 }, { name: 'b', kind: 'double', default: 0 }],
		output: { kind: 'double' },
	},
	{
		executor: 'Sin',
		category: 'math',
		name: 'sin',
		formula: 'y = amplitude * sin(frequency * x + phase) + offset (radian)',
		signature: 'Sin(); Evaluate(x, amplitude, frequency, phase, offset) -> double',
		input: [{ name: 'x', kind: 'double' }],
		constructor: [],
		parameters: [{ name: 'amplitude', kind: 'double', default: 1 }, { name: 'frequency', kind: 'double', default: 1 }, { name: 'phase', kind: 'double', default: 0 }, { name: 'offset', kind: 'double', default: 0 }],
		output: { kind: 'double' },
	},
	{
		executor: 'Exp',
		category: 'math',
		name: 'exp',
		formula: 'y = a * e^(k * x) + b',
		signature: 'Exp(); Evaluate(a, k, x, b) -> double',
		input: [{ name: 'x', kind: 'double' }],
		constructor: [],
		parameters: [{ name: 'a', kind: 'double', default: 1 }, { name: 'k', kind: 'double', default: 1 }, { name: 'b', kind: 'double', default: 0 }],
		output: { kind: 'double' },
	},
	{
		executor: 'Logistic',
		category: 'math',
		name: 'logistic',
		formula: 'y = limit / (1 + e^(-steepness * (x - midpoint)))',
		signature: 'Logistic(); Evaluate(x, limit, steepness, midpoint) -> double',
		input: [{ name: 'x', kind: 'double' }],
		constructor: [],
		parameters: [{ name: 'limit', kind: 'double', default: 1 }, { name: 'steepness', kind: 'double', default: 1 }, { name: 'midpoint', kind: 'double', default: 0 }],
		output: { kind: 'double' },
	},
	{
		executor: 'Noise',
		category: 'math',
		name: 'noise',
		formula: 's = frequency * x; i0 = floor(s), i1 = i0 + 1, t = s - i0; r(i) = hash(i, seed) / 4294967295 * 2 - 1; u = t * t * (3 - 2 * t); y = amplitude * (r(i0) + (r(i1) - r(i0)) * u)',
		signature: 'Noise(seed); Evaluate(x, amplitude, frequency) -> double',
		input: [{ name: 'x', kind: 'double' }],
		constructor: [{ name: 'seed', kind: 'double', default: 0 }],
		parameters: [{ name: 'amplitude', kind: 'double', default: 1 }, { name: 'frequency', kind: 'double', default: 1 }],
		output: { kind: 'double' },
	},
	{
		executor: 'Set',
		category: 'state',
		name: 'set',
		formula: 'output = value (assignment; json output is a detached value)',
		signature: 'Set(); Evaluate(value) -> T',
		input: [{ name: 'value', kind: 'T' }],
		constructor: [],
		parameters: [],
		output: { kind: 'T' },
		kindVariables: { T: ['double', 'vector', 'quaternion', 'bool', 'text', 'json'] },
	},
	{
		executor: 'Add',
		category: 'state',
		name: 'add',
		formula: 'output = value + amount',
		signature: 'Add(); Evaluate(value, amount) -> double',
		input: [{ name: 'value', kind: 'double' }],
		constructor: [],
		parameters: [{ name: 'amount', kind: 'double', default: 1 }],
		output: { kind: 'double' },
	},
	{
		executor: 'Clamp',
		category: 'state',
		name: 'clamp',
		formula: 'output = min(max(x, min), max)',
		signature: 'Clamp(); Evaluate(x, min, max) -> double',
		input: [{ name: 'x', kind: 'double' }],
		constructor: [],
		parameters: [{ name: 'min', kind: 'double', default: 0 }, { name: 'max', kind: 'double', default: 1 }],
		output: { kind: 'double' },
	},
	{
		executor: 'Toggle',
		category: 'state',
		name: 'toggle',
		formula: 'output = not value',
		signature: 'Toggle(); Evaluate(value) -> bool',
		input: [{ name: 'value', kind: 'bool' }],
		constructor: [],
		parameters: [],
		output: { kind: 'bool' },
	},
	{
		executor: 'Compare',
		category: 'state',
		name: 'compare',
		formula: 'eq = |a - b| <= epsilon, ne = not eq, lt = a < b, le = a <= b, gt = a > b, ge = a >= b (epsilon acts on eq / ne only)',
		signature: 'Compare(op); Evaluate(a, b, epsilon) -> bool',
		input: [{ name: 'a', kind: 'double' }],
		constructor: [{ name: 'op', kind: 'text', default: 'eq' }],
		parameters: [{ name: 'b', kind: 'double', default: 0 }, { name: 'epsilon', kind: 'double', default: 0 }],
		output: { kind: 'bool' },
	},
	{
		executor: 'Key',
		category: 'input',
		name: 'key',
		formula: 'output = Key normalization(value) (bool -> as is, finite number -> value != 0, other -> Evaluate fails)',
		signature: 'Key(); Evaluate(value) -> bool',
		input: [{ name: 'value', kind: 'json' }],
		constructor: [],
		parameters: [],
		output: { kind: 'bool' },
	},
	{
		executor: 'Axis',
		category: 'input',
		name: 'axis',
		formula: 'v = clamp(value, -1, 1); output = (|v| < dead_zone ? 0 : v) * scale',
		signature: 'Axis(); Evaluate(value, dead_zone, scale) -> double',
		input: [{ name: 'value', kind: 'json' }],
		constructor: [],
		parameters: [{ name: 'dead_zone', kind: 'double', default: 0 }, { name: 'scale', kind: 'double', default: 1 }],
		output: { kind: 'double' },
	},
	{
		executor: 'Pointer',
		category: 'input',
		name: 'pointer',
		formula: 'output = [x, y] (value = [x, y] or { x, y }, finite numbers)',
		signature: 'Pointer(); Evaluate(value) -> vector',
		input: [{ name: 'value', kind: 'json' }],
		constructor: [],
		parameters: [],
		output: { kind: 'vector' },
	},
	{
		executor: 'Action',
		category: 'input',
		name: 'action',
		formula: 'current = Key normalization(value); pressed = current and not previous, released = not current and previous, held = current',
		signature: 'Action(phase); Evaluate(value, previous) -> bool',
		input: [{ name: 'value', kind: 'json' }, { name: 'previous', kind: 'bool' }],
		constructor: [{ name: 'phase', kind: 'text', default: 'pressed' }],
		parameters: [],
		output: { kind: 'bool' },
	},
	{
		executor: 'Move',
		category: 'spatial',
		name: 'move',
		formula: 'output = position + velocity * dt (element-wise)',
		signature: 'Move(); Evaluate(position, velocity, dt) -> vector',
		input: [{ name: 'position', kind: 'vector' }, { name: 'velocity', kind: 'vector' }],
		constructor: [],
		parameters: [{ name: 'dt', kind: 'double', default: 1 }],
		output: { kind: 'vector' },
	},
	{
		executor: 'Rotate',
		category: 'spatial',
		name: 'rotate',
		formula: 'n = axis / |axis|; output = [n.x * sin(angle / 2), n.y * sin(angle / 2), n.z * sin(angle / 2), cos(angle / 2)] (radian)',
		signature: 'Rotate(); Evaluate(axis, angle) -> quaternion',
		input: [{ name: 'angle', kind: 'double' }],
		constructor: [],
		parameters: [{ name: 'axis', kind: 'vector', default: [0, 0, 1] }],
		output: { kind: 'quaternion' },
	},
	{
		executor: 'Scale',
		category: 'spatial',
		name: 'scale',
		formula: 'output = value * factor (element-wise)',
		signature: 'Scale(); Evaluate(value, factor) -> vector',
		input: [{ name: 'value', kind: 'vector' }],
		constructor: [],
		parameters: [{ name: 'factor', kind: 'double', default: 1 }],
		output: { kind: 'vector' },
	},
	{
		executor: 'Distance',
		category: 'spatial',
		name: 'distance',
		// allow-any-unicode-next-line
		formula: 'output = sqrt(Σ (a_i - b_i)^2)',
		signature: 'Distance(); Evaluate(a, b) -> double',
		input: [{ name: 'a', kind: 'vector' }, { name: 'b', kind: 'vector' }],
		constructor: [],
		parameters: [],
		output: { kind: 'double' },
	},
	{
		executor: 'Trigger',
		category: 'event',
		name: 'trigger',
		formula: 'output = (number of events > 0) (events = the frame events of key, source: event)',
		signature: 'Trigger(); Evaluate(events) -> bool',
		input: [{ name: 'events', kind: 'json' }],
		constructor: [],
		parameters: [],
		output: { kind: 'bool' },
	},
	{
		executor: 'Gate',
		category: 'event',
		name: 'gate',
		formula: 'output = signal and open',
		signature: 'Gate(); Evaluate(signal, open) -> bool',
		input: [{ name: 'signal', kind: 'bool' }],
		constructor: [],
		parameters: [{ name: 'open', kind: 'bool', default: true }],
		output: { kind: 'bool' },
	},
	{
		executor: 'Delay',
		category: 'event',
		name: 'delay',
		formula: 'output = (time - start >= duration)',
		signature: 'Delay(); Evaluate(time, start, duration) -> bool',
		input: [{ name: 'time', kind: 'double' }],
		constructor: [],
		parameters: [{ name: 'start', kind: 'double', default: 0 }, { name: 'duration', kind: 'double', default: 0 }],
		output: { kind: 'bool' },
	},
	{
		executor: 'Repeat',
		category: 'event',
		name: 'repeat',
		formula: 'time < start -> output = 0; time >= start -> output = floor((time - start) / interval)',
		signature: 'Repeat(); Evaluate(time, start, interval) -> double',
		input: [{ name: 'time', kind: 'double' }],
		constructor: [],
		parameters: [{ name: 'start', kind: 'double', default: 0 }, { name: 'interval', kind: 'double', default: 1 }],
		output: { kind: 'double' },
	},
	{
		executor: 'Dialogue',
		category: 'story',
		name: 'dialogue',
		formula: '0 <= index < length(lines) -> output = lines[index]; otherwise -> output = "" (end of dialogue)',
		signature: 'Dialogue(); Evaluate(lines, index) -> text',
		input: [{ name: 'lines', kind: 'json' }],
		constructor: [],
		parameters: [{ name: 'index', kind: 'double', default: 0 }],
		output: { kind: 'text' },
	},
	{
		executor: 'Choice',
		category: 'story',
		name: 'choice',
		formula: '0 <= selection < length(options) -> output = options[selection]; otherwise -> output = null (not selected)',
		signature: 'Choice(); Evaluate(options, selection) -> json',
		input: [{ name: 'options', kind: 'json' }, { name: 'selection', kind: 'double' }],
		constructor: [],
		parameters: [],
		output: { kind: 'json' },
	},
	{
		executor: 'Branch',
		category: 'story',
		name: 'branch',
		formula: 'output = condition ? when_true : when_false',
		signature: 'Branch(); Evaluate(condition, when_true, when_false) -> text',
		input: [{ name: 'condition', kind: 'bool' }],
		constructor: [],
		parameters: [{ name: 'when_true', kind: 'text', default: '' }, { name: 'when_false', kind: 'text', default: '' }],
		output: { kind: 'text' },
	},
	{
		executor: 'Flag',
		category: 'story',
		name: 'flag',
		formula: 'output = (flags has name as its own key and that value is true)',
		signature: 'Flag(); Evaluate(flags, name) -> bool',
		input: [{ name: 'flags', kind: 'json' }],
		constructor: [],
		parameters: [{ name: 'name', kind: 'text' }],
		output: { kind: 'bool' },
	},
	{
		executor: 'Query',
		category: 'data',
		name: 'query',
		formula: 'output = the first record of records whose field eq value (null when none)',
		signature: 'Query(); Evaluate(records, field, value) -> json',
		input: [{ name: 'records', kind: 'json' }],
		constructor: [],
		parameters: [{ name: 'field', kind: 'text' }, { name: 'value', kind: 'json', default: null }],
		output: { kind: 'json' },
	},
	{
		executor: 'Filter',
		category: 'data',
		name: 'filter',
		formula: 'output = the records whose field satisfies op against value (original order)',
		signature: 'Filter(op); Evaluate(records, field, value) -> json',
		input: [{ name: 'records', kind: 'json' }],
		constructor: [{ name: 'op', kind: 'text', default: 'eq' }],
		parameters: [{ name: 'field', kind: 'text' }, { name: 'value', kind: 'json', default: null }],
		output: { kind: 'json' },
	},
	{
		executor: 'Aggregate',
		category: 'data',
		name: 'aggregate',
		formula: 'count = length(records); sum = total of field (0 when empty); min / max / average of field (empty when empty)',
		signature: 'Aggregate(op); Evaluate(records, field, empty) -> double',
		input: [{ name: 'records', kind: 'json' }],
		constructor: [{ name: 'op', kind: 'text', default: 'count' }],
		parameters: [{ name: 'field', kind: 'text', default: '' }, { name: 'empty', kind: 'double', default: 0 }],
		output: { kind: 'double' },
	},
	{
		executor: 'Snapshot',
		category: 'data',
		name: 'snapshot',
		formula: 'output = a detached copy of value (fixes the value of the evaluated frame)',
		signature: 'Snapshot(); Evaluate(value) -> json',
		input: [{ name: 'value', kind: 'json' }],
		constructor: [],
		parameters: [],
		output: { kind: 'json' },
	},
	{
		executor: 'Save',
		category: 'persistence',
		name: 'save',
		formula: 'Persistence Request { operation: save, key, data }; output = Runtime Host Storage commit result (true / false), reflected next frame',
		signature: 'Save(); Evaluate(data, key) -> bool',
		input: [{ name: 'data', kind: 'json' }],
		constructor: [],
		parameters: [{ name: 'key', kind: 'text' }],
		output: { kind: 'bool' },
	},
	{
		executor: 'Load',
		category: 'persistence',
		name: 'load',
		formula: 'Persistence Request { operation: load, key }; output = Runtime Host registry.current data of key, reflected next frame',
		signature: 'Load(); Evaluate(key) -> json',
		input: [],
		constructor: [],
		parameters: [{ name: 'key', kind: 'text' }],
		output: { kind: 'json' },
	},
]);

const contractsByExecutor: ReadonlyMap<string, IPrimitiveContract> = new Map(primitiveContracts.map(contract => [contract.executor, contract]));

/** The language-independent Function Definition Contract of a Catalog executor, if any. */
export function primitiveContractOf(executor: string): IPrimitiveContract | undefined {
	return contractsByExecutor.get(executor);
}
