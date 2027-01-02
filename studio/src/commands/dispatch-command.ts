import type { RegisteredCommand, RegisteredTrigger, CommandCaller } from './registry';
export async function dispatchCommand(
	item: RegisteredCommand,
	trigger: RegisteredTrigger,
	caller: CommandCaller | undefined,
	discover: boolean,
	variationId?: string,
) {
	const choices = item.variations;
	if (!choices) {
		if (variationId !== undefined) {
			throw new Error('This command has no variations.');
		}
		return discover ? [] : item.run(trigger, caller);
	}
	if (!discover && variationId === undefined) {
		throw new Error('Choose a variation before running this command.');
	}
	const available = typeof choices === 'function' ? await choices(trigger, caller) : choices;
	if (discover) {
		return available;
	}
	if (!available.some((choice) => choice.id === variationId)) {
		throw new Error('This variation is unavailable.');
	}
	return item.run(trigger, caller, variationId);
}
