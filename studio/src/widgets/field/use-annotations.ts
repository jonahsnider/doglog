import { useHotkey } from '@tanstack/react-hotkeys';
import { useEffect, useState } from 'react';
import { editorHistory, editorHistoryChanged } from '@/commands/editor-history';
import type { FieldTool } from './pencil';
import type { Mark } from './measurements';
import type { FieldPoint } from './geometry';

type Annotation = Mark | { tool: 'pencil'; points: FieldPoint[] };
const historyLimit = 100;
const empty = { steps: [[]] as Annotation[][], index: 0 };

export function useAnnotations(hovered: boolean, view: '2d' | '3d', season: number) {
	const [tool, setTool] = useState<FieldTool>();
	const [history, setHistory] = useState(empty);
	const { steps, index } = history;
	const items = steps[index]!;
	const [selected, select] = useState<string>();
	const [previous, setPrevious] = useState({ view, season });
	const clear = () => {
		setTool(undefined);
		setHistory(empty);
		select(undefined);
	};
	if (previous.view !== view || previous.season !== season) {
		setPrevious({ view, season });
		if (previous.season === season) {
			select(undefined);
			setHistory({ steps: [items.filter((item) => item.tool === 'distance')], index: 0 });
			if (tool === 'angle') {
				setTool('distance');
			}
		} else {
			clear();
		}
	}
	const toggle = (next: FieldTool) => {
		if (tool === next) {
			clear();
		} else {
			setTool(next);
			select(undefined);
		}
	};
	const edit = (next: Annotation[]) => {
		const past = steps.slice(Math.max(0, index + 1 - historyLimit), index + 1);
		setHistory({ steps: [...past, next], index: past.length });
		select(undefined);
	};
	const remove = () => {
		if (selected !== undefined) {
			edit(items.filter((_, i) => String(i) !== selected));
		}
	};
	const enabled = hovered && tool !== undefined;
	useEffect(() => {
		if (!enabled) {
			return undefined;
		}
		const target = {
			canTravel: (direction: 'undo' | 'redo') => (direction === 'undo' ? index > 0 : index < steps.length - 1),
			travel: (direction: 'undo' | 'redo') => {
				if (target.canTravel(direction)) {
					select(undefined);
					setHistory({ steps, index: index + (direction === 'undo' ? -1 : 1) });
				}
			},
		};
		editorHistory.current = target;
		editorHistoryChanged();
		return () => {
			if (editorHistory.current === target) {
				editorHistory.current = undefined;
				editorHistoryChanged();
			}
		};
	}, [enabled, index, steps]);
	const active = { enabled: hovered, conflictBehavior: 'allow', ignoreInputs: true } as const;
	useHotkey('M', () => toggle('distance'), active);
	useHotkey('A', () => toggle('angle'), { ...active, enabled: hovered && view === '2d' });
	useHotkey('P', () => toggle('pencil'), active);
	const deleting = { ...active, enabled: enabled && selected !== undefined };
	useHotkey('Backspace', remove, deleting);
	useHotkey('Delete', remove, deleting);
	return {
		tool,
		items,
		add: (item: Annotation) => edit([...items, item]),
		toggle,
		clear,
		selected,
		select,
		remove,
		enabled,
		view,
	};
}
export type Annotations = ReturnType<typeof useAnnotations>;
