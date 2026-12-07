import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vite-plus/test';
import { check, createEvaluator, type EvaluateOptions, format, parse, type ValueType } from '../src/index.ts';

type Fixture = {
	name: string;
	formula: string;
	units?: Record<string, string>;
	types?: Record<string, ValueType>;
	unit?: string;
	options?: EvaluateOptions;
	inputs?: Record<string, [number, number | string | null][]>;
	/** A struct's output has its fields' values at each time */
	output?: [number, number | null | (number | null)[]][];
	outputUnit?: string | null;
	outputType?: ValueType | 'struct';
	errors?: { code: string; from: number; to: number }[];
};

const directory = path.join(import.meta.dirname, '../fixtures');
const files = readdirSync(directory).filter((file) => file.endsWith('.json'));

for (const file of files) {
	const fixtures = JSON.parse(readFileSync(path.join(directory, file), 'utf8')) as Fixture[];
	describe(file, () => {
		test.each(fixtures.map((fixture) => [fixture.name, fixture] as const))('%s', (_, fixture) => {
			const parsed = parse(fixture.formula);
			const types = (entry: string) => fixture.types?.[entry];
			if (fixture.errors !== undefined) {
				const errors = parsed.formula === undefined ? parsed.errors : check(parsed.formula, { types }).errors;
				expect(errors.map(({ code, from, to }) => ({ code, from, to }))).toEqual(fixture.errors);
				return;
			}
			expect(parsed.errors).toEqual([]);
			expect(format(parsed.formula!)).toBe(fixture.formula);

			const plan = check(parsed.formula!, {
				units: (entry) => fixture.units?.[entry],
				types,
				...(fixture.unit !== undefined && { unit: fixture.unit }),
			});
			expect(plan.errors).toEqual([]);
			expect(plan.unit?.label ?? null).toBe(fixture.outputUnit);
			expect(plan.type).toBe(fixture.outputType ?? 'number');

			const evaluator = createEvaluator(plan, fixture.options);
			evaluator.sync(
				Object.fromEntries(
					Object.entries(fixture.inputs ?? {}).map(([entry, samples]) => [
						entry,
						{
							timestamps: samples.map(([time]) => time),
							values: samples.map(([, value]) => value ?? Number.NaN),
							length: samples.length,
						},
					]),
				),
			);
			const { timestamps, values, length } = evaluator.output;
			const stride = plan.struct?.fields.length ?? 1;
			expect(Array.from(timestamps.subarray(0, length))).toEqual(fixture.output!.map(([time]) => time));
			for (const [index, [, expected]] of fixture.output!.entries()) {
				const row = Array.from(values.subarray(index * stride, (index + 1) * stride));
				for (const [field, value] of (Array.isArray(expected) ? expected : [expected]).entries()) {
					if (value === null) {
						expect(row[field]).toBeNaN();
					} else {
						expect(row[field]).toBeCloseTo(value, 9);
					}
				}
			}
		});
	});
}
