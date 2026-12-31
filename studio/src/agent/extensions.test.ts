import { expect, test } from 'vite-plus/test';
import * as z from 'zod';
import { commands, platformCommands } from '@doglog/dashboards/agent/commands';
import { createInputLayout } from '@doglog/dashboards/agent/layouts';
import { updatePaneEdit } from '@doglog/dashboards/agent/layout-edits';
import { describeLayout } from '@doglog/dashboards/agent/describe-layout';
import { extensionWidgetType } from '@/dashboards/layout-context';
import { runAgentCommand } from '@/agent/registry';
import { clearDiagnostics, reportDiagnostic } from '@/extensions/diagnostics';
import type { Extension } from '@/extensions/manager';

const team: Extension = {
	key: 'team:org.test',
	source: 'team',
	active: true,
	baseUrl: 'https://extension.invalid/',
	manifest: {
		id: 'org.test',
		name: 'Test',
		version: '1.0.0',
		studioVersion: '2026.7.0',
		widgets: [
			{
				id: 'speed',
				name: 'Speed',
				entry: 'index.html',
				bindings: { target: { name: 'Target', type: 'double' } },
				options: { limit: { name: 'Limit', type: 'number', min: 1, max: 10 } },
			},
		],
	},
};

test('agents must specify the scope of an extension removal', async () => {
	await expect(runAgentCommand('extension_remove', { key: team.key })).rejects.toMatchObject({ invalidInput: true });
});

test('diagnostics are scoped to both the requested extension and pane', async () => {
	const { key } = team;
	try {
		reportDiagnostic(key, 'first', 'warn', 'First');
		reportDiagnostic(key, 'second', 'warn', 'Second');
		reportDiagnostic('other', 'first', 'error', 'Other');
		const { result } = await runAgentCommand('extension_diagnostics', { key, paneId: 'first' });
		expect(result).toMatchObject({ diagnostics: [{ message: 'First' }] });
	} finally {
		clearDiagnostics(key);
		clearDiagnostics('other');
	}
});

test('only desktop agents can install local extension files', () => {
	expect(platformCommands('web').some((command) => command.name === 'extension_install')).toBe(false);
	const install = platformCommands('desktop').find((command) => command.name === 'extension_install')!;
	expect(install.input.safeParse({ path: '/tmp/test.doglogx' }).success).toBe(true);
	expect(install.input.safeParse({ path: '/tmp/test.wpilog' }).success).toBe(false);
});

test('extension widgets validate options and roles against the active manifest even without a log', () => {
	const type = 'org.test/speed';
	const layoutContext = { widgetType: (id: string) => extensionWidgetType(id, [team]), entryOf: () => undefined };
	function create(role: string) {
		const { layout } = commands.dashboard_create.input.parse({
			layout: { kind: 'pane', widget: { type, bindings: [{ entry: '/Target', role }], options: { limit: '4' } } },
		});
		return createInputLayout(layout!, layoutContext);
	}
	const layout = create('target');
	expect(describeLayout(layout, layoutContext, false, false)).toMatchObject({
		widget: { type, bindings: [{ entry: '/Target', role: 'target' }], options: { limit: '4' } },
	});
	expect(() => create('missing')).toThrow("isn't a role");
	function update(widget: unknown) {
		const input = commands.pane_update.input.parse({ dashboardId: 'dashboard', paneId: layout.id, widget });
		return updatePaneEdit(layout, input, layoutContext);
	}
	expect(() => update({ type, options: { limit: '11' } })).toThrow('range');
	expect(() => update({ type, options: { extensionState: 'private' } })).toThrow('Invalid options');
	expect(() => update({ type: 'org.test/missing' })).toThrow("isn't available");
	expect(() => update({ type: 'unknown' })).toThrow(z.ZodError);
	expect(describeLayout(update({ type, options: { limit: '5' } }), layoutContext, false, false)).toMatchObject({
		widget: { options: { limit: '5' } },
	});
});

test('agents cannot invoke an unavailable extension command', async () => {
	const { result } = await runAgentCommand('extension_command_list', {});
	expect(result).toEqual({ commands: [] });
	await expect(runAgentCommand('extension_command_run', { id: 'missing/test', args: { shot: 1 } })).rejects.toThrow(
		'unavailable to agents',
	);
});
