import { expect, test } from 'vite-plus/test';
import { projectLabels } from './session';

test('sessions from one project need no project label, even alongside a recording with no path', () => {
	const project = '/robots/comp-bot';
	expect(projectLabels([{ project }, { project }, { project: undefined }]).size).toBe(0);
});

test('only ambiguous project names need parent folders, including across worktrees', () => {
	const paths = ['/main/robots/comp-bot', '/auto/robots/comp-bot', '/main/offseason-bot'];
	const labels = projectLabels([...paths, paths[0]!].map((project) => ({ project })));
	expect(paths.map((path) => labels.get(path))).toEqual([
		'main/robots/comp-bot',
		'auto/robots/comp-bot',
		'offseason-bot',
	]);
});

test('Windows project labels distinguish matching folder names on different drives', () => {
	const paths = ['C:\\robot', 'D:\\robot'];
	expect([...projectLabels(paths.map((project) => ({ project }))).values()]).toEqual(['C:/robot', 'D:/robot']);
});
