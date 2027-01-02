// Agent commands for the computed entries a dashboard defines, through the same functions the user's edits use
import { watchAddress } from '@/simulator/target';
import { AgentError } from '@doglog/dashboards/agent/agent-error';
import type { Handlers } from '@doglog/dashboards/agent/commands';
import { requireDashboard } from '@/dashboards/operations';
import { checkComputed, type ComputedInput, type ComputedProblem } from '@/computed/check';
import { dashboardDraft, draftEntry, previewSamples } from '@/computed/preview';
import { getComputedEntries, setComputedEntry } from '@/dashboards/computed';
import { getDashboardVariables } from '@/dashboards/variables';
import { formulaEntries } from '@/data/formula-variables';
import { flushData } from '@/data/data-store';
import { getSources } from '@/data/source';
import { sourceData, sourceId, visibleSources } from '@/data/source-store';

const describeProblem = ({ code, message, from, to, text }: ComputedProblem) => ({ code, message, from, to, text });

/** A computed entry checked against every visible source, see `computed_check` */
function checkInSources(dashboardId: string, input: ComputedInput) {
	flushData();
	const sources = visibleSources(getSources()).flatMap((source) => {
		const data = sourceData(source);
		return data ? [{ source, data }] : [];
	});
	// Problems with the formula itself are the same in every source, problems with its inputs aren't
	const results = sources.map(({ source, data }) => {
		const draft = dashboardDraft(data, getComputedEntries(dashboardId), getDashboardVariables(dashboardId));
		const result = checkComputed(formulaEntries(draft), input);
		const samples =
			result.errors.length === 0
				? previewSamples(draftEntry(draft, input.name, input.formula, input.unit), data, source.type === 'live')
				: [];
		return {
			source: {
				id: sourceId(source),
				name: source.type === 'live' ? (watchAddress(source.host) ?? source.host) : source.fileName,
			},
			result,
			inputs: result.inputs.map(({ path, entry }) => ({ path, entry: entry ?? null })),
			type: result.type ?? null,
			unit: result.unit ?? null,
			problems: result.warnings.map((problem) => describeProblem(problem)),
			// On the source's own clock, like `timeline_get`
			samples: samples.map(({ time, value }) => ({ time: (time - data.offset) / 1_000_000, value: value ?? null })),
		};
	});
	// A name can be logged in any source
	const all = results.length === 0 ? [checkComputed(new Map(), input)] : results.map(({ result }) => result);
	const errors = [
		...new Map(
			all.flatMap((result) => result.errors.map((problem) => [problem.message, describeProblem(problem)])),
		).values(),
	];
	return {
		errors,
		sources: results.map(({ result: _result, ...rest }) => rest),
	};
}

export const computedHandlers: Pick<Handlers, 'computed_list' | 'computed_check' | 'computed_set' | 'computed_delete'> =
	{
		computed_list: ({ dashboardId }) => {
			requireDashboard(dashboardId);
			return {
				entries: [...getComputedEntries(dashboardId)].map(([name, { formula, unit }]) => ({
					name,
					formula,
					unit: unit ?? null,
				})),
			};
		},

		computed_check: ({ dashboardId, ...input }) => {
			requireDashboard(dashboardId);
			return checkInSources(dashboardId, input);
		},

		computed_set: ({ dashboardId, ...input }) => {
			requireDashboard(dashboardId);
			const check = checkInSources(dashboardId, input);
			if (check.errors.length > 0) {
				throw new AgentError(
					`The computed entry wasn't saved:\n${check.errors
						.map(({ message, text }) => (text === '' ? message : `${message} (at \`${text}\`)`))
						.join('\n')}`,
				);
			}
			setComputedEntry(dashboardId, input.name, { formula: input.formula, unit: input.unit });
			const warnings = check.sources.flatMap(({ source, problems }) =>
				problems.map((problem) => `${source.name}: ${problem.message}`),
			);
			return { ...check, warnings };
		},

		computed_delete: ({ dashboardId, name }) => {
			requireDashboard(dashboardId);
			if (!getComputedEntries(dashboardId).has(name)) {
				throw new AgentError(`The dashboard doesn't define \`${name}\`, see \`computed_list\`.`);
			}
			setComputedEntry(dashboardId, name, undefined);
		},
	};
