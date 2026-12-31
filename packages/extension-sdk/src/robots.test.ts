import { expect, test } from 'vite-plus/test';
import { connect } from './client.ts';
import { studio } from './widget.ts';

test('robots are only requested once something reads them, including from Studio reconnecting', async () => {
	const open = () => {
		const { port1, port2 } = new MessageChannel();
		const types: string[] = [];
		port1.onmessage = ({ data }) => void types.push(data.type);
		connect(port2);
		return { port: port1, types };
	};
	const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
	const first = open();
	await settle();
	expect(first.types).toEqual(['ready']);

	const names: (string[] | undefined)[] = [];
	const { unsubscribe } = studio.robots.subscribe((robots) => names.push(robots?.map(({ name }) => name)));
	expect(studio.robots.get()).toBeUndefined();
	await settle();
	expect(first.types).toEqual(['ready', 'robots']);
	first.port.postMessage({ type: 'robots', robots: [{ name: 'Comp' }] });
	await settle();
	expect(names).toEqual([['Comp']]);

	const second = open();
	await settle();
	expect(second.types).toEqual(['ready', 'robots']);
	unsubscribe();
	first.port.close();
	second.port.close();
});
