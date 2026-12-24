import { liveTime } from '@/data/data-store';
import { sourceState } from '@/data/source-store';
import { recordTuning } from './history';
import type { Entry } from '@/data/data-store';
import { FieldEntry } from '@/data/field-entry';
import { setLiveValue } from '@/data/live-connection';
import type { NtPublishType, NtValue } from '@/nt/client';
import { inferUnit } from '@doglog/dashboards/data/units';
import { evaluateExpression, formatRatio, roundNumber, typedFraction } from '@/tuning/expression';
import type { RoleOption } from '@doglog/dashboards/widgets/widget-definition';
import {
	type ScalarType,
	arrayLayouts,
	scalarTypeOf,
	topicProperty,
	tunablesPrefixes,
} from '@doglog/dashboards/widgets/tuning';

export type TunableScalar = number | boolean | string;
export type TunableValue = TunableScalar | readonly TunableScalar[];

export type Tunable = {
	entry: Entry;
	/** Its name in its table, ex. `kP` for `/Tunables/Elevator/kP` */
	label: string;
	/** Its table's path under the tunable prefix, ex. `Elevator`, empty for tunables at the top level */
	table: string;
	type: NtPublishType;
	/** The type of the value, or of each element of an array */
	scalarType: ScalarType;
	array: boolean;
	/** Whether the robot accepts changes to it */
	mutable: boolean;
};

/** How many elements each row of an array laid out as `role` holds */
export function rowSize(role: RoleOption | undefined): number {
	return Math.max(1, arrayLayouts.findIndex(({ id }) => id === role?.id) + 1);
}

/** Whether `value` fits a tunable's type, ex. a whole number for an `int` */
export function fitsTunable({ scalarType, array }: Tunable, value: unknown): value is TunableValue {
	const fits = (element: unknown) =>
		scalarType === 'boolean' || scalarType === 'string'
			? typeof element === scalarType
			: typeof element === 'number' && Number.isFinite(element) && (scalarType !== 'int' || Number.isInteger(element));
	return array ? Array.isArray(value) && value.every((element) => fits(element)) : fits(value);
}

export function defaultValue(tunable: Tunable): TunableValue | undefined {
	const value = topicProperty(tunable.entry, 'default');
	return fitsTunable(tunable, value) ? value : undefined;
}

/** The tunable values in live entries, excluding robust tunables and array elements */
export function findTunables(entries: readonly Entry[]): Tunable[] {
	return entries.flatMap((entry) => {
		const prefix = tunablesPrefixes.find((other) => entry.name.startsWith(other));
		const scalarType = scalarTypeOf(entry.type);
		if (
			prefix === undefined ||
			scalarType === undefined ||
			entry.metadata['robust'] === true ||
			entry instanceof FieldEntry
		) {
			return [];
		}
		const path = entry.name.slice(prefix.length);
		const slash = path.lastIndexOf('/');
		return [
			{
				entry,
				label: path.slice(slash + 1),
				table: slash === -1 ? '' : path.slice(0, slash),
				// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Every scalar type and its array are publishable
				type: entry.type as NtPublishType,
				scalarType,
				array: entry.type.endsWith('[]'),
				mutable: entry.metadata['mutable'] !== false,
			},
		];
	});
}

function isScalar(value: unknown): value is TunableScalar {
	return typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string';
}

function isScalarArray(value: unknown): value is TunableScalar[] {
	return Array.isArray(value) && value.every((element) => isScalar(element));
}

export function currentValue({ entry, array }: Tunable): TunableValue | undefined {
	const value = entry.samples.value(entry.samples.length - 1);
	if (array) {
		return isScalarArray(value) ? value : undefined;
	}
	return isScalar(value) ? value : undefined;
}

/** Sample buffers change in place, so refresh the displayed values when the data version changes. */
export function appliedValues(tunables: readonly Tunable[], _dataVersion: number) {
	return Object.fromEntries(tunables.map((tunable) => [tunable.entry.name, currentValue(tunable)]));
}

/**
 * Parse what the user typed for a tunable, or one element of an array, numbers can be arithmetic. `undefined` if it
 * isn't a valid value for its type.
 */
export function parseTunableValue({ entry, scalarType }: Tunable, text: string): TunableScalar | undefined {
	if (scalarType === 'string') {
		return text;
	}
	if (scalarType === 'boolean') {
		const trimmed = text.trim().toLowerCase();
		return trimmed === 'true' ? true : trimmed === 'false' ? false : undefined;
	}
	// Typed units convert to the tunable's, ex. `5 ft` for a length in meters
	const value = evaluateExpression(text, inferUnit(entry));
	return value === undefined || (scalarType === 'int' && !Number.isInteger(value)) ? undefined : value;
}

/** Whether `text` is written differently than its number is, ex. `10 + 1` for 11 */
export function isExpression(tunable: Tunable, text: string, parsed: TunableScalar | undefined): boolean {
	return tunable.scalarType !== 'string' && parsed !== undefined && Number(text) !== parsed;
}

/** Fields keep exact fractions. Notes show rounded decimals alongside them. */
export function formatTunableValue(value: TunableValue | undefined, { rounded = false } = {}): string {
	if (value === undefined) {
		return '';
	}
	if (typeof value === 'object') {
		return value.map((element) => formatTunableValue(element, { rounded })).join(', ');
	}
	if (typeof value === 'number') {
		return rounded ? roundNumber(value) : formatRatio(value);
	}
	return String(value);
}

/** What's typed in a value's field, or in each of an array's, staged as soon as it's valid */
export type Draft = string | readonly string[];

/** The value a draft stands for, `undefined` until every element of an array is valid */
export function parseDraft(tunable: Tunable, draft: Draft): TunableValue | undefined {
	if (typeof draft === 'string') {
		return parseTunableValue(tunable, draft);
	}
	const values = draft.map((text) => parseTunableValue(tunable, text));
	return values.includes(undefined) ? undefined : values.filter((value) => value !== undefined);
}

/**
 * What's left typed once a valid draft is committed: fractions stay as they're typed, ex. `2/3`, and the rest is
 * replaced by its value, ex. `11` for `10 + 1`. `undefined` when nothing typed is left.
 */
export function committedDraft(tunable: Tunable, draft: Draft): Draft | undefined {
	const texts = typeof draft === 'string' ? [draft] : draft;
	const fractions = texts.map((text) => (tunable.scalarType === 'string' ? undefined : typedFraction(text)));
	if (fractions.every((fraction) => fraction === undefined)) {
		return undefined;
	}
	const committed = texts.map(
		(text, index) => fractions[index] ?? formatTunableValue(parseTunableValue(tunable, text)),
	);
	return typeof draft === 'string' ? committed[0]! : committed;
}

/** `draft`, unless it's valid but stands for another value than the one shown, ex. after the robot changed a kept fraction */
export function shownDraft(
	tunable: Tunable,
	draft: Draft | undefined,
	shown: TunableValue | undefined,
): Draft | undefined {
	if (draft === undefined) {
		return undefined;
	}
	const value = parseDraft(tunable, draft);
	return value === undefined || sameTunableValue(value, shown) ? draft : undefined;
}

export function sameTunableValue(a: TunableValue | undefined, b: TunableValue | undefined): boolean {
	if (Array.isArray(a) && Array.isArray(b)) {
		return a.length === b.length && a.every((element, index) => element === b[index]);
	}
	return a === b;
}

export function changedValues(tunables: readonly Tunable[]): string {
	return tunables
		.flatMap((tunable) => {
			const code = defaultValue(tunable);
			const applied = currentValue(tunable);
			return code === undefined || applied === undefined || sameTunableValue(code, applied)
				? []
				: [`${tunable.entry.name} = ${JSON.stringify(applied)}`];
		})
		.join('\n');
}

/** Send `staged` values (by entry name) of `tunables` to the robot together */
export async function applyTunables(
	tunables: readonly Tunable[],
	staged: Readonly<Record<string, TunableValue>>,
): Promise<void> {
	const data = sourceState.liveData;
	const time = liveTime();
	const changed = tunables.filter(({ entry }) => entry.name in staged);
	for (const tunable of changed) {
		const { entry } = tunable;
		if (
			entry.metadata['mutable'] === false ||
			entry.metadata['robust'] === true ||
			!fitsTunable(tunable, staged[entry.name]) ||
			(data && data.entries.get(entry.name) !== entry)
		) {
			throw new Error(`Check the current value and type of ${entry.name} before applying changes.`);
		}
	}
	const before = Object.fromEntries(
		changed.flatMap((tunable) => {
			const value = currentValue(tunable);
			return value === undefined ? [] : [[tunable.entry.name, value]];
		}),
	);
	await Promise.all(
		changed.map(({ entry, type }) =>
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Arrays only hold elements of their type
			setLiveValue(entry.name, type, staged[entry.name] as NtValue),
		),
	);
	if (data && changed.length > 0) {
		recordTuning(data, {
			time,
			before,
			after: Object.fromEntries(changed.map(({ entry }) => [entry.name, staged[entry.name]!])),
		});
	}
}

/** Order tables so each one comes right before the tables nested in it */
export function compareTables(a: string, b: string): number {
	const aSegments = a.split('/');
	const bSegments = b.split('/');
	for (let index = 0; index < Math.min(aSegments.length, bSegments.length); index++) {
		const order = aSegments[index]!.localeCompare(bSegments[index]!, undefined, { numeric: true });
		if (order !== 0) {
			return order;
		}
	}
	return aSegments.length - bSegments.length;
}
