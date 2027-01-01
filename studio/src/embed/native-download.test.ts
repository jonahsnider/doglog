import { expect, test } from 'vite-plus/test';
import { downloadInfo } from './native-download';

test('downloads sharing an endpoint keep distinct server filenames', () => {
	const header = [...new TextEncoder().encode('WPILOG')];
	for (const match of [12, 13]) {
		const name = `qual${match}.wpilog`;
		expect(downloadInfo(`https://example.org/download?id=${match}`, `attachment; filename="${name}"`, header)).toEqual({
			name,
			ext: 'wpilog',
		});
	}
	expect(downloadInfo('https://example.org/match%201.wpilog.zst', null, [40, -75, 47, -3])).toEqual({
		name: 'match 1.wpilog.zst',
		ext: 'wpilog.zst',
	});
});

const info = (bytes: number[]) => downloadInfo('https://example.org/', null, bytes);

test('download detection checks the REV record and both HOOT version bytes', () => {
	expect(info([0, 0, 0])).toBeNull();
	expect(info([0, 1, 10])).toBeNull();
	expect(info([0, 1, 10, ...new Uint8Array(10)])?.ext).toBe('revlog');
	const header = new Uint8Array(81);
	header[70] = 19;
	expect(info([...header])).toBeNull();
	header[71] = 1;
	expect(info([...header])?.ext).toBe('hoot');
});
