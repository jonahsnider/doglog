import { expect, test } from 'vite-plus/test';
import { parsersReady } from '@/extensions/log-parsers';
import { openLog } from './source';

await parsersReady();

test('opening a file that became unreadable reports the error to the caller', async () => {
	class UnreadableFile extends File {
		override slice(): Blob {
			throw new DOMException('File access lost', 'NotReadableError');
		}
	}
	const file = new UnreadableFile(['WPILOG'], 'unreadable.wpilog');
	const errors: string[] = [];
	expect(
		// oxlint-disable-next-line landmines/no-cold-import-in-test -- Parsers are ready above and a failed header read never starts a worker.
		await openLog(file, (message) => {
			errors.push(message);
		}),
	).toBe(false);
	expect(errors).toEqual(['Check that you still have permission to read the file, then open it again.']);
});
