import { borderVars, radiusVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useHotkeys } from '@tanstack/react-hotkeys';
import { lazy, type PointerEvent, type ReactNode, Suspense, useRef, useState } from 'react';
import { Field2d } from '@/widgets/field/field-2d';
import { loadField3d } from '@/widgets/field/load-3d';
import { fieldMarker } from './markers.stylex';
import { ViewToggle } from '@/widgets/view-toggle';
import type { WidgetProps } from '@/widgets/widget-type';

const styles = stylex.create({
	// Fills the pane under its header, with bottom corners inside the pane's, see `PaneView`
	root: {
		height: '100%',
		overflow: 'hidden',
		borderEndStartRadius: `calc(var(--pane-radius, ${radiusVars['--radius-element']}) - var(--pane-border-width, ${borderVars['--border-width']}))`,
		borderEndEndRadius: `calc(var(--pane-radius, ${radiusVars['--radius-element']}) - var(--pane-border-width, ${borderVars['--border-width']}))`,
	},
});

const Field3d = lazy(loadField3d);
const viewShortcuts = { '2d': '2', '3d': '3' } as const;

type ClientPoint = Pick<PointerEvent, 'clientX' | 'clientY'>;
export type PointerInField = (element: Element) => ClientPoint | undefined;
export type FieldViewProps = WidgetProps & { viewToggle: ReactNode; pointerIn: PointerInField };

/** The field in 2D, or in 3D once its renderer has loaded */
export function Field(props: WidgetProps) {
	const [hovered, setHovered] = useState(false);
	const clientPoint = useRef<ClientPoint>(undefined);
	const trackPointer = ({ clientX, clientY }: PointerEvent) => {
		clientPoint.current = { clientX, clientY };
	};
	const pointerIn: PointerInField = (element) => {
		const point = clientPoint.current;
		return point && element.contains(document.elementFromPoint(point.clientX, point.clientY)) ? point : undefined;
	};
	const view = props.options['view'] === '3d' ? '3d' : '2d';
	const setView = (next: string) => props.setOption('view', next);
	useHotkeys(
		Object.entries(viewShortcuts).map(([value, hotkey]) => ({
			hotkey,
			callback: () => setView(value),
			options: { enabled: hovered && value !== view },
		})),
		{ conflictBehavior: 'allow', ignoreDefaultPrevented: true },
	);
	const viewToggle = <ViewToggle view={view} onChange={setView} shortcuts={viewShortcuts} />;
	// Keep hover and the pointer position on the same element when the renderer changes.
	return (
		<div
			{...stylex.props(fieldMarker, styles.root)}
			onPointerEnter={(event) => {
				trackPointer(event);
				setHovered(true);
			}}
			onPointerMoveCapture={trackPointer}
			onPointerLeave={() => {
				clientPoint.current = undefined;
				setHovered(false);
			}}
		>
			{view === '3d' ? (
				<Suspense fallback={null}>
					<Field3d {...props} viewToggle={viewToggle} pointerIn={pointerIn} />
				</Suspense>
			) : (
				<Field2d {...props} viewToggle={viewToggle} pointerIn={pointerIn} />
			)}
		</div>
	);
}
