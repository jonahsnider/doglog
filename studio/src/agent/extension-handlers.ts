import { invoke } from '@tauri-apps/api/core';
import { AgentError } from '@doglog/dashboards/agent/agent-error';
import type { Handlers } from '@doglog/dashboards/agent/commands';
import { getDiagnostics } from '@/extensions/diagnostics';
import {
	connectExtension,
	type Extension,
	getExtensions,
	installExtension,
	publishExtension,
	removeExtension,
} from '@/extensions/manager';
import { pagePath } from '@/extensions/pages';

function describe({ key, manifest, source, active, error }: Extension) {
	const { id, name, version, widgets } = manifest;
	return {
		key,
		id,
		name,
		version,
		source,
		active,
		error,
		logParsers: manifest.logParsers?.map((parser) => ({
			id: parser.id,
			name: parser.name,
			extensions: parser.extensions,
		})),
		widgets: widgets.filter((widget) => widget.pageOnly !== true).map((widget) => `${id}/${widget.id}`),
		pages: manifest.pages?.map((page) => ({ id: page.id, name: page.name, path: pagePath(id, page.id) })),
	};
}

function requireExtension(key: string, source?: Extension['source']) {
	const extension = getExtensions().find((item) => item.key === key);
	if (!extension || (source !== undefined && source !== extension.source)) {
		throw new AgentError('No matching extension. Check its key and source with `extension_list`.');
	}
	return extension;
}

type ExtensionHandlers = Pick<Handlers, Extract<keyof Handlers, `extension_${string}`>>;

export const extensionHandlers: ExtensionHandlers = {
	extension_list: () => ({ extensions: getExtensions().map((extension) => describe(extension)) }),
	extension_get: ({ key }) => {
		const extension = requireExtension(key);
		return { ...describe(extension), manifest: extension.manifest };
	},
	extension_install: async ({ path, replace }) => {
		if (!STUDIO_DESKTOP) {
			throw new AgentError('Only the desktop app installs extensions from a local path.');
		}
		const bytes = await invoke<ArrayBuffer>('read_file', { path });
		await installExtension(new Uint8Array(bytes), replace);
	},
	extension_remove: ({ key, source }) => removeExtension(requireExtension(key, source).key),
	extension_publish: ({ key }) => publishExtension(requireExtension(key, 'local').key),
	extension_connect: ({ url }) => connectExtension(url),
	extension_disconnect: ({ key }) => removeExtension(requireExtension(key, 'development').key),
	extension_command_list: async () => {
		const { listExtensionCommands } = await import('@/extensions/commands');
		return { commands: listExtensionCommands() };
	},
	extension_command_variations: async ({ id, args }) => {
		const { listCommandVariations } = await import('@/extensions/commands');
		return { variations: [...(await listCommandVariations(id, args))] };
	},
	extension_command_run: async ({ id, args, variationId }) => {
		const { runExtensionCommand } = await import('@/extensions/commands');
		return { result: await runExtensionCommand(id, args, variationId) };
	},
	extension_diagnostics: ({ key, paneId }) => ({
		diagnostics: getDiagnostics().filter(
			(item) => (key === undefined || item.key === key) && (paneId === undefined || item.paneId === paneId),
		),
	}),
};
