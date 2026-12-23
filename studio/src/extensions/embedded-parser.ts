import { detectParsers, type ParserChoice } from './log-parsers';
import { chooseParser } from './choose-parser';

function identity(choice: ParserChoice) {
	return 'format' in choice ? choice.format : JSON.stringify([choice.key, choice.id]);
}

export async function chooseEmbedded(
	file: File,
	port: MessagePort,
	parent: AbortSignal,
	selections: Map<string, Promise<string | undefined>>,
) {
	const controller = new AbortController();
	const signal = AbortSignal.any([controller.signal, parent]);
	try {
		const { choices, error } = await detectParsers(file.name, file, signal);
		if (choices.length === 0) {
			port.postMessage({ error }, []);
			return;
		}
		await selectMatch(file.name, port, signal, selections, choices);
	} catch (error) {
		port.postMessage({ error: String(error) }, []);
	} finally {
		controller.abort();
		port.close();
	}
}

export async function selectMatch(
	name: string,
	port: MessagePort,
	signal: AbortSignal,
	selections: Map<string, Promise<string | undefined>>,
	choices: ParserChoice[],
) {
	let failure: string | undefined;
	while (choices.length > 0) {
		const ids = choices.map((choice) => identity(choice));
		const key = JSON.stringify([ids.toSorted(), failure]);
		let selection = selections.get(key);
		if (!selection) {
			selection =
				choices.length === 1 && failure === undefined
					? Promise.resolve(ids[0])
					: chooseParser(name, choices, signal, failure).then((index) =>
							index === undefined ? undefined : ids[index],
						);
			selections.set(key, selection);
		}
		const id = await selection; // oxlint-disable-line no-await-in-loop
		signal.throwIfAborted();
		if (id === undefined) {
			port.postMessage({}, []);
			return;
		}
		const choice = choices.splice(ids.indexOf(id), 1)[0]!;
		const disabled = () => port.postMessage({ disabled: true }, []);
		const retry = choices.length > 0;
		if ('format' in choice) {
			port.postMessage({ format: choice.format, retry }, []);
		} else if (choice.signal.aborted) {
			failure = 'The parser was disabled.';
			continue;
		} else {
			choice.signal.addEventListener('abort', disabled, { once: true });
			port.postMessage({ name: choice.name, port: choice.port, retry }, [choice.port]);
		}
		// oxlint-disable-next-line no-await-in-loop -- Keep the other sessions until the worker confirms success.
		failure = await new Promise<string | undefined>((resolve) => {
			port.addEventListener('message', ({ data }: MessageEvent<{ failure?: string }>) => resolve(data.failure), {
				once: true,
				signal,
			});
			port.start();
			signal.addEventListener('abort', () => resolve(undefined), { once: true });
		});
		if ('port' in choice) {
			choice.signal.removeEventListener('abort', disabled);
			choice.stop();
		}
		if (failure === undefined) {
			return;
		}
	}
	port.postMessage({ error: failure }, []);
}
