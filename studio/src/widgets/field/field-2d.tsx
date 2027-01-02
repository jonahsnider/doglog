import { toolStyles } from './markers.stylex';
import { colorVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useFieldTools } from './use-field-tools';
import { type PointerEvent, useEffect, useEffectEvent, useId, useImperativeHandle, useState } from 'react';
import { type Entry, useDataVersion } from '@/data/data-store';
import { useOverlayGestures } from './overlays';
import { Overlays2d } from './overlays-2d';
import { useCursorTime, usePlaying } from '@/timeline/timeline';
import { fieldValueAt } from '@/widgets/field/data';
import type { Field2dProps } from '@/widgets/field/field';
import {
	type FieldPoint,
	xAxisAngle,
	coordinatesTransform,
	fieldLayout,
	orientedField,
	toBlueWall,
	topViewOf,
} from '@/widgets/field/geometry';
import { FieldImage, Minimap, UnavailableNote } from '@/widgets/field/image';
import { preloadField3d } from '@/widgets/field/load-3d';
import { FieldLegend } from '@/widgets/field/field-legend';
import { fieldLegendItems } from '@/widgets/field/legend-items';
import { Readout } from '@/widgets/field/readout';
import { useCopyPosition2d } from '@/widgets/field/copy-position';
import { fieldDrawings } from '@/widgets/field/role-drawings';
import { useFieldImages } from '@/widgets/field/season-files';
import { useShared2dView } from '@/widgets/field/shared-view';
import { useFieldBox } from '@/widgets/field/use-field-box';
import { useFieldZoom } from '@/widgets/field/zoom';
import { SceneControls } from '@/widgets/scene-controls';
import { useMechanisms } from '@/widgets/use-mechanisms';
import { useSceneControls } from '@/widgets/use-scene-controls';

const styles = stylex.create({
	// The legend sizes itself to the room the field leaves in the stage
	stage: {
		position: 'relative',
		height: '100%',
		containerType: 'size',
		// Fade out the parts of the 3D field beyond the edges of the cropped drawing.
		backgroundColor: colorVars['--color-background-surface'],
	},
	landscape: { containerName: 'field-landscape' },
	portrait: { containerName: 'field-portrait' },
	box: { position: 'absolute', inset: 0, overflow: 'hidden', touchAction: 'none' },
	pannable: { cursor: { default: 'grab', ':active': 'grabbing' } },
	measuring: { cursor: 'crosshair' },

	// Keep the field on its own layer so fractional pane positions don't leave dark lines during playback.
	svg: { display: 'block', width: '100%', height: '100%', willChange: 'transform' },
	area: { pointerEvents: 'none', position: 'absolute' },
	// The controls reference and readout chips in the bottom corners, where the field leaves room for them until it's
	// zoomed in, letting pointer events through to the field
	overlay: {
		pointerEvents: 'none',
		position: 'absolute',
		inset: 0,
		display: 'flex',
		flexDirection: 'column',
		padding: spacingVars['--spacing-1-5'],
	},
});

/** Milliseconds after a field appears in 2D that its 3D view starts loading, so it doesn't slow down opening the log */
const preloadDelay = 2000;

export function Field2d(props: Field2dProps) {
	const { annotations, bindings, options, paneId, season, viewToggle, pointerIn, topView } = props;
	// three.js and the field's model load in the background, so switching to 3D doesn't wait for them
	useEffect(() => {
		const timeout = setTimeout(() => preloadField3d(season), preloadDelay);
		return () => clearTimeout(timeout);
	}, [season]);
	const { image, gamePieces, pending } = useFieldImages(season, options['stagedGamePieces'] !== 'hidden');

	const field = orientedField(options['orientation'], season);
	const { bounds, vertical } = field;
	const time = useCursorTime();
	const playing = usePlaying();
	const dataVersion = useDataVersion();

	const { box, boxRef, legendRef, readoutRef } = useFieldBox(bounds);
	const { view: fitted, area } = fieldLayout(bounds, box);
	const view = box.framing?.bounds === bounds ? box.framing.view : fitted;
	const clipId = useId();
	const { svgRef, zoom, active, transform, contentPointAt, startPan, movePan, endPan, reset, zoomTo } = useFieldZoom(
		bounds,
		view,
	);
	useShared2dView(paneId, field, view, box, zoom, zoomTo);
	/** Field position under the pointer, the last one while it's not over the field so the readout can fade out */
	const [pointer, setPointer] = useState<FieldPoint>();
	const [hovered, setHovered] = useState(false);
	const [minimapLeft, setMinimapLeft] = useState(false);
	const unbound = bindings.length === 0;
	const controls = useSceneControls(unbound);
	const { tool, toggle: toggleTool } = annotations;
	const projectPointer = () => {
		const toContent = contentPointAt();
		return (event: Pick<PointerEvent, 'clientX' | 'clientY'>) => field.fromSvg(toContent(event));
	};
	const gestures = useOverlayGestures(props, (event) => projectPointer()(event));
	const { coordinates } = gestures;
	const restorePointer = useEffectEvent(() => {
		const point = pointerIn(boxRef.current);
		if (point) {
			setPointer(toBlueWall(projectPointer()(point), coordinates, season));
			setHovered(true);
		}
	});
	// Wait for the measured view box before projecting a pointer that hasn't moved since switching to 2D.
	useEffect(() => {
		if (box.width === 0 || box.height === 0) {
			return undefined;
		}
		const frame = requestAnimationFrame(() => restorePointer());
		return () => cancelAnimationFrame(frame);
	}, [box]);
	/** Where a field point is in the field's box, as fractions of its width and height */
	const toFraction = (point: FieldPoint) => {
		const { x, y } = field.toSvg(toBlueWall(point, coordinates, season));
		return {
			x: (zoom.scale * x + zoom.x - view.x) / view.width,
			y: (zoom.scale * y + zoom.y - view.y) / view.height,
		};
	};
	// The part of the field that's shown, for the minimap to outline
	const shownLeft = Math.max((view.x - zoom.x) / zoom.scale, bounds.x);
	const shownTop = Math.max((view.y - zoom.y) / zoom.scale, bounds.y);
	const shown = {
		x: shownLeft,
		y: shownTop,
		width: Math.min((view.x + view.width - zoom.x) / zoom.scale, bounds.x + bounds.width) - shownLeft,
		height: Math.min((view.y + view.height - zoom.y) / zoom.scale, bounds.y + bounds.height) - shownTop,
	};
	const pixelsPerUnit = box.width / view.width;
	// For the 3D view to look down at the same part of the field when switching views
	useImperativeHandle(topView, () => () => topViewOf(field, view, zoom, box));
	// The zoomed field's top-left corner reaches under the legend. Rounded to pixels like the legend's size, since a field
	// laid out right against the legend can land a fraction of a pixel under it.
	const underLegend =
		Math.round((zoom.scale * bounds.x + zoom.x - view.x) * pixelsPerUnit) < box.legendWidth &&
		Math.round((zoom.scale * bounds.y + zoom.y - view.y) * pixelsPerUnit) < box.legendHeight;
	const valueOf = (entry: Entry | undefined) =>
		entry && time !== undefined ? fieldValueAt(entry, time, playing, dataVersion) : undefined;
	const mechanisms = useMechanisms(bindings);
	const legend = fieldLegendItems(bindings, { view: '2d', time, dataVersion, mechanisms });

	const tools = useFieldTools({
		stagedGamePieces: options['stagedGamePieces'] !== 'hidden',
		annotations,
		season,
		coordinates,
		bindings,
		valueOf: (binding) => valueOf(binding.entry),
		three: false,
		project: (point) => {
			const p = field.toSvg(point);
			return {
				x: (zoom.scale * p.x + zoom.x - view.x) * pixelsPerUnit,
				y: (zoom.scale * p.y + zoom.y - view.y) * pixelsPerUnit,
			};
		},
		pick: (point) => ({
			...field.fromSvg({
				x: (point.x / pixelsPerUnit + view.x - zoom.x) / zoom.scale,
				y: (point.y / pixelsPerUnit + view.y - zoom.y) / zoom.scale,
			}),
			z: 0,
		}),
		floor: projectPointer,
	});
	const readout = tools.point ? { ...toBlueWall(tools.point, coordinates, season), z: tools.point.z } : pointer;
	const { copied, fieldRef } = useCopyPosition2d(readout, hovered, boxRef, field, coordinates, tools.snapAt);
	const cancelDrag = (event: PointerEvent) => {
		endPan();
		tools.cancel(event);
	};
	return (
		// The legend floats over the top-left corner, wide when it's above the field and tall when the widget is wider
		// than the field and has room beside it. The field fits beside or under it, and zooms in under it.
		<div {...stylex.props(styles.stage, vertical ? styles.portrait : styles.landscape)}>
			<div
				ref={boxRef}
				{...stylex.props(
					styles.box,
					tool === undefined
						? zoom.scale > 1 && styles.pannable
						: tool === 'pencil'
							? toolStyles.pencil
							: styles.measuring,
				)}
				{...controls.handlers}
				{...gestures.handlers}
				onPointerDown={(event) => {
					// Middle-dragging pans even while a tool uses plain drags
					if (event.button === 1 || (event.button === 0 && tool === undefined)) {
						gestures.start(event);
						startPan(event);
						return;
					}
					tools.start(event);
				}}
				onPointerMove={(event) => {
					const pointAt = projectPointer();
					const fieldPoint = pointAt(event);
					const point = toBlueWall(fieldPoint, coordinates, season);
					setPointer(point);
					setHovered(true);
					// The minimap only switches sides past the middle, so it doesn't flicker while the pointer is near it
					const { x } = toFraction(point);
					setMinimapLeft((current) => (x > 0.6 ? true : x < 0.4 ? false : current));
					tools.move(event);
					movePan(event);
				}}
				onPointerUp={(event) => {
					endPan();
					tools.finish(event);
				}}
				onPointerCancel={cancelDrag}
				onLostPointerCapture={cancelDrag}
				onPointerEnter={() => setHovered(true)}
				onPointerLeave={() => {
					setHovered(false);
					tools.leave();
				}}
				onDoubleClick={() => {
					if (tool === undefined) {
						reset();
					}
				}}
			>
				<svg
					ref={svgRef}
					data-capture-pending={pending ? '' : undefined}
					{...stylex.props(styles.svg)}
					viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
					role="img"
					aria-label={`Robot poses on the ${season.name} field`}
				>
					<clipPath id={clipId}>
						<rect {...bounds} />
					</clipPath>
					{/* The field is cut off at the view's margin, so the driver stations don't show in the spare room */}
					<g ref={fieldRef} transform={transform} clipPath={`url(#${clipId})`}>
						<g transform={field.transform}>
							<FieldImage size={season} image={image.url} gamePieces={gamePieces} />
							<g transform="scale(1 -1)">
								<g transform={coordinatesTransform(coordinates, season)}>
									{fieldDrawings(bindings, valueOf, options['robot']!)}
									<Overlays2d
										value={options['overlays']}
										time={time}
										labelAngle={xAxisAngle(field, coordinates)}
										press={gestures.press}
										interactive={!tool}
									/>
								</g>
							</g>
						</g>
					</g>
				</svg>
				{tools.overlay}
				<div {...stylex.props(styles.area)} style={area}>
					<Minimap
						shown={shown}
						visible={zoom.scale > 1 && active}
						left={minimapLeft}
						field={field}
						image={image.url}
						gamePieces={gamePieces}
					/>
				</div>
			</div>
			<FieldLegend
				widgetRef={boxRef}
				ref={legendRef}
				items={legend}
				isUnderZoom={underLegend}
				bottomInset={box.bottomInset}
			/>
			{image.failed && <UnavailableNote season={season} />}
			<div {...stylex.props(styles.overlay)}>
				{unbound && <SceneControls view="2d" visible={controls.visible} />}
				<Readout ref={readoutRef} pointer={readout} hovered={hovered} copied={copied} tool={tool} onToggle={toggleTool}>
					{viewToggle}
				</Readout>
			</div>
		</div>
	);
}
