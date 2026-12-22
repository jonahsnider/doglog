import { useHotkey } from '@tanstack/react-hotkeys';
import { useState } from 'react';
import type { FieldTool } from './pencil';
import type { Mark } from './measurements';

export function useAnnotations(hovered: boolean, view: '2d' | '3d', season: number) {
	const [tool, setTool] = useState<FieldTool>();
	const [marks, setMarks] = useState<Mark[]>([]);
	const [previous, setPrevious] = useState({ view, season });
	if (previous.season !== season || previous.view !== view) {
		setPrevious({ view, season });
		if (previous.season === season) {
			setMarks(marks.filter((mark) => mark.tool === 'distance'));
			if (tool === 'angle') {
				setTool('distance');
			}
		} else {
			setMarks([]);
			setTool(undefined);
		}
	}
	const clear = () => {
		setTool(undefined);
		setMarks([]);
	};
	const toggle = (next: FieldTool) => {
		if (tool === next) {
			clear();
		} else {
			setTool(next);
		}
	};
	const active = { enabled: hovered, conflictBehavior: 'allow' } as const;
	useHotkey('M', () => toggle('distance'), active);
	useHotkey('A', () => toggle('angle'), { ...active, enabled: hovered && view === '2d' });
	useHotkey('P', () => toggle('pencil'), active);
	useHotkey('Escape', clear, { ...active, enabled: hovered && tool !== undefined });
	return { tool, marks, setMarks, toggle };
}

export type Annotations = ReturnType<typeof useAnnotations>;
