// Runs the hosted MCP server's Cloud dashboard commands, see `./commands.ts`. Convex checks the agent's connection and
// sends the command with the team's dashboards, see `routes/dashboard-sync/admin/agent.ts`. Each dashboard is read from
// its object's updates into a Loro document, changed with Studio's own functions, and the change appended as an update,
// so members' Studios merge it like a teammate's edit. Only for teams without end-to-end encryption.
import { LoroDoc } from 'loro-crdt';
import * as z from 'zod';
import { AgentError } from '@doglog/dashboards/agent/agent-error';
import {
	checkPaneMove,
	createBindingsEdit,
	createPaneEdit,
	deleteBindingEdit,
	requirePane,
	updateBindingEdit,
	updatePaneEdit,
} from '@doglog/dashboards/agent/layout-edits';
import { describeLayout } from '@doglog/dashboards/agent/describe-layout';
import { createInputLayout, type LayoutContext, tooManyPanes } from '@doglog/dashboards/agent/layouts';
import {
	copyNotesAndComputed,
	type DashboardContents,
	readDashboardDoc,
	readSharing,
	setDashboardLocked,
	writeDashboardDoc,
	writeSharing,
} from '@doglog/dashboards/dashboards/doc';
import { dashboardName } from '@doglog/dashboards/dashboards/label';
import { changesLockedParts, DashboardLockedError, requireUnlocked } from '@doglog/dashboards/dashboards/lock';
import {
	canJoinLayouts,
	closePane,
	createPane,
	movePane,
	type PaneNode,
	type SplitDirection,
} from '@doglog/dashboards/panes/layout';
import { joinDashboardLayouts, restoreLayout, snapshotLayout } from '@doglog/dashboards/panes/layout-snapshot';
import { childSizes } from '@doglog/dashboards/panes/split-sizes';
import type { EntryInfo } from '@doglog/dashboards/data/entry-kind';
import { getWidgetDefinition } from '@doglog/dashboards/widgets/definitions';
import { type DashboardCommandName, dashboardCommands } from './commands';

/** Where the team's dashboards are stored, see `DashboardSyncObject.agentRead` */
export interface DashboardUpdates {
	read(dashboardId: string): Promise<Uint8Array[]>;
	append(dashboardId: string, update: Uint8Array): Promise<void>;
}

export interface DashboardCommand {
	teamId: string;
	/** The team's dashboards, from Convex */
	dashboardIds: readonly string[];
	command: DashboardCommandName;
	input: unknown;
	/** The ID a dashboard the command creates gets */
	newDashboardId: string;
}

export type DashboardCommandResult = { result: unknown; created: string[] } | { error: string };

/** Cloud has no source, so layouts are checked against the widget definitions alone */
const layoutContext: LayoutContext<EntryInfo> = { widgetType: getWidgetDefinition, entryOf: () => undefined };

/** Dashboards are shown wider than they're tall, so panes split like they would on a 16:9 screen */
const dashboardAspect = 16 / 9;

/** The direction Studio would split a pane in when the user adds a widget to it, along its longer side */
function splitDirectionIn(layout: PaneNode, paneId: string): SplitDirection {
	const find = (node: PaneNode, width: number, height: number): SplitDirection | undefined => {
		if (node.kind === 'pane') {
			return node.id === paneId ? (height > width ? 'column' : 'row') : undefined;
		}
		const sizes = childSizes(node);
		return node.children
			.map((child, index) =>
				node.direction === 'row'
					? find(child, width * sizes[index]!, height)
					: find(child, width, height * sizes[index]!),
			)
			.find((direction) => direction !== undefined);
	};
	return find(layout, dashboardAspect, 1) ?? 'row';
}

class TeamDashboards {
	private readonly opened = new Map<string, { doc: LoroDoc; from: ReturnType<LoroDoc['oplogVersion']> | undefined }>();
	readonly created: string[] = [];

	private readonly store: DashboardUpdates;
	private readonly command: DashboardCommand;

	constructor(store: DashboardUpdates, command: DashboardCommand) {
		this.store = store;
		this.command = command;
	}

	private get scope(): string {
		return `cloud:${this.command.teamId}`;
	}

	/** A dashboard shared with the team that nobody closed */
	async open(id: string): Promise<LoroDoc> {
		const existing = this.opened.get(id);
		if (existing) {
			return existing.doc;
		}
		const missing = new AgentError(`The team has no Cloud dashboard \`${id}\`, see \`dashboard_list\`.`);
		if (!this.command.dashboardIds.includes(id)) {
			throw missing;
		}
		const doc = new LoroDoc();
		const updates = await this.store.read(id);
		if (updates.length > 0) {
			doc.importBatch(updates);
		}
		const sharing = readSharing(doc);
		if (sharing.scope !== this.scope || sharing.deletedAt !== undefined) {
			throw missing;
		}
		this.opened.set(id, { doc, from: doc.oplogVersion() });
		return doc;
	}

	/** Every dashboard of the team that nobody closed, skipping ones that can't be read */
	async all(): Promise<{ id: string; doc: LoroDoc }[]> {
		const all = await Promise.all(
			this.command.dashboardIds.map(async (id) => ({ id, doc: await this.open(id).catch(() => undefined) })),
		);
		return all.flatMap(({ id, doc }) => (doc ? [{ id, doc }] : []));
	}

	/** A new dashboard shared with the team, see `newDashboardId` */
	create(contents: DashboardContents): { id: string; doc: LoroDoc } {
		const id = this.command.newDashboardId;
		const doc = new LoroDoc();
		writeDashboardDoc(doc, contents);
		writeSharing(doc, { scope: this.scope });
		doc.commit();
		this.opened.set(id, { doc, from: undefined });
		this.created.push(id);
		return { id, doc };
	}

	/** Change a dashboard's contents, refusing changes a lock keeps, like `updateDashboard()` in Studio */
	async update(id: string, change: (contents: DashboardContents) => DashboardContents): Promise<void> {
		const doc = await this.open(id);
		const contents = readDashboardDoc(doc);
		const changed = change(contents);
		if (contents.locked === true && changesLockedParts(contents, changed)) {
			throw new DashboardLockedError();
		}
		writeDashboardDoc(doc, changed);
		doc.commit();
	}

	async close(id: string): Promise<void> {
		const doc = await this.open(id);
		writeSharing(doc, { ...readSharing(doc), deletedAt: Date.now() });
		doc.commit();
	}

	async describe(id: string) {
		const contents = readDashboardDoc(await this.open(id));
		return {
			id,
			name: dashboardName(contents),
			locked: contents.locked === true,
			problems: [noEntriesProblem],
			layout: describeLayout(contents.layout, layoutContext, false, false),
		};
	}

	/** Append what changed to each dashboard's updates */
	async save(): Promise<void> {
		await Promise.all(
			[...this.opened].map(async ([id, { doc, from }]) => {
				const update = from ? doc.export({ mode: 'update', from }) : doc.export({ mode: 'snapshot' });
				if (from === undefined || doc.oplogVersion().compare(from) !== 0) {
					await this.store.append(id, update);
				}
			}),
		);
	}
}

const noEntriesProblem =
	"Bindings weren't checked against the team's logs. Studio checks them when a member opens the dashboard.";

async function run(dashboards: TeamDashboards, name: DashboardCommandName, raw: unknown): Promise<unknown> {
	const parsed = dashboardCommands[name].input.safeParse(raw ?? {});
	if (!parsed.success) {
		throw new AgentError(`Invalid input for \`${name}\`:\n${z.prettifyError(parsed.error)}`);
	}
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Validated with the command's own schema
	const input = parsed.data as never;
	return handlers[name](dashboards, input);
}

type Input<Name extends DashboardCommandName> = z.output<(typeof dashboardCommands)[Name]['input']>;

const handlers: { [Name in DashboardCommandName]: (dashboards: TeamDashboards, input: Input<Name>) => unknown } = {
	dashboard_list: async (dashboards) => ({
		dashboards: (await dashboards.all()).map(({ id, doc }) => {
			const contents = readDashboardDoc(doc);
			return { id, name: dashboardName(contents), locked: contents.locked === true };
		}),
	}),

	dashboard_get: (dashboards, { dashboardId }) => dashboards.describe(dashboardId),

	dashboard_create: (dashboards, { name, layout }) => {
		const trimmed = name?.trim();
		const { id } = dashboards.create({
			name: trimmed === '' ? undefined : trimmed,
			layout: layout ? createInputLayout(layout, layoutContext) : createPane(),
		});
		return dashboards.describe(id);
	},

	dashboard_update: async (dashboards, { dashboardId, name, locked }) => {
		const doc = await dashboards.open(dashboardId);
		// Unlocked before renaming and locked after, so one call can do both
		if (locked === false) {
			setDashboardLocked(doc, false);
		}
		if (name !== undefined) {
			const trimmed = name.trim();
			await dashboards.update(dashboardId, (contents) => ({ ...contents, name: trimmed === '' ? undefined : trimmed }));
		}
		if (locked === true) {
			setDashboardLocked(doc, true);
		}
		return dashboards.describe(dashboardId);
	},

	dashboard_delete: async (dashboards, { dashboardId }) => {
		await dashboards.close(dashboardId);
		return null;
	},

	dashboard_duplicate: async (dashboards, { dashboardId }) => {
		const from = await dashboards.open(dashboardId);
		const { name, layout } = readDashboardDoc(from);
		const { id, doc } = dashboards.create({ name, layout: restoreLayout(snapshotLayout(layout)) });
		copyNotesAndComputed(from, doc);
		return dashboards.describe(id);
	},

	dashboard_combine: async (dashboards, { dashboardIds }) => {
		if (new Set(dashboardIds).size !== dashboardIds.length) {
			throw new AgentError('Each dashboard can only be combined once.');
		}
		const contents = await Promise.all(dashboardIds.map(async (id) => readDashboardDoc(await dashboards.open(id))));
		const layouts = contents.map(({ layout }) => layout);
		if (!canJoinLayouts(layouts)) {
			throw tooManyPanes('row');
		}
		requireUnlocked(contents);
		const [first, ...others] = dashboardIds;
		await dashboards.update(first!, (current) => ({ ...current, layout: joinDashboardLayouts(layouts) }));
		for (const id of others) {
			await dashboards.close(id);
		}
		return dashboards.describe(first!);
	},

	pane_create: async (dashboards, input) => {
		let paneId = '';
		await dashboards.update(input.dashboardId, (contents) => {
			const created = createPaneEdit(
				contents.layout,
				input,
				layoutContext,
				splitDirectionIn(contents.layout, input.paneId),
			);
			paneId = created.paneId;
			return { ...contents, layout: created.layout };
		});
		return { paneId, dashboard: await dashboards.describe(input.dashboardId) };
	},

	pane_update: async (dashboards, input) => {
		await dashboards.update(input.dashboardId, (contents) => ({
			...contents,
			layout: updatePaneEdit(contents.layout, input, layoutContext),
		}));
		return dashboards.describe(input.dashboardId);
	},

	pane_move: async (dashboards, input) => {
		await dashboards.update(input.dashboardId, (contents) => {
			checkPaneMove(contents.layout, input);
			return { ...contents, layout: movePane(contents.layout, input.paneId, input.targetPaneId, input.side) };
		});
		return dashboards.describe(input.dashboardId);
	},

	pane_delete: async (dashboards, { dashboardId, paneId }) => {
		await dashboards.update(dashboardId, (contents) => {
			requirePane(contents.layout, paneId);
			return { ...contents, layout: closePane(contents.layout, paneId) };
		});
		return dashboards.describe(dashboardId);
	},

	binding_create: async (dashboards, input) => {
		let bindingIds: string[] = [];
		await dashboards.update(input.dashboardId, (contents) => {
			const created = createBindingsEdit(contents.layout, input, layoutContext);
			bindingIds = created.bindingIds;
			return { ...contents, layout: created.layout };
		});
		return { bindingIds, dashboard: await dashboards.describe(input.dashboardId) };
	},

	binding_update: async (dashboards, input) => {
		await dashboards.update(input.dashboardId, (contents) => ({
			...contents,
			layout: updateBindingEdit(contents.layout, input, layoutContext),
		}));
		return dashboards.describe(input.dashboardId);
	},

	binding_delete: async (dashboards, input) => {
		await dashboards.update(input.dashboardId, (contents) => ({
			...contents,
			layout: deleteBindingEdit(contents.layout, input),
		}));
		return dashboards.describe(input.dashboardId);
	},
};

/** Run a command, saving its changes. Errors the agent can fix come back as `error`, others throw. */
export async function runDashboardCommand(
	store: DashboardUpdates,
	command: DashboardCommand,
): Promise<DashboardCommandResult> {
	const dashboards = new TeamDashboards(store, command);
	try {
		const result = await run(dashboards, command.command, command.input);
		await dashboards.save();
		return { result: result ?? null, created: dashboards.created };
	} catch (error) {
		if (error instanceof AgentError) {
			return { error: error.message };
		}
		if (error instanceof DashboardLockedError) {
			return {
				error:
					"The dashboard is locked, so it wasn't changed. If the user asked for this edit, unlock it with `dashboard_update` and `locked: false`.",
			};
		}
		throw error;
	}
}
