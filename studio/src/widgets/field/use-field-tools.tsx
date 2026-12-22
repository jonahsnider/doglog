import { type PointerEvent, useState } from 'react';
import { type FieldPoint, snapTo45 } from './geometry';
import {
	type Endpoint,
	type Target,
	type Mark,
	type Position,
	distance,
	resolvePoint,
	snapTargets,
} from './measurements';
import { MeasurementOverlay } from './measure';
import { type PencilPointAt, smoothStroke } from './pencil';
import type { Annotations } from './use-annotations';
import { measurementTargets, type TargetInputs } from './measurement-targets';

type Picked = { bypass: boolean; screen: FieldPoint; point?: Endpoint; choices: Target[] };
type Gesture = { dragged: boolean; id: number; start: Picked; stroke: FieldPoint[]; remove?: string };
type Choice = { at: FieldPoint; targets: Target[]; choose: (point: Endpoint) => void };
type Props = TargetInputs & {
	annotations: Annotations;
	pick: (point: FieldPoint) => Position | undefined;
	floor: () => PencilPointAt;
	three: boolean;
};

const markAt = (event: PointerEvent) =>
	event.target instanceof Element
		? (event.target.closest<HTMLElement>('[data-mark]')?.dataset['mark'] ?? undefined)
		: undefined;

function locate(
	event: PointerEvent,
	from: Endpoint | undefined,
	targets: Target[],
	{ pick, annotations: { tool } }: Props,
): Picked {
	const rect = event.currentTarget.getBoundingClientRect();
	const screen = { x: event.clientX - rect.left, y: event.clientY - rect.top };
	const constrain = from !== undefined && event.shiftKey;
	const choices =
		event.altKey || constrain ? [] : snapTargets(targets, screen, event.pointerType === 'touch' ? 18 : 11);
	let point = choices[0]?.point ?? (tool === 'pencil' ? undefined : pick(screen));
	if (point && from && constrain) {
		point = { ...snapTo45(from, point), z: point.z };
	}
	return { screen, point, choices, bypass: event.altKey };
}

function useGestureState(tool: Annotations['tool'], { season, stagedGamePieces }: Props) {
	const [strokes, setStrokes] = useState<{ id: string; points: FieldPoint[] }[]>([]);
	const [cursor, setCursor] = useState<Picked>();
	const [pending, setPending] = useState<Endpoint>();
	const [choice, setChoice] = useState<Choice>();
	const [hover, setHover] = useState<string>();
	const [active, setActive] = useState<Gesture>();
	const draft = active && active.stroke.length > 1 ? smoothStroke(active.stroke) : [];
	const [previous, setPrevious] = useState({ tool, season, stagedGamePieces });
	if (previous.tool !== tool || previous.season !== season || previous.stagedGamePieces !== stagedGamePieces) {
		setPrevious({ tool, season, stagedGamePieces });
		setActive(undefined);
		setCursor(undefined);
		setPending(undefined);
		setChoice(undefined);
		setHover(undefined);
		if (!tool || previous.season !== season) {
			setStrokes([]);
		}
	}
	return {
		strokes,
		setStrokes,
		cursor,
		setCursor,
		pending,
		setPending,
		choice,
		setChoice,
		hover,
		setHover,
		active,
		setActive,
		draft,
	};
}

export function useFieldTools(props: Props) {
	const { annotations, coordinates, project, floor, three } = props;
	const { tool, marks, setMarks } = annotations;
	const {
		strokes,
		setStrokes,
		cursor,
		setCursor,
		pending,
		setPending,
		choice,
		setChoice,
		hover,
		setHover,
		active,
		setActive,
		draft,
	} = useGestureState(tool, props);
	const { positions, targets, findLink } = measurementTargets(tool, props);
	const resolve = (point: Endpoint) => resolvePoint(point, positions);
	const choose = (picked: Picked, accept: (point: Endpoint) => void) => {
		if (picked.choices.length > 1) {
			setChoice({ at: picked.screen, targets: picked.choices, choose: accept });
		} else if (picked.point) {
			accept(picked.point);
		}
	};
	const commit = (from: Endpoint, to: Endpoint, link?: string) => {
		if (!tool || tool === 'pencil') {
			return;
		}
		if (distance(from, to) < 0.0001 && (tool === 'angle' || Math.abs(from.z - to.z) < 0.0001)) {
			return;
		}
		setMarks([...marks, { tool, from, to, link }]);
		setPending(undefined);
		setCursor(undefined);
	};
	const remove = (id: string) => {
		if (id.startsWith('s')) {
			setStrokes(strokes.filter((stroke) => stroke.id !== id));
		} else {
			setMarks(marks.filter((_, index) => String(index) !== id));
		}
		setHover(undefined);
		setCursor(undefined);
	};
	const start = (event: PointerEvent) => {
		if (!tool || event.button !== 0 || !event.isPrimary) {
			return;
		}
		if (event.target instanceof Element && event.target.closest('[data-target-menu]')) {
			return;
		}
		event.stopPropagation();
		if (choice) {
			setChoice(undefined);
			return;
		}
		event.currentTarget.setPointerCapture(event.pointerId);
		const first = locate(event, pending && resolve(pending), targets, props);
		const point = tool === 'pencil' ? floor()(event) : undefined;
		setActive({
			dragged: false,
			id: event.pointerId,
			start: first,
			stroke: point ? [point] : [],
			remove: markAt(event),
		});
		setCursor(first);
	};
	const move = (event: PointerEvent) => {
		if (!tool || choice) {
			return;
		}

		if (active && active.id !== event.pointerId) {
			return;
		}
		setHover(active ? undefined : markAt(event));
		if (active) {
			const rect = event.currentTarget.getBoundingClientRect();
			const dragged =
				active.dragged ||
				distance(active.start.screen, { x: event.clientX - rect.left, y: event.clientY - rect.top }) >= 5;
			if (tool === 'pencil') {
				const pointAt = floor();
				const samples = event.nativeEvent.getCoalescedEvents?.();
				const added = (samples?.length ? samples : [event]).flatMap((sample) => pointAt(sample) ?? []);
				setActive({ ...active, dragged, stroke: [...active.stroke, ...added] });
			} else if (dragged && !active.dragged) {
				setActive({ ...active, dragged });
			}
		}
		if (tool === 'pencil') {
			return;
		}
		const origin = pending ?? active?.start.point;
		setCursor(locate(event, origin && resolve(origin), targets, props));
	};
	const finish = (event: PointerEvent) => {
		if (!active || active.id !== event.pointerId) {
			return;
		}

		setActive(undefined);
		const { start: first, stroke } = active;
		const origin = pending ?? first.point;
		const end = locate(event, origin && resolve(origin), targets, props);
		const click = !active.dragged && distance(first.screen, end.screen) < 5;
		if (click && !pending && active.remove !== undefined) {
			remove(active.remove);
			return;
		}
		if (tool === 'pencil') {
			const p = floor()(event);
			const points = p ? [...stroke, p] : stroke;
			if (points.length > 1 && !click) {
				setStrokes([...strokes, { id: `s${event.timeStamp}`, points: smoothStroke(points) }]);
			}
			return;
		}
		if (pending) {
			choose(end, (to) => commit(pending, to));
			return;
		}
		if (click) {
			const link = first.bypass ? undefined : findLink(first.screen);
			if (link && first.choices.length === 0) {
				const existing = marks.findIndex((mark) => mark.link === link.link);
				if (existing < 0) {
					commit(link.from, link.to, link.link);
				} else {
					remove(String(existing));
				}

				return;
			}
			choose(first, setPending);
			return;
		}
		choose(first, (from) => choose(end, (to) => commit(from, to)));
	};
	const cancel = (event: PointerEvent) => {
		if (active?.id === event.pointerId) {
			setActive(undefined);
			setCursor(undefined);
		}
	};
	const renderMarks = marks.flatMap((mark, index) => {
		const from = resolve(mark.from),
			to = resolve(mark.to);
		return from && to ? [{ ...mark, from, to, index }] : [];
	});
	const activeStart = pending ?? active?.start.point;
	const from = activeStart && resolve(activeStart);
	const link =
		cursor && !cursor.bypass && !activeStart && hover === undefined && cursor.choices.length === 0
			? findLink(cursor.screen)
			: undefined;
	const preview: Mark | undefined =
		tool && tool !== 'pencil' && from && cursor?.point
			? { from, to: cursor.point, tool }
			: link
				? { ...link, tool: 'distance' }
				: undefined;
	return {
		start,
		move,
		finish,
		cancel,
		leave: () => {
			setCursor(undefined);
			setHover(undefined);
		},
		overlay: tool && (
			<MeasurementOverlay
				{...{ targets, project, three, coordinates, hover, preview, choice, strokes, draft }}
				marks={renderMarks}
				origin={from}
				snap={cursor?.choices[0]}
				dismiss={() => setChoice(undefined)}
			/>
		),
	};
}
export type { Choice };
