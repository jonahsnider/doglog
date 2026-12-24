import { expect, test } from 'vite-plus/test';
import { readCopy, selectedProject, separateModels, modelKey } from '@/three/project-copy';
import { readRobotConfigs } from '@/three/robot-config';

function selected(path: string, contents: string) {
	const file = new File([contents], path.split('/').at(-1)!);
	Object.defineProperty(file, 'webkitRelativePath', { value: `robot-581/${path}` });
	return file;
}

test('a folder import reads configs and nested models without copying code or build outputs', async () => {
	const copy = await selectedProject([
		selected('build.gradle', 'private build settings'),
		selected('src/Robot.java', 'private robot code'),
		selected('doglog.jsonc', '{"robots":[{"name":"Copper","model":"cad/body.glb"},{"name":"Scout"}]}'),
		selected('cad/body.glb', 'body'),
		selected('build/cad/body.glb', 'duplicate'),
		selected('node_modules/pkg/model.glb', 'dependency'),
	]);
	expect(copy.folder).toBe('robot-581');
	const read = (file: string) => readCopy(copy, file);
	expect((await readRobotConfigs(read)).map((robot) => robot.name)).toEqual(['Copper', 'Scout']);
	expect(await read('src/Robot.java')).toBeUndefined();
	expect((await read('build.gradle'))?.byteLength).toBe(0);
	expect(new TextDecoder().decode(await read('cad\\body.glb'))).toBe('body');
	expect(await separateModels(copy)).toEqual([
		[modelKey(copy, 'cad/body.glb'), new TextEncoder().encode('body').buffer],
	]);
	expect(await separateModels(copy)).toEqual([]);
});

test('a config can be rejected without reading model bytes', async () => {
	const model = selected('cad/body.glb', 'model');
	Object.defineProperty(model, 'arrayBuffer', {
		value: () => {
			throw new Error('Unexpected model read');
		},
	});
	const copy = await selectedProject([selected('doglog.jsonc', 'invalid'), model]);
	await expect(readRobotConfigs((file) => readCopy(copy, file))).rejects.toThrow(/doglog.jsonc/u);
});
