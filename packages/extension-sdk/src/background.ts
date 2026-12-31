import { connect, events } from './client.ts';
import type { BackgroundSnapshot, LifecycleEvents } from './protocol.ts';
export type { BackgroundSnapshot, LifecycleEvents } from './protocol.ts';
export * from './reactive.ts';

type Message =
	| { type: 'initial'; snapshot: BackgroundSnapshot }
	| { type: 'lifecycle'; event: keyof LifecycleEvents; payload: LifecycleEvents[keyof LifecycleEvents] };

export function defineBackground(activate: (initial: BackgroundSnapshot) => void | Promise<void>) {
	return {
		start(port: MessagePort) {
			port.addEventListener('message', ({ data }: MessageEvent<Message>) => {
				if (data.type === 'initial') void activate(data.snapshot);
				else if (data.type === 'lifecycle') void events.emit(data.event, data.payload);
			});
			connect(port);
		},
	};
}
