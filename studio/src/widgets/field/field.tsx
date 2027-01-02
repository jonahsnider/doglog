import { elementAt } from '@/lib/overlay-root';
import { useOverlayDemand } from './overlays';
import { borderVars, radiusVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useHotkeys } from '@tanstack/react-hotkeys';
import { lazy, type PointerEvent, type ReactNode, type Ref, Suspense, useEffect, useRef, useState } from 'react';
import { domAnimation, LazyMotion, m } from 'motion/react';
import { duration, useMotionTransition, useReducesMotion } from '@/lib/motion';
import type { LookDown } from '@/three/field-framing';
import { setCameraMatch, useCameraMatch, useShareFieldView } from '@/widgets/field/camera-match';
import { useAnnotations, type Annotations } from './use-annotations';
import { supportsExtensions } from '@/embed/mode';
import { WidgetEmpty, WidgetLoading } from '@/widgets/widget-empty';
import MapPinOffIcon from 'lucide-react/icons/map-pin-off';
import { type FieldSeason, useFieldSeason } from './seasons';
import { Field2d } from '@/widgets/field/field-2d';
import type { TopView } from '@/widgets/field/geometry';
import { loadField3d } from '@/widgets/field/load-3d';
import { fieldMarker } from './markers.stylex';
import { type View, ViewToggle } from '@/widgets/view-toggle';
import type { WidgetProps } from '@/widgets/widget-type';

const styles = stylex.create({
	// Fills the pane under its header, with bottom corners inside the pane's, see `PaneView`
	root: {
		display: 'grid',
		height: '100%',
		gridTemplate: 'minmax(0, 1fr) / minmax(0, 1fr)',
		overflow: 'hidden',
		borderEndStartRadius: `calc(var(--pane-radius, ${radiusVars['--radius-element']}) - var(--pane-border-width, ${borderVars['--border-width']}))`,
		borderEndEndRadius: `calc(var(--pane-radius, ${radiusVars['--radius-element']}) - var(--pane-border-width, ${borderVars['--border-width']}))`,
	},
	// Both views are drawn in the same place while the camera moves between them
	layer: { gridArea: '1 / 1', minWidth: 0, minHeight: 0 },
	hidden: { visibility: 'hidden' },
});

const Field3d = lazy(loadField3d);
const viewShortcuts = { '2d': '2', '3d': '3' } as const;

type ClientPoint = Pick<PointerEvent, 'clientX' | 'clientY'>;
export type PointerInField = (element: Element) => ClientPoint | undefined;
export type FieldViewProps = WidgetProps & {
	season: FieldSeason;
	annotations: Annotations;
	viewToggle: ReactNode;
	pointerIn: PointerInField;
};
/** `topView` says what the 2D view shows, for the 3D camera to look down at when switching views */
export type Field2dProps = FieldViewProps & { topView: Ref<() => TopView | undefined> };
export type Field3dProps = FieldViewProps & { lookDown: Omit<LookDown, 'ready'> };

/**
 * The view that's shown, which stays the last one until the camera looks down and they fade into each other, and the
 * view in front, which the 2D view fades in or out to
 */
function useShownView(view: View, paneId: string) {
	const [shown, setShown] = useState(view);
	const [fadingTo, setFadingTo] = useState<View>();
	const reducesMotion = useReducesMotion();
	// A camera matched to video has no orbit to move from
	const cameraMatched = useCameraMatch(paneId) !== undefined;
	if (shown !== view && (reducesMotion || (shown === '3d' && cameraMatched))) {
		setShown(view);
	}
	if (fadingTo !== undefined && fadingTo !== view) {
		setFadingTo(undefined);
	}
	return {
		shown,
		front: fadingTo ?? shown,
		fadeTo: () => setFadingTo(view),
		faded: () => {
			if (fadingTo !== undefined) {
				setShown(fadingTo);
				setFadingTo(undefined);
			}
		},
	};
}

/** Says why the picked season can't be drawn, instead of drawing another season's field under the poses */
function MissingSeason({ id }: { id: string }) {
	const [extension, field] = id.split(':', 2);
	// An extension picks the season of the fields it shows, so they have no widget options
	const isEmbedded = import.meta.env.VITE_DOGLOG_WIDGETS === '1';
	const pickAnother = isEmbedded ? '.' : ', or pick another season in the widget options.';
	let title = `No ${id} field`;
	let description = `Update Studio${pickAnother}`;
	if (field !== undefined) {
		title = 'Field not available';
		description =
			supportsExtensions || isEmbedded
				? `Install or enable an extension with the ID “${extension}” that has the field “${field}”${pickAnother}`
				: `This field is from an extension. Open the dashboard in Studio on the web or desktop${pickAnother}`;
	}
	return <WidgetEmpty icon={<MapPinOffIcon aria-hidden />} title={title} description={description} />;
}

/** The field of the picked season, or why it can't be drawn */
export function Field(props: WidgetProps) {
	const id = props.options['season'];
	const season = useFieldSeason(id);
	if (season === 'loading') {
		return <WidgetLoading label="Loading field" hasVisibleLabel={false} isCapturePending />;
	}
	return season ? <SeasonWidget {...props} season={season} /> : <MissingSeason id={id!} />;
}

/**
 * The field in 2D, or in 3D once its renderer has loaded. Switching views moves the 3D camera between its orbit and
 * looking straight down like the 2D view, which is drawn from the same model, and fades between them while it looks
 * down. The 2D view is over the 3D one, so its opacity fades both ways.
 */
function SeasonWidget(props: WidgetProps & { season: FieldSeason }) {
	useOverlayDemand(props.options['overlays']);
	const [hovered, setHovered] = useState(false);
	const clientPoint = useRef<ClientPoint>(undefined);
	const trackPointer = ({ clientX, clientY }: PointerEvent) => {
		clientPoint.current = { clientX, clientY };
	};
	const pointerIn: PointerInField = (element) => {
		const point = clientPoint.current;
		return point && element.contains(elementAt(element, point.clientX, point.clientY)) ? point : undefined;
	};
	const view: View = props.options['view'] === '3d' ? '3d' : '2d';
	useShareFieldView(props.paneId, view);
	// The 2D view can still be drawn after a match, ex. while a zoomed pane hides the field, so this goes by the option
	useEffect(() => {
		if (view === '2d') {
			setCameraMatch(props.paneId, undefined);
		}
	}, [props.paneId, view]);
	const annotations = useAnnotations(hovered, view, props.season.id);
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

	const { shown, front, fadeTo, faded } = useShownView(view, props.paneId);
	// Keep the 2D drawing faint once the camera starts to tilt
	const fade = useMotionTransition({ duration: duration.fastMin, ease: front === '3d' ? 'easeOut' : 'easeIn' });
	const topView = useRef<() => TopView | undefined>(null);
	const lookDown: Omit<LookDown, 'ready'> = {
		// Start rising as soon as the first 3D frame starts fading in
		active: view === '2d' || front === '2d',
		topView: () => topView.current?.(),
		onDown: fadeTo,
	};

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
			<LazyMotion features={domAnimation} strict>
				{(view === '3d' || shown === '3d') && (
					<div key="3d" {...stylex.props(styles.layer, front !== '3d' && shown !== '3d' && styles.hidden)}>
						<Suspense fallback={<div data-capture-pending />}>
							<Field3d
								{...props}
								annotations={annotations}
								viewToggle={viewToggle}
								pointerIn={pointerIn}
								lookDown={lookDown}
							/>
						</Suspense>
					</div>
				)}
				{(view === '2d' || shown === '2d') && (
					<m.div
						key="2d"
						{...stylex.props(styles.layer)}
						inert={front !== '2d'}
						initial={false}
						animate={{ opacity: front === '2d' ? 1 : 0 }}
						transition={fade}
						onAnimationComplete={faded}
					>
						<Field2d
							{...props}
							annotations={annotations}
							viewToggle={viewToggle}
							pointerIn={pointerIn}
							topView={topView}
						/>
					</m.div>
				)}
			</LazyMotion>
		</div>
	);
}
