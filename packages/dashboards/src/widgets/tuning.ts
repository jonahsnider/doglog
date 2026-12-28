import type { EntryInfo } from '../data/entry-kind.ts';
import { widgetRoles } from './widget-info.ts';
import type { RoleOption } from './widget-definition.ts';

/** NetworkTables topics the robot reads directly, excluding logged copies under DashboardInputs */
export const tunablesPrefixes = ['/Tunables/', '/Tunable/', '/Tuning/'];

export type ScalarType = 'double' | 'float' | 'int' | 'boolean' | 'string';
const scalarTypes = new Set<string>(['double', 'float', 'int', 'boolean', 'string'] satisfies ScalarType[]);

const { list, pairs, triplets, tunable } = widgetRoles.tuning;
export const arrayLayouts = [list, pairs, triplets] as const;

/** A property the robot publishes with a tunable's topic, ex. `tupleSize` */
export function topicProperty(entry: EntryInfo, key: string): unknown {
	const { properties } = entry.metadata;
	// Logs nest NT topic properties in `properties`
	return (
		entry.metadata[key] ??
		(typeof properties === 'object' && properties !== null ? Reflect.get(properties, key) : undefined)
	);
}

/** The layout the robot asks for with the `tupleSize` property, ex. DogLog's interpolating map tunables are pairs */
export function inferArrayLayout(entry: EntryInfo): RoleOption {
	const tupleSize = topicProperty(entry, 'tupleSize');
	return (typeof tupleSize === 'number' ? arrayLayouts[tupleSize - 1] : undefined) ?? arrayLayouts[0];
}

export function scalarTypeOf(type: string): ScalarType | undefined {
	const scalar = type.endsWith('[]') ? type.slice(0, -2) : type;
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Checked by the set
	return scalarTypes.has(scalar) ? (scalar as ScalarType) : undefined;
}

export function tunablePath(entry: EntryInfo): string | undefined {
	if (entry.metadata['robust'] === true) {
		return undefined;
	}
	const prefix = tunablesPrefixes.find((candidate) => entry.name.startsWith(candidate));
	if (prefix !== undefined) {
		return entry.name.slice(prefix.length);
	}
	return entry.metadata['mutable'] === true ? entry.name.replace(/^\//, '') : undefined;
}

export function tuningRoles(entry: EntryInfo): readonly RoleOption[] {
	if (tunablePath(entry) === undefined || scalarTypeOf(entry.type) === undefined) {
		return [];
	}
	return entry.type.endsWith('[]') ? arrayLayouts : [tunable];
}
