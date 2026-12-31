import { expect, test } from 'vite-plus/test';
import * as z from 'zod';
import { platformCommands } from '@doglog/dashboards/agent/commands';
import { webMcpTools } from '@/agent/webmcp';
import { AgentError, runAgentCommand } from '@/agent/registry';

test('commands reject unknown names and invalid input before running', async () => {
	await expect(runAgentCommand('pane_explode', {})).rejects.toThrow(AgentError);
	const invalid = runAgentCommand('timeline_update', { time: 'soon' });
	await expect(invalid).rejects.toMatchObject({ invalidInput: true });
	await expect(invalid).rejects.toThrow('time');
	// Unknown inputs are mistakes, ex. a web agent trying to open a file
	await expect(runAgentCommand('source_update', { path: '/log.wpilog' })).rejects.toThrow('path');
});

test.each(['web', 'desktop'] as const)('every %s MCP tool has a display name', (platform) => {
	const tools = platformCommands(platform);
	expect(tools.filter(({ title }) => !title.trim()).map(({ name }) => name)).toEqual([]);
});

test.each(['web', 'desktop'] as const)('every %s command takes an object, as MCP requires', (platform) => {
	const types = platformCommands(platform).map(({ name, input }) => [
		name,
		z.toJSONSchema(input, { io: 'input' }).type,
	]);
	expect(types.filter(([, type]) => type !== 'object')).toEqual([]);
});

test('the web app offers no window commands or file paths, but allows log URLs', () => {
	const web = platformCommands('web');
	expect(web.map(({ name }) => name).filter((name) => name.startsWith('window_'))).toEqual([]);
	const sourceUpdate = web.find(({ name }) => name === 'source_update');
	expect(sourceUpdate?.input.shape).not.toHaveProperty('path');
	expect(sourceUpdate?.input.shape).toHaveProperty('url');
});

test.each([
	{ platform: 'web', tools: () => [...webMcpTools()] },
	{ platform: 'desktop', tools: () => platformCommands('desktop') },
])('every $platform tool declares all four MCP hints', ({ platform, tools: getTools }) => {
	const tools = getTools();
	for (const { annotations } of tools) {
		expect(annotations.readOnlyHint).toBeTypeOf('boolean');
		expect(annotations.destructiveHint).toBeTypeOf('boolean');
		expect(annotations.idempotentHint).toBeTypeOf('boolean');
		expect(annotations.openWorldHint).toBeTypeOf('boolean');
	}
	const hints = new Map(tools.map(({ name, annotations }) => [name, annotations]));
	expect(hints.get('dashboard_get')).toMatchObject({
		readOnlyHint: true,
		destructiveHint: false,
		idempotentHint: true,
		openWorldHint: false,
	});
	expect(hints.get('storage_update')).toMatchObject({ openWorldHint: true, idempotentHint: false });
	expect(hints.get('member_update')?.destructiveHint).toBe(true);
	expect(hints.get('invite_create')?.idempotentHint).toBe(true);
	expect(hints.get('dashboard_create')?.idempotentHint).toBe(false);
	for (const name of ['dashboard_delete', 'dashboard_combine', 'dashboard_update', 'pane_update', 'binding_delete']) {
		expect(hints.get(name)?.destructiveHint).toBe(true);
	}
	expect(hints.get('file_get')).toMatchObject({
		readOnlyHint: platform === 'web',
		destructiveHint: platform === 'desktop',
		idempotentHint: platform === 'web',
		openWorldHint: true,
	});
});

test('WebMCP supplies browser hints for every tool', () => {
	const tools = [...webMcpTools()];
	expect(tools.map(({ name }) => name)).toEqual(platformCommands('web').map(({ name }) => name));
	for (const { annotations } of tools) {
		expect(annotations.effectHint).toMatch(/^(none|modifies|consequential)$/u);
		expect(annotations.outputTrustHint).toBe('untrusted');
		expect(annotations.audienceHint).toBe('user');
	}
});
