// The checked form of a formula that evaluators run, made by `check()`. Values are in base units, see `Unit`.

/** What functions of change over time know about the evaluation, see `docs/evaluation.md` */
export type TimeContext = {
	/** The index of the time range `time` (µs) is in, `-1` outside them. Always `0` without time ranges. */
	rangeIndex(time: number): number;
	/** Seconds from `from` to `to` (µs) that are in the time ranges */
	secondsInRanges(from: number, to: number): number;
};

/** The state of a function whose value depends on its earlier values, see `FormulaFunction.create` */
export type FunctionState = {
	/** The value at `time` (µs) from the arguments' values then */
	step(time: number, args: readonly number[], context: TimeContext): number;
	/** Start over, ex. after a gap */
	reset?(): void;
};

export type PlanNode = (
	| { readonly kind: 'input'; readonly input: number; readonly scale: number; readonly offset: number }
	| { readonly kind: 'constant'; readonly value: number }
	/** A value from its children's values alone */
	| { readonly kind: 'map'; readonly children: readonly number[]; readonly apply: (args: readonly number[]) => number }
	/** A value from its children's text, which are IDs, see `CompiledPlan.strings` */
	| { readonly kind: 'text'; readonly children: readonly number[]; readonly apply: (args: readonly string[]) => number }
	| {
			readonly kind: 'state';
			readonly children: readonly number[];
			readonly create: () => FunctionState;
			/** Whether only the caller's gaps reset it, see `FormulaFunction` */
			readonly ignoresMaxGap: boolean;
	  }
) & {
	/** Indexes of the inputs it depends on, it only changes when one of them is logged */
	readonly inputs: readonly number[];
};

/** Nodes come before the nodes that use them, and the result is the last one unless it's a struct */
export type CompiledPlan = {
	readonly nodes: readonly PlanNode[];
	/** For a struct result, the node of each of its fields, see `FormulaStruct` */
	readonly fields?: readonly number[];
	readonly inputCount: number;
	/** Converts the result from base units to the plan's unit as `(value - offset) / scale` */
	readonly scale: number;
	readonly offset: number;
	/** The ID of each string in the formula, string inputs are converted to IDs so they compare as numbers */
	readonly strings: ReadonlyMap<string, number>;
};
