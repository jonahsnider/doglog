// Dashboard names and main widget types. Free of React, so link previews can name dashboards on the server.
import { split } from 'change-case';
import { type Binding, widgetBindings } from '../widgets/bindings.ts';
import { isListedBinding } from '../widgets/config-bindings.ts';
import { isAttachedRole, isNamedLikeParts } from '../widgets/field/roles.ts';
import type { DashboardContents } from './doc.ts';
import type { PaneNode, Widget } from '../panes/layout.ts';
import { childSizes } from '../panes/split-sizes.ts';
import { optionValues, pickedOption } from '../widgets/options.ts';
import { getWidgetInfo, type KnownWidgetInfo, swerveDrivebaseId, widgetOptions } from '../widgets/widget-info.ts';
import { widgetTitle } from '../widgets/widget-definition.ts';

/**
 * Path segments skipped when naming a dashboard after its entries, since they group entries without saying what
 * they're about, ex. DogLog's `/Robot`, AdvantageKit's `/AdvantageKit/RealOutputs`, NetworkTables entries logged
 * under `/NT:`, and DogLog's tunables under `/Robot/Tunable`
 */
const skippedSegments = new Set([
	'NT:',
	'Telemetry',
	'AdvantageKit',
	'PyKit',
	'RealOutputs',
	'Robot',
	'SmartDashboard',
	'Shuffleboard',
	'Tunable',
]);

/**
 * Names with their own spelling, kept as written instead of in sentence case, keyed by their letters in lowercase. Many
 * can't be split into words by their capitals, ex. `CANcoder` would be `CA ncoder`.
 */
const knownNames = new Map(
	[
		'AprilTag',
		'AprilTags',
		'CANcoder',
		'CANdle',
		'CANivore',
		'CANrange',
		'DogLog',
		'Driver Station',
		'LEDs',
		'navX',
		'PathPlanner',
		'PhotonVision',
		'QuestNav',
		'roboRIO',
		'SPARK Flex',
		'SPARK MAX',
		'SysId',
		'Systemcore',
		'WPILib',
	].map((name) => [name.replaceAll(' ', '').toLowerCase(), name]),
);

/** The known name some words spell, ex. `CA` and `Ncoder` spell `CANcoder` */
function knownName(words: readonly string[]): string | undefined {
	return knownNames.get(words.join('').toLowerCase());
}

const maxTopics = 3;

/** Joins topics like `A, B, & C` */
const topicList = new Intl.ListFormat('en', { style: 'short', type: 'conjunction' });

/**
 * An entry's topic is its first path segment after skipped ones in sentence case, ex. `/Robot/HopperManager/State` is
 * about `Hopper manager`. Words in all caps are kept as acronyms, ex. `FMSInfo` gives `FMS info`, and known names keep
 * their spelling, ex. `TopLeds` gives `Top LEDs`. WPILib's Driver Station entries, ex. `/DS:enabled`, are about the
 * `Driver Station`.
 */
function entryTopic(name: string): string {
	const segments = name.split('/').filter((segment) => segment !== '');
	const segment = segments.find((candidate) => !skippedSegments.has(candidate)) ?? segments.at(-1) ?? name;
	if (segment.startsWith('DS:')) {
		return 'Driver Station';
	}

	const words = split(segment);
	const topic: string[] = [];
	let start = 0;
	while (start < words.length) {
		// The longest run of words that spells a known name
		let end = words.length;
		while (end > start && knownName(words.slice(start, end)) === undefined) {
			end--;
		}
		const known = knownName(words.slice(start, end));
		if (known === undefined) {
			const word = words[start]!;
			const cased = word === word.toUpperCase() ? word : word.toLowerCase();
			topic.push(topic.length === 0 ? cased.charAt(0).toUpperCase() + cased.slice(1) : cased);
			start++;
		} else {
			topic.push(known);
			start = end;
		}
	}
	return topic.length === 0 ? segment : topic.join(' ');
}

/**
 * A field's bindings besides its robot's pose, parts, and mechanisms, which most fields show whatever they're for.
 * Entry types aren't known here, so roles the user hasn't picked are guessed from entry names.
 */
function fieldSubjects(bindings: readonly Binding[]): Binding[] {
	const robot =
		bindings.find(({ role }) => role === 'robot') ??
		bindings.find(({ name, role, ghost }) => role === undefined && ghost !== true && /pose(?:[23]d)?$/iu.test(name));
	return bindings.filter(
		({ id, name, role }) =>
			name !== robot?.name &&
			!isListedBinding(id) &&
			!(role === undefined ? isNamedLikeParts(name) || /mech(?:anism)?(?:2d)?$/iu.test(name) : isAttachedRole(role)),
	);
}

/** What a widget is about, `undefined` when its type's name describes it best */
function widgetTopics(widget: Widget): string[] | undefined {
	if (widget.type === 'robot') {
		const robot = pickedOption(widget, widgetOptions.robot.robot);
		return robot === undefined || robot === swerveDrivebaseId ? undefined : [robot];
	}
	const bindings = widgetBindings(widget);
	const subjects = widget.type === 'field' ? fieldSubjects(bindings) : bindings;
	const entryNames = new Set(subjects.map((binding) => binding.name));
	// Keep the names of consoles saved before /RealOutputs/Console became a default.
	if (widget.type === 'console' && entryNames.size === 2 && entryNames.has('/console') && entryNames.has('/messages')) {
		return undefined;
	}
	const defaults = new Set(getWidgetInfo(widget.type)?.defaultEntryNames);
	const isDefault = entryNames.size === defaults.size && [...entryNames].every((name) => defaults.has(name));
	return isDefault ? undefined : [...entryNames].map((name) => entryTopic(name));
}

/** Lists topics like `A, B, & C`, the most common first, then in order. `undefined` without any. */
function listTopics(topicNames: readonly string[]): string | undefined {
	// Keyed by lowercase name so `Debug` and `DEBUG` are one topic
	const topics = new Map<string, { name: string; entries: number }>();
	for (const name of topicNames) {
		const topic = topics.get(name.toLowerCase());
		if (topic) {
			topic.entries++;
		} else {
			topics.set(name.toLowerCase(), { name, entries: 1 });
		}
	}

	// Sorting is stable, so topics with as many entries stay in order
	const names = [...topics.values()].toSorted((a, b) => b.entries - a.entries).map((topic) => topic.name);
	if (names.length === 0) {
		return undefined;
	}
	if (names.length > maxTopics) {
		return topicList.format([...names.slice(0, maxTopics - 1), `${names.length - maxTopics + 1} more`]);
	}
	return topicList.format(names);
}

/**
 * A name for a dashboard based on the entries it shows, ex. `/Robot/Localization/Pose` and `/Robot/Intake/Speed` give
 * `Localization & Intake`. Topics with the most entries come first, then in layout order. Widgets without entries, or
 * with only their type's default entries (ex. a console showing `/console` and `/messages`), are named after their type.
 * Robot widgets are named after their robot, and fields after what they show besides one.
 */
export function suggestDashboardName(layout: PaneNode): string {
	const topics = widgetAreas(layout).flatMap(({ widget }) => {
		const widgetSubjects = widgetTopics(widget);
		if (widgetSubjects) {
			return widgetSubjects;
		}
		const type = getWidgetInfo(widget.type);
		if (type) {
			return [widgetTitle(type, optionValues(type, widget, []))];
		}
		// An extension's widget ID is available even on devices without the extension.
		const extensionWidget = widget.type.split('/')[1];
		return [extensionWidget ? entryTopic(extensionWidget) : 'Unknown widget'];
	});
	return listTopics(topics) ?? 'Empty dashboard';
}

/**
 * A name for what a widget shows, named like dashboards are, ex. `Localization & Intake`. `undefined` for widgets
 * their type's name already describes, ex. without entries or with only their type's default ones.
 */
export function suggestWidgetName(widget: Widget): string | undefined {
	const topics = widgetTopics(widget);
	return topics && listTopics(topics);
}

/** The name the user gave a dashboard, or one suggested from its contents */
export function dashboardName(dashboard: DashboardContents): string {
	return dashboard.name ?? suggestDashboardName(dashboard.layout);
}

/** Each widget with the fraction of the dashboard's area its pane takes up, in layout order (top left first) */
function widgetAreas(layout: PaneNode, area = 1): { widget: Widget; area: number }[] {
	if (layout.kind === 'pane') {
		return layout.widget === undefined ? [] : [{ widget: layout.widget, area }];
	}

	const sizes = childSizes(layout);
	return layout.children.flatMap((child, index) => widgetAreas(child, area * (sizes[index] ?? 0)));
}

export function hasWidgets(layout: PaneNode): boolean {
	return widgetAreas(layout).length > 0;
}

/** The widget type in the dashboard's biggest pane, the first one in the layout on ties. Its icon represents the dashboard. */
export function mainWidgetType(layout: PaneNode): KnownWidgetInfo | undefined {
	let main: KnownWidgetInfo | undefined;
	let max = 0;
	for (const { widget, area } of widgetAreas(layout)) {
		const type = getWidgetInfo(widget.type);
		if (type && area > max) {
			main = type;
			max = area;
		}
	}
	return main;
}
