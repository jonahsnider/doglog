import { useHotkey } from '@tanstack/react-hotkeys';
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
type Gesture = { dragged: boolean; id: number; start: Picked; stroke: FieldPoint[]; mark?: string };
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

function linkPosition(cursor: Picked | undefined) {
	return cursor && !cursor.bypass && cursor.choices.length === 0 ? cursor.screen : undefined;
}

function useGestureState({ season, stagedGamePieces, annotations, three }: Props) {
	const { items, tool, selected, select } = annotations;
	const [cursor, setCursor] = useState<Picked>();
	const [pending, setPending] = useState<Endpoint>();
	const [choice, setChoice] = useState<Choice>();
	const [hover, setHover] = useState<string>();
	const [active, setActive] = useState<Gesture>();
	const draft = active && active.stroke.length > 1 ? smoothStroke(active.stroke) : [];
	const [previous, setPrevious] = useState({ tool, season, stagedGamePieces, items });
	const targetsChanged =
		previous.tool !== tool || previous.season !== season || previous.stagedGamePieces !== stagedGamePieces;
	if (previous.items !== items || targetsChanged) {
		setPrevious({ tool, season, stagedGamePieces, items });
		setActive(undefined);
		if (targetsChanged) {
			setCursor(undefined);
		}
		setPending(undefined);
		setChoice(undefined);
		setHover(undefined);
	}
	useHotkey(
		'Escape',
		() => {
			if (active || pending || choice) {
				setActive(undefined);
				setPending(undefined);
				setCursor(undefined);
				setChoice(undefined);
			} else if (selected === undefined) {
				annotations.clear();
			} else {
				select(undefined);
			}
		},
		{
			enabled: annotations.enabled && three === (annotations.view === '3d'),
			conflictBehavior: 'allow',
			ignoreInputs: true,
		},
	);
	return {
		activeStart: pending ?? (active?.dragged === true ? active.start.point : undefined),
		linkScreen: pending || active || selected !== undefined || hover !== undefined ? undefined : linkPosition(cursor),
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
	const { tool, items, add, selected, select } = annotations;
	const {
		activeStart,
		linkScreen,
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
	} = useGestureState(props);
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
		add({ tool, from, to, link });
		setPending(undefined);
	};
	const start = (event: PointerEvent) => {
		if (!tool || event.button !== 0 || !event.isPrimary) {
			return;
		}
		if (event.target instanceof Element && event.target.closest('[data-annotation-control]')) {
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
			mark: markAt(event),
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
		setHover(active ? active.mark : markAt(event));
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
		setCursor(end);
		const click = !active.dragged && distance(first.screen, end.screen) < 5;
		if (click && !pending && (active.mark !== undefined || selected !== undefined)) {
			select(active.mark);
			return;
		}
		if (tool === 'pencil') {
			const p = floor()(event);
			const points = p ? [...stroke, p] : stroke;
			if (points.length > 1 && !click) {
				add({ tool: 'pencil', points: smoothStroke(points) });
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
				const existing = items.findIndex((mark) => mark.tool !== 'pencil' && mark.link === link.link);
				if (existing < 0) {
					commit(link.from, link.to, link.link);
				} else {
					select(String(existing));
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
	const strokes = items.flatMap((item, i) => (item.tool === 'pencil' ? [{ id: String(i), points: item.points }] : []));
	const renderMarks = items.flatMap((mark, index) => {
		if (mark.tool === 'pencil') {
			return [];
		}
		const from = resolve(mark.from),
			to = resolve(mark.to);
		return from && to ? [{ ...mark, from, to, index }] : [];
	});
	const from = activeStart && resolve(activeStart);
	const link = linkScreen && findLink(linkScreen);
	const preview: Mark | undefined =
		tool && tool !== 'pencil' && from && cursor?.point
			? { from, to: cursor.point, tool }
			: link
				? { ...link, tool: 'distance' }
				: undefined;
	return {
		snapAt: (screen: FieldPoint) => (cursor?.bypass === true ? undefined : snapTargets(targets, screen, 11)[0]?.point),
		point: tool === 'pencil' ? undefined : cursor?.point,
		start,
		move,
		finish,
		cancel,
		leave: () => {
			setCursor(undefined);
			setHover(undefined);
		},
		overlay: (
			<MeasurementOverlay
				{...{ targets, project, three, coordinates, hover, selected, preview, choice, strokes, draft }}
				onDelete={annotations.remove}
				marks={renderMarks}
				origin={from}
				snap={cursor?.choices[0]}
				dismiss={() => setChoice(undefined)}
			/>
		),
	};
}
export type { Choice };
