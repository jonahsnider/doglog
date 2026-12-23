import { reportDiagnostic } from './diagnostics';
import type { ExtensionLogParser } from './manifest';

export function listenForDiagnostics(
	diagnostics: unknown,
	lifetime: AbortSignal,
	key: string,
	{ name, id }: Pick<ExtensionLogParser, 'name' | 'id'>,
) {
	// The log worker takes ownership of the parser port. Keep diagnostics here through deferred reads.
	if (diagnostics instanceof MessagePort) {
		let count = 0;
		diagnostics.addEventListener('message', ({ data }: MessageEvent<Record<string, unknown>>) => {
			const level = data?.['level'];
			const message = data?.['message'];
			if ((level === 'info' || level === 'warn' || level === 'error') && typeof message === 'string') {
				reportDiagnostic(key, id, level, `${name}: ${message.slice(0, 4096)}`);
			}
			if (++count >= 200) {
				diagnostics.close();
			}
		});
		diagnostics.start();
		lifetime.addEventListener('abort', () => diagnostics.close(), { once: true });
	}
}
