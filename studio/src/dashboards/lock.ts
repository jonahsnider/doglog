// What a locked dashboard keeps from changing, see the dashboards spec
import type { DashboardContents } from '@/dashboards/doc';
import type { PaneNode } from '@/panes/layout';

/** An edit to a locked dashboard, which `updateDashboard()` rejects without changing it */
export class DashboardLockedError extends Error {
	constructor() {
		super('The dashboard is locked.');
		this.name = 'DashboardLockedError';
	}
}

/** Throw a `DashboardLockedError` if any of the dashboards is locked */
export function requireUnlocked(dashboards: readonly { locked?: boolean | undefined }[]): void {
	if (dashboards.some((dashboard) => dashboard.locked === true)) {
		throw new DashboardLockedError();
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * A layout without what can change while it's locked: whether bindings are hidden, and the video widget's options, which
 * are only its video and how it's synced
 */
function lockedLayout(node: PaneNode): unknown {
	if (node.kind === 'split') {
		return { ...node, children: node.children.map((child) => lockedLayout(child)) };
	}
	const config = node.widget?.config;
	if (!isRecord(config)) {
		return node;
	}
	const { options, bindings, ...rest } = config;
	return {
		...node,
		widget: {
			...node.widget,
			config: {
				...rest,
				options: node.widget?.type === 'video' ? undefined : options,
				bindings: Array.isArray(bindings)
					? bindings.map((binding: unknown) => {
							if (!isRecord(binding)) {
								return binding;
							}
							const { hidden: _, ...kept } = binding;
							return kept;
						})
					: bindings,
			},
		},
	};
}

/** Sorts keys, since edits can rebuild an object with its keys in another order */
function sortedKeys(_key: string, value: unknown): unknown {
	return isRecord(value) ? Object.fromEntries(Object.entries(value).toSorted(([a], [b]) => (a < b ? -1 : 1))) : value;
}

/** The parts of a dashboard that locking it keeps, as a string to compare */
function keptParts({ name, layout }: DashboardContents): string {
	return JSON.stringify([name, lockedLayout(layout)], sortedKeys);
}

/** Whether `after` changes a part of a dashboard that locking it keeps */
export function changesLockedParts(before: DashboardContents, after: DashboardContents): boolean {
	return keptParts(before) !== keptParts(after);
}
