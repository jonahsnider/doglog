import { LoroDoc } from 'loro-crdt';
import * as z from 'zod';
import { readComputed } from '@doglog/dashboards/dashboards/computed-doc';
import { getDashboardNotes, readDashboardDoc, writeDashboardDoc } from '@doglog/dashboards/dashboards/doc';
import { createId } from '@doglog/dashboards/lib/random-id';
import { createPane, type PaneNode } from '@doglog/dashboards/panes/layout';
import { createWidget } from '@doglog/dashboards/widgets/bindings';
import { readDoc, readStorage, writeStorage } from '@/lib/persisted-store';
import { saveDashboardDoc } from '@/dashboards/saved-doc';

function emptyWidget(node: PaneNode | undefined, type: string): boolean {
	if (node?.kind !== 'pane' || node.size !== undefined || node.widget?.type !== type) {
		return false;
	}
	return z.strictObject({ bindings: z.tuple([]) }).safeParse(node.widget.config).success;
}

/** The old page saved its initial layout even when nobody opened it. Only bring over customized dashboards. */
export function migrateTuningDashboard(): string | undefined {
	const key = 'dashboard:tuning-panes';
	if (readStorage('migrated-tuning') !== undefined || readStorage(key) === undefined) {
		return undefined;
	}
	const doc = new LoroDoc();
	if (!readDoc(doc, key)) {
		return undefined;
	}
	const { layout } = readDashboardDoc(doc);
	const paired = layout.kind === 'split' && layout.direction === 'row';
	if (
		(paired
			? emptyWidget(layout.children[0], 'tuning') && emptyWidget(layout.children[1], 'graph')
			: emptyWidget(layout, 'graph')) &&
		readComputed(doc).size === 0 &&
		getDashboardNotes(doc).length === 0
	) {
		return undefined;
	}
	// Earlier versions only saved the panes beside the controls.
	if (!paired) {
		writeDashboardDoc(doc, {
			name: 'Tuning',
			layout: {
				kind: 'split',
				id: createId(),
				direction: 'row',
				children: [{ ...createPane(), widget: createWidget({ id: 'tuning' }) }, layout],
			},
		});
		doc.commit();
	}
	const id = createId();
	saveDashboardDoc(id, doc);
	if (readStorage(`dashboard:${id}`) === undefined) {
		return undefined;
	}
	writeStorage('migrated-tuning', id);
	return id;
}
