import { groupBy } from '@/lib/group-by';
import { mutedOpacity } from './fade';
import { getVisibleEntries, type Entry, type TimeRange } from '@/data/data-store';
import { bandColor, type BandPalette, type ColorAssignments } from '@/widgets/graph/colors';
import { commandLanes, firstRun, relatedRuns, type Run } from './scheduler';

export function schedulerLanes(entry: Entry) {
	const source = getVisibleEntries().find(({ map }) => map.get(entry.name) === entry);
	const events = source?.map.get(`${entry.name}/Events`);
	return commandLanes(entry.samples, events?.kind === 'string[]' ? events.samples : undefined);
}

type Band = {
	run: Run;
	requirement: string | undefined;
	left: number;
	size: number;
	y: number;
};

/** Start on the parent and branch into each child. Siblings starting together share the vertical line. */
function drawLink(context: CanvasRenderingContext2D, parent: Band, child: Band, height: number) {
	const direction = parent.y < child.y ? 1 : -1;
	const x = child.left + 5;
	const from = parent.y + direction * (height / 2);
	const to = child.y;
	context.beginPath();
	context.moveTo(x, from);
	if (child.size < 16) {
		context.lineTo(x, to);
		context.moveTo(x - 2.5, to - direction * 3);
		context.lineTo(x, to);
		context.lineTo(x + 2.5, to - direction * 3);
	} else {
		context.lineTo(x, to - direction * 3);
		context.quadraticCurveTo(x, to, x + 3, to);
		context.lineTo(x + 8, to);
		context.moveTo(x + 5, to - 3);
		context.lineTo(x + 8, to);
		context.lineTo(x + 5, to + 3);
	}
	context.stroke();
}

function drawLabel(context: CanvasRenderingContext2D, band: Band, linked: boolean, showId: boolean) {
	const { run, requirement, left, y, size } = band;
	// Omit the mechanism already shown beside the lane, ex. Intake.Wrist.Hold on IntakeWrist.
	const path = run.name.split('[')[0]!;
	const dot = path.lastIndexOf('.');
	const name = dot > 0 && path.slice(0, dot).replaceAll('.', '') === requirement ? run.name.slice(dot + 1) : run.name;
	const indent = linked ? 13 : 5;
	const available = size - indent - 8;
	if (available <= 0) {
		return;
	}
	const bracket = name.indexOf('[');
	const short = bracket > 0 ? name.slice(0, bracket) : name;
	const suffix = showId ? ` #${run.id}` : '';
	const fits = (text: string) => context.measureText(text).width <= available;
	const label = (showId ? [name + suffix, short + suffix, name, short] : [name, short]).find((text) => fits(text));
	const x = left + 4 + indent;
	if (label !== undefined) {
		context.fillText(label, x, y);
		return;
	}

	// Find the longest prefix that fits without splitting a surrogate pair.
	const letters = Array.from(short);
	const prefix = (length: number) => `${letters.slice(0, length).join('')}…`;
	let low = 0;
	let high = letters.length;
	while (low < high) {
		const mid = Math.ceil((low + high) / 2);
		if (fits(prefix(mid))) {
			low = mid;
		} else {
			high = mid - 1;
		}
	}
	if (low > 0) {
		context.fillText(prefix(low), x, y);
	}
}

export function drawCommands(
	context: CanvasRenderingContext2D,
	entry: Entry,
	view: TimeRange,
	y: number,
	toX: (time: number) => number,
	assignments: ColorAssignments,
	palette: BandPalette,
	{ bandHeight, laneHeight, hovered }: { bandHeight: number; laneHeight: number; hovered: Run | undefined },
) {
	const width = toX(view.end);
	const bands: Band[] = [];

	for (const [index, { requirement, runs: lane }] of schedulerLanes(entry).entries()) {
		const laneY = y + index * laneHeight;
		for (let i = firstRun(lane, view.start); i < lane.length; i++) {
			const run = lane[i]!;
			if (run.start > view.end) {
				break;
			}
			const left = Math.min(width - 1, Math.round(toX(Math.max(view.start, run.start))));
			const right = Math.round(toX(Math.min(view.end, run.end)));
			const size = Math.max(1, right - left - 1);
			bands.push({ run, requirement, left, size, y: laneY + bandHeight / 2 });
		}
	}
	const copies = groupBy(bands, (band) => band.run);
	const related = hovered && copies.has(hovered) ? relatedRuns(hovered, copies.keys()) : undefined;
	const opacity = (run: Run) => (related && !related.has(run) ? mutedOpacity : 1);
	context.save();
	for (const band of bands) {
		context.globalAlpha = opacity(band.run);
		context.fillStyle = bandColor(assignments, palette, entry, band.run.name);
		context.fillRect(band.left, band.y - bandHeight / 2, band.size, bandHeight);
	}

	// Draw after every lane so a child can link to a parent above or below it.
	const style = getComputedStyle(context.canvas);
	context.strokeStyle = style.getPropertyValue('--color-icon-primary').trim();
	context.fillStyle = style.getPropertyValue('--color-text-primary').trim();
	context.lineWidth = 1.4;
	context.lineCap = 'round';
	context.lineJoin = 'round';
	for (const band of bands) {
		const { run, size } = band;
		if (size < 9) {
			continue;
		}
		context.globalAlpha = opacity(run);
		let parent: Band | undefined;
		if (run.parentRun && run.start >= view.start) {
			for (const candidate of copies.get(run.parentRun) ?? []) {
				if (
					candidate.left + candidate.size > band.left + 5 &&
					(!parent || Math.abs(candidate.y - band.y) < Math.abs(parent.y - band.y))
				) {
					parent = candidate;
				}
			}
		}
		if (parent) {
			drawLink(context, parent, band, bandHeight);
		}
		if (size > 12) {
			context.globalAlpha = related && !related.has(run) ? 0.38 : 1;
			drawLabel(context, band, parent !== undefined, related?.has(run) === true);
		}
	}
	context.restore();
}
