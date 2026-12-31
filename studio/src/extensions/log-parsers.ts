import { listenForDiagnostics } from './parser-diagnostics';
import { supportsExtensions } from '@/embed/mode';
import { canRun, extensionFiles, getExtensions, startExtensions, watchExtensions, type Extension } from './manager';
import { reportDiagnostic } from './diagnostics';
import type { ExtensionLogParser } from './manifest';

export async function parsersReady() {
	if (supportsExtensions) {
		await startExtensions().catch(() => {});
	}
}

function suffixes(include: (extension: Extension) => boolean) {
	const result = new Set<string>();
	for (const extension of getExtensions()) {
		if (!include(extension)) {
			continue;
		}
		for (const parser of extension.manifest.logParsers ?? []) {
			for (const suffix of parser.extensions) {
				result.add(suffix.toLowerCase());
			}
		}
	}
	return [...result];
}

export function parserExtensions() {
	return supportsExtensions ? suffixes((extension) => extension.active) : [];
}

export function teamParserExtensions() {
	return suffixes((extension) => extension.source === 'team' || extension.source === 'managed');
}

export function hasLogParser(name: string) {
	const lower = name.toLowerCase();
	return parserExtensions().some((suffix) => lower.endsWith(suffix));
}

type Candidate = { extension: Extension; parser: ExtensionLogParser };
function candidates(name: string): Candidate[] {
	if (!supportsExtensions) {
		return [];
	}
	const lower = name.toLowerCase();
	return getExtensions().flatMap((extension) =>
		extension.active
			? (extension.manifest.logParsers ?? [])
					.filter((parser) => parser.extensions.some((suffix) => lower.endsWith(suffix.toLowerCase())))
					.map((parser) => ({ extension, parser }))
			: [],
	);
}

export async function bundle(
	{ extension, parser }: { extension: Extension; parser: Pick<ExtensionLogParser, 'entrypoint' | 'name'> },
	signal: AbortSignal,
) {
	const path = parser.entrypoint.replace(/^\.\//u, '');
	if (extension.source !== 'development') {
		return extensionFiles(extension.key)[path]!;
	}
	const response = await fetch(new URL(path, extension.baseUrl), {
		credentials: 'omit',
		redirect: 'error',
		cache: 'no-store',
		signal,
	});
	if (!response.ok) {
		throw new Error(`Couldn't load ${parser.name} (HTTP ${response.status}).`);
	}
	return new Uint8Array(await response.arrayBuffer());
}

export function reply(port: MessagePort, signal: AbortSignal) {
	return new Promise<Record<string, unknown>>((resolve, reject) => {
		const cleanup = () => {
			port.removeEventListener('message', receive);
			signal.removeEventListener('abort', abort);
		};
		const abort = () => {
			cleanup();
			reject(signal.reason instanceof Error ? signal.reason : new Error('Canceled.'));
		};
		if (signal.aborted) {
			abort();
			return;
		}
		signal.addEventListener('abort', abort, { once: true });
		function receive({ data }: MessageEvent<Record<string, unknown> | null>) {
			cleanup();
			if (!data || data['kind'] === 'error') {
				const error = new Error(
					typeof data?.['message'] === 'string' ? data['message'].slice(0, 4096) : 'Invalid extension response.',
				);
				error.stack = typeof data?.['stack'] === 'string' ? data['stack'].slice(0, 4096) : '';
				reject(error);
			} else {
				resolve(data);
			}
		}
		port.addEventListener('message', receive, { once: true });
		port.start();
	});
}

export type ParserSession = {
	name: string;
	extension: string;
	key: string;
	id: string;
	port: MessagePort;
	stop: () => void;
	signal: AbortSignal;
	stream: boolean;
	development?: { candidate: Candidate; bytes: Uint8Array };
};

/** A parser bundle has no live connection to its development server. Watch only while its recording is open. */
export function watchParser({ candidate, bytes }: NonNullable<ParserSession['development']>, refresh: () => void) {
	const controller = new AbortController();
	let previous = bytes;
	let timer: number | undefined;
	const stop = () => {
		controller.abort();
		clearTimeout(timer);
	};
	const disconnect = watchExtensions(() => {
		if (
			!getExtensions().some(
				(item) => item.active && item.key === candidate.extension.key && item.url === candidate.extension.url,
			)
		) {
			stop();
		}
	});
	controller.signal.addEventListener('abort', disconnect, { once: true });
	const check = async () => {
		try {
			const updated = await bundle(candidate, AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]));
			if (
				!controller.signal.aborted &&
				(previous.length !== updated.length || previous.some((byte, i) => byte !== updated[i]))
			) {
				previous = updated;
				refresh();
			}
		} catch {
			// The server may be restarting. Keep showing the last successful read.
		}
		if (!controller.signal.aborted) {
			timer = window.setTimeout(() => void check(), 2000);
		}
	};
	timer = window.setTimeout(() => void check(), 2000);
	return stop;
}

async function start(candidate: Candidate, signal: AbortSignal) {
	const { extension, parser } = candidate;
	const controller = new AbortController();
	const stop = () => controller.abort();
	const lifetime = AbortSignal.any([controller.signal, signal]);
	const unsubscribe = watchExtensions(() => {
		if (!getExtensions().some((item) => item.key === extension.key && canRun(item))) {
			stop();
		}
	});
	lifetime.addEventListener('abort', unsubscribe, { once: true });
	try {
		const { startParserSandbox } = await import('./parser-sandbox');
		const timeout = AbortSignal.any([lifetime, AbortSignal.timeout(8000)]);
		const bytes = await bundle(candidate, timeout);
		lifetime.throwIfAborted();
		const port = await startParserSandbox(bytes, lifetime);
		const ready = await reply(port, timeout);
		listenForDiagnostics(ready['diagnostics'], lifetime, extension.key, parser);
		const prefix = ready['prefix'];
		if (
			ready['kind'] !== 'ready' ||
			!(
				prefix === null ||
				(typeof prefix === 'number' && Number.isSafeInteger(prefix) && prefix >= 0 && prefix <= 1024 * 1024)
			)
		) {
			throw new Error('Invalid parser detection request.');
		}
		const session: ParserSession = {
			name: parser.name,
			extension: extension.manifest.name,
			key: extension.key,
			id: parser.id,
			port,
			stop,
			signal: lifetime,
			stream: ready['stream'] === true,
			development: extension.source === 'development' ? { candidate, bytes } : undefined,
		};
		return { session, prefix };
	} catch (error) {
		stop();
		throw error;
	}
}

type Input = File | ReadableStream<Uint8Array<ArrayBuffer>>;
type Builtin = 'wpilog' | 'revlog';
export type ParserChoice = { name: string; format: Builtin } | ParserSession;

async function match(session: ParserSession, input: File | Uint8Array) {
	const { port, signal } = session;
	port.postMessage(input instanceof File ? { kind: 'detect', file: input } : { kind: 'detect', prefix: input });
	const response = await reply(port, AbortSignal.any([signal, AbortSignal.timeout(3000)]));
	if (response['kind'] !== 'match' || typeof response['match'] !== 'boolean') {
		throw new Error('Invalid detection result.');
	}
	return response['match'];
}

export async function detectParsers(
	name: string,
	input: Input,
	signal: AbortSignal,
	preferred?: { key: string; id: string },
) {
	const { probeRecording } = await import('./parser-input');
	const errors: string[] = [];
	const diagnostic = ({ extension, parser }: Candidate, error: unknown) => {
		const message = error instanceof Error ? error.message : String(error);
		errors.push(`${parser.name}: ${message}`);
		reportDiagnostic(
			extension.key,
			parser.id,
			'error',
			`${parser.name}: ${error instanceof Error && error.stack !== undefined && error.stack.length > 0 ? error.stack : message}`,
		);
	};
	const started = await Promise.all(
		candidates(name)
			.filter(({ extension, parser }) => !preferred || (extension.key === preferred.key && parser.id === preferred.id))
			.map(async (candidate) => {
				try {
					const { session, prefix } = await start(candidate, signal);
					return { candidate, session, prefix };
				} catch (error) {
					diagnostic(candidate, error);
					return undefined;
				}
			}),
	);
	const active = started.filter((item) => item !== undefined);
	try {
		signal.throwIfAborted();
		const probe = await probeRecording(
			name,
			input,
			active.map((item) => item.prefix),
			signal,
		);
		const matches = await Promise.all(
			active.map(async ({ candidate, session, prefix }) => {
				try {
					const sample = prefix === null ? await probe.file() : probe.prefix.slice(0, prefix);
					const startedAt = performance.now();
					const accepted = await match(session, sample);
					reportDiagnostic(
						session.key,
						session.id,
						'info',
						`${session.name} ${accepted ? 'matched' : 'declined'} in ${Math.round(performance.now() - startedAt)} ms.`,
					);
					if (accepted) {
						return session;
					}
				} catch (error) {
					diagnostic(candidate, error);
				}
				session.stop();
				return undefined;
			}),
		);
		signal.throwIfAborted();
		const choices: ParserChoice[] = matches.filter((item) => item !== undefined);
		if (!preferred && probe.format) {
			choices.unshift({ format: probe.format, name: probe.format.toUpperCase() });
		}
		const only = choices.length === 1 ? choices[0] : undefined;
		const contents =
			choices.length === 0 || (only && 'port' in only && only.stream) ? await probe.contents() : await probe.file();
		return { choices, contents, error: errors[0] };
	} catch (error) {
		for (const item of active) {
			item.session.stop();
		}
		throw error;
	}
}
