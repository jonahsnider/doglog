import { expect, test } from 'vite-plus/test';
import { connect } from './client.ts';
import type { CommandsReply, CommandsRequest } from './intents.ts';
import { studio } from './reactive.ts';
import type { ResourceRef } from './resources.ts';

test('an ambiguous intent rejects with the commands to choose from, and a chosen one runs', async () => {
	const { port1, port2 } = new MessageChannel();
	const commands = ['first/view', 'second/view'].map((id) => ({ id, name: id }));
	port1.onmessage = ({ data }: MessageEvent<{ type: string; request: CommandsRequest; reply: MessagePort }>) => {
		if (data.type !== 'commands') return;
		const { request, reply } = data;
		const answer: CommandsReply =
			request.action === 'match'
				? { value: request.intent === 'visualize' ? commands : [] }
				: request.action === 'intent' && request.command
					? { value: { ran: request.command, args: request.args } }
					: { error: 'Several commands match.', commands };
		reply.postMessage(answer);
		reply.close();
	};
	const resource: ResourceRef = { type: 'dashboard', id: 'review' };
	try {
		connect(port2);
		expect(await studio.intents.canVisualize(resource)).toBe(true);
		expect(await studio.intents.canExport(resource)).toBe(false);
		const failure: unknown = await studio.intents.visualize(resource).catch((error: unknown) => error);
		expect(failure).toMatchObject({ name: 'AmbiguousIntentError', commands });
		const [command] = commands;
		await expect(
			studio.intents.run('visualize', resource, { command: command!.id, args: { side: 'left' } }),
		).resolves.toEqual({ ran: 'first/view', args: { side: 'left' } });
	} finally {
		port1.close();
		port2.close();
	}
});
