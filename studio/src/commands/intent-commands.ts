// Studio's own commands for the intents extensions can also handle, through the same functions its menus use
import DownloadIcon from 'lucide-react/icons/download';
import LayoutDashboardIcon from 'lucide-react/icons/layout-dashboard';
import SquareArrowOutUpRightIcon from 'lucide-react/icons/square-arrow-out-up-right';
import type { IntentRequest, IntentTarget, RegisteredCommand, RegisteredTrigger } from '@/commands/registry';
import { addDashboardWidget, requireDashboardWidget } from '@/dashboards/add-widget';
import type { Entry } from '@/data/data-store';
import { canExportLive, saveFileAs, saveLiveData } from '@/data/export-live';
import { embeddedLogFormat } from '@/data/samples';
import { getSource } from '@/data/source-store';
import { isExportingVideo } from '@/desktop/video-export';
import { canEditDashboards } from '@/embed/options';
import { defaultWidget, getWidgetType } from '@/widgets/registry';
import type { Widget } from '@doglog/dashboards/panes/layout';
import { createWidget } from '@doglog/dashboards/widgets/bindings';
import { acceptsEntry } from '@doglog/dashboards/widgets/widget-definition';

/** The widget to show an entry in, its usual one unless `widget` picks a type. `undefined` if it can't show the entry. */
function entryWidget(entry: Entry, widget: string | undefined): Widget | undefined {
	const usual = defaultWidget(entry);
	if (widget === undefined || usual?.type === widget) {
		return usual;
	}
	const type = getWidgetType(widget);
	return type && acceptsEntry(type, entry) ? createWidget(type, [entry.name]) : undefined;
}

function visualize({ target, widget: typeId, dashboardId, interactive }: IntentRequest): void {
	const widget = target.entry && entryWidget(target.entry, typeId);
	if (!widget) {
		throw new Error('This widget can’t show the entry.');
	}
	if (dashboardId === undefined) {
		throw new Error('Open a dashboard first.');
	}
	if (!canEditDashboards() || isExportingVideo()) {
		throw new Error('Dashboard changes are unavailable.');
	}
	if (interactive) {
		addDashboardWidget(dashboardId, widget);
	} else {
		requireDashboardWidget(dashboardId, widget);
	}
}

/** The file name of a log embedded in an entry, from the open log and the entry, ex. `qual12_Hoot.hoot` */
export function embeddedLogName(entry: Entry): string {
	const timeBase = getSource();
	const logName = timeBase?.type === 'log' ? timeBase.fileName.replace(/\.[^.]*$/u, '') : undefined;
	const entryName = entry.name.slice(entry.name.lastIndexOf('/') + 1);
	return `${logName === undefined ? '' : `${logName}_`}${entryName}.${embeddedLogFormat(entry.type)}`;
}

async function exportTarget({ entry }: IntentTarget): Promise<void> {
	if (!entry) {
		await saveLiveData();
		return;
	}
	const format = embeddedLogFormat(entry.type);
	if (!entry.embeddedLog || format === undefined) {
		throw new Error('This entry has no original log to export.');
	}
	const name = embeddedLogName(entry);
	await saveFileAs(
		new Blob([entry.embeddedLog]),
		name,
		{ name: `.${format} log`, extensions: [format] },
		`Exported ${name}`,
	);
}

type IntentCommand = RegisteredCommand & Required<Pick<RegisteredCommand, 'handles'>>;

/** Run by intent. Running one by its ID also needs a resource, see `requestCommands()`. */
function intentCommand(
	command: Omit<IntentCommand, 'public' | 'run'>,
	handle: (request: IntentRequest) => void | Promise<void>,
): IntentCommand {
	async function run(trigger: RegisteredTrigger) {
		if (trigger.type !== 'intent') {
			throw new Error('This command needs a resource.');
		}
		await handle(trigger);
		return null;
	}
	return { ...command, public: true, run };
}

export const intentCommands = {
	open: intentCommand(
		{
			id: 'studio.open',
			name: 'Open in Studio',
			icon: SquareArrowOutUpRightIcon,
			handles: (intent) => intent === 'open',
		},
		async ({ getRef }) => {
			const { openResource } = await import('@/extensions/resources');
			await openResource(await getRef());
		},
	),
	visualize: intentCommand(
		{
			id: 'studio.visualize',
			name: 'Add to dashboard',
			icon: LayoutDashboardIcon,
			handles: (intent, { entry }, widget) =>
				intent === 'visualize' && entry !== undefined && entryWidget(entry, widget) !== undefined,
		},
		visualize,
	),
	export: intentCommand(
		{
			id: 'studio.export',
			name: 'Export',
			description: 'Saves live data, or the original log embedded in an entry.',
			icon: DownloadIcon,
			handles: (intent, { entry, source }) =>
				intent === 'export' &&
				(entry
					? entry.embeddedLog !== undefined && embeddedLogFormat(entry.type) !== undefined
					: source?.type === 'live' && canExportLive()),
		},
		({ target }) => exportTarget(target),
	),
};
