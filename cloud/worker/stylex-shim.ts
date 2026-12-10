// Stands in for StyleX in the Worker, where Studio's widget registry imports components only to look up layouts and
// names. The Worker never renders them, so their styles can be empty, see `resolve.alias` in `vite.config.ts`.
const empty = new Proxy({}, { get: () => ({}) });
export const create = () => empty;
export const props = () => ({});
export const defineVars = () => empty;
export const defineConsts = () => empty;
export const createTheme = () => ({});
export const keyframes = () => '';
export const firstThatWorks = (...values: unknown[]) => values[0];
export const defineMarker = () => ({});
export const when = new Proxy({}, { get: () => () => ':hover' });
export const viewTransitionClass = () => '';
export const positionTry = () => '';
export const types = new Proxy({}, { get: () => (value: unknown) => value });
export const env = {};
export default {
	create,
	props,
	defineVars,
	defineConsts,
	createTheme,
	keyframes,
	firstThatWorks,
	defineMarker,
	when,
	viewTransitionClass,
	positionTry,
	types,
	env,
};
