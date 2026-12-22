// Tuning commands, which change values on the robot like the Tuning page, see the agent-control spec's tuning
import { AgentError } from '@doglog/dashboards/agent/agent-error';
import type { Handlers } from '@doglog/dashboards/agent/commands';
import { flushData } from '@/data/data-store';
import { getSources } from '@/data/source';
import { remoteId } from '@/relay/state';
import { sourceData } from '@/data/source-store';
import {
	applyTunables,
	currentValue,
	defaultValue,
	findTunables,
	type Tunable,
	type TunableValue,
} from '@/tuning/tunables';

/** The live session's tunables, see `@/tuning/tunables` */
function liveTunables() {
	const { live } = getSources();
	if (live?.status !== 'connected') {
		throw new AgentError("Studio isn't connected to the robot, connect with `source_update`.");
	}
	flushData();
	return {
		remote: remoteId(live.host) !== undefined,
		tunables: findTunables([...(sourceData(live)?.entries.values() ?? [])]),
	};
}

/** Whether `value` fits a tunable's type, ex. a whole number for an `int` */
function fitsTunable({ scalarType, array }: Tunable, value: TunableValue): boolean {
	const fits = (element: unknown) =>
		scalarType === 'boolean' || scalarType === 'string'
			? typeof element === scalarType
			: typeof element === 'number' && (scalarType !== 'int' || Number.isInteger(element));
	return array ? Array.isArray(value) && value.every((element) => fits(element)) : fits(value);
}

export const tuningHandlers: Pick<Handlers, 'tunable_list' | 'tunable_update'> = {
	tunable_list: () => {
		const { remote, tunables } = liveTunables();
		return {
			tunables: tunables.map((tunable) => {
				return {
					name: tunable.entry.name,
					type: tunable.type,
					value: currentValue(tunable) ?? null,
					default: defaultValue(tunable),
					mutable: !remote && tunable.mutable,
				};
			}),
		};
	},

	tunable_update: async ({ values }) => {
		const { remote, tunables } = liveTunables();
		if (remote) {
			throw new AgentError('Relay is read-only. Connect directly to the robot to tune values.');
		}
		const changed = Object.entries(values).map(([name, value]) => {
			const tunable = tunables.find((other) => other.entry.name === name);
			if (tunable === undefined) {
				throw new AgentError(`The robot has no tunable \`${name}\`, see \`tunable_list\`.`);
			}
			if (!tunable.mutable) {
				throw new AgentError(`The robot doesn't accept changes to \`${name}\`.`);
			}
			if (!fitsTunable(tunable, value)) {
				throw new AgentError(`\`${name}\` takes ${tunable.array ? 'an array of ' : 'a '}\`${tunable.scalarType}\`.`);
			}
			return { name, value, previous: currentValue(tunable) ?? null };
		});
		await applyTunables(tunables, values);
		return { changed };
	},
};
